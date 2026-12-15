import { useState, useEffect, useMemo, useRef } from 'react'
import { useSearchParams, useParams, useNavigate } from 'react-router-dom'
import {
  BookOpen, Search, Plus, Pencil, Trash2, X, Save, ChevronRight, ChevronDown,
  Image as ImageIcon, GripVertical, Bold, FolderPlus, ArrowLeft,
  FileCode, Upload, CheckCircle2, AlertCircle, AlertTriangle, Loader2, Sparkles, FileText,
  Share2, Check, Link2, Maximize2, Minimize2, Download, User
} from 'lucide-react'
import { api, type FaqCategoria, type FaqProcedimento, type FaqPasso, type FaqBotao } from '../lib/api'
import { getLoggedUser, canEditFaq, isFuncionarioUser } from '../lib/auth'
import { registrarVisualizacaoFaq } from '../lib/analytics'
import {
  gerarMarkdownProcedimento,
  gerarMarkdownBaseCompleta,
  baixarArquivoMarkdown,
  slugifyFaqMd,
} from '../lib/faqMarkdown'
import clsx from 'clsx'

// Renderiza texto do passo permitindo apenas <b>/<strong> (resto escapado).
// Aceita apenas URLs seguras para links (http, https, mailto). Evita javascript:, data:, etc.
function urlSeguraFaq(url: string): string | null {
  const u = (url || '').trim()
  if (!u) return null
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u
  // permite domínio "cru" (ex.: www.mantran.com.br) assumindo https
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(u)) return 'https://' + u
  return null
}

function renderTextoPasso(texto: string): { __html: string } {
  let safe = (texto || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;b&gt;/g, '<b>').replace(/&lt;\/b&gt;/g, '</b>')
    .replace(/&lt;strong&gt;/g, '<strong>').replace(/&lt;\/strong&gt;/g, '</strong>')

  // Links: reconverte apenas <a href="URL">texto</a> quando a URL for segura.
  // Após o escape acima, o HTML salvo aparece como &lt;a href="URL"&gt;texto&lt;/a&gt;
  // e as aspas podem estar como &quot; dependendo de como foi digitado.
  safe = safe.replace(
    /&lt;a\s+href=(?:"|&quot;|')(.*?)(?:"|&quot;|')&gt;(.*?)&lt;\/a&gt;/gi,
    (_match, href, label) => {
      const url = urlSeguraFaq(String(href).replace(/&amp;/g, '&'))
      if (!url) return label // URL inválida: mostra só o texto, sem link
      const safeUrl = url.replace(/"/g, '&quot;')
      return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${label}</a>`
    }
  )

  safe = safe.replace(/\n/g, '<br>')
  return { __html: safe }
}

// Converte data URI (Base64) em Blob para envio ao Supabase Storage
function dataUriToBlob(dataUri: string): { blob: Blob; ext: string } {
  const parts = dataUri.split(',')
  const mimeMatch = parts[0].match(/:(.*?);/)
  const mime = mimeMatch ? mimeMatch[1] : 'image/png'
  const ext = mime.split('/')[1] || 'png'
  const byteString = atob(parts[1])
  const ia = new Uint8Array(byteString.length)
  for (let i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i)
  }
  return { blob: new Blob([ia], { type: mime }), ext }
}

// Extrai texto limpo preservando tags <b> / <strong>
function extrairTextoFormatado(el: Element): string {
  const clone = el.cloneNode(true) as Element
  clone.querySelectorAll('img, .num, svg, button').forEach(n => n.remove())
  let html = clone.innerHTML || ''
  html = html.replace(/<\/(p|div)>/gi, '<br>')
  html = html.replace(/<strong[^>]*>/gi, '<b>').replace(/<\/strong>/gi, '</b>')
  html = html.replace(/<(?!\/?(?:b|br)\b)[^>]*>/gi, '')
  html = html.replace(/(?:<br\s*\/?>\s*){3,}/gi, '<br><br>').trim()
  return html
}

interface StepParsed {
  texto: string
  imagem_url: string | null
  isBase64: boolean
}

interface FaqHtmlParsed {
  titulo: string
  descricao: string
  caminhoMenu: string
  modulo: string
  categoria: string
  passos: StepParsed[]
}

// Analisa HTML (gerado por Claude ou conversores) e extrai metadados e passos
function parseFaqHtml(htmlStr: string): FaqHtmlParsed {
  const parser = new DOMParser()
  const doc = parser.parseFromString(htmlStr, 'text/html')

  // 1. Título
  let titulo = ''
  const h1 = doc.querySelector('h1')
  if (h1) titulo = h1.textContent?.trim() || ''
  if (!titulo) {
    const titleEl = doc.querySelector('title')
    if (titleEl) titulo = titleEl.textContent?.split('|')[0].trim() || ''
  }

  // 2. Descrição / Subtítulo
  let descricao = ''
  const subEl = doc.querySelector('.subtitle, .meta, .descricao, p.subtitulo')
  if (subEl) descricao = subEl.textContent?.trim() || ''

  // 3. Caminho / Breadcrumb / Módulo / Categoria
  let caminhoMenu = ''
  let modulo = ''
  let categoria = ''
  const crumbs = Array.from(doc.querySelectorAll('.crumbs .crumb, nav.breadcrumb a, nav.breadcrumb span, .breadcrumb-item'))
  if (crumbs.length > 0) {
    const texts = crumbs.map(c => c.textContent?.trim() || '').filter(Boolean)
    caminhoMenu = texts.join(' › ')
    if (texts[0]?.toLowerCase().startsWith('módulo ') || texts[0]?.toLowerCase().startsWith('modulo ')) {
      modulo = texts[0].replace(/^m[oó]dulo\s+/i, '').trim()
      if (texts.length > 1) categoria = texts[1].trim()
    } else {
      categoria = texts[0] || ''
    }
  }

  // 4. Passos
  const passos: StepParsed[] = []
  const stepSections = doc.querySelectorAll('section.step, .step-item')
  if (stepSections.length > 0) {
    stepSections.forEach(section => {
      const instructionEl = section.querySelector('.instruction') || section
      const img = instructionEl.querySelector('img')
      let imgUrl: string | null = null
      let isBase64 = false
      if (img && img.getAttribute('src')) {
        imgUrl = img.getAttribute('src')
        isBase64 = !!imgUrl?.startsWith('data:image/')
        img.remove()
      }
      const numEl = section.querySelector('.num')
      if (numEl) numEl.remove()

      const cleanText = extrairTextoFormatado(instructionEl)
      passos.push({ texto: cleanText, imagem_url: imgUrl, isBase64 })
    })
  } else {
    const lis = doc.querySelectorAll('ol.steps > li, ol > li')
    if (lis.length > 0) {
      lis.forEach(li => {
        const img = li.querySelector('img')
        let imgUrl: string | null = null
        let isBase64 = false
        if (img && img.getAttribute('src')) {
          imgUrl = img.getAttribute('src')
          isBase64 = !!imgUrl?.startsWith('data:image/')
          img.remove()
        }
        const cleanText = extrairTextoFormatado(li)
        passos.push({ texto: cleanText, imagem_url: imgUrl, isBase64 })
      })
    }
  }

  return { titulo, descricao, caminhoMenu, modulo, categoria, passos }
}

function normalizarBusca(txt: string): string {
  return (txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function extrairObjetivoDescricao(desc: string | null | undefined): string {
  if (!desc) return ''
  // Descarta seções de checklist de campos (ex: 'Antes de começar' que cita campos aleatórios como endereço, cidade, CEP)
  const partes = desc.split(/antes de come[cç]ar|onde se aplica/i)
  return partes[0] || desc
}

function atendeBusca(p: FaqProcedimento, cat: FaqCategoria, buscaStr: string): boolean {
  const qNorm = normalizarBusca(buscaStr).trim()
  if (!qNorm) return true
  const termos = qNorm.split(/\s+/).filter(Boolean)

  const tNorm = normalizarBusca(p.titulo)
  const mNorm = normalizarBusca(p.caminho_menu || '')
  const cNorm = normalizarBusca(cat.nome)
  const modNorm = normalizarBusca(cat.modulo || '')
  const objNorm = normalizarBusca(extrairObjetivoDescricao(p.descricao))

  return termos.every(termo => {
    // Permite singular/plural simples (ex: 'cidades' -> 'cidade')
    const base = termo.length > 3 && termo.endsWith('s') ? termo.slice(0, -1) : termo
    // Garante casamento no início da palavra (evita 'cidade' casar dentro de 'duplicidade')
    const regex = new RegExp('(^|[^a-z0-9])' + base, 'i')
    return regex.test(tNorm) || regex.test(mNorm) || regex.test(cNorm) || regex.test(modNorm) || regex.test(objNorm)
  })
}
/**
 * Converte o título do procedimento em um slug limpo e amigável para URL.
 * Exemplo: "COMO ALTERAR DEVEDOR NA FATURA" -> "COMO_ALTERAR_DEVEDOR_NA_FATURA"
 * Exemplo: "Cadastro de motorista" -> "CADASTRO_DE_MOTORISTA"
 */
export function gerarSlugFaq(titulo: string): string {
  if (!titulo) return ''
  return titulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_') // substitui espaços e símbolos por _
    .replace(/^_+|_+$/g, '') // remove _ do início e fim
}

/**
 * Verifica se um parâmetro (slug amigável, ID ou título) corresponde ao procedimento.
 */
export function matchSlugFaq(param: string, proc: { id: string; titulo: string }): boolean {
  if (!param) return false
  // 1. Match direto por ID (ex: 58601e90-4286-427c-9023-58f8e1c97c49)
  if (proc.id.toLowerCase() === param.toLowerCase()) return true

  // 2. Normaliza o parâmetro recebido
  const normParam = param
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

  const slugProc = gerarSlugFaq(proc.titulo)
  if (slugProc === normParam) return true

  // 3. Fallback sem separador (caso usuário digite com hífen ou espaços)
  const normParamSemSep = normParam.replace(/_/g, '')
  const slugProcSemSep = slugProc.replace(/_/g, '')
  return slugProcSemSep.length > 0 && slugProcSemSep === normParamSemSep
}

export function FAQ() {
  const user = getLoggedUser()
  const podeEditar = canEditFaq()
  const ehFuncionario = isFuncionarioUser()
  const { slug } = useParams<{ slug?: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [categorias, setCategorias] = useState<FaqCategoria[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [procSelecionadoId, setProcSelecionadoId] = useState<string | null>(null)
  const [linkCopiado, setLinkCopiado] = useState(false)

  const [imgZoom, setImgZoom] = useState<string | null>(null)
  const [modalCategoria, setModalCategoria] = useState<FaqCategoria | 'novo' | null>(null)
  const [modalProc, setModalProc] = useState<FaqProcedimento | { novo: true; categoria_id: string; dadosImportados?: any } | null>(null)
  const [modalImportar, setModalImportar] = useState(false)
  const [modalMdAberto, setModalMdAberto] = useState(false)
  const [mdCopiado, setMdCopiado] = useState(false)

  async function carregar() {
    setLoading(true)
    setErro('')
    try {
      const data = await api.getFaqCompleto()
      setCategorias(data)
    } catch (e: any) {
      setErro(e?.message || 'Erro ao carregar o FAQ.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { carregar() }, [])

  const todosProcs = useMemo(
    () => categorias.flatMap(c => (c.procedimentos || []).map(p => ({ ...p, _categoria: c.nome }))),
    [categorias]
  )
  const procSelecionado = useMemo(
    () => todosProcs.find(p => p.id === procSelecionadoId) || null,
    [todosProcs, procSelecionadoId]
  )

  const isManualImportacaoFatura = useMemo(() => {
    if (!procSelecionado) return false
    const tituloNorm = (procSelecionado.titulo || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .trim()
    return (
      procSelecionado.id === '2a0fe834-7d2d-498c-911a-24d9b70770c1' ||
      procSelecionado.id === '2c549770-c69b-4000-9362-c95d46f4f510' ||
      tituloNorm.includes('IMPORTACAO DE PLANILHA FATURA')
    )
  }, [procSelecionado])

  // Tracking automático de leitura e consulta ao procedimento do FAQ
  useEffect(() => {
    if (procSelecionado) {
      registrarVisualizacaoFaq(
        procSelecionado.id,
        procSelecionado.titulo,
        (procSelecionado as any)._categoria,
        slug ? 'link_direto' : busca ? 'busca' : 'menu'
      )
    }
  }, [procSelecionado, slug, busca])

  // Botões de download exibidos no procedimento. Combina:
  //  - os botões configurados pelo usuário (procSelecionado.botoes), com URL higienizada;
  //  - o modelo fixo legado da "Importação de Planilha Fatura", se o proc não tiver botão próprio.
  const botoesDoProc = useMemo(() => {
    const normalizarHref = (url: string): { href: string; download: boolean } | null => {
      const u = (url || '').trim()
      if (!u) return null
      // Arquivos do nosso Storage e links http(s): download só quando é arquivo nosso
      const seguro = urlSeguraFaq(u)
      if (!seguro) return null
      const ehArquivoNosso = /\/storage\/v1\/object\/public\/faq\//i.test(seguro)
      return { href: seguro, download: ehArquivoNosso }
    }
    const lista = (procSelecionado?.botoes || [])
      .map(b => {
        const h = normalizarHref(b.url)
        return h ? { label: b.label, href: h.href, download: h.download, filename: b.filename || null } : null
      })
      .filter((b): b is { label: string; href: string; download: boolean; filename: string | null } => !!b)

    if (lista.length === 0 && isManualImportacaoFatura) {
      lista.push({ label: 'Baixar Planilha Modelo', href: '/Modelo_Importacao_Fatura.xlsx', download: true, filename: 'Modelo_Importacao_Fatura.xlsx' })
    }
    return lista
  }, [procSelecionado, isManualImportacaoFatura])

  const categoriaDoProcSelecionado = useMemo(
    () => (procSelecionado ? categorias.find(c => c.id === procSelecionado.categoria_id) || null : null),
    [categorias, procSelecionado]
  )

  const markdownDoProc = useMemo(() => {
    if (!procSelecionado) return ''
    return gerarMarkdownProcedimento(
      procSelecionado,
      categoriaDoProcSelecionado,
      botoesDoProc.map(b => ({ label: b.label, href: b.href }))
    )
  }, [procSelecionado, categoriaDoProcSelecionado, botoesDoProc])

  const handleCopiarMarkdown = async () => {
    if (!markdownDoProc) return
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(markdownDoProc)
      } else {
        const ta = document.createElement('textarea')
        ta.value = markdownDoProc
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setMdCopiado(true)
      setTimeout(() => setMdCopiado(false), 2500)
    } catch (err) {
      console.error('Falha ao copiar Markdown:', err)
    }
  }

  const handleBaixarMarkdownProc = () => {
    if (!procSelecionado || !markdownDoProc) return
    const nome = `${slugifyFaqMd(procSelecionado.titulo) || 'manual-faq'}.md`
    baixarArquivoMarkdown(markdownDoProc, nome)
  }

  const handleExportarBaseMarkdown = () => {
    if (categorias.length === 0) return
    const conteudo = gerarMarkdownBaseCompleta(categorias)
    baixarArquivoMarkdown(conteudo, 'base-conhecimento-faq-mantran.md')
  }

  // Sincroniza o procedimento selecionado a partir da URL (/faq/SLUG ou ?p=ID ou ?manual=slug/titulo)
  useEffect(() => {
    const param = slug || searchParams.get('p') || searchParams.get('id') || searchParams.get('manual')
    if (param && todosProcs.length > 0) {
      const encontrado = todosProcs.find(p => matchSlugFaq(param, p))
      if (encontrado) {
        if (procSelecionadoId !== encontrado.id) {
          setProcSelecionadoId(encontrado.id)
        }
        // Se entrou via query param antigo (?p=...), redireciona para a URL amigável /faq/SLUG
        if (!slug && searchParams.has('p')) {
          navigate(`/faq/${gerarSlugFaq(encontrado.titulo)}`, { replace: true })
        }
      }
    } else if (!param && procSelecionadoId) {
      setProcSelecionadoId(null)
    }
  }, [todosProcs, slug, searchParams, procSelecionadoId, navigate])

  const selecionarProcedimento = (id: string | null) => {
    setProcSelecionadoId(id)
    if (id) {
      const proc = todosProcs.find(p => p.id === id)
      if (proc) {
        navigate(`/faq/${gerarSlugFaq(proc.titulo)}`)
      } else {
        navigate(`/faq?p=${encodeURIComponent(id)}`)
      }
    } else {
      navigate('/faq')
    }
  }

  const handleCopiarLink = async () => {
    if (!procSelecionado) return
    const slugProc = gerarSlugFaq(procSelecionado.titulo)
    const url = `${window.location.origin}/faq/${slugProc}`
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url)
      } else {
        const textArea = document.createElement('textarea')
        textArea.value = url
        textArea.style.position = 'fixed'
        textArea.style.opacity = '0'
        document.body.appendChild(textArea)
        textArea.focus()
        textArea.select()
        document.execCommand('copy')
        document.body.removeChild(textArea)
      }
      setLinkCopiado(true)
      setTimeout(() => setLinkCopiado(false), 2500)
    } catch (err) {
      console.error('Falha ao copiar link:', err)
    }
  }

  const modulosExistentes = useMemo(() => {
    const set = new Set<string>()
    categorias.forEach(c => { if (c.modulo && c.modulo.trim()) set.add(c.modulo.trim()) })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [categorias])

  const caminhosExistentes = useMemo(() => {
    const map = new Map<string, { valor: string; detalhe?: string }>()
    categorias.forEach(c => {
      ;(c.procedimentos || []).forEach(p => {
        const cm = (p.caminho_menu || '').trim()
        if (!cm) return
        const chave = normalizarChaveFaq(cm)
        if (!map.has(chave)) {
          const detalhe = [c.modulo, c.nome].filter(Boolean).join(' › ')
          map.set(chave, { valor: cm, detalhe: detalhe || undefined })
        }
      })
    })
    return Array.from(map.values()).sort((a, b) => a.valor.localeCompare(b.valor))
  }, [categorias])

  const categoriasFiltradas = useMemo(() => {
    if (!busca.trim()) return categorias
    return categorias
      .map(c => ({
        ...c,
        procedimentos: (c.procedimentos || []).filter(p => atendeBusca(p, c, busca))
      }))
      .filter(c => (c.procedimentos || []).length > 0)
  }, [categorias, busca])

  // Agrupa as seções por Módulo para a barra lateral.
  const gruposPorModulo = useMemo(() => {
    const map = new Map<string, FaqCategoria[]>()
    categoriasFiltradas.forEach(c => {
      const chave = (c.modulo && c.modulo.trim()) ? c.modulo.trim() : ''
      const arr = map.get(chave) || []
      arr.push(c)
      map.set(chave, arr)
    })
    // Módulos nomeados em ordem alfabética; seções "sem módulo" por último.
    return Array.from(map.entries())
      .sort(([a], [b]) => {
        if (a === '') return 1
        if (b === '') return -1
        return a.localeCompare(b)
      })
  }, [categoriasFiltradas])

  const handleExcluirProc = async (p: FaqProcedimento) => {
    if (!window.confirm(`Excluir o procedimento "${p.titulo}"? Esta ação remove também os passos.`)) return
    try {
      await api.deleteFaqProcedimento(p.id)
      if (procSelecionadoId === p.id) selecionarProcedimento(null)
      await carregar()
    } catch (e: any) { alert('Erro ao excluir: ' + (e?.message || e)) }
  }

  const handleExcluirCategoria = async (c: FaqCategoria) => {
    if (!window.confirm(`Excluir a seção "${c.nome}"? Todos os procedimentos dentro dela serão removidos.`)) return
    try {
      await api.deleteFaqCategoria(c.id)
      await carregar()
    } catch (e: any) { alert('Erro ao excluir: ' + (e?.message || e)) }
  }

  return (
    <div className="max-w-none w-full min-w-0 bg-slate-50 rounded-2xl p-4 sm:p-6 min-h-full">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
          <div className="h-10 sm:h-11 px-2.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center shrink-0">
            <img 
              src="/Logo_Mantran.png" 
              alt="Mantran" 
              className="h-6 sm:h-7 w-auto object-contain select-none"
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2 flex-wrap">
              <span>FAQ — Como fazer no Mantran</span>
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500">Procedimentos passo a passo. Busque ou escolha um item ao lado.</p>
          </div>
        </div>
        {(ehFuncionario || podeEditar) && (
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {ehFuncionario && todosProcs.length > 0 && (
              <button
                type="button"
                onClick={handleExportarBaseMarkdown}
                className="shrink-0 py-2 px-3 sm:px-3.5 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 hover:border-violet-300 shadow-sm transition-colors cursor-pointer"
                title="Baixar toda a base de conhecimento do FAQ consolidada em um único arquivo .md para IA (Claude)"
              >
                <Sparkles className="w-4 h-4 text-violet-600" /> <span className="hidden sm:inline">Exportar Base .MD</span>
              </button>
            )}
            {podeEditar && (
              <>
                <button
                  onClick={() => setModalImportar(true)}
                  className="shrink-0 py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-brand-50 border border-brand-200 text-brand-700 hover:bg-brand-100 hover:border-brand-300 shadow-sm transition-colors cursor-pointer"
                  title="Importar manual ou tutorial em HTML com imagens"
                >
                  <FileCode className="w-4 h-4 text-brand-600" /> <span className="hidden sm:inline">Importar HTML</span>
                </button>
                <button
                  onClick={() => setModalCategoria('novo')}
                  className="shrink-0 py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 shadow-sm transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" /> <span className="hidden sm:inline">Nova Seção</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {erro && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{erro}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5">
        {/* SIDEBAR */}
        <aside className={clsx(
          "bg-white border border-slate-200 rounded-2xl shadow-sm p-3 h-fit lg:sticky lg:top-4",
          procSelecionado && "hidden lg:block"
        )}>
          <div className="relative mb-3">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={busca}
              onChange={e => setBusca(e.target.value)}
              placeholder="Buscar procedimento…"
              className="w-full pl-9 pr-8 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded-md"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {loading ? (
            <div className="text-xs text-slate-400 py-6 text-center animate-pulse">Carregando…</div>
          ) : categoriasFiltradas.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">Nenhum procedimento encontrado.</div>
          ) : (
            <nav className="space-y-4 max-h-[70vh] overflow-y-auto pr-1 scrollbar-clean">
              {gruposPorModulo.map(([modulo, cats]) => (
                <div key={modulo || '__sem_modulo__'}>
                  {modulo && (
                    <div className="flex items-center gap-1.5 px-1 mb-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0" />
                      <span className="text-[11px] font-black text-slate-700">{modulo}</span>
                    </div>
                  )}
                  <div className={clsx('space-y-3', modulo && 'pl-2 border-l border-slate-200 ml-1')}>
                    {cats.map(cat => (
                      <div key={cat.id}>
                        <div className="flex items-center justify-between group px-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{cat.nome}</span>
                          {podeEditar && (
                            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button onClick={() => setModalProc({ novo: true, categoria_id: cat.id })} title="Novo procedimento nesta seção" className="p-1 text-slate-400 hover:text-brand-600"><Plus className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setModalCategoria(cat)} title="Editar seção" className="p-1 text-slate-400 hover:text-brand-600"><Pencil className="w-3 h-3" /></button>
                              <button onClick={() => handleExcluirCategoria(cat)} title="Excluir seção" className="p-1 text-slate-400 hover:text-red-500"><Trash2 className="w-3 h-3" /></button>
                            </div>
                          )}
                        </div>
                        <div className="mt-1 space-y-0.5">
                          {(cat.procedimentos || []).map(proc => (
                            <button
                              key={proc.id}
                              onClick={() => selecionarProcedimento(proc.id)}
                              className={clsx(
                                'w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] transition-colors border',
                                procSelecionadoId === proc.id
                                  ? 'bg-brand-50 text-brand-700 font-semibold border-brand-200'
                                  : 'text-slate-600 hover:bg-slate-50 border-transparent'
                              )}
                            >
                              {proc.titulo}
                            </button>
                          ))}
                          {(cat.procedimentos || []).length === 0 && (
                            <div className="text-[11px] text-slate-400 italic px-2.5 py-1">Sem procedimentos.</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </nav>
          )}
        </aside>

        {/* CONTEÚDO */}
        <main className={clsx(
          "bg-white border border-slate-200 rounded-2xl shadow-sm p-5 sm:p-7 min-h-[60vh] relative overflow-hidden flex flex-col justify-between",
          !procSelecionado && "hidden lg:flex"
        )}>
          {/* Marca d'água do Logo da Mantran */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none z-0 overflow-hidden">
            <img 
              src="/Logo_Mantran.png" 
              alt="" 
              aria-hidden="true"
              className={clsx(
                "w-[420px] max-w-[75%] object-contain select-none transition-all duration-300 pointer-events-none",
                !procSelecionado 
                  ? "opacity-[0.10] scale-100" 
                  : "opacity-[0.035] scale-95"
              )}
            />
          </div>

          {!procSelecionado ? (
            <div className="h-full flex-1 flex flex-col items-center justify-center text-center py-20 relative z-10 select-none">
              <div className="w-16 h-16 rounded-2xl bg-brand-50 border border-brand-100 flex items-center justify-center text-brand-600 mb-4 shadow-sm">
                <BookOpen className="w-8 h-8 opacity-80" />
              </div>
              <h3 className="text-base sm:text-lg font-bold text-slate-700">Selecione um procedimento ao lado</h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-1.5 max-w-sm">
                Escolha um item no menu à esquerda para visualizar o passo a passo com telas e instruções.
              </p>
              
              <div className="mt-8 flex items-center gap-2 text-[11px] text-slate-400 font-medium bg-slate-50/80 px-3.5 py-1.5 rounded-full border border-slate-200/60 shadow-2xs">
                <img src="/Logo_Mantran.png" alt="Mantran" className="h-3.5 w-auto object-contain opacity-60" />
                <span>Base de Conhecimento Mantran</span>
              </div>
            </div>
          ) : (
            <div className="relative z-10 flex flex-col justify-between flex-1">
              <div>
                <button onClick={() => selecionarProcedimento(null)} className="lg:hidden flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-700 mb-3">
                  <ArrowLeft className="w-3.5 h-3.5" /> Voltar
                </button>

                <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 mb-5">
                  <div className="min-w-0">
                    <h2 className="text-2xl font-black text-slate-900">{procSelecionado.titulo}</h2>
                    {procSelecionado.descricao && <p className="text-sm text-slate-500 mt-1">{procSelecionado.descricao}</p>}
                    {procSelecionado.caminho_menu && (
                      <div className="mt-3 flex items-center gap-1.5 flex-wrap text-[11px]">
                        {procSelecionado.caminho_menu.split(/›|>/).map((parte, i, arr) => (
                          <span key={i} className="flex items-center gap-1.5">
                            <span className={clsx(
                              'px-2 py-0.5 rounded-md border',
                              i === arr.length - 1
                                ? 'bg-brand-50 text-brand-700 border-brand-200 font-bold'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            )}>
                              {parte.trim()}
                            </span>
                            {i < arr.length - 1 && <ChevronRight className="w-3 h-3 text-slate-400" />}
                          </span>
                        ))}
                      </div>
                    )}
                    {ehFuncionario && procSelecionado.criado_por_nome && (
                      <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          Autor: <strong className="text-slate-600 font-semibold">{procSelecionado.criado_por_nome}</strong>
                        </span>
                        {procSelecionado.created_at && (
                          <span className="text-slate-400">
                            • {new Date(procSelecionado.created_at).toLocaleDateString('pt-BR')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {ehFuncionario && (
                      <button
                        type="button"
                        onClick={() => { setMdCopiado(false); setModalMdAberto(true) }}
                        className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-bold rounded-lg border bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100 hover:border-violet-300 transition-all cursor-pointer shadow-2xs"
                        title="Gerar texto estruturado em Markdown (.md) deste manual para Base de Conhecimento / IA (Claude)"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-violet-600" />
                        <span>Prompt .MD</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopiarLink}
                      className={clsx(
                        "py-1.5 px-3 flex items-center gap-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer shadow-2xs",
                        linkCopiado
                          ? "bg-emerald-50 border-emerald-300 text-emerald-700 shadow-sm"
                          : "bg-white border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 hover:bg-slate-50"
                      )}
                      title="Copiar link direto para este manual"
                    >
                      {linkCopiado ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Link copiado!</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-3.5 h-3.5 text-slate-500" />
                          <span>Copiar link</span>
                        </>
                      )}
                    </button>
                    {podeEditar && (
                      <>
                        <button onClick={() => setModalProc(procSelecionado)} className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 shadow-sm transition-colors cursor-pointer">
                          <Pencil className="w-3.5 h-3.5" /> Editar
                        </button>
                        <button onClick={() => handleExcluirProc(procSelecionado)} className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 cursor-pointer" title="Excluir procedimento">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {botoesDoProc.length > 0 && (
                  <div className="mb-6 p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-teal-500/10 border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-600 flex items-center justify-center shrink-0">
                        <Download className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Arquivos para download</h4>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Baixe os arquivos disponibilizados para este procedimento.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {botoesDoProc.map((b, i) => (
                        <a
                          key={i}
                          href={b.href}
                          {...(b.download ? { download: b.filename || true } : { target: '_blank', rel: 'noopener noreferrer' })}
                          className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-xs flex items-center gap-2 transition-all shadow-sm cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>{b.label}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {(procSelecionado.passos || []).length === 0 ? (
                  <div className="text-sm text-slate-400 italic py-8 text-center">Este procedimento ainda não tem passos cadastrados.</div>
                ) : (
                  <ol className="space-y-6">
                    {(procSelecionado.passos || []).map((passo, idx) => (
                      <li key={passo.id || idx} className="flex gap-4">
                        <span className="shrink-0 w-7 h-7 rounded-full border-2 border-brand-500 text-brand-600 font-black text-xs flex items-center justify-center mt-0.5">{idx + 1}</span>
                        <div className="min-w-0 flex-1">
                          {passo.texto && (
                            <div className="text-sm text-slate-700 leading-relaxed [&_b]:text-slate-900 [&_b]:font-bold [&_a]:text-brand-600 [&_a]:font-semibold [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-brand-700" dangerouslySetInnerHTML={renderTextoPasso(passo.texto)} />
                          )}
                          {passo.imagem_url && (
                            <img src={passo.imagem_url} alt={`Passo ${idx + 1}`} onClick={() => setImgZoom(passo.imagem_url!)} className="mt-3 block w-auto h-auto max-w-full sm:max-w-xl max-h-80 object-contain object-left rounded-lg border border-slate-200 cursor-zoom-in hover:border-brand-400 transition-colors shadow-sm" />
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* Rodapé institucional com marca d'água sutil */}
              <div className="mt-12 pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400 select-none">
                <div className="flex items-center gap-2">
                  <img src="/Logo_Mantran.png" alt="Mantran" className="h-3.5 w-auto object-contain opacity-50 grayscale" />
                  <span>Documentação e Procedimentos Mantran</span>
                </div>
                <span>Dúvidas ou suporte? Entre em contato com a equipe Mantran</span>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* LIGHTBOX */}
      {imgZoom && (
        <div className="fixed inset-0 z-[10000] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setImgZoom(null)}>
          <button className="absolute top-4 right-4 text-white bg-slate-800/80 hover:bg-slate-700 rounded-lg p-2" onClick={() => setImgZoom(null)}><X className="w-5 h-5" /></button>
          <img src={imgZoom} alt="" className="max-w-full max-h-[90vh] rounded-lg" onClick={e => e.stopPropagation()} />
        </div>
      )}

      {modalCategoria && (
        <CategoriaModal
          categoria={modalCategoria === 'novo' ? null : modalCategoria}
          proximaOrdem={categorias.length + 1}
          modulosExistentes={modulosExistentes}
          onClose={() => setModalCategoria(null)}
          onSaved={async () => { setModalCategoria(null); await carregar() }}
        />
      )}

      {modalProc && (
        <ProcedimentoModal
          proc={'novo' in modalProc ? null : modalProc}
          categoriaIdInicial={'novo' in modalProc ? modalProc.categoria_id : (modalProc as FaqProcedimento).categoria_id}
          categorias={categorias}
          usuario={user}
          dadosImportados={'dadosImportados' in modalProc ? (modalProc as any).dadosImportados : undefined}
          onClose={() => setModalProc(null)}
          onSaved={async (procId) => { setModalProc(null); await carregar(); if (procId) selecionarProcedimento(procId) }}
        />
      )}

      {modalMdAberto && procSelecionado && (
        <div
          className="fixed inset-0 z-[10000] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalMdAberto(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-violet-100 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-black text-slate-900 truncate">
                      Prompt .MD — Base de Conhecimento IA
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-violet-700 font-mono text-[11px] font-bold">
                      {slugifyFaqMd(procSelecionado.titulo) || 'manual'}.md
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Estruturado com metadados YAML e passos limpos para ingestão no Claude / MantranWeb ({markdownDoProc.length.toLocaleString('pt-BR')} caracteres • ~{Math.max(1, Math.round(markdownDoProc.length / 4)).toLocaleString('pt-BR')} tokens).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalMdAberto(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 p-4 bg-slate-50/40 overflow-hidden flex flex-col">
              <textarea
                readOnly
                value={markdownDoProc}
                onFocus={e => e.target.select()}
                className="flex-1 w-full min-h-[340px] p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed border border-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-500/40 resize-none custom-scrollbar"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-2 flex-wrap shrink-0">
              <span className="text-[11px] text-slate-500">
                Imagens em Base64 são omitidas automaticamente para economizar tokens da IA.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopiarMarkdown}
                  className={clsx(
                    'py-2 px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer',
                    mdCopiado
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-white border-slate-300 text-slate-700 hover:border-violet-400 hover:text-violet-700'
                  )}
                >
                  {mdCopiado ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <FileText className="w-3.5 h-3.5" />}
                  <span>{mdCopiado ? 'Markdown copiado!' : 'Copiar .MD'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleBaixarMarkdownProc}
                  className="py-2 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-violet-600 hover:bg-violet-700 text-white shadow-sm transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar .md</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalImportar && (
        <ImportarHtmlModal
          categorias={categorias}
          modulosExistentes={modulosExistentes}
          caminhosExistentes={caminhosExistentes}
          usuario={user}
          onClose={() => setModalImportar(false)}
          onCarregarNoEditor={(dados) => {
            setModalImportar(false)
            const catExiste = categorias.find(c =>
              normalizarChaveFaq(c.nome) === normalizarChaveFaq(dados.categoria || '') &&
              (!dados.modulo || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(dados.modulo))
            )
            setModalProc({
              novo: true,
              categoria_id: catExiste ? catExiste.id : '',
              dadosImportados: dados
            })
          }}
          onSalvoDireto={async (novoProcId) => {
            setModalImportar(false)
            await carregar()
            if (novoProcId) selecionarProcedimento(novoProcId)
          }}
        />
      )}
    </div>
  )
}

// ============================================================
// HELPERS E COMPONENTES REUTILIZÁVEIS (COMBO EXISTENTES + CONFIRMAÇÃO DE NOVOS)
// ============================================================
function normalizarChaveFaq(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function distanciaLevenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i)
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
      prev = tmp
    }
  }
  return dp[n]
}

interface OpcaoComboFaq {
  valor: string
  detalhe?: string
}

function encontrarMatchExatoFaq(valor: string, opcoes: OpcaoComboFaq[]): OpcaoComboFaq | null {
  const chave = normalizarChaveFaq(valor)
  if (!chave) return null
  return opcoes.find(o => normalizarChaveFaq(o.valor) === chave) || null
}

function encontrarSemelhanteFaq(valor: string, opcoes: OpcaoComboFaq[]): string | null {
  const chave = normalizarChaveFaq(valor)
  if (!chave || chave.length < 3) return null
  let melhor: { valor: string; score: number } | null = null
  for (const op of opcoes) {
    const oc = normalizarChaveFaq(op.valor)
    if (!oc || oc === chave) continue
    // Contém / prefixo
    if (oc.includes(chave) || chave.includes(oc)) {
      const diff = Math.abs(oc.length - chave.length)
      if (!melhor || diff < melhor.score) melhor = { valor: op.valor, score: diff }
      continue
    }
    const dist = distanciaLevenshtein(chave, oc)
    const limite = Math.max(2, Math.floor(Math.max(chave.length, oc.length) * 0.3))
    if (dist <= limite && (!melhor || dist < melhor.score)) {
      melhor = { valor: op.valor, score: dist }
    }
  }
  return melhor ? melhor.valor : null
}

function ComboCampoExistente({
  label,
  value,
  onChange,
  opcoes,
  placeholder,
  labelClassName,
  inputClassName,
  hint,
  onSelectOpcao
}: {
  label: string
  value: string
  onChange: (v: string) => void
  opcoes: OpcaoComboFaq[]
  placeholder?: string
  labelClassName?: string
  inputClassName?: string
  hint?: string
  onSelectOpcao?: (op: OpcaoComboFaq) => void
}) {
  const [aberto, setAberto] = useState(false)
  const [mostrarTodas, setMostrarTodas] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickFora = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setAberto(false)
        setMostrarTodas(false)
      }
    }
    document.addEventListener('mousedown', handleClickFora)
    return () => document.removeEventListener('mousedown', handleClickFora)
  }, [])

  const matchExato = useMemo(() => encontrarMatchExatoFaq(value, opcoes), [value, opcoes])
  const semelhante = useMemo(
    () => (value.trim() && !matchExato ? encontrarSemelhanteFaq(value, opcoes) : null),
    [value, matchExato, opcoes]
  )
  const ehNovo = value.trim().length > 0 && !matchExato

  const opcoesFiltradas = useMemo(() => {
    const q = normalizarChaveFaq(value)
    if (!q || mostrarTodas) return opcoes
    return opcoes.filter(
      o => normalizarChaveFaq(o.valor).includes(q) || (o.detalhe && normalizarChaveFaq(o.detalhe).includes(q))
    )
  }, [opcoes, value, mostrarTodas])

  const selecionar = (op: OpcaoComboFaq) => {
    onChange(op.valor)
    if (onSelectOpcao) onSelectOpcao(op)
    setAberto(false)
    setMostrarTodas(false)
  }

  return (
    <div ref={wrapperRef} className="relative">
      <div className="flex items-center justify-between gap-1 mb-1">
        <label className={labelClassName || 'block text-[11px] font-bold text-slate-500'}>
          {label}
        </label>
        {value.trim() && (
          matchExato ? (
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded-full inline-flex items-center gap-0.5">
              <Check className="w-2.5 h-2.5" /> Existente
            </span>
          ) : (
            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-300 px-1.5 py-0.2 rounded-full inline-flex items-center gap-0.5">
              <AlertTriangle className="w-2.5 h-2.5" /> Novo
            </span>
          )
        )}
      </div>

      <div className="relative flex items-center">
        <input
          value={value}
          onFocus={() => {
            setAberto(true)
            if (matchExato) setMostrarTodas(true)
          }}
          onChange={e => {
            onChange(e.target.value)
            setMostrarTodas(false)
            setAberto(true)
          }}
          onBlur={() => {
            // Se bateu exatamente ignorando maiúsculas/acentos, padroniza para a grafia já cadastrada
            if (matchExato && matchExato.valor !== value) {
              onChange(matchExato.valor)
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={clsx(
            inputClassName || 'w-full pl-3 pr-8 py-1.5 rounded-lg bg-slate-50 border text-sm text-slate-800 focus:outline-none transition-colors',
            ehNovo
              ? 'border-amber-400 bg-amber-50/30 focus:border-amber-500'
              : matchExato
                ? 'border-emerald-300 bg-emerald-50/20 focus:border-emerald-500'
                : 'border-slate-300 focus:border-brand-500'
          )}
        />
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={e => {
            e.preventDefault()
            if (aberto) {
              setAberto(false)
              setMostrarTodas(false)
            } else {
              setAberto(true)
              setMostrarTodas(true)
            }
          }}
          className="absolute right-1.5 p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          title={opcoes.length > 0 ? `Ver ${opcoes.length} opção(ões) já cadastrada(s)` : 'Sem opções anteriores'}
        >
          <ChevronDown className={clsx('w-4 h-4 transition-transform', aberto && 'rotate-180')} />
        </button>
      </div>

      {/* Sugestão imediata de correção quando digitou novo parecido com existente */}
      {ehNovo && (
        <div className="mt-1 flex items-center flex-wrap gap-1.5 text-[10px] text-amber-700">
          <span>Ainda não cadastrado.</span>
          {semelhante && (
            <button
              type="button"
              onMouseDown={e => {
                e.preventDefault()
                const op = opcoes.find(o => o.valor === semelhante)
                if (op) selecionar(op)
                else onChange(semelhante)
              }}
              className="font-bold underline text-brand-700 hover:text-brand-800 cursor-pointer"
            >
              Usar &ldquo;{semelhante}&rdquo;?
            </button>
          )}
        </div>
      )}

      {!ehNovo && hint && (
        <p className="text-[11px] text-slate-400 mt-1">{hint}</p>
      )}

      {/* Dropdown sempre acessível com todos os valores já utilizados */}
      {aberto && (
        <div className="absolute left-0 right-0 mt-1 z-[10050] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden animate-in fade-in duration-100">
          <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <span>Já cadastrados ({opcoesFiltradas.length})</span>
            {!mostrarTodas && value.trim() && opcoesFiltradas.length < opcoes.length && (
              <button
                type="button"
                onMouseDown={e => { e.preventDefault(); setMostrarTodas(true) }}
                className="text-brand-600 hover:underline normal-case font-semibold cursor-pointer"
              >
                Ver todos ({opcoes.length})
              </button>
            )}
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 scrollbar-clean">
            {opcoesFiltradas.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-slate-400">
                Nenhuma opção existente encontrada para &ldquo;{value.trim()}&rdquo;.
              </div>
            ) : (
              opcoesFiltradas.map((op, i) => {
                const selecionado = normalizarChaveFaq(op.valor) === normalizarChaveFaq(value)
                return (
                  <button
                    key={`${op.valor}-${op.detalhe || i}`}
                    type="button"
                    onMouseDown={e => {
                      e.preventDefault()
                      selecionar(op)
                    }}
                    className={clsx(
                      'w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer',
                      selecionado
                        ? 'bg-emerald-50 text-emerald-800 font-bold'
                        : 'text-slate-700 hover:bg-brand-50 hover:text-brand-800'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{op.valor}</div>
                      {op.detalhe && (
                        <div className="text-[10px] text-slate-400 truncate">{op.detalhe}</div>
                      )}
                    </div>
                    {selecionado && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  </button>
                )
              })
            )}
          </div>
          {ehNovo && (
            <button
              type="button"
              onMouseDown={e => {
                e.preventDefault()
                setAberto(false)
                setMostrarTodas(false)
              }}
              className="w-full text-left px-3 py-2 bg-amber-50/80 hover:bg-amber-100/80 border-t border-amber-200 text-xs text-amber-800 font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Manter como novo: &ldquo;{value.trim()}&rdquo;</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

interface ItemNovoConfirmacao {
  campoKey: 'modulo' | 'categoria' | 'caminhoMenu'
  campoLabel: string
  valor: string
  sugestao?: string | null
}

function ConfirmarNovosValoresModal({
  novos,
  onCancelar,
  onConfirmar,
  onAplicarSugestao
}: {
  novos: ItemNovoConfirmacao[]
  onCancelar: () => void
  onConfirmar: () => void
  onAplicarSugestao?: (campoKey: 'modulo' | 'categoria' | 'caminhoMenu', valorSugerido: string) => void
}) {
  return (
    <div
      className="fixed inset-0 z-[10060] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={onCancelar}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-amber-200 w-full max-w-md overflow-hidden animate-in fade-in duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-4 bg-amber-50 border-b border-amber-200 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-black text-slate-900">
              {novos.length === 1 ? 'Novo valor detectado' : `${novos.length} valores novos detectados`}
            </h4>
            <p className="text-xs text-slate-600 mt-0.5">
              Os campos abaixo ainda não existem cadastrados no FAQ. Confira se não houve erro de digitação antes de incluir:
            </p>
          </div>
        </div>

        <div className="p-4 space-y-2.5">
          {novos.map(item => (
            <div key={item.campoKey} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{item.campoLabel}</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                  Será criado novo
                </span>
              </div>
              <p className="text-sm font-black text-slate-900 break-words">&ldquo;{item.valor}&rdquo;</p>
              {item.sugestao && onAplicarSugestao && (
                <div className="pt-1 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">Já existe parecido:</span>
                  <button
                    type="button"
                    onClick={() => onAplicarSugestao(item.campoKey, item.sugestao!)}
                    className="px-2 py-1 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 font-bold text-[11px] transition-colors cursor-pointer"
                  >
                    Usar &ldquo;{item.sugestao}&rdquo;
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancelar}
            className="py-2 px-3.5 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Voltar e revisar
          </button>
          <button
            type="button"
            onClick={onConfirmar}
            className="py-2 px-4 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Sim, incluir mesmo assim
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// MODAL: Criar/Editar Seção
// ============================================================
function CategoriaModal({ categoria, proximaOrdem, modulosExistentes, onClose, onSaved }: {
  categoria: FaqCategoria | null
  proximaOrdem: number
  modulosExistentes: string[]
  onClose: () => void
  onSaved: () => void
}) {
  const [nome, setNome] = useState(categoria?.nome || '')
  const [modulo, setModulo] = useState(categoria?.modulo || '')
  const [salvando, setSalvando] = useState(false)
  const [confirmacaoNovos, setConfirmacaoNovos] = useState<ItemNovoConfirmacao[] | null>(null)

  const opcoesModulo = useMemo<OpcaoComboFaq[]>(
    () => modulosExistentes.map(m => ({ valor: m })),
    [modulosExistentes]
  )

  const executarSalvar = async (moduloFinal: string) => {
    setSalvando(true)
    try {
      const modLimpo = moduloFinal.trim()
      const modCanonico = encontrarMatchExatoFaq(modLimpo, opcoesModulo)?.valor || modLimpo
      if (categoria) await api.updateFaqCategoria(categoria.id, { nome: nome.trim(), modulo: modCanonico || null })
      else await api.createFaqCategoria({ nome: nome.trim(), modulo: modCanonico || null, ordem: proximaOrdem })
      onSaved()
    } catch (e: any) { alert('Erro ao salvar: ' + (e?.message || e)) }
    finally { setSalvando(false) }
  }

  const salvar = async () => {
    if (!nome.trim()) { alert('Informe o nome da seção.'); return }
    const modTrim = modulo.trim()
    if (modTrim && !encontrarMatchExatoFaq(modTrim, opcoesModulo)) {
      setConfirmacaoNovos([{
        campoKey: 'modulo',
        campoLabel: 'Módulo',
        valor: modTrim,
        sugestao: encontrarSemelhanteFaq(modTrim, opcoesModulo)
      }])
      return
    }
    await executarSalvar(modulo)
  }

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <h3 className="text-base font-black text-slate-800">{categoria ? 'Editar Seção' : 'Nova Seção'}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-4">
          <ComboCampoExistente
            label="Módulo"
            labelClassName="block text-xs font-bold text-slate-600"
            inputClassName="w-full pl-3 pr-8 py-2 rounded-lg bg-slate-50 border text-slate-800 text-sm focus:outline-none transition-colors"
            value={modulo}
            onChange={setModulo}
            opcoes={opcoesModulo}
            placeholder="Selecione um existente ou digite um novo…"
            hint="Agrupa esta seção na barra lateral. Clique para ver todos os módulos já cadastrados."
          />
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1.5">Nome da seção</label>
            <input value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex: Cadastros, Importação de planilhas…" autoFocus className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 text-sm focus:border-brand-500 focus:outline-none" />
          </div>
        </div>
        <div className="p-5 border-t border-slate-200 flex justify-end gap-2">
          <button onClick={onClose} className="py-2 px-4 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-600 hover:border-slate-400">Cancelar</button>
          <button onClick={salvar} disabled={salvando} className="py-2 px-4 text-xs font-bold rounded-lg bg-brand-600 text-white hover:bg-brand-700 flex items-center gap-1.5 disabled:opacity-50"><Save className="w-3.5 h-3.5" /> {salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>

      {confirmacaoNovos && (
        <ConfirmarNovosValoresModal
          novos={confirmacaoNovos}
          onCancelar={() => setConfirmacaoNovos(null)}
          onAplicarSugestao={(_campo, sugerido) => {
            setModulo(sugerido)
            setConfirmacaoNovos(null)
          }}
          onConfirmar={() => {
            setConfirmacaoNovos(null)
            executarSalvar(modulo)
          }}
        />
      )}
    </div>
  )
}

// ============================================================
// MODAL: Criar/Editar Procedimento + Editor de Passos
// ============================================================
interface PassoEdit { texto: string; imagem_url: string | null; _localId: string }

function ModalEditorTextoLongo({
  titulo,
  valorInicial,
  onClose,
  onSalvar
}: {
  titulo: string
  valorInicial: string
  onClose: () => void
  onSalvar: (novoTexto: string) => void
}) {
  const [texto, setTexto] = useState(valorInicial)
  const [termoBusca, setTermoBusca] = useState('')
  const taRef = useRef<HTMLTextAreaElement>(null)

  const ocorrencias = useMemo(() => {
    if (!termoBusca.trim() || !texto) return 0
    const regex = new RegExp(termoBusca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    return (texto.match(regex) || []).length
  }, [texto, termoBusca])

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-slate-200 animate-in fade-in zoom-in-95">
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-brand-50 border border-brand-200 flex items-center justify-center text-brand-600">
              <Maximize2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-800">Editor Expandido: {titulo}</h3>
              <p className="text-[11px] text-slate-400">Edite com facilidade textos longos, parágrafos ou instruções detalhadas</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de pesquisa rápida no texto */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 flex-wrap">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={termoBusca}
              onChange={e => setTermoBusca(e.target.value)}
              placeholder="Localizar palavra ou trecho no texto..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 font-semibold shrink-0">
            {termoBusca.trim() && (
              <span className={clsx("px-2 py-0.5 rounded-full text-[11px] font-bold", ocorrencias > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-600")}>
                {ocorrencias} {ocorrencias === 1 ? 'ocorrência' : 'ocorrências'}
              </span>
            )}
            <span>{texto.length} caracteres</span>
            <span>{texto.trim() ? texto.trim().split(/\s+/).length : 0} palavras</span>
          </div>
        </div>

        <div className="p-5 flex-1 min-h-0 flex flex-col">
          <textarea
            ref={taRef}
            value={texto}
            onChange={e => setTexto(e.target.value)}
            placeholder="Digite ou cole o texto aqui..."
            className="w-full flex-1 min-h-[280px] p-4 rounded-xl bg-slate-50 border border-slate-300 text-slate-800 text-sm focus:border-brand-500 focus:bg-white focus:outline-none leading-relaxed resize-none scrollbar-clean font-normal"
            autoFocus
          />
        </div>

        <div className="flex items-center justify-between p-4 sm:p-5 border-t border-slate-200 bg-slate-50/50 rounded-b-2xl shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-4 text-xs font-bold rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSalvar(texto)}
            className="py-2 px-5 text-xs font-bold rounded-xl bg-brand-600 text-white hover:bg-brand-700 shadow-md shadow-brand-500/20 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Aplicar ao Campo</span>
          </button>
        </div>
      </div>
    </div>
  )
}

function ProcedimentoModal({ proc, categoriaIdInicial, categorias, usuario, dadosImportados, onClose, onSaved }: {
  proc: FaqProcedimento | null
  categoriaIdInicial: string
  categorias: FaqCategoria[]
  usuario: any
  dadosImportados?: any
  onClose: () => void
  onSaved: (procId?: string) => void
}) {
  const [categoriaId, setCategoriaId] = useState(() => {
    if (proc) return proc.categoria_id
    if (dadosImportados?.categoria) {
      const encontrada = categorias.find(c =>
        c.nome.toLowerCase() === dadosImportados.categoria.toLowerCase() &&
        (!dadosImportados.modulo || (c.modulo || '').toLowerCase() === dadosImportados.modulo.toLowerCase())
      )
      if (encontrada) return encontrada.id
    }
    return categoriaIdInicial
  })
  // Criação de seção inline (quando escolhe "+ Nova seção" no dropdown)
  const [criandoSecao, setCriandoSecao] = useState(() => {
    if (proc) return false
    if (dadosImportados?.categoria) {
      const encontrada = categorias.find(c =>
        c.nome.toLowerCase() === dadosImportados.categoria.toLowerCase() &&
        (!dadosImportados.modulo || (c.modulo || '').toLowerCase() === dadosImportados.modulo.toLowerCase())
      )
      return !encontrada
    }
    return false
  })
  const [novaSecaoNome, setNovaSecaoNome] = useState(dadosImportados?.categoria || '')
  const [novaSecaoModulo, setNovaSecaoModulo] = useState(dadosImportados?.modulo || '')
  const [titulo, setTitulo] = useState(dadosImportados?.titulo || proc?.titulo || '')
  const [descricao, setDescricao] = useState(dadosImportados?.descricao || proc?.descricao || '')
  const [descricaoExpandida, setDescricaoExpandida] = useState(() => (dadosImportados?.descricao || proc?.descricao || '').length > 60)
  const [modalTextoAberto, setModalTextoAberto] = useState<{
    titulo: string
    valor: string
    onSalvar: (v: string) => void
  } | null>(null)
  const [caminhoMenu, setCaminhoMenu] = useState(dadosImportados?.caminhoMenu || proc?.caminho_menu || '')
  const [passos, setPassos] = useState<PassoEdit[]>(() => {
    if (dadosImportados?.passos?.length) {
      return dadosImportados.passos.map((p: any) => ({
        texto: p.texto || '',
        imagem_url: p.imagem_url || null,
        _localId: Math.random().toString(36).slice(2)
      }))
    }
    return (proc?.passos || []).map((p: FaqPasso) => ({
      texto: p.texto || '',
      imagem_url: p.imagem_url || null,
      _localId: Math.random().toString(36).slice(2)
    }))
  })
  const [botoes, setBotoes] = useState<FaqBotao[]>(() => (proc?.botoes || []).map(b => ({ ...b })))
  const [uploadingBotaoIdx, setUploadingBotaoIdx] = useState<number | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null)
  const [modalImportarInterno, setModalImportarInterno] = useState(false)
  const [confirmacaoNovos, setConfirmacaoNovos] = useState<ItemNovoConfirmacao[] | null>(null)

  const addBotao = () => setBotoes(prev => [...prev, { label: '', url: '', filename: null }])
  const removeBotao = (i: number) => setBotoes(prev => prev.filter((_, idx) => idx !== i))
  const setBotaoCampo = (i: number, campo: 'label' | 'url', v: string) =>
    setBotoes(prev => prev.map((b, idx) => idx === i ? { ...b, ...(campo === 'url' ? { url: v, filename: null } : { label: v }) } : b))

  const uploadBotaoArquivo = async (i: number, file: File) => {
    setUploadingBotaoIdx(i)
    try {
      const url = await api.uploadFaqArquivo(file, file.name)
      setBotoes(prev => prev.map((b, idx) =>
        idx === i ? { ...b, url, filename: file.name, label: b.label.trim() || `Baixar ${file.name}` } : b
      ))
    } catch (e: any) { alert('Erro ao enviar arquivo: ' + (e?.message || e)) }
    finally { setUploadingBotaoIdx(null) }
  }

  const modulosExistentes = useMemo(() => {
    const set = new Set<string>()
    categorias.forEach(c => { if (c.modulo && c.modulo.trim()) set.add(c.modulo.trim()) })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [categorias])

  const caminhosExistentes = useMemo(() => {
    const map = new Map<string, { valor: string; detalhe?: string }>()
    categorias.forEach(c => {
      ;(c.procedimentos || []).forEach(p => {
        const cm = (p.caminho_menu || '').trim()
        if (!cm) return
        const chave = normalizarChaveFaq(cm)
        if (!map.has(chave)) {
          const detalhe = [c.modulo, c.nome].filter(Boolean).join(' › ')
          map.set(chave, { valor: cm, detalhe: detalhe || undefined })
        }
      })
    })
    return Array.from(map.values()).sort((a, b) => a.valor.localeCompare(b.valor))
  }, [categorias])

  // Seções agrupadas por módulo (para os optgroups do select).
  const categoriasAgrupadas = useMemo(() => {
    const map = new Map<string, FaqCategoria[]>()
    categorias.forEach(c => {
      const chave = (c.modulo && c.modulo.trim()) ? c.modulo.trim() : ''
      const arr = map.get(chave) || []
      arr.push(c)
      map.set(chave, arr)
    })
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === '') return 1
      if (b === '') return -1
      return a.localeCompare(b)
    })
  }, [categorias])

  const onChangeSecao = (v: string) => {
    if (v === '__nova__') {
      setCriandoSecao(true)
      setCategoriaId('')
    } else {
      setCriandoSecao(false)
      setCategoriaId(v)
    }
  }

  const addPasso = () => setPassos(prev => [...prev, { texto: '', imagem_url: null, _localId: Math.random().toString(36).slice(2) }])
  const removePasso = (i: number) => setPassos(prev => prev.filter((_, idx) => idx !== i))
  const moverPasso = (i: number, dir: -1 | 1) => setPassos(prev => {
    const j = i + dir
    if (j < 0 || j >= prev.length) return prev
    const copia = [...prev]
    ;[copia[i], copia[j]] = [copia[j], copia[i]]
    return copia
  })
  const setTextoPasso = (i: number, v: string) => setPassos(prev => prev.map((p, idx) => idx === i ? { ...p, texto: v } : p))

  const uploadImagem = async (i: number, file: File) => {
    setUploadingIdx(i)
    try {
      const url = await api.uploadFaqImagem(file, file.name)
      setPassos(prev => prev.map((p, idx) => idx === i ? { ...p, imagem_url: url } : p))
    } catch (e: any) { alert('Erro ao enviar imagem: ' + (e?.message || e)) }
    finally { setUploadingIdx(null) }
  }

  const opcoesModuloProc = useMemo<OpcaoComboFaq[]>(
    () => modulosExistentes.map(m => ({ valor: m })),
    [modulosExistentes]
  )

  const opcoesSecaoProc = useMemo<OpcaoComboFaq[]>(() => {
    const modChave = normalizarChaveFaq(novaSecaoModulo)
    const lista = categorias.map(c => ({
      valor: c.nome,
      detalhe: c.modulo ? `Módulo: ${c.modulo}` : 'Sem módulo'
    }))
    if (!modChave) return lista
    return [...lista].sort((a, b) => {
      const aMatch = normalizarChaveFaq(a.detalhe || '').includes(modChave) ? 0 : 1
      const bMatch = normalizarChaveFaq(b.detalhe || '').includes(modChave) ? 0 : 1
      if (aMatch !== bMatch) return aMatch - bMatch
      return a.valor.localeCompare(b.valor)
    })
  }, [categorias, novaSecaoModulo])

  const executarSalvar = async () => {
    setSalvando(true)
    try {
      // Cria a seção nova (com módulo), se o usuário escolheu "+ Nova seção".
      let catId = categoriaId
      if (criandoSecao) {
        const modLimpo = novaSecaoModulo.trim()
        const modCanonico = encontrarMatchExatoFaq(modLimpo, opcoesModuloProc)?.valor || modLimpo
        const secaoTrim = novaSecaoNome.trim()
        const existente = categorias.find(c =>
          normalizarChaveFaq(c.nome) === normalizarChaveFaq(secaoTrim) &&
          (!modCanonico || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(modCanonico))
        )
        if (existente) {
          catId = existente.id
        } else {
          const novaCat = await api.createFaqCategoria({
            nome: secaoTrim,
            modulo: modCanonico || null,
            ordem: categorias.length + 1
          })
          catId = novaCat.id
        }
      }
      const caminhoTrim = caminhoMenu.trim()
      const caminhoCanonico = encontrarMatchExatoFaq(caminhoTrim, caminhosExistentes)?.valor || caminhoTrim
      const botoesLimpos = botoes
        .map(b => ({ label: (b.label || '').trim(), url: (b.url || '').trim(), filename: b.filename || null }))
        .filter(b => b.label && b.url)
      let procId = proc?.id
      if (proc) {
        await api.updateFaqProcedimento(proc.id, { categoria_id: catId, titulo, descricao: descricao || null, caminho_menu: caminhoCanonico || null, botoes: botoesLimpos })
      } else {
        const novo = await api.createFaqProcedimento({
          categoria_id: catId, titulo, descricao: descricao || null, caminho_menu: caminhoCanonico || null, botoes: botoesLimpos,
          criado_por_id: usuario?.id || null, criado_por_nome: usuario?.nome || usuario?.login || null
        })
        procId = novo.id
      }
      await api.salvarFaqPassos(procId!, passos.map(p => ({ texto: p.texto, imagem_url: p.imagem_url })))
      onSaved(procId)
    } catch (e: any) { alert('Erro ao salvar: ' + (e?.message || e)) }
    finally { setSalvando(false) }
  }

  const salvar = async () => {
    if (!titulo.trim()) { alert('Informe o título do procedimento.'); return }
    if (criandoSecao && !novaSecaoNome.trim()) { alert('Informe o nome da nova seção.'); return }
    if (!criandoSecao && !categoriaId) { alert('Selecione a seção.'); return }

    const novos: ItemNovoConfirmacao[] = []
    if (criandoSecao) {
      const modTrim = novaSecaoModulo.trim()
      if (modTrim && !encontrarMatchExatoFaq(modTrim, opcoesModuloProc)) {
        novos.push({
          campoKey: 'modulo',
          campoLabel: 'Módulo',
          valor: modTrim,
          sugestao: encontrarSemelhanteFaq(modTrim, opcoesModuloProc)
        })
      }
      const secTrim = novaSecaoNome.trim()
      const jaExisteSecao = categorias.some(c =>
        normalizarChaveFaq(c.nome) === normalizarChaveFaq(secTrim) &&
        (!modTrim || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(modTrim))
      )
      if (secTrim && !jaExisteSecao) {
        novos.push({
          campoKey: 'categoria',
          campoLabel: 'Seção (Categoria)',
          valor: secTrim,
          sugestao: encontrarSemelhanteFaq(secTrim, opcoesSecaoProc)
        })
      }
    }
    const cmTrim = caminhoMenu.trim()
    if (cmTrim && !encontrarMatchExatoFaq(cmTrim, caminhosExistentes)) {
      novos.push({
        campoKey: 'caminhoMenu',
        campoLabel: 'Caminho (Menu Breadcrumb)',
        valor: cmTrim,
        sugestao: encontrarSemelhanteFaq(cmTrim, caminhosExistentes)
      })
    }

    if (novos.length > 0) {
      setConfirmacaoNovos(novos)
      return
    }
    await executarSalvar()
  }

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3">
            <h3 className="text-base font-black text-slate-800">{proc ? 'Editar Procedimento' : 'Novo Procedimento'}</h3>
            <button
              type="button"
              onClick={() => setModalImportarInterno(true)}
              className="py-1 px-2.5 flex items-center gap-1.5 text-xs font-bold rounded-lg bg-brand-50 border border-brand-200 text-brand-700 hover:bg-brand-100 transition-colors"
              title="Preencher campos a partir de um arquivo HTML"
            >
              <FileCode className="w-3.5 h-3.5 text-brand-600" /> Importar HTML
            </button>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 scrollbar-clean">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">Seção</label>
              <select value={criandoSecao ? '__nova__' : categoriaId} onChange={e => onChangeSecao(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 text-sm focus:border-brand-500 focus:outline-none">
                {!criandoSecao && !categoriaId && <option value="" disabled>Selecione…</option>}
                {categoriasAgrupadas.map(([modulo, cats]) =>
                  modulo ? (
                    <optgroup key={modulo} label={modulo}>
                      {cats.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                    </optgroup>
                  ) : (
                    cats.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)
                  )
                )}
                <option value="__nova__">➕ Nova seção…</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">Título</label>
              <input value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ex: Cadastro de veículo" className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 text-sm focus:border-brand-500 focus:outline-none" />
            </div>
          </div>

          {criandoSecao && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-brand-50/60 border border-brand-200">
              <ComboCampoExistente
                label="Módulo da nova seção"
                labelClassName="block text-xs font-bold text-brand-700"
                inputClassName="w-full pl-3 pr-8 py-2 rounded-lg bg-white border text-slate-800 text-sm focus:outline-none transition-colors"
                value={novaSecaoModulo}
                onChange={setNovaSecaoModulo}
                opcoes={opcoesModuloProc}
                placeholder="Selecione existente ou digite novo…"
              />
              <ComboCampoExistente
                label="Nome da nova seção"
                labelClassName="block text-xs font-bold text-brand-700"
                inputClassName="w-full pl-3 pr-8 py-2 rounded-lg bg-white border text-slate-800 text-sm focus:outline-none transition-colors"
                value={novaSecaoNome}
                onChange={setNovaSecaoNome}
                opcoes={opcoesSecaoProc}
                placeholder="Ex: Cadastros"
                onSelectOpcao={(op) => {
                  const cat = categorias.find(c =>
                    normalizarChaveFaq(c.nome) === normalizarChaveFaq(op.valor) &&
                    (!novaSecaoModulo.trim() || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(novaSecaoModulo))
                  )
                  if (cat) {
                    setCategoriaId(cat.id)
                    setCriandoSecao(false)
                  }
                }}
              />
            </div>
          )}
          <div>
            <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1">
              <div className="flex items-center gap-2">
                <label className="block text-xs font-bold text-slate-600">Descrição (subtítulo)</label>
                {descricao.length > 50 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    {descricao.length} caracteres
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDescricaoExpandida(prev => !prev)}
                  className="py-0.5 px-2 flex items-center gap-1 text-[11px] font-bold rounded-md bg-slate-100 hover:bg-brand-50 text-slate-600 hover:text-brand-600 border border-slate-200 hover:border-brand-300 transition-colors cursor-pointer"
                  title={descricaoExpandida ? "Recolher campo" : "Expandir campo para facilitar leitura"}
                >
                  {descricaoExpandida ? (
                    <>
                      <Minimize2 className="w-3 h-3 text-brand-600" />
                      <span>Recolher</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3 h-3 text-slate-500" />
                      <span>Expandir</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setModalTextoAberto({
                    titulo: 'Descrição (subtítulo)',
                    valor: descricao,
                    onSalvar: (v) => setDescricao(v)
                  })}
                  className="py-0.5 px-2 flex items-center gap-1 text-[11px] font-bold rounded-md bg-white hover:bg-brand-50 text-slate-600 hover:text-brand-600 border border-slate-300 hover:border-brand-300 transition-colors cursor-pointer"
                  title="Abrir em janela ampla para facilitar leitura e edição"
                >
                  <FileText className="w-3 h-3 text-slate-500" />
                  <span>Editor Amplo</span>
                </button>
              </div>
            </div>
            <textarea
              value={descricao}
              onChange={e => setDescricao(e.target.value)}
              rows={descricaoExpandida ? 6 : 2}
              placeholder="Breve descrição do procedimento"
              className={clsx(
                "w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-800 text-sm focus:border-brand-500 focus:bg-white focus:outline-none transition-all leading-relaxed resize-y scrollbar-clean",
                descricaoExpandida ? "min-h-[140px]" : "min-h-[46px]"
              )}
            />
          </div>
          <ComboCampoExistente
            label="Caminho no menu (breadcrumb)"
            labelClassName="block text-xs font-bold text-slate-600"
            inputClassName="w-full pl-3 pr-8 py-2 rounded-lg bg-slate-50 border text-slate-800 text-sm focus:outline-none transition-colors"
            value={caminhoMenu}
            onChange={setCaminhoMenu}
            opcoes={caminhosExistentes}
            placeholder="Selecione um caminho já utilizado ou digite um novo…"
            hint="Separe os níveis com › (ou >). Ex.: Módulo Operação › Cadastros › Motorista"
          />

          <div className="pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h4 className="text-sm font-black text-slate-800">Botões de download ({botoes.length})</h4>
                <p className="text-[11px] text-slate-400">Disponibilize um arquivo (planilha modelo, PDF…) ou link em um botão no topo do procedimento.</p>
              </div>
              <button type="button" onClick={addBotao} className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 cursor-pointer shrink-0"><Plus className="w-3.5 h-3.5" /> Adicionar botão</button>
            </div>

            {botoes.length === 0 ? (
              <div className="text-xs text-slate-400 italic py-4 text-center border border-dashed border-slate-300 rounded-lg">Nenhum botão. Clique em "Adicionar botão" para disponibilizar um arquivo.</div>
            ) : (
              <div className="space-y-3">
                {botoes.map((b, i) => (
                  <div key={i} className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5"><Download className="w-3.5 h-3.5" /> Botão {i + 1}</span>
                      <button type="button" onClick={() => removeBotao(i)} className="p-1 text-slate-500 hover:text-red-500 cursor-pointer" title="Remover botão"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Texto do botão</label>
                        <input
                          value={b.label}
                          onChange={e => setBotaoCampo(i, 'label', e.target.value)}
                          placeholder="Ex: Baixar Planilha Modelo"
                          className="w-full px-2.5 py-1.5 rounded-md bg-white border border-slate-300 text-slate-800 text-xs focus:border-brand-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Arquivo ou link</label>
                        {b.url ? (
                          <div className="flex items-center gap-2">
                            <a href={b.url} target="_blank" rel="noopener noreferrer" className="flex-1 min-w-0 truncate px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold" title={b.filename || b.url}>
                              {b.filename || 'Link definido'}
                            </a>
                            <button type="button" onClick={() => setBotaoCampo(i, 'url', '')} className="shrink-0 p-1.5 text-slate-500 hover:text-red-500 cursor-pointer" title="Trocar arquivo/link"><X className="w-3.5 h-3.5" /></button>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-dashed border-slate-300 rounded-md text-xs text-slate-500 hover:border-brand-400 hover:text-brand-600 cursor-pointer bg-white">
                              <Upload className="w-3.5 h-3.5" />
                              {uploadingBotaoIdx === i ? 'Enviando…' : 'Enviar arquivo'}
                              <input type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) uploadBotaoArquivo(i, f) }} />
                            </label>
                            <input
                              value={b.url}
                              onChange={e => setBotaoCampo(i, 'url', e.target.value)}
                              placeholder="ou cole um link (https://…)"
                              className="w-full px-2.5 py-1.5 rounded-md bg-white border border-slate-300 text-slate-800 text-xs focus:border-brand-500 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-black text-slate-800">Passos ({passos.length})</h4>
              <button onClick={addPasso} className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600"><Plus className="w-3.5 h-3.5" /> Adicionar Passo</button>
            </div>

            {passos.length === 0 && (
              <div className="text-xs text-slate-400 italic py-4 text-center border border-dashed border-slate-300 rounded-lg">Nenhum passo. Clique em "Adicionar Passo".</div>
            )}

            <div className="space-y-3">
              {passos.map((p, i) => (
                <PassoEditor
                  key={p._localId}
                  index={i} total={passos.length} passo={p} uploading={uploadingIdx === i}
                  onTexto={(v) => setTextoPasso(i, v)}
                  onUpload={(file) => uploadImagem(i, file)}
                  onRemoveImg={() => setPassos(prev => prev.map((pp, idx) => idx === i ? { ...pp, imagem_url: null } : pp))}
                  onMover={(dir) => moverPasso(i, dir)}
                  onRemover={() => removePasso(i)}
                  onAbrirEditorAmplo={(textoPasso, callback) => {
                    setModalTextoAberto({
                      titulo: `Passo ${i + 1}`,
                      valor: textoPasso,
                      onSalvar: callback
                    })
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="p-5 border-t border-slate-200 flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="py-2 px-4 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-600 hover:border-slate-400">Cancelar</button>
          <button onClick={salvar} disabled={salvando} className="py-2 px-4 text-xs font-bold rounded-lg bg-brand-600 text-white hover:bg-brand-700 flex items-center gap-1.5 disabled:opacity-50"><Save className="w-3.5 h-3.5" /> {salvando ? 'Salvando…' : 'Salvar Procedimento'}</button>
        </div>
      </div>

      {modalImportarInterno && (
        <ImportarHtmlModal
          categorias={categorias}
          modulosExistentes={modulosExistentes}
          caminhosExistentes={caminhosExistentes}
          usuario={usuario}
          onClose={() => setModalImportarInterno(false)}
          onCarregarNoEditor={(dados) => {
            setModalImportarInterno(false)
            if (dados.titulo) setTitulo(dados.titulo)
            if (dados.descricao) setDescricao(dados.descricao)
            if (dados.caminhoMenu) setCaminhoMenu(dados.caminhoMenu)
            if (dados.categoria) {
              const encontrada = categorias.find(c =>
                normalizarChaveFaq(c.nome) === normalizarChaveFaq(dados.categoria) &&
                (!dados.modulo || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(dados.modulo))
              )
              if (encontrada) {
                setCategoriaId(encontrada.id)
                setCriandoSecao(false)
              } else {
                setCriandoSecao(true)
                setNovaSecaoNome(dados.categoria)
                setNovaSecaoModulo(dados.modulo || '')
              }
            }
            if (dados.passos?.length) {
              setPassos(dados.passos.map((p: any) => ({
                texto: p.texto || '',
                imagem_url: p.imagem_url || null,
                _localId: Math.random().toString(36).slice(2)
              })))
            }
          }}
          onSalvoDireto={(novoProcId) => {
            setModalImportarInterno(false)
            onSaved(novoProcId)
          }}
        />
      )}

      {confirmacaoNovos && (
        <ConfirmarNovosValoresModal
          novos={confirmacaoNovos}
          onCancelar={() => setConfirmacaoNovos(null)}
          onAplicarSugestao={(campoKey, valorSugerido) => {
            if (campoKey === 'modulo') setNovaSecaoModulo(valorSugerido)
            if (campoKey === 'categoria') setNovaSecaoNome(valorSugerido)
            if (campoKey === 'caminhoMenu') setCaminhoMenu(valorSugerido)
            setConfirmacaoNovos(prev => {
              const restantes = (prev || []).filter(i => i.campoKey !== campoKey)
              return restantes.length > 0 ? restantes : null
            })
          }}
          onConfirmar={() => {
            setConfirmacaoNovos(null)
            executarSalvar()
          }}
        />
      )}

      {modalTextoAberto && (
        <ModalEditorTextoLongo
          titulo={modalTextoAberto.titulo}
          valorInicial={modalTextoAberto.valor}
          onClose={() => setModalTextoAberto(null)}
          onSalvar={(novo) => {
            modalTextoAberto.onSalvar(novo)
            setModalTextoAberto(null)
          }}
        />
      )}
    </div>
  )
}

function PassoEditor({ index, total, passo, uploading, onTexto, onUpload, onRemoveImg, onMover, onRemover, onAbrirEditorAmplo }: {
  index: number
  total: number
  passo: PassoEdit
  uploading: boolean
  onTexto: (v: string) => void
  onUpload: (file: File) => void
  onRemoveImg: () => void
  onMover: (dir: -1 | 1) => void
  onRemover: () => void
  onAbrirEditorAmplo?: (texto: string, callback: (novo: string) => void) => void
}) {
  const taRef = useRef<HTMLTextAreaElement>(null)
  const [expandido, setExpandido] = useState(() => (passo.texto || '').length > 80)

  // Popover de inserção de link
  const [linkAberto, setLinkAberto] = useState(false)
  const [linkTexto, setLinkTexto] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const selRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 })

  const aplicarNegrito = () => {
    const ta = taRef.current
    if (!ta) return
    const start = ta.selectionStart, end = ta.selectionEnd
    const val = passo.texto || ''
    const sel = val.slice(start, end) || 'texto'
    onTexto(val.slice(0, start) + `<b>${sel}</b>` + val.slice(end))
  }

  const abrirLink = () => {
    const ta = taRef.current
    const start = ta ? ta.selectionStart : (passo.texto || '').length
    const end = ta ? ta.selectionEnd : start
    selRef.current = { start, end }
    const sel = (passo.texto || '').slice(start, end)
    setLinkTexto(sel) // usa a seleção atual como texto do link, se houver
    setLinkUrl('')
    setLinkAberto(true)
  }

  const confirmarLink = () => {
    const texto = (linkTexto || '').trim() || (linkUrl || '').trim()
    const urlRaw = (linkUrl || '').trim()
    if (!urlRaw || !texto) return
    // normaliza: adiciona https:// se vier só o domínio
    const url = /^(https?:\/\/|mailto:)/i.test(urlRaw) ? urlRaw : `https://${urlRaw}`
    const { start, end } = selRef.current
    const val = passo.texto || ''
    const tag = `<a href="${url}">${texto}</a>`
    onTexto(val.slice(0, start) + tag + val.slice(end))
    setLinkAberto(false)
    setLinkTexto(''); setLinkUrl('')
  }

  const onPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.indexOf('image') === 0) {
        const file = item.getAsFile()
        if (file) { e.preventDefault(); onUpload(file) }
        break
      }
    }
  }

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 text-slate-500">
          <GripVertical className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-bold">Passo {index + 1}</span>
          {(passo.texto || '').length > 80 && (
            <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-200/80 text-slate-600">
              {(passo.texto || '').length} carac.
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => onMover(-1)} disabled={index === 0} className="p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30 cursor-pointer" title="Subir">↑</button>
          <button onClick={() => onMover(1)} disabled={index === total - 1} className="p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30 cursor-pointer" title="Descer">↓</button>
          <button onClick={aplicarNegrito} className="p-1 text-slate-500 hover:text-brand-600 cursor-pointer" title="Negrito na seleção"><Bold className="w-3.5 h-3.5" /></button>
          <button onClick={abrirLink} className="p-1 text-slate-500 hover:text-brand-600 cursor-pointer" title="Inserir link"><Link2 className="w-3.5 h-3.5" /></button>
          <button
            type="button"
            onClick={() => setExpandido(prev => !prev)}
            className={clsx(
              "p-1 rounded transition-colors cursor-pointer",
              expandido ? "text-brand-600 bg-brand-50" : "text-slate-500 hover:text-brand-600"
            )}
            title={expandido ? "Recolher campo do passo" : "Expandir campo do passo"}
          >
            {expandido ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          {onAbrirEditorAmplo && (
            <button
              type="button"
              onClick={() => onAbrirEditorAmplo(passo.texto, onTexto)}
              className="p-1 text-slate-500 hover:text-brand-600 cursor-pointer"
              title="Abrir em editor amplo com busca"
            >
              <FileText className="w-3.5 h-3.5" />
            </button>
          )}
          <button onClick={onRemover} className="p-1 text-slate-500 hover:text-red-500 cursor-pointer" title="Remover passo"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      {linkAberto && (
        <div className="mb-2 p-3 rounded-lg bg-white border border-brand-200 shadow-sm space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-brand-700">
            <Link2 className="w-3.5 h-3.5" /> Inserir link
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Texto que aparecerá</label>
            <input
              value={linkTexto}
              onChange={e => setLinkTexto(e.target.value)}
              placeholder="Ex: portal da SEFAZ"
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); confirmarLink() } }}
              className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 border border-slate-300 text-slate-800 text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Endereço (URL)</label>
            <input
              value={linkUrl}
              onChange={e => setLinkUrl(e.target.value)}
              placeholder="Ex: www.sefaz.gov.br ou https://..."
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); confirmarLink() } }}
              className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 border border-slate-300 text-slate-800 text-xs focus:border-brand-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-0.5">
            <button onClick={() => { setLinkAberto(false); setLinkTexto(''); setLinkUrl('') }} className="py-1 px-2.5 text-[11px] font-bold rounded-md bg-white border border-slate-300 text-slate-600 hover:border-slate-400 cursor-pointer">Cancelar</button>
            <button onClick={confirmarLink} disabled={!linkUrl.trim() || !(linkTexto.trim() || linkUrl.trim())} className="py-1 px-2.5 text-[11px] font-bold rounded-md bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40 cursor-pointer">Inserir</button>
          </div>
        </div>
      )}

      <textarea
        ref={taRef}
        value={passo.texto}
        onChange={e => onTexto(e.target.value)}
        onPaste={onPaste}
        rows={expandido ? 6 : 2}
        placeholder="Descreva o passo. Use o botão de negrito para destacar nomes de campos. Cole (Ctrl+V) um print aqui."
        className={clsx(
          "w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-800 text-sm focus:border-brand-500 focus:outline-none resize-y transition-all leading-relaxed scrollbar-clean",
          expandido ? "min-h-[140px]" : "min-h-[50px]"
        )}
      />

      <div className="mt-2 flex items-center gap-3">
        {passo.imagem_url ? (
          <div className="relative">
            <img src={passo.imagem_url} alt="" className="h-20 rounded-lg border border-slate-200" />
            <button onClick={onRemoveImg} className="absolute -top-2 -right-2 bg-red-600 text-white rounded-full w-5 h-5 text-xs flex items-center justify-center" title="Remover imagem">✕</button>
          </div>
        ) : (
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-dashed border-slate-300 rounded-lg text-xs text-slate-500 hover:border-brand-400 hover:text-brand-600 cursor-pointer bg-white">
            <ImageIcon className="w-3.5 h-3.5" />
            {uploading ? 'Enviando…' : 'Adicionar imagem (ou Ctrl+V)'}
            <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(f) }} />
          </label>
        )}
      </div>
    </div>
  )
}

// ============================================================
// MODAL: Importador Inteligente de HTML
// ============================================================
function ImportarHtmlModal({ categorias, modulosExistentes, caminhosExistentes, usuario, onClose, onCarregarNoEditor, onSalvoDireto }: {
  categorias: FaqCategoria[]
  modulosExistentes: string[]
  caminhosExistentes: OpcaoComboFaq[]
  usuario: any
  onClose: () => void
  onCarregarNoEditor: (dados: FaqHtmlParsed) => void
  onSalvoDireto: (novoProcId?: string) => void
}) {
  const [aba, setAba] = useState<'arquivo' | 'colar'>('arquivo')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [htmlTexto, setHtmlTexto] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [dados, setDados] = useState<FaqHtmlParsed | null>(null)
  const [erro, setErro] = useState('')
  const [processando, setProcessando] = useState(false)
  const [statusProgresso, setStatusProgresso] = useState<string | null>(null)
  const [progressoPorcentagem, setProgressoPorcentagem] = useState(0)
  const [confirmacaoPendente, setConfirmacaoPendente] = useState<{
    acao: 'editor' | 'salvar'
    novos: ItemNovoConfirmacao[]
  } | null>(null)

  const opcoesModulo = useMemo<OpcaoComboFaq[]>(
    () => modulosExistentes.map(m => ({ valor: m })),
    [modulosExistentes]
  )

  const opcoesSecao = useMemo<OpcaoComboFaq[]>(() => {
    const modChave = normalizarChaveFaq(dados?.modulo || '')
    const mapa = new Map<string, OpcaoComboFaq>()
    categorias.forEach(c => {
      const chave = `${normalizarChaveFaq(c.nome)}::${normalizarChaveFaq(c.modulo || '')}`
      if (!mapa.has(chave)) {
        mapa.set(chave, {
          valor: c.nome,
          detalhe: c.modulo ? `Módulo: ${c.modulo}` : 'Sem módulo'
        })
      }
    })
    const lista = Array.from(mapa.values())
    if (!modChave) return lista.sort((a, b) => a.valor.localeCompare(b.valor))
    return lista.sort((a, b) => {
      const aMatch = normalizarChaveFaq(a.detalhe || '').includes(modChave) ? 0 : 1
      const bMatch = normalizarChaveFaq(b.detalhe || '').includes(modChave) ? 0 : 1
      if (aMatch !== bMatch) return aMatch - bMatch
      return a.valor.localeCompare(b.valor)
    })
  }, [categorias, dados?.modulo])

  // Coleta itens novos nos 3 campos (Módulo, Seção e Caminho) para confirmar com o usuário
  const detectarNovosCampos = (d: FaqHtmlParsed): ItemNovoConfirmacao[] => {
    const novos: ItemNovoConfirmacao[] = []
    const modTrim = (d.modulo || '').trim()
    const catTrim = (d.categoria || '').trim()
    const cmTrim = (d.caminhoMenu || '').trim()

    if (modTrim && !encontrarMatchExatoFaq(modTrim, opcoesModulo)) {
      novos.push({
        campoKey: 'modulo',
        campoLabel: 'Módulo',
        valor: modTrim,
        sugestao: encontrarSemelhanteFaq(modTrim, opcoesModulo)
      })
    }

    if (catTrim) {
      const catExiste = categorias.some(c =>
        normalizarChaveFaq(c.nome) === normalizarChaveFaq(catTrim) &&
        (!modTrim || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(modTrim))
      )
      if (!catExiste) {
        novos.push({
          campoKey: 'categoria',
          campoLabel: 'Seção (Categoria)',
          valor: catTrim,
          sugestao: encontrarSemelhanteFaq(catTrim, opcoesSecao)
        })
      }
    }

    if (cmTrim && !encontrarMatchExatoFaq(cmTrim, caminhosExistentes)) {
      novos.push({
        campoKey: 'caminhoMenu',
        campoLabel: 'Caminho (Menu Breadcrumb)',
        valor: cmTrim,
        sugestao: encontrarSemelhanteFaq(cmTrim, caminhosExistentes)
      })
    }

    return novos
  }

  // Padroniza a grafia dos campos que já existem (evita duplicatas por maiúsculas/acentos)
  const normalizarDadosCanonicos = (d: FaqHtmlParsed): FaqHtmlParsed => {
    const modMatch = encontrarMatchExatoFaq(d.modulo || '', opcoesModulo)
    const modFinal = modMatch ? modMatch.valor : (d.modulo || '').trim()
    const catMatch = categorias.find(c =>
      normalizarChaveFaq(c.nome) === normalizarChaveFaq(d.categoria || '') &&
      (!modFinal || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(modFinal))
    )
    const catFinal = catMatch ? catMatch.nome : (d.categoria || '').trim()
    const cmMatch = encontrarMatchExatoFaq(d.caminhoMenu || '', caminhosExistentes)
    const cmFinal = cmMatch ? cmMatch.valor : (d.caminhoMenu || '').trim()
    return {
      ...d,
      modulo: modFinal,
      categoria: catFinal,
      caminhoMenu: cmFinal
    }
  }

  // Faz o parse do HTML
  const processarTexto = (raw: string) => {
    setErro('')
    if (!raw.trim()) {
      setDados(null)
      return
    }
    try {
      const parsed = parseFaqHtml(raw)
      if (!parsed.titulo && parsed.passos.length === 0) {
        setErro('Não foi possível identificar o título nem os passos no HTML fornecido. Verifique o formato.')
        setDados(null)
      } else {
        setDados(parsed)
      }
    } catch (e: any) {
      setErro('Erro ao processar HTML: ' + (e?.message || e))
      setDados(null)
    }
  }

  const handleFile = async (f: File) => {
    if (!f.name.match(/\.(html|htm)$/i)) {
      setErro('Por favor selecione um arquivo .html ou .htm')
      return
    }
    setArquivo(f)
    try {
      const t = await f.text()
      setHtmlTexto(t)
      processarTexto(t)
    } catch (e: any) {
      setErro('Erro ao ler arquivo: ' + (e?.message || e))
    }
  }

  // Faz upload das imagens em Base64 para o Supabase Storage
  const uploadImagensBase64 = async (passosList: StepParsed[]): Promise<{ texto: string; imagem_url: string | null }[]> => {
    const totalImgs = passosList.filter(p => p.isBase64 && p.imagem_url).length
    if (totalImgs === 0) {
      return passosList.map(p => ({ texto: p.texto, imagem_url: p.imagem_url }))
    }

    let cont = 0
    const resultados: { texto: string; imagem_url: string | null }[] = []

    for (let i = 0; i < passosList.length; i++) {
      const p = passosList[i]
      if (p.isBase64 && p.imagem_url) {
        cont++
        setStatusProgresso(`Enviando print ${cont} de ${totalImgs} para o Supabase Storage…`)
        setProgressoPorcentagem(Math.round((cont / totalImgs) * 100))
        try {
          const { blob, ext } = dataUriToBlob(p.imagem_url)
          const url = await api.uploadFaqImagem(blob, `passo_${i + 1}.${ext}`)
          resultados.push({ texto: p.texto, imagem_url: url })
        } catch (e: any) {
          console.error('Erro no upload de imagem:', e)
          resultados.push({ texto: p.texto, imagem_url: null })
        }
      } else {
        resultados.push({ texto: p.texto, imagem_url: p.imagem_url })
      }
    }
    return resultados
  }

  // 1. Carregar no Editor
  const executarCarregarNoEditor = async (dadosAlvo: FaqHtmlParsed) => {
    const canonicos = normalizarDadosCanonicos(dadosAlvo)
    setProcessando(true)
    try {
      const passosComUrls = await uploadImagensBase64(canonicos.passos)
      onCarregarNoEditor({
        ...canonicos,
        passos: passosComUrls.map(p => ({ texto: p.texto, imagem_url: p.imagem_url, isBase64: false }))
      })
    } catch (e: any) {
      alert('Erro ao processar imagens: ' + (e?.message || e))
    } finally {
      setProcessando(false)
      setStatusProgresso(null)
    }
  }

  const handleCarregarNoEditor = async () => {
    if (!dados || !dados.titulo) {
      alert('Informe o título do procedimento.')
      return
    }
    const novos = detectarNovosCampos(dados)
    if (novos.length > 0) {
      setConfirmacaoPendente({ acao: 'editor', novos })
      return
    }
    await executarCarregarNoEditor(dados)
  }

  // 2. Importar e Salvar Direto
  const executarSalvarDireto = async (dadosAlvo: FaqHtmlParsed) => {
    const canonicos = normalizarDadosCanonicos(dadosAlvo)
    setProcessando(true)
    try {
      // 1. Upload de imagens
      const passosComUrls = await uploadImagensBase64(canonicos.passos)

      // 2. Resolver ou criar categoria
      setStatusProgresso('Verificando seção no banco…')
      let catId = ''
      const existente = categorias.find(c =>
        normalizarChaveFaq(c.nome) === normalizarChaveFaq(canonicos.categoria || '') &&
        (!canonicos.modulo || normalizarChaveFaq(c.modulo || '') === normalizarChaveFaq(canonicos.modulo))
      )

      if (existente) {
        catId = existente.id
      } else {
        const novaCat = await api.createFaqCategoria({
          nome: canonicos.categoria.trim() || 'Geral',
          modulo: canonicos.modulo.trim() || null,
          ordem: categorias.length + 1
        })
        catId = novaCat.id
      }

      // 3. Criar procedimento
      setStatusProgresso('Criando procedimento…')
      const novoProc = await api.createFaqProcedimento({
        categoria_id: catId,
        titulo: canonicos.titulo.trim(),
        descricao: canonicos.descricao || null,
        caminho_menu: canonicos.caminhoMenu || null,
        criado_por_id: usuario?.id || null,
        criado_por_nome: usuario?.nome || usuario?.login || null
      })

      // 4. Salvar passos
      setStatusProgresso('Gravando os passos…')
      await api.salvarFaqPassos(novoProc.id, passosComUrls)

      onSalvoDireto(novoProc.id)
    } catch (e: any) {
      alert('Erro ao salvar direto: ' + (e?.message || e))
    } finally {
      setProcessando(false)
      setStatusProgresso(null)
    }
  }

  const handleSalvarDireto = async () => {
    if (!dados || !dados.titulo) {
      alert('Informe o título do procedimento.')
      return
    }
    const novos = detectarNovosCampos(dados)
    if (novos.length > 0) {
      setConfirmacaoPendente({ acao: 'salvar', novos })
      return
    }
    await executarSalvarDireto(dados)
  }

  const base64Count = useMemo(
    () => (dados?.passos || []).filter(p => p.isBase64).length,
    [dados]
  )

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in duration-200">
        {/* Cabeçalho */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-gradient-to-r from-brand-50/50 to-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-50 border border-brand-200 flex items-center justify-center text-brand-600 shadow-2xs">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-800">Importar Procedimento via HTML</h3>
              <p className="text-xs text-slate-500">Importe arquivos HTML prontos (com prints em Base64) diretamente para a biblioteca do FAQ.</p>
            </div>
          </div>
          <button onClick={onClose} disabled={processando} className="text-slate-400 hover:text-slate-700 disabled:opacity-30 p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo do Modal */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 scrollbar-clean">
          {/* Seletor de modo: Arquivo ou Colar */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <button
              type="button"
              onClick={() => setAba('arquivo')}
              className={clsx(
                'py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5',
                aba === 'arquivo'
                  ? 'bg-brand-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              <Upload className="w-3.5 h-3.5" /> Enviar Arquivo .HTML
            </button>
            <button
              type="button"
              onClick={() => setAba('colar')}
              className={clsx(
                'py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5',
                aba === 'colar'
                  ? 'bg-brand-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              <FileText className="w-3.5 h-3.5" /> Colar Código HTML
            </button>
          </div>

          {/* Área de Entrada */}
          {aba === 'arquivo' ? (
            <div
              onDragOver={e => { e.preventDefault(); setIsDragging(true) }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={e => {
                e.preventDefault()
                setIsDragging(false)
                const f = e.dataTransfer.files?.[0]
                if (f) handleFile(f)
              }}
              className={clsx(
                'border-2 border-dashed rounded-2xl p-6 text-center transition-all cursor-pointer',
                isDragging
                  ? 'border-brand-500 bg-brand-50/70 scale-[0.99]'
                  : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50 hover:border-brand-400'
              )}
              onClick={() => {
                const el = document.getElementById('faq-file-input')
                el?.click()
              }}
            >
              <input
                id="faq-file-input"
                type="file"
                accept=".html,.htm"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0]
                  if (f) handleFile(f)
                }}
              />
              <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-brand-600 shadow-sm">
                <FileCode className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-700">
                {arquivo ? arquivo.name : 'Arraste o arquivo .html aqui ou clique para selecionar'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {arquivo ? `${(arquivo.size / (1024 * 1024)).toFixed(2)} MB — Arquivo carregado` : 'Exemplo: Alteracao_Devedor_Fatura_MANTRAN.html'}
              </p>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">Cole o código HTML completo aqui:</label>
              <textarea
                value={htmlTexto}
                onChange={e => {
                  setHtmlTexto(e.target.value)
                  processarTexto(e.target.value)
                }}
                rows={5}
                placeholder="Cole o <html> completo gerado pelo Claude ou exportado…"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-800 text-xs font-mono focus:border-brand-500 focus:outline-none resize-y"
              />
            </div>
          )}

          {erro && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {/* Barra de Progresso quando estiver enviando imagens */}
          {processando && statusProgresso && (
            <div className="p-4 rounded-xl bg-brand-50 border border-brand-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-brand-800">
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-brand-600" />
                  {statusProgresso}
                </span>
                <span>{progressoPorcentagem}%</span>
              </div>
              <div className="w-full bg-brand-200/60 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-brand-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${progressoPorcentagem}%` }}
                />
              </div>
            </div>
          )}

          {/* Pré-visualização dos dados extraídos */}
          {dados && (
            <div className="border border-slate-200 rounded-2xl bg-white p-4 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700">Estrutura Reconhecida com Sucesso</span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-bold border border-slate-200">
                    {dados.passos.length} passos
                  </span>
                  {base64Count > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 font-bold border border-amber-200 flex items-center gap-1">
                      <ImageIcon className="w-3 h-3" /> {base64Count} prints embutidos
                    </span>
                  )}
                </div>
              </div>

              {/* Campos ajustáveis antes de importar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Título detectado</label>
                  <input
                    value={dados.titulo}
                    onChange={e => setDados(prev => prev ? { ...prev, titulo: e.target.value } : null)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-sm font-semibold text-slate-800 focus:border-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Descrição</label>
                  <input
                    value={dados.descricao}
                    onChange={e => setDados(prev => prev ? { ...prev, descricao: e.target.value } : null)}
                    placeholder="Descrição do procedimento"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-sm text-slate-800 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ComboCampoExistente
                  label="Módulo"
                  value={dados.modulo}
                  onChange={v => setDados(prev => prev ? { ...prev, modulo: v } : null)}
                  opcoes={opcoesModulo}
                  placeholder="Selecione ou digite novo…"
                />
                <ComboCampoExistente
                  label="Seção (Categoria)"
                  value={dados.categoria}
                  onChange={v => setDados(prev => prev ? { ...prev, categoria: v } : null)}
                  opcoes={opcoesSecao}
                  placeholder="Selecione ou digite nova…"
                  onSelectOpcao={op => {
                    // Se selecionou uma seção já vinculada a um módulo e Módulo está vazio, preenche automaticamente
                    const cat = categorias.find(c =>
                      normalizarChaveFaq(c.nome) === normalizarChaveFaq(op.valor) &&
                      (!op.detalhe || op.detalhe === `Módulo: ${c.modulo || ''}` || !c.modulo)
                    )
                    if (cat?.modulo && !dados.modulo.trim()) {
                      setDados(prev => prev ? { ...prev, categoria: cat.nome, modulo: cat.modulo || prev.modulo } : null)
                    }
                  }}
                />
                <ComboCampoExistente
                  label="Caminho (Menu Breadcrumb)"
                  value={dados.caminhoMenu}
                  onChange={v => setDados(prev => prev ? { ...prev, caminhoMenu: v } : null)}
                  opcoes={caminhosExistentes}
                  placeholder="Selecione ou digite novo…"
                />
              </div>

              {/* Lista dos passos detectados */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-2">Passos detectados ({dados.passos.length}):</label>
                <div className="max-h-56 overflow-y-auto space-y-2 pr-1 scrollbar-clean">
                  {dados.passos.map((p, i) => (
                    <div key={i} className="flex items-start gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                      <span className="shrink-0 w-6 h-6 rounded-full bg-brand-100 text-brand-700 font-black flex items-center justify-center">
                        {i + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div
                          className="text-slate-700 [&_b]:text-slate-900 [&_b]:font-bold leading-relaxed line-clamp-3"
                          dangerouslySetInnerHTML={{ __html: p.texto }}
                        />
                      </div>
                      {p.imagem_url && (
                        <div className="shrink-0">
                          <img
                            src={p.imagem_url}
                            alt=""
                            className="h-10 w-16 object-cover rounded-md border border-slate-300 shadow-2xs"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé com botões de ação */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={processando}
            className="w-full sm:w-auto py-2 px-4 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-600 hover:border-slate-400 disabled:opacity-40"
          >
            Cancelar
          </button>

          <div className="w-full sm:w-auto flex items-center gap-2">
            <button
              type="button"
              onClick={handleCarregarNoEditor}
              disabled={!dados || processando}
              className="flex-1 sm:flex-initial py-2 px-4 text-xs font-bold rounded-lg bg-white border border-brand-300 text-brand-700 hover:bg-brand-50 shadow-sm transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              Revisar no Editor
            </button>

            <button
              type="button"
              onClick={handleSalvarDireto}
              disabled={!dados || processando}
              className="flex-1 sm:flex-initial py-2 px-4 text-xs font-bold rounded-lg bg-brand-600 text-white hover:bg-brand-700 shadow-sm transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5"
            >
              {processando ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Processando…
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Importar e Salvar Direto
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {confirmacaoPendente && dados && (
        <ConfirmarNovosValoresModal
          novos={confirmacaoPendente.novos}
          onCancelar={() => setConfirmacaoPendente(null)}
          onAplicarSugestao={(campoKey, valorSugerido) => {
            setDados(prev => prev ? { ...prev, [campoKey]: valorSugerido } : null)
            setConfirmacaoPendente(prev => {
              if (!prev) return null
              const restantes = prev.novos.filter(i => i.campoKey !== campoKey)
              return restantes.length > 0 ? { ...prev, novos: restantes } : null
            })
          }}
          onConfirmar={() => {
            const acao = confirmacaoPendente.acao
            setConfirmacaoPendente(null)
            if (acao === 'editor') executarCarregarNoEditor(dados)
            else executarSalvarDireto(dados)
          }}
        />
      )}
    </div>
  )
}
