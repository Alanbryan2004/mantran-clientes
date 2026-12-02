import { useState, useEffect, useMemo, useRef } from 'react'
import { useSearchParams, useParams, useNavigate, Navigate } from 'react-router-dom'
import {
  Ticket as TicketIcon,
  Plus,
  Search,
  ArrowLeft,
  Send,
  StickyNote,
  Paperclip,
  X,
  Loader2,
  User,
  Clock,
  AlertCircle,
  Download,
  ArrowUp,
  ArrowDown,
  Edit3,
  Forward,
  Mail,
  LayoutDashboard,
  Users,
  Settings,
  SlidersHorizontal,
  ChevronLeft,
  ChevronDown,
  Trash2,
  Maximize2,
  Minimize2,
  MoreVertical,
  GitMerge,
  Plus as PlusIcon,
  Minus,
  BadgeCheck,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  Building2,
  Loader2 as Spinner,
  Link2,
  Unlink,
  Check,
  KeyRound,
  UserPlus,
  Phone,
  MessageCircle,
  Copy,
  Pencil,
  RefreshCw,
  Package
} from 'lucide-react'
import clsx from 'clsx'
import {
  api,
  type Ticket,
  type TicketCustomizacaoItem,
  type TicketMensagem,
  type TicketAnexo,
  type TicketContato,
  type TicketHistorico,
  type ConfigEmail,
  type UsuarioSistema,
  type EmpresaVinculoItem,
  type AcessoPortal
} from '../lib/api'
import { getLoggedUser, isClienteUser, isAdminUser, isSuporteUser } from '../lib/auth'
import { formatTelefone, soDigitosTelefone } from '../lib/telefone'
import { ContatoModal, EmpresaComboboxContato } from '../components/ContatoModal'
import { RichTextEditor } from '../components/RichTextEditor'

const STATUS_OPTIONS = ['Novo', 'Aberto', 'Pendente', 'Aguardando cliente', 'Aguardando terceiros', 'Resolvido', 'Fechado']
const PRIORIDADE_OPTIONS = ['Baixa', 'Média', 'Alta', 'Urgente']

// Verifica se um HTML contém texto real (ignora tags vazias como <p></p> ou <br>)
function htmlTemTexto(html: string): boolean {
  if (!html) return false
  const semTags = html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
  return semTags.length > 0
}

// Detecta se um conteúdo tem marcação HTML (tag em qualquer posição, não só no início)
function pareceHtml(s?: string | null): boolean {
  return !!s && /<[a-z][\s\S]*>/i.test(s)
}

// Aplica a máscara de CNPJ (00.000.000/0000-00) sobre o que foi digitado.
function formatarCnpj(valor: string): string {
  const d = (valor || '').replace(/\D/g, '').slice(0, 14)
  let out = d
  if (d.length > 2) out = d.slice(0, 2) + '.' + d.slice(2)
  if (d.length > 5) out = d.slice(0, 2) + '.' + d.slice(2, 5) + '.' + d.slice(5)
  if (d.length > 8) out = d.slice(0, 2) + '.' + d.slice(2, 5) + '.' + d.slice(5, 8) + '/' + d.slice(8)
  if (d.length > 12) out = d.slice(0, 2) + '.' + d.slice(2, 5) + '.' + d.slice(5, 8) + '/' + d.slice(8, 12) + '-' + d.slice(12)
  return out
}

// Remove "parágrafos vazios" que o editor deixa no fim (ex.: <div><br></div>, <p><br></p>, <br>)
function limparHtmlResposta(html: string): string {
  if (!html) return ''
  let out = html.trim()
  // remove repetidamente blocos vazios no final
  let anterior = ''
  while (out !== anterior) {
    anterior = out
    out = out
      .replace(/(?:<div>(?:\s|&nbsp;|<br\s*\/?>)*<\/div>)+\s*$/i, '')
      .replace(/(?:<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)+\s*$/i, '')
      .replace(/(?:<br\s*\/?>\s*)+$/i, '')
      .trim()
  }
  return out
}

// Monta a assinatura HTML padrão da Mantran para o e-mail de resposta.
// Usa nome/cargo/telefone/e-mail do usuário logado; o logo vem do site.
function montarAssinatura(user: { nome?: string; cargo?: string | null; telefone_empresarial?: string | null; email_corporativo?: string | null } | null): string {
  if (!user) return ''
  const nome = (user.nome || '').toUpperCase()
  const cargo = (user.cargo || '').toUpperCase()
  const telefone = user.telefone_empresarial || '(19) 97129-6161'
  const email = user.email_corporativo || 'contato@mantran.com.br'
  const logoUrl = `${(typeof window !== 'undefined' ? window.location.origin : '')}/logo.png`

  // Ícones vermelhos (SVG inline, cor #dc2626)
  const R = '#dc2626'
  const icoCel = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${R}" style="vertical-align:middle"><path d="M17 1H7a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2zm-5 20a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm5-4H7V4h10z"/></svg>`
  const icoMail = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${R}" style="vertical-align:middle"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5z"/></svg>`
  const icoWeb = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${R}" style="vertical-align:middle"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-2.6a15.6 15.6 0 0 0-1.2-3.1A8 8 0 0 1 18.9 8zM12 4c.7 1 1.3 2.3 1.7 4h-3.4C10.7 6.3 11.3 5 12 4zM4.3 14a7.8 7.8 0 0 1 0-4h3a17 17 0 0 0 0 4zm.8 2h2.6c.3 1.1.7 2.2 1.2 3.1A8 8 0 0 1 5.1 16zm2.6-8H5.1a8 8 0 0 1 3.8-3.1C8.4 5.8 8 6.9 7.7 8zM12 20c-.7-1-1.3-2.3-1.7-4h3.4c-.4 1.7-1 3-1.7 4zm2.1-6H9.9a15 15 0 0 1 0-4h4.2a15 15 0 0 1 0 4zm.8 5.1c.5-.9.9-2 1.2-3.1h2.6a8 8 0 0 1-3.8 3.1zM16.6 14a17 17 0 0 0 0-4h3a7.8 7.8 0 0 1 0 4z"/></svg>`
  const icoPin = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${R}" style="vertical-align:top"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>`

  return `
  <table cellpadding="0" cellspacing="0" border="0" width="540" style="margin-top:24px;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;color:#334155">
    <tr>
      <!-- Coluna esquerda: logo + nome + cargo -->
      <td width="220" style="width:220px;vertical-align:middle;text-align:center;padding-right:22px;border-right:1px solid #cbd5e1">
        <img src="${logoUrl}" alt="Mantran" width="190" height="38" style="width:190px;height:auto;display:block;margin:0 auto 10px" />
        <div style="font-size:15px;font-weight:bold;color:#1e293b;letter-spacing:1px">${nome}</div>
        ${cargo ? `<div style="font-size:11px;color:#dc2626;letter-spacing:1px;margin-top:2px">${cargo}</div>` : ''}
      </td>
      <!-- Coluna direita: contatos -->
      <td style="vertical-align:middle;padding-left:22px;font-size:13px;color:#334155;line-height:1.9">
        <div style="padding:2px 0">${icoCel} <span style="margin-left:8px">${telefone}</span></div>
        <div style="padding:2px 0">${icoMail} <a href="mailto:${email}" style="margin-left:8px;color:#2563eb;text-decoration:underline">${email}</a></div>
        <div style="padding:2px 0">${icoWeb} <a href="https://www.mantran.com.br" style="margin-left:8px;color:#334155;text-decoration:none">https://www.mantran.com.br</a></div>
        <div style="padding:2px 0">${icoPin} <span style="margin-left:8px">Av. Antonio Artioli, 570 — Swiss Park Office-B/Santis<br><span style="margin-left:24px;display:inline-block">Salas 1/3/5 — Campinas/SP</span></span></div>
      </td>
    </tr>
  </table>`
}

// Sanitização básica de HTML antes de renderizar (remove scripts, handlers e URLs perigosas)
function sanitizeHtml(html: string): string {
  if (!html) return ''
  if (typeof window === 'undefined' || typeof window.DOMParser === 'undefined') {
    return html.replace(/<\/?(script|iframe|object|embed)[^>]*>/gi, '')
  }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach(el => el.remove())
  doc.querySelectorAll('*').forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const val = attr.value.trim().toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(attr.name)
      if ((name === 'href' || name === 'src') && (val.startsWith('javascript:') || val.startsWith('data:text/html'))) {
        el.removeAttribute(attr.name)
      }
    }
  })
  return doc.body.innerHTML
}

// Cores dos status (tema claro estilo Freshdesk)
const STATUS_CLASSES_LIGHT: Record<string, string> = {
  'Novo': 'bg-brand-50 text-brand-700 border-brand-200',
  'Aberto': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Pendente': 'bg-amber-50 text-amber-700 border-amber-200',
  'Aguardando cliente': 'bg-orange-50 text-orange-700 border-orange-200',
  'Aguardando terceiros': 'bg-purple-50 text-purple-700 border-purple-200',
  'Resolvido': 'bg-teal-50 text-teal-700 border-teal-200',
  'Fechado': 'bg-slate-100 text-slate-600 border-slate-300'
}

const PRIORIDADE_DOT: Record<string, string> = {
  'Baixa': 'bg-emerald-400',
  'Média': 'bg-amber-400',
  'Alta': 'bg-orange-400',
  'Urgente': 'bg-red-500'
}

function formatDataHora(iso?: string | null): string {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return '-'
  }
}

function tempoRelativo(iso?: string | null): string {
  if (!iso) return ''
  try {
    const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
    if (diffMin < 1) return 'agora'
    if (diffMin < 60) return `há ${diffMin} min`
    const h = Math.floor(diffMin / 60)
    if (h < 24) return `há ${h}h`
    const d = Math.floor(h / 24)
    return `há ${d} dia${d > 1 ? 's' : ''}`
  } catch {
    return ''
  }
}

export function Tickets() {
  // Portal do cliente: se logou com o próprio e-mail, mostra só os chamados dele
  const usuarioLogado = getLoggedUser()
  if (isClienteUser() && usuarioLogado?.cliente_email) {
    return <ClientePortalTickets email={usuarioLogado.cliente_email} nome={usuarioLogado.nome || usuarioLogado.login} />
  }
  // Cliente SEM e-mail de portal (login antigo @mantran) nunca pode ver a tela de agentes (todos os chamados),
  // mesmo que "Tickets" seja habilitado para o perfil Cliente nas Permissões de Acesso.
  if (isClienteUser()) {
    return <Navigate to="/faq" replace />
  }
  return <TicketsAgente />
}

function TicketsAgente() {
  const [searchParams] = useSearchParams()
  const { numero: numeroRota } = useParams()
  const navigate = useNavigate()
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [loading, setLoading] = useState(true)
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  // Padrão: mostrar apenas tickets em aberto (não resolvidos/fechados)
  const [statusFiltro, setStatusFiltro] = useState<string>('ABERTOS')
  const [agenteFiltro, setAgenteFiltro] = useState<string>('TODOS')
  const [prioridadeFiltro, setPrioridadeFiltro] = useState<string>('TODAS')
  const [periodoFiltro, setPeriodoFiltro] = useState<string>('TODOS') // TODOS | HOJE | 7 | 30
  const [tipoFiltro, setTipoFiltro] = useState<string>('TODOS')
  const [classificacaoFiltro, setClassificacaoFiltro] = useState<string>('TODAS')
  const [grupoFiltro, setGrupoFiltro] = useState<string>('TODOS')
  const [departamentoFiltro, setDepartamentoFiltro] = useState<string>('TODOS')
  const [empresaFiltro, setEmpresaFiltro] = useState<string>('TODAS')
  const [tecnicoFiltro, setTecnicoFiltro] = useState<string>('TODOS')
  const [novoAberto, setNovoAberto] = useState(false)
  // Seleção de tickets e ações em lote (Atribuir, Fechar, Atualização em massa, Mesclar, Excluir, SPAM)
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [menuMaisAberto, setMenuMaisAberto] = useState(false)
  const menuMaisRef = useRef<HTMLDivElement>(null)

  // Modais de ações em lote
  const [atribuirModalAberto, setAtribuirModalAberto] = useState(false)
  const [atribuirAgenteId, setAtribuirAgenteId] = useState('MANTER')
  const [atribuirTecnicoId, setAtribuirTecnicoId] = useState('MANTER')
  const [atribuindo, setAtribuindo] = useState(false)

  const [massaModalAberto, setMassaModalAberto] = useState(false)
  const [massaStatus, setMassaStatus] = useState('')
  const [massaPrioridade, setMassaPrioridade] = useState('')
  const [massaAgenteId, setMassaAgenteId] = useState('')
  const [massaTecnicoId, setMassaTecnicoId] = useState('')
  const [massaTipoId, setMassaTipoId] = useState('')
  const [massaGrupoId, setMassaGrupoId] = useState('')
  const [massaDepartamentoId, setMassaDepartamentoId] = useState('')
  const [atualizandoMassa, setAtualizandoMassa] = useState(false)

  const [confirmExcluirAberto, setConfirmExcluirAberto] = useState(false)
  const [excluindoEmLote, setExcluindoEmLote] = useState(false)

  // Mesclagem de chamados
  const [mergeListaAberto, setMergeListaAberto] = useState(false)
  const [mergeListaPrincipalId, setMergeListaPrincipalId] = useState('')
  const [mergeListaAddCc, setMergeListaAddCc] = useState(false)
  const [mesclandoLista, setMesclandoLista] = useState(false)

  // Fecha menu 3 pontinhos ao clicar fora
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuMaisRef.current && !menuMaisRef.current.contains(e.target as Node)) {
        setMenuMaisAberto(false)
      }
    }
    if (menuMaisAberto) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [menuMaisAberto])
  // Barra flutuante de navegação (estilo Freshdesk): view atual + expandido
  const [view, setView] = useState<'painel' | 'tickets' | 'contatos' | 'empresas' | 'admin'>('tickets')
  // Link direto para uma aba (ex.: notificação de novo cadastro abre /tickets?view=contatos&novos=1)
  useEffect(() => {
    const v = searchParams.get('view')
    if (v === 'contatos' || v === 'empresas' || v === 'painel' || v === 'admin') setView(v)
  }, [searchParams])
  const [railAberto, setRailAberto] = useState(false)
  const [agentes, setAgentes] = useState<UsuarioSistema[]>([])
  const [tecnicos, setTecnicos] = useState<UsuarioSistema[]>([])
  const [clientes, setClientes] = useState<any[]>([])
  const [leoEmpresas, setLeoEmpresas] = useState<any[]>([])
  const [contatos, setContatos] = useState<any[]>([])
  const [emailsFuncionarios, setEmailsFuncionarios] = useState<string[]>([])

  // Ordenação
  const [ordenarPor, setOrdenarPor] = useState<'created_at' | 'updated_at' | 'prioridade' | 'status'>('created_at')
  const [ordemDesc, setOrdemDesc] = useState(true)

  // Paginação
  const [porPagina, setPorPagina] = useState(30)
  const [pagina, setPagina] = useState(1)

  // Cadastros auxiliares
  const [cadastros, setCadastros] = useState<{ tipos: any[]; classificacoes: any[]; grupos: any[]; departamentos: any[]; customizacoes: any[] }>({ tipos: [], classificacoes: [], grupos: [], departamentos: [], customizacoes: [] })

  const fetchTickets = async (silencioso = false) => {
    if (!silencioso && tickets.length === 0) setLoading(true)
    try {
      const data = await api.getTickets()
      setTickets(data)
    } catch (err) {
      console.error('Erro ao carregar tickets:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchTickets()
    // Agentes = perfil Suporte ou Administrador
    api.getUsuariosAgentes().then(us => setAgentes(us as UsuarioSistema[])).catch(() => {})
    // Técnicos = perfil Técnico
    api.getUsuariosTecnicos().then(us => setTecnicos(us as UsuarioSistema[])).catch(() => {})
    // Empresas = clientes cadastrados
    api.getClientes().then(cs => setClientes(cs || [])).catch(() => {})
    // Empresas da Léo Madeiras (entram também na aba Empresas)
    api.getLeoEmpresas().then(es => setLeoEmpresas(es || [])).catch(() => {})
    // Contatos (para exibir a empresa vinculada nos cards)
    api.getContatos().then(cs => setContatos(cs || [])).catch(() => {})
    // Cadastros auxiliares (tipos, classificações, grupos, departamentos)
    api.getTicketCadastros().then(setCadastros).catch(() => {})
    // E-mails corporativos dos funcionários (classificação "Mantran")
    api.getEmailsFuncionarios().then(es => setEmailsFuncionarios(es)).catch(() => {})
  }, [])

  // Seleciona automaticamente o ticket se vier id ou numero nos parâmetros de URL
  const ticketIdParam = searchParams.get('id')
  // Rota /tickets/:numero, ou (legado) ?chamado= / ?numero= no link de e-mail
  const ticketNumeroParam = numeroRota || searchParams.get('numero') || searchParams.get('chamado')

  useEffect(() => {
    if (ticketIdParam) {
      setSelecionadoId(ticketIdParam)
    } else if (ticketNumeroParam && tickets.length > 0) {
      const match = tickets.find(t => String(t.numero) === String(ticketNumeroParam))
      if (match) {
        setSelecionadoId(match.id)
      }
    }
  }, [ticketIdParam, ticketNumeroParam, tickets])

  const ticketsFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const agora = Date.now()
    return tickets.filter(t => {
      // 'ABERTOS' (padrão) = só não resolvidos/fechados; 'TODOS' = qualquer; senão status exato
      if (statusFiltro === 'ABERTOS') {
        if (t.status === 'Resolvido' || t.status === 'Fechado') return false
      } else if (statusFiltro !== 'TODOS' && t.status !== statusFiltro) {
        return false
      }
      if (agenteFiltro !== 'TODOS') {
        if (agenteFiltro === 'SEM_AGENTE' ? !!t.agente_nome : t.agente_nome !== agenteFiltro) return false
      }
      if (prioridadeFiltro !== 'TODAS' && t.prioridade !== prioridadeFiltro) return false
      if (tipoFiltro !== 'TODOS' && t.tipo_id !== tipoFiltro) return false
      if (classificacaoFiltro !== 'TODAS') {
        // Segue a MESMA regra da tela de Contatos: a classificação vem do contato do
        // ticket -> empresa_id -> tipo do cliente. Exceção: se o e-mail for de um
        // funcionário da Mantran (email_corporativo), a classificação é "Mantran".
        const email = (t.cliente_email || '').trim().toLowerCase()
        const nome = (t.cliente_nome || '').trim().toLowerCase()
        const ct = contatos.find(c =>
          (t.contato_id && c.id === t.contato_id) ||
          (email && (c.email || '').toLowerCase() === email) ||
          (nome && (c.nome || '').toLowerCase() === nome)
        )
        const emailContato = (ct?.email || email || '').trim().toLowerCase()
        let tipoCli: string
        if (emailContato && emailsFuncionarios.includes(emailContato)) {
          tipoCli = 'Mantran'
        } else {
          const empresaId = ct?.empresa_id || null
          tipoCli = empresaId ? (clientes.find(c => c.id === empresaId)?.tipo || '') : ''
        }
        if (tipoCli.trim().toLowerCase() !== classificacaoFiltro.trim().toLowerCase()) return false
      }
      if (grupoFiltro !== 'TODOS' && t.grupo_id !== grupoFiltro) return false
      if (departamentoFiltro !== 'TODOS' && t.departamento_id !== departamentoFiltro) return false
      if (empresaFiltro !== 'TODAS') {
        const alvo = empresaFiltro.trim().toLowerCase()
        if (!t.cliente_nome || !t.cliente_nome.toLowerCase().includes(alvo)) return false
      }
      if (tecnicoFiltro !== 'TODOS') {
        if (tecnicoFiltro === 'SEM_TECNICO' ? !!t.tecnico_nome : t.tecnico_nome !== tecnicoFiltro) return false
      }
      if (periodoFiltro !== 'TODOS' && t.created_at) {
        const dias = (agora - new Date(t.created_at).getTime()) / 86400000
        if (periodoFiltro === 'HOJE' && dias > 1) return false
        if (periodoFiltro === '7' && dias > 7) return false
        if (periodoFiltro === '30' && dias > 30) return false
      }
      if (!termo) return true
      return (
        t.titulo?.toLowerCase().includes(termo) ||
        t.cliente_nome?.toLowerCase().includes(termo) ||
        String(t.numero).includes(termo)
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickets, busca, statusFiltro, agenteFiltro, prioridadeFiltro, periodoFiltro, tipoFiltro, classificacaoFiltro, grupoFiltro, departamentoFiltro, empresaFiltro, tecnicoFiltro, clientes, contatos, emailsFuncionarios])

  // Ordenação da lista já filtrada
  const ticketsOrdenados = useMemo(() => {
    const prioridadeRank: Record<string, number> = { 'Urgente': 4, 'Alta': 3, 'Média': 2, 'Baixa': 1 }
    const statusRank: Record<string, number> = {
      'Novo': 7, 'Aberto': 6, 'Pendente': 5, 'Aguardando cliente': 4,
      'Aguardando terceiros': 3, 'Resolvido': 2, 'Fechado': 1
    }
    const arr = [...ticketsFiltrados]
    arr.sort((a, b) => {
      let cmp = 0
      if (ordenarPor === 'created_at') {
        cmp = (a.created_at || '').localeCompare(b.created_at || '')
      } else if (ordenarPor === 'updated_at') {
        cmp = (a.updated_at || '').localeCompare(b.updated_at || '')
      } else if (ordenarPor === 'prioridade') {
        cmp = (prioridadeRank[a.prioridade] || 0) - (prioridadeRank[b.prioridade] || 0)
      } else if (ordenarPor === 'status') {
        cmp = (statusRank[a.status] || 0) - (statusRank[b.status] || 0)
      }
      return ordemDesc ? -cmp : cmp
    })
    return arr
  }, [ticketsFiltrados, ordenarPor, ordemDesc])

  // Paginação: total, páginas e fatia atual
  const totalRegistros = ticketsOrdenados.length
  const totalPaginas = Math.max(1, Math.ceil(totalRegistros / porPagina))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const inicio = (paginaAtual - 1) * porPagina
  const ticketsPagina = ticketsOrdenados.slice(inicio, inicio + porPagina)

  // Volta para a página 1 ao mudar filtros, busca, ordenação ou itens por página
  useEffect(() => {
    setPagina(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca, statusFiltro, agenteFiltro, prioridadeFiltro, periodoFiltro, tipoFiltro, classificacaoFiltro, grupoFiltro, departamentoFiltro, empresaFiltro, tecnicoFiltro, ordenarPor, ordemDesc, porPagina])

  const filtrosAtivos = [
    statusFiltro !== 'ABERTOS',
    agenteFiltro !== 'TODOS',
    prioridadeFiltro !== 'TODAS',
    periodoFiltro !== 'TODOS',
    tipoFiltro !== 'TODOS',
    classificacaoFiltro !== 'TODAS',
    grupoFiltro !== 'TODOS',
    departamentoFiltro !== 'TODOS',
    empresaFiltro !== 'TODAS',
    tecnicoFiltro !== 'TODOS'
  ].filter(Boolean).length

  const limparFiltros = () => {
    setStatusFiltro('ABERTOS')
    setAgenteFiltro('TODOS')
    setPrioridadeFiltro('TODAS')
    setPeriodoFiltro('TODOS')
    setTipoFiltro('TODOS')
    setClassificacaoFiltro('TODAS')
    setGrupoFiltro('TODOS')
    setDepartamentoFiltro('TODOS')
    setEmpresaFiltro('TODAS')
    setTecnicoFiltro('TODOS')
  }



  const naoResolvidos = tickets.filter(t => t.status !== 'Resolvido' && t.status !== 'Fechado').length

  // Mapa contato_id -> nome da empresa (via cliente vinculado ou empresa_nome livre)
  const empresaPorContato = useMemo(() => {
    const mapa = new Map<string, string>()
    contatos.forEach(ct => {
      const nome = ct.empresa_id
        ? (clientes.find(c => c.id === ct.empresa_id)?.nome_empresa || ct.empresa_nome)
        : ct.empresa_nome
      if (nome) mapa.set(ct.id, nome)
    })
    return mapa
  }, [contatos, clientes])

  // Retorna o nome da empresa a exibir para um ticket (se houver contato com empresa)
  const empresaDoTicket = (t: Ticket): string | null => {
    if (t.contato_id && empresaPorContato.has(t.contato_id)) return empresaPorContato.get(t.contato_id)!
    return null
  }

  // Valores distintos de "tipo" dos clientes + "Mantran" (funcionários) para o filtro Classificação
  const classificacoesCliente = useMemo(() => {
    const set = new Set<string>()
    clientes.forEach(c => { if (c.tipo) set.add(c.tipo) })
    if (emailsFuncionarios.length) set.add('Mantran')
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [clientes, emailsFuncionarios])

  // Altera a prioridade direto no card da lista (sem abrir o chamado)
  const atualizarPrioridade = async (ticketId: string, novaPrioridade: string) => {
    const anterior = tickets.find(t => t.id === ticketId)?.prioridade
    if (anterior === novaPrioridade) return
    // Atualização otimista
    setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, prioridade: novaPrioridade } : t))
    try {
      await api.updateTicket(ticketId, { prioridade: novaPrioridade })
    } catch (err) {
      console.error('Erro ao atualizar prioridade:', err)
      // Reverte em caso de erro
      setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, prioridade: anterior || t.prioridade } : t))
      alert('Não foi possível atualizar a prioridade.')
    }
  }

  // Exporta os tickets filtrados/ordenados para Excel
  const exportar = async () => {
    try {
      const XLSX = await import('xlsx')
      const linhas = ticketsOrdenados.map(t => ({
        'Número': t.numero,
        'Assunto': t.titulo,
        'Cliente': t.cliente_nome || '',
        'E-mail': t.cliente_email || '',
        'Status': t.status,
        'Prioridade': t.prioridade,
        'Agente': t.agente_nome || '',
        'Responsável Técnico': t.tecnico_nome || '',
        'Origem': t.origem,
        'Criado em': t.created_at ? new Date(t.created_at).toLocaleString('pt-BR') : '',
        'Atualizado em': t.updated_at ? new Date(t.updated_at).toLocaleString('pt-BR') : ''
      }))
      const ws = XLSX.utils.json_to_sheet(linhas)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Tickets')
      XLSX.writeFile(wb, `tickets_${new Date().toISOString().slice(0, 10)}.xlsx`)
    } catch (err) {
      console.error('Erro ao exportar tickets:', err)
      alert('Erro ao exportar os tickets.')
    }
  }

  // ---- Seleção individual e mestre ----
  const alternarSelecao = (id: string) => {
    setSelecionados(prev => {
      const novo = new Set(prev)
      if (novo.has(id)) novo.delete(id); else novo.add(id)
      return novo
    })
  }

  const todosPaginaSelecionados = useMemo(() => {
    if (ticketsPagina.length === 0) return false
    return ticketsPagina.every(t => selecionados.has(t.id))
  }, [ticketsPagina, selecionados])

  const algunsPaginaSelecionados = useMemo(() => {
    if (todosPaginaSelecionados) return false
    return ticketsPagina.some(t => selecionados.has(t.id))
  }, [ticketsPagina, selecionados, todosPaginaSelecionados])

  const alternarSelecionarTodosPagina = () => {
    setSelecionados(prev => {
      const novo = new Set(prev)
      if (todosPaginaSelecionados) {
        ticketsPagina.forEach(t => novo.delete(t.id))
      } else {
        ticketsPagina.forEach(t => novo.add(t.id))
      }
      return novo
    })
  }

  // ---- Ações em lote ----
  const executarAtribuirEmMassa = async () => {
    if (selecionados.size === 0) return
    if (atribuirAgenteId === 'MANTER' && atribuirTecnicoId === 'MANTER') {
      alert('Selecione ao menos um Agente ou Técnico para atualizar.')
      return
    }
    setAtribuindo(true)
    try {
      const updates: Partial<Ticket> = {}
      if (atribuirAgenteId !== 'MANTER') {
        if (atribuirAgenteId === 'NENHUM') {
          updates.agente_id = null
          updates.agente_nome = null
        } else {
          const ag = agentes.find(a => a.id === atribuirAgenteId)
          if (ag) {
            updates.agente_id = ag.id
            updates.agente_nome = ag.nome || ag.login
          }
        }
      }
      if (atribuirTecnicoId !== 'MANTER') {
        if (atribuirTecnicoId === 'NENHUM') {
          updates.tecnico_id = null
          updates.tecnico_nome = null
        } else {
          const tec = tecnicos.find(t => t.id === atribuirTecnicoId)
          if (tec) {
            updates.tecnico_id = tec.id
            updates.tecnico_nome = tec.nome || tec.login
          }
        }
      }

      for (const id of Array.from(selecionados)) {
        await api.updateTicket(id, updates)
      }

      setAtribuirModalAberto(false)
      setSelecionados(new Set())
      await fetchTickets()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao atribuir tickets: ' + (err.message || 'Desconhecido'))
    } finally {
      setAtribuindo(false)
    }
  }

  const confirmarFecharSelecionados = async () => {
    if (selecionados.size === 0) return
    const conf = confirm(`Deseja realmente marcar ${selecionados.size} chamado(s) como Fechado?`)
    if (!conf) return
    setLoading(true)
    try {
      for (const id of Array.from(selecionados)) {
        await api.updateTicket(id, { status: 'Fechado' })
      }
      setSelecionados(new Set())
      await fetchTickets()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao fechar tickets: ' + (err.message || 'Desconhecido'))
    } finally {
      setLoading(false)
    }
  }

  const executarAtualizacaoEmMassa = async () => {
    if (selecionados.size === 0) return
    const updates: Partial<Ticket> = {}

    if (massaStatus) updates.status = massaStatus
    if (massaPrioridade) updates.prioridade = massaPrioridade

    if (massaAgenteId) {
      if (massaAgenteId === 'NENHUM') {
        updates.agente_id = null
        updates.agente_nome = null
      } else {
        const ag = agentes.find(a => a.id === massaAgenteId)
        if (ag) {
          updates.agente_id = ag.id
          updates.agente_nome = ag.nome || ag.login
        }
      }
    }

    if (massaTecnicoId) {
      if (massaTecnicoId === 'NENHUM') {
        updates.tecnico_id = null
        updates.tecnico_nome = null
      } else {
        const tec = tecnicos.find(t => t.id === massaTecnicoId)
        if (tec) {
          updates.tecnico_id = tec.id
          updates.tecnico_nome = tec.nome || tec.login
        }
      }
    }

    if (massaTipoId) updates.tipo_id = massaTipoId
    if (massaGrupoId) updates.grupo_id = massaGrupoId
    if (massaDepartamentoId) updates.departamento_id = massaDepartamentoId

    if (Object.keys(updates).length === 0) {
      alert('Selecione pelo menos um campo para atualizar.')
      return
    }

    setAtualizandoMassa(true)
    try {
      for (const id of Array.from(selecionados)) {
        await api.updateTicket(id, updates)
      }
      setMassaModalAberto(false)
      setSelecionados(new Set())
      await fetchTickets()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao atualizar tickets em massa: ' + (err.message || 'Desconhecido'))
    } finally {
      setAtualizandoMassa(false)
    }
  }

  const abrirMergeComSelecionados = () => {
    if (selecionados.size < 2) {
      alert('Selecione pelo menos 2 chamados para mesclar.')
      return
    }
    const sel = tickets.filter(t => selecionados.has(t.id))
    const principal = [...sel].sort((a, b) => (a.numero || 0) - (b.numero || 0))[0]
    setMergeListaPrincipalId(principal?.id || '')
    setMergeListaAddCc(false)
    setMergeListaAberto(true)
  }

  const executarExcluirSelecionados = async () => {
    if (selecionados.size === 0) return
    setExcluindoEmLote(true)
    try {
      for (const id of Array.from(selecionados)) {
        await api.deleteTicket(id)
      }
      setConfirmExcluirAberto(false)
      setSelecionados(new Set())
      await fetchTickets()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao excluir tickets: ' + (err.message || 'Desconhecido'))
    } finally {
      setExcluindoEmLote(false)
    }
  }

  const marcarSelecionadosComoSpam = async () => {
    if (selecionados.size === 0) return
    const conf = confirm(`Deseja mover ${selecionados.size} chamado(s) para SPAM e fechar?`)
    if (!conf) return
    setLoading(true)
    try {
      for (const id of Array.from(selecionados)) {
        const t = tickets.find(x => x.id === id)
        const tagsAtual = t?.tags ? t.tags.split(',').map(s => s.trim()).filter(Boolean) : []
        if (!tagsAtual.includes('SPAM')) tagsAtual.push('SPAM')
        await api.updateTicket(id, { status: 'Fechado', tags: tagsAtual.join(', ') })
      }
      setSelecionados(new Set())
      await fetchTickets()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao marcar como SPAM: ' + (err.message || 'Desconhecido'))
    } finally {
      setLoading(false)
    }
  }

  const executarMergeLista = async () => {
    const sel = tickets.filter(t => selecionados.has(t.id))
    const principal = sel.find(t => t.id === mergeListaPrincipalId)
    const secundarios = sel.filter(t => t.id !== mergeListaPrincipalId)
    if (!principal || secundarios.length === 0) {
      alert('Selecione o chamado principal e ao menos um secundário.')
      return
    }
    const user = getLoggedUser()
    setMesclandoLista(true)
    try {
      await api.mergeTickets(principal.id, secundarios.map(t => t.id), {
        usuarioId: user?.id || null,
        usuarioNome: user?.nome || user?.login || 'Usuário',
        adicionarCcSecundarios: mergeListaAddCc
      })
      setMergeListaAberto(false)
      setSelecionados(new Set())
      await fetchTickets()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao mesclar: ' + (err.message || 'Desconhecido'))
    } finally {
      setMesclandoLista(false)
    }
  }

  if (novoAberto) {
    return (
      <NovoTicketTela
        agentes={agentes}
        tecnicos={tecnicos}
        clientes={clientes}
        leoEmpresas={leoEmpresas}
        contatos={contatos}
        cadastros={cadastros}
        onVoltar={() => setNovoAberto(false)}
        onCreated={() => { setNovoAberto(false); fetchTickets() }}
      />
    )
  }

  if (selecionadoId) {
    return (
      <TicketDetalhe
        ticketId={selecionadoId}
        agentes={agentes}
        tecnicos={tecnicos}
        clientes={clientes}
        leoEmpresas={leoEmpresas}
        contatos={contatos}
        emailsFuncionarios={emailsFuncionarios}
        cadastros={cadastros}
        onVoltar={() => {
          setSelecionadoId(null)
          navigate('/tickets')
          fetchTickets()
        }}
        onProximo={() => {
          // Remove imediatamente o chamado recém-encerrado da lista de abertos em memória
          // para nunca voltar nele mesmo ao encerrar vários chamados seguidos rapidamente.
          setTickets(prev => prev.map(t => t.id === selecionadoId ? { ...t, status: 'Fechado' } : t))
          // Abre o próximo chamado em aberto na sequência da lista; se não houver, volta à lista
          const abertos = ticketsOrdenados.filter(t => t.id !== selecionadoId && t.status !== 'Resolvido' && t.status !== 'Fechado')
          const idxAtual = ticketsOrdenados.findIndex(t => t.id === selecionadoId)
          // Procura o próximo (depois do atual) que esteja em aberto
          let proximo = ticketsOrdenados.slice(idxAtual + 1).find(t => t.id !== selecionadoId && t.status !== 'Resolvido' && t.status !== 'Fechado')
          // Se não houver depois, pega o primeiro em aberto diferente do atual
          if (!proximo) proximo = abertos[0]
          if (proximo) {
            setSelecionadoId(proximo.id)
            navigate(`/tickets/${proximo.numero}`)
          } else {
            setSelecionadoId(null)
            navigate('/tickets')
          }
          fetchTickets(true)
        }}
        onChange={() => fetchTickets(true)}
      />
    )
  }

  return (
    <div className="text-slate-800 h-full flex flex-col min-h-0 relative">
      {/* Barra flutuante de navegação (estilo Freshdesk) */}
      <TicketsNavRail
        aberto={railAberto}
        onToggle={() => setRailAberto(v => !v)}
        view={view}
        onSelect={v => { setView(v); setRailAberto(false) }}
      />

      {view === 'painel' ? (
        <PainelControleView tickets={tickets} agentes={agentes} tecnicos={tecnicos} loading={loading} />
      ) : view === 'contatos' ? (
        <ContatosView clientes={clientes} leoEmpresas={leoEmpresas} grupos={cadastros.grupos} emailsFuncionarios={emailsFuncionarios} somenteNovosInicial={searchParams.get('novos') === '1'} onChange={() => api.getContatos().then(cs => setContatos(cs || [])).catch(() => {})} />
      ) : view === 'empresas' ? (
        <EmpresasView
          clientes={clientes}
          leoEmpresas={leoEmpresas}
          contatos={contatos}
          tickets={tickets}
          emailsFuncionarios={emailsFuncionarios}
          grupos={cadastros.grupos}
          onChangeClientes={() => api.getClientes().then(cs => setClientes(cs || [])).catch(() => {})}
          onChangeLeo={() => api.getLeoEmpresas().then(es => setLeoEmpresas(es || [])).catch(() => {})}
          onChangeContatos={() => api.getContatos().then(cs => setContatos(cs || [])).catch(() => {})}
        />
      ) : view === 'admin' ? (
        <AdminCadastrosView cadastros={cadastros} onChange={() => api.getTicketCadastros().then(setCadastros).catch(() => {})} />
      ) : (
      <div className={clsx(
        'w-full min-w-0 flex flex-col flex-1 min-h-0 transition-all duration-200',
        railAberto ? 'max-w-7xl mx-auto' : 'max-w-none pl-12'
      )}>
        {/* Topo fixo: header + busca */}
        <div className="shrink-0 space-y-4 pb-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
              <TicketIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2">
                <span>Tickets</span>
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500">{naoResolvidos} chamado(s) em aberto</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNovoAberto(true)}
              className="py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-brand-600 hover:bg-brand-700 text-white shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Novo Ticket</span>
            </button>
          </div>
        </div>

        {/* Busca */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Pesquisar por título, cliente ou número..."
            value={busca}
            onChange={e => setBusca(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500 shadow-sm"
          />
        </div>
        </div>
        {/* Fim do topo fixo */}

        {/* Conteúdo: lista + painel de filtros (ocupa o resto da altura, cada um com scroll próprio) */}
        <div className="flex flex-col lg:flex-row gap-4 items-stretch flex-1 min-h-0">
          {/* Lista de cards */}
          <div className="flex-1 min-w-0 w-full flex flex-col min-h-0">
            {/* Barra de ações / seleção / ordenação / paginação estilo Freshdesk */}
            <div className="flex items-center gap-2 sm:gap-3 mb-2.5 text-xs shrink-0 flex-wrap sm:flex-nowrap justify-between bg-white p-2 sm:p-2.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                {/* Checkbox mestre (selecionar todos) */}
                <button
                  type="button"
                  onClick={alternarSelecionarTodosPagina}
                  title={todosPaginaSelecionados ? 'Desmarcar todos' : 'Selecionar todos da página'}
                  className={clsx(
                    'w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all cursor-pointer shadow-2xs',
                    todosPaginaSelecionados
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : algunsPaginaSelecionados
                      ? 'bg-blue-100 border-blue-400 text-blue-700'
                      : 'bg-white border-slate-300 hover:border-blue-400'
                  )}
                >
                  {todosPaginaSelecionados ? (
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  ) : algunsPaginaSelecionados ? (
                    <Minus className="w-3.5 h-3.5 stroke-[3]" />
                  ) : null}
                </button>

                {/* Ações quando 1 ou mais tickets estão selecionados */}
                {selecionados.size > 0 ? (
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    {/* Atribuir */}
                    <button
                      type="button"
                      onClick={() => setAtribuirModalAberto(true)}
                      className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 shadow-xs transition-colors cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5 text-slate-500" />
                      <span>Atribuir</span>
                    </button>

                    {/* Fechar */}
                    <button
                      type="button"
                      onClick={confirmarFecharSelecionados}
                      className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 shadow-xs transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>Fechar</span>
                    </button>

                    {/* Atualização em massa */}
                    <button
                      type="button"
                      onClick={() => setMassaModalAberto(true)}
                      className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 shadow-xs transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                      <span>Atualização em massa</span>
                    </button>

                    {/* Mesclar */}
                    <button
                      type="button"
                      onClick={abrirMergeComSelecionados}
                      className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 shadow-xs transition-colors cursor-pointer"
                    >
                      <GitMerge className="w-3.5 h-3.5 text-slate-500" />
                      <span>Mesclar</span>
                    </button>

                    {/* 3 pontinhos */}
                    <div className="relative" ref={menuMaisRef}>
                      <button
                        type="button"
                        onClick={() => setMenuMaisAberto(v => !v)}
                        title="Mais opções"
                        className="w-8 h-8 flex items-center justify-center rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 shadow-xs transition-colors cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4 text-slate-500" />
                      </button>

                      {menuMaisAberto && (
                        <div className="absolute left-0 top-full mt-1.5 w-40 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-30">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuMaisAberto(false)
                              setConfirmExcluirAberto(true)
                            }}
                            className="w-full text-left px-3.5 py-2 text-xs font-semibold flex items-center gap-2 text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                            <span>Excluir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuMaisAberto(false)
                              marcarSelecionadosComoSpam()
                            }}
                            className="w-full text-left px-3.5 py-2 text-xs font-semibold flex items-center gap-2 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                          >
                            <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                            <span>SPAM</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <span className="text-[11px] font-semibold text-slate-400 ml-1">
                      ({selecionados.size})
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-slate-500">Ordenar por:</span>
                    <select
                      value={ordenarPor}
                      onChange={e => setOrdenarPor(e.target.value as any)}
                      className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 font-semibold focus:outline-none focus:border-brand-500"
                    >
                      <option value="created_at">Data de criação</option>
                      <option value="updated_at">Última modificação</option>
                      <option value="prioridade">Prioridade</option>
                      <option value="status">Status</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setOrdemDesc(v => !v)}
                      title={ordemDesc ? 'Decrescente' : 'Crescente'}
                      className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-slate-600 font-semibold hover:border-brand-400 hover:text-brand-600 transition-colors flex items-center gap-1"
                    >
                      {ordemDesc ? <ArrowDown className="w-3.5 h-3.5" /> : <ArrowUp className="w-3.5 h-3.5" />}
                      <span className="hidden sm:inline">{ordemDesc ? 'Desc' : 'Asc'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Lado direito: Exportar + Paginação estilo imagem */}
              <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={exportar}
                  className="py-1.5 px-3 flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 shadow-xs transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Exportar</span>
                </button>

                <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                  <span>
                    {totalRegistros === 0 ? '0 de 0' : `${inicio + 1} - ${Math.min(inicio + porPagina, totalRegistros)} de ${totalRegistros}`}
                  </span>
                  <div className="flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden shadow-xs">
                    <button
                      type="button"
                      disabled={paginaAtual <= 1}
                      onClick={() => setPagina(p => Math.max(1, p - 1))}
                      className="p-1 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent text-slate-600 transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="w-[1px] h-3.5 bg-slate-200" />
                    <button
                      type="button"
                      disabled={paginaAtual >= totalPaginas}
                      onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))}
                      className="p-1 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent text-slate-600 transition-colors cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4 -rotate-90" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Área rolável dos cards */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-clean">
            {loading ? (
              <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando tickets...</div>
            ) : ticketsFiltrados.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500 space-y-2 shadow-sm">
                <TicketIcon className="w-10 h-10 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-700">Nenhum ticket encontrado</h3>
                <p className="text-xs text-slate-400">Crie um novo ticket ou ajuste os filtros.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {ticketsPagina.map(t => {
                  const isNovo = !t.lido
                  const selecionado = selecionados.has(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelecionadoId(t.id); navigate(`/tickets/${t.numero}`)
                      }}
                      className={clsx(
                        'w-full text-left bg-white border rounded-xl px-4 py-3.5 flex items-center gap-3.5 transition-all hover:shadow-md hover:border-brand-300 shadow-xs cursor-pointer',
                        selecionado ? 'border-blue-400 ring-2 ring-blue-100 bg-blue-50/15' : isNovo ? 'border-brand-200' : 'border-slate-200'
                      )}
                    >
                      {/* Checkbox de seleção estilo Freshdesk */}
                      <span
                        role="checkbox"
                        aria-checked={selecionado}
                        onClick={e => {
                          e.stopPropagation()
                          alternarSelecao(t.id)
                        }}
                        className={clsx(
                          'w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 transition-all cursor-pointer shadow-2xs',
                          selecionado ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 hover:border-blue-400'
                        )}
                      >
                        {selecionado && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>

                      {/* Avatar cliente */}
                      <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-sm font-bold text-slate-500 uppercase shrink-0">
                        {(t.cliente_nome || '?').charAt(0)}
                      </div>

                      {/* Info principal */}
                      <div className="min-w-0 flex-1">
                        {/* Tags no topo do card */}
                        {t.tags && (
                          <div className="flex flex-wrap gap-1 mb-1">
                            {t.tags.split(',').map(tag => tag.trim()).filter(Boolean).map(tag => (
                              <span key={tag} className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600">
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-2 flex-wrap">
                          {isNovo && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-brand-100 text-brand-700 border border-brand-200">
                              Novo
                            </span>
                          )}
                          <span
                            title={t.titulo}
                            className={clsx('text-sm truncate', isNovo ? 'font-black text-slate-900' : 'font-semibold text-slate-700')}
                          >
                            {t.titulo}
                          </span>
                          <span className="text-xs font-bold text-brand-600 font-mono shrink-0">#{t.numero}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                          <span className="truncate">
                            {t.cliente_nome || 'Sem cliente'}
                            {empresaDoTicket(t) && <span className="text-slate-400"> ({empresaDoTicket(t)})</span>}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 shrink-0"><Clock className="w-3 h-3" />{tempoRelativo(t.created_at)}</span>
                        </div>
                      </div>

                      {/* Lado direito: prioridade, agente, status */}
                      <div className="hidden sm:flex flex-col items-end gap-1 shrink-0 text-[11px]">
                        <span
                          className="flex items-center gap-1.5 text-slate-500 rounded-md hover:bg-slate-100 pl-1.5 transition-colors"
                          onClick={e => e.stopPropagation()}
                        >
                          <span className={clsx('w-2 h-2 rounded-full shrink-0', PRIORIDADE_DOT[t.prioridade] || 'bg-slate-400')} />
                          <select
                            value={t.prioridade}
                            onChange={e => atualizarPrioridade(t.id, e.target.value)}
                            title="Alterar prioridade"
                            className="bg-transparent text-[11px] text-slate-500 font-medium focus:outline-none cursor-pointer py-0.5 pr-1 -ml-0.5 rounded"
                          >
                            {PRIORIDADE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                          </select>
                        </span>
                        <span className="flex items-center gap-1 text-slate-500">
                          <User className="w-3 h-3" />
                          {t.agente_nome || 'Sem agente'}
                        </span>
                      </div>
                      <span className={clsx('text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0', STATUS_CLASSES_LIGHT[t.status] || 'bg-slate-100 text-slate-600 border-slate-300')}>
                        {t.status}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            </div>
            {/* Fim da área rolável dos cards */}

            {/* Paginação (fixa no rodapé da lista) */}
            {!loading && totalRegistros > 0 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 mt-1 text-xs shrink-0 border-t border-slate-200">
                <div className="flex items-center gap-2 text-slate-500">
                  <span>Mostrando</span>
                  <select
                    value={porPagina}
                    onChange={e => setPorPagina(Number(e.target.value))}
                    className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-700 font-semibold focus:outline-none focus:border-brand-500"
                  >
                    <option value={30}>30 / página</option>
                    <option value={50}>50 / página</option>
                    <option value={100}>100 / página</option>
                  </select>
                  <span>
                    {inicio + 1}–{Math.min(inicio + porPagina, totalRegistros)} de {totalRegistros}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPagina(p => Math.max(1, p - 1))}
                    disabled={paginaAtual <= 1}
                    className="w-8 h-8 flex items-center justify-center rounded-lg bg-white border border-slate-300 text-slate-600 hover:border-brand-400 hover:text-brand-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    ‹
                  </button>
                  {Array.from({ length: totalPaginas }, (_, i) => i + 1)
                    .filter(n => n === 1 || n === totalPaginas || Math.abs(n - paginaAtual) <= 1)
                    .reduce((acc: (number | '...')[], n, idx, arr) => {
                      if (idx > 0 && n - (arr[idx - 1] as number) > 1) acc.push('...')
                      acc.push(n)
                      return acc
                    }, [])
                    .map((n, i) => n === '...' ? (
                      <span key={`e${i}`} className="w-8 h-8 flex items-center justify-center text-slate-400">…</span>
                    ) : (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setPagina(n as number)}
                        className={clsx(
                          'w-8 h-8 flex items-center justify-center rounded-lg border font-bold transition-colors',
                          n === paginaAtual
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-white border-slate-300 text-slate-600 hover:border-brand-400 hover:text-brand-600'
                        )}
                      >
                        {n}
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))}
                    disabled={paginaAtual >= totalPaginas}
                    className="w-8 h-8 flex items-center justify-center rounded-lg bg-white border border-slate-300 text-slate-600 hover:border-brand-400 hover:text-brand-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    ›
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Painel de Filtros (estilo Freshdesk) — scroll próprio */}
          <aside className="w-full lg:w-72 shrink-0 bg-white border border-slate-200 rounded-2xl shadow-sm p-4 lg:self-stretch lg:overflow-y-auto scrollbar-clean">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider">Filtros</h3>
              {filtrosAtivos > 0 && (
                <button
                  type="button"
                  onClick={limparFiltros}
                  className="text-[11px] font-bold text-brand-600 hover:text-brand-700 cursor-pointer"
                >
                  Limpar ({filtrosAtivos})
                </button>
              )}
            </div>

            <div className="space-y-3.5">
              {/* Status */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Status</label>
                <select
                  value={statusFiltro}
                  onChange={e => setStatusFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="ABERTOS">Em aberto (padrão)</option>
                  <option value="TODOS">Qualquer status</option>
                  {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              {/* Agente */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Agente</label>
                <select
                  value={agenteFiltro}
                  onChange={e => setAgenteFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODOS">Qualquer agente</option>
                  <option value="SEM_AGENTE">⚠️ Sem agente</option>
                  {agentes.map(a => <option key={a.id} value={a.nome}>{a.nome}</option>)}
                </select>
              </div>

              {/* Prioridade */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Prioridade</label>
                <select
                  value={prioridadeFiltro}
                  onChange={e => setPrioridadeFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODAS">Qualquer prioridade</option>
                  {PRIORIDADE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>

              {/* Responsável Técnico */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Responsável (Técnico)</label>
                <select
                  value={tecnicoFiltro}
                  onChange={e => setTecnicoFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODOS">Qualquer técnico</option>
                  <option value="SEM_TECNICO">⚠️ Sem técnico</option>
                  {tecnicos.map(t => <option key={t.id} value={t.nome}>{t.nome}</option>)}
                </select>
              </div>

              {/* Empresa (Cliente) — autocomplete */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Empresa</label>
                <input
                  type="text"
                  list="lista-empresas-filtro"
                  value={empresaFiltro === 'TODAS' ? '' : empresaFiltro}
                  onChange={e => setEmpresaFiltro(e.target.value.trim() === '' ? 'TODAS' : e.target.value)}
                  placeholder="Digite o nome do cliente..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 placeholder-slate-400 focus:outline-none focus:border-brand-500"
                />
                <datalist id="lista-empresas-filtro">
                  {clientes.map(c => <option key={c.id} value={c.nome_empresa} />)}
                </datalist>
              </div>

              {/* Tipo */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Tipo</label>
                <select
                  value={tipoFiltro}
                  onChange={e => setTipoFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODOS">Qualquer tipo</option>
                  {cadastros.tipos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>

              {/* Classificação */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Classificação Cliente</label>
                <select
                  value={classificacaoFiltro}
                  onChange={e => setClassificacaoFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODAS">Qualquer classificação</option>
                  {classificacoesCliente.map(tipo => <option key={tipo} value={tipo}>{tipo}</option>)}
                </select>
              </div>

              {/* Grupo */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Grupo</label>
                <select
                  value={grupoFiltro}
                  onChange={e => setGrupoFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODOS">Qualquer grupo</option>
                  {cadastros.grupos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>

              {/* Departamento */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Departamento</label>
                <select
                  value={departamentoFiltro}
                  onChange={e => setDepartamentoFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODOS">Qualquer departamento</option>
                  {cadastros.departamentos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>

              {/* Criado */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Criado</label>
                <select
                  value={periodoFiltro}
                  onChange={e => setPeriodoFiltro(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="TODOS">A qualquer momento</option>
                  <option value="HOJE">Hoje</option>
                  <option value="7">Últimos 7 dias</option>
                  <option value="30">Últimos 30 dias</option>
                </select>
              </div>


            </div>
          </aside>
        </div>
      </div>
      )}

      {/* ===== Modal: confirmar mesclagem em lote (escolher principal) ===== */}
      {mergeListaAberto && (() => {
        const sel = tickets.filter(t => selecionados.has(t.id))
        return (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4" onClick={() => !mesclandoLista && setMergeListaAberto(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex items-center gap-2 p-5 border-b border-slate-200 shrink-0">
                <GitMerge className="w-5 h-5 text-brand-600" />
                <h2 className="text-base font-bold text-slate-900">Mesclar {sel.length} chamados</h2>
                <button onClick={() => !mesclandoLista && setMergeListaAberto(false)} className="ml-auto text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-3 overflow-y-auto scrollbar-clean flex-1 min-h-0">
                <p className="text-xs text-slate-500">Selecione o chamado <b>principal</b>. Os demais serão fechados e suas interações movidas para ele.</p>
                {sel.map(t => {
                  const ehPrincipal = t.id === mergeListaPrincipalId
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setMergeListaPrincipalId(t.id)}
                      className={clsx('w-full flex items-center gap-2 p-3 rounded-xl border text-left transition-colors cursor-pointer', ehPrincipal ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200 bg-white hover:border-slate-300')}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block text-[11px] text-slate-400 font-mono">#{t.numero}</span>
                        <span className="block text-sm font-bold text-brand-700 truncate">{t.titulo}</span>
                        <span className="block text-[11px] text-slate-500 truncate">{t.cliente_nome || ''} • {t.status}</span>
                      </div>
                      <span className={clsx('flex flex-col items-center gap-0.5 shrink-0', ehPrincipal ? 'text-brand-600' : 'text-slate-300')}>
                        <BadgeCheck className="w-5 h-5" />
                        {ehPrincipal && <span className="text-[9px] font-bold">Principal</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center gap-3 p-4 border-t border-slate-200 shrink-0">
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer mr-auto">
                  <input type="checkbox" checked={mergeListaAddCc} onChange={e => setMergeListaAddCc(e.target.checked)} className="w-4 h-4 accent-brand-600" />
                  Adicionar destinatários dos secundários no Cc
                </label>
                <button type="button" onClick={() => setMergeListaAberto(false)} className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-sm font-bold hover:bg-slate-50 cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={executarMergeLista}
                  disabled={mesclandoLista}
                  className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
                >
                  {mesclandoLista ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitMerge className="w-4 h-4" />}
                  {mesclandoLista ? 'Mesclando...' : 'Mesclar'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ===== Modal: Atribuir selecionados em lote ===== */}
      {atribuirModalAberto && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4" onClick={() => !atribuindo && setAtribuirModalAberto(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 p-5 border-b border-slate-200 shrink-0">
              <User className="w-5 h-5 text-brand-600" />
              <h2 className="text-base font-bold text-slate-900">Atribuir {selecionados.size} chamado(s)</h2>
              <button onClick={() => !atribuindo && setAtribuirModalAberto(false)} className="ml-auto text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Agente Responsável</label>
                <select
                  value={atribuirAgenteId}
                  onChange={e => setAtribuirAgenteId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="MANTER">(Manter como está)</option>
                  <option value="NENHUM">Sem agente</option>
                  {agentes.map(a => (
                    <option key={a.id} value={a.id}>{a.nome || a.login}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Responsável Técnico</label>
                <select
                  value={atribuirTecnicoId}
                  onChange={e => setAtribuirTecnicoId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                >
                  <option value="MANTER">(Manter como está)</option>
                  <option value="NENHUM">Sem técnico</option>
                  {tecnicos.map(t => (
                    <option key={t.id} value={t.id}>{t.nome || t.login}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 p-4 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setAtribuirModalAberto(false)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executarAtribuirEmMassa}
                disabled={atribuindo}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                {atribuindo ? <Loader2 className="w-4 h-4 animate-spin" /> : <User className="w-4 h-4" />}
                <span>{atribuindo ? 'Atribuindo...' : 'Salvar Atribuição'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Modal: Atualização em massa ===== */}
      {massaModalAberto && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4" onClick={() => !atualizandoMassa && setMassaModalAberto(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 p-5 border-b border-slate-200 shrink-0">
              <RefreshCw className="w-5 h-5 text-brand-600" />
              <h2 className="text-base font-bold text-slate-900">Atualização em Massa ({selecionados.size} chamados)</h2>
              <button onClick={() => !atualizandoMassa && setMassaModalAberto(false)} className="ml-auto text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 overflow-y-auto scrollbar-clean flex-1">
              <p className="text-xs text-slate-500">Selecione os campos que deseja alterar nos {selecionados.size} chamados selecionados. Os campos deixados como "(Manter atual)" não serão alterados.</p>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={massaStatus}
                    onChange={e => setMassaStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Prioridade</label>
                  <select
                    value={massaPrioridade}
                    onChange={e => setMassaPrioridade(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    {PRIORIDADE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Agente Responsável</label>
                  <select
                    value={massaAgenteId}
                    onChange={e => setMassaAgenteId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    <option value="NENHUM">Sem agente</option>
                    {agentes.map(a => <option key={a.id} value={a.id}>{a.nome || a.login}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Responsável Técnico</label>
                  <select
                    value={massaTecnicoId}
                    onChange={e => setMassaTecnicoId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    <option value="NENHUM">Sem técnico</option>
                    {tecnicos.map(t => <option key={t.id} value={t.id}>{t.nome || t.login}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tipo</label>
                  <select
                    value={massaTipoId}
                    onChange={e => setMassaTipoId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    {cadastros.tipos.map(tp => <option key={tp.id} value={tp.id}>{tp.nome}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Grupo</label>
                  <select
                    value={massaGrupoId}
                    onChange={e => setMassaGrupoId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    {cadastros.grupos.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Departamento</label>
                  <select
                    value={massaDepartamentoId}
                    onChange={e => setMassaDepartamentoId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">(Manter atual)</option>
                    {cadastros.departamentos.map(d => <option key={d.id} value={d.id}>{d.nome}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 p-4 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setMassaModalAberto(false)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executarAtualizacaoEmMassa}
                disabled={atualizandoMassa}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                {atualizandoMassa ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                <span>{atualizandoMassa ? 'Atualizando...' : 'Aplicar Alterações'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Modal: Confirmação de exclusão em massa ===== */}
      {confirmExcluirAberto && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4" onClick={() => !excluindoEmLote && setConfirmExcluirAberto(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm flex flex-col p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-base font-bold text-slate-900">Excluir {selecionados.size} chamado(s)?</h3>
              <p className="text-xs text-slate-500">
                Esta ação é irreversível e excluirá permanentemente todos os tickets selecionados, incluindo histórico e mensagens.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmExcluirAberto(false)}
                className="flex-1 py-2 px-3 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executarExcluirSelecionados}
                disabled={excluindoEmLote}
                className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                {excluindoEmLote ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                <span>{excluindoEmLote ? 'Excluindo...' : 'Sim, Excluir'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

// ============================================================
// Portal do Cliente: vê e responde apenas os próprios chamados
// ============================================================
function ClientePortalTickets({ email, nome }: { email: string; nome: string }) {
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [loading, setLoading] = useState(true)
  const [busca, setBusca] = useState('')
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null)
  const [novoAberto, setNovoAberto] = useState(false)
  // Formulário de novo chamado
  const [novoAssunto, setNovoAssunto] = useState('')
  const [novoDescricao, setNovoDescricao] = useState('')
  const [salvandoNovo, setSalvandoNovo] = useState(false)

  const carregar = async () => {
    setLoading(true)
    try {
      const data = await api.getTicketsDoCliente(email)
      setTickets(data)
      // Abre direto o chamado pela rota /tickets/<numero> ou pelos parâmetros ?chamado=/?numero=/?id=
      const params = new URLSearchParams(window.location.search)
      const idParam = params.get('id')
      const matchRota = window.location.pathname.match(/\/tickets\/(\d+)/)
      const numParam = (matchRota ? matchRota[1] : null) || params.get('chamado') || params.get('numero')
      if (idParam) {
        setSelecionadoId(idParam)
      } else if (numParam) {
        const alvo = data.find(t => String(t.numero) === numParam)
        if (alvo) setSelecionadoId(alvo.id)
      }
    } catch (err) {
      console.error('Erro ao carregar meus chamados:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { carregar() }, [email])

  const criarChamado = async () => {
    if (!novoAssunto.trim()) { alert('Informe o assunto do chamado.'); return }
    if (!novoDescricao.trim()) { alert('Descreva o seu chamado.'); return }
    setSalvandoNovo(true)
    try {
      const novo = await api.createTicket({
        titulo: novoAssunto.trim(),
        descricao: novoDescricao.trim(),
        cliente_nome: nome || email,
        cliente_email: email,
        origem: 'portal_cliente',
        status: 'Novo',
        prioridade: 'Média'
      })
      // Notifica os agentes do sistema
      await api.createNotificacao({
        titulo: `🎫 Novo chamado de ${nome || email}`,
        mensagem: `${nome || email} abriu um chamado pelo portal: "${novoAssunto.trim()}".`,
        tipo: 'ticket',
        dados_extras: {
          ticket_id: novo.id,
          ticket_numero: novo.numero,
          cliente_nome: nome || email,
          modulo: 'tickets'
        }
      }).catch(() => {})
      // Envia confirmação de abertura ao cliente (com o número do chamado)
      if (novo?.numero) {
        const assuntoConf = `[#${novo.numero}] ${novoAssunto.trim()}`
        const linkChamado = `${window.location.origin}/tickets/${novo.numero}`
        const htmlConf = `
          <div style="font-family:Arial,Helvetica,sans-serif;color:#334155;line-height:1.6;max-width:600px">
            <p>Olá,</p>
            <p>Recebemos a sua solicitação e abrimos o chamado abaixo. Nossa equipe irá atendê-lo em breve.</p>
            <div style="margin:20px 0;padding:16px 18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px">
              <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:#94a3b8;font-weight:bold">Número do chamado</p>
              <p style="margin:0 0 12px;font-size:20px;font-weight:bold;color:#dc2626">#${novo.numero}</p>
              <p style="margin:0 0 14px;font-size:14px;color:#334155">${novoAssunto.trim()}</p>
              <a href="${linkChamado}" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:10px 18px;border-radius:10px">
                Acompanhar meu chamado
              </a>
            </div>
            <p style="font-size:13px;color:#64748b">Guarde este número para acompanhar o seu atendimento. Você pode responder a este e-mail (mantendo o assunto com o #${novo.numero}) ou acompanhar pelo portal no link acima.</p>
          </div>`
        api.enviarEmail({
          para: email,
          assunto: assuntoConf,
          html: htmlConf,
          texto: `Recebemos a sua solicitação e abrimos o chamado #${novo.numero} - ${novoAssunto.trim()}. Acompanhe pelo portal: ${linkChamado} . Guarde este número para acompanhar o atendimento.`
        }).catch(() => {})
      }
      setNovoAssunto('')
      setNovoDescricao('')
      setNovoAberto(false)
      await carregar()
      alert('Chamado aberto com sucesso! Nossa equipe irá atendê-lo em breve.')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao abrir o chamado: ' + (err.message || 'Desconhecido'))
    } finally {
      setSalvandoNovo(false)
    }
  }

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    if (!termo) return tickets
    return tickets.filter(t =>
      (t.titulo || '').toLowerCase().includes(termo) ||
      String(t.numero).includes(termo)
    )
  }, [tickets, busca])

  if (selecionadoId) {
    return (
      <ClientePortalDetalhe
        ticketId={selecionadoId}
        clienteNome={nome}
        clienteEmail={email}
        onVoltar={() => { setSelecionadoId(null); carregar() }}
      />
    )
  }

  return (
    <div className="text-slate-800 h-full flex flex-col min-h-0">
      <div className="max-w-4xl mx-auto w-full min-w-0 flex flex-col flex-1 min-h-0">
        {/* Topo */}
        <div className="shrink-0 space-y-4 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
                <TicketIcon className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight">Meus Chamados</h1>
                <p className="text-[11px] sm:text-xs text-slate-500">{tickets.length} chamado(s) · {email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNovoAberto(true)}
              className="py-2 px-4 flex items-center justify-center gap-2 text-sm font-bold rounded-xl bg-brand-600 hover:bg-brand-700 text-white shadow-sm transition-colors cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Abrir Chamado</span>
            </button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Pesquisar por título ou número..."
              value={busca}
              onChange={e => setBusca(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500 shadow-sm"
            />
          </div>
        </div>

        {/* Modal Novo Chamado */}
        {novoAberto && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4" onClick={() => setNovoAberto(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between p-5 border-b border-slate-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600">
                    <TicketIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-800">Abrir novo chamado</h2>
                    <p className="text-[11px] text-slate-500">Descreva sua solicitação e nossa equipe irá atendê-lo</p>
                  </div>
                </div>
                <button type="button" onClick={() => setNovoAberto(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Assunto <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={novoAssunto}
                    onChange={e => setNovoAssunto(e.target.value)}
                    placeholder="Ex: Erro ao emitir nota fiscal"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Descrição <span className="text-red-500">*</span></label>
                  <textarea
                    value={novoDescricao}
                    onChange={e => setNovoDescricao(e.target.value)}
                    placeholder="Descreva o que está acontecendo com o máximo de detalhes..."
                    rows={6}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500 resize-y"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setNovoAberto(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition-colors cursor-pointer">
                    Cancelar
                  </button>
                  <button type="button" onClick={criarChamado} disabled={salvandoNovo} className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer">
                    {salvandoNovo ? 'Abrindo...' : 'Abrir chamado'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Lista */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-clean">
          {loading ? (
            <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando seus chamados...</div>
          ) : filtrados.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500 space-y-2 shadow-sm">
              <TicketIcon className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-700">Nenhum chamado encontrado</h3>
              <p className="text-xs text-slate-400">Você ainda não possui chamados registrados.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtrados.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelecionadoId(t.id)}
                  className="w-full text-left bg-white border border-slate-200 rounded-xl px-4 py-3.5 flex items-center gap-4 transition-all hover:shadow-md hover:border-brand-300 shadow-sm cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-800 truncate">{t.titulo}</span>
                      <span className="text-xs font-bold text-brand-600 font-mono shrink-0">#{t.numero}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{tempoRelativo(t.created_at)}</span>
                    </div>
                  </div>
                  <span className={clsx('text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0', STATUS_CLASSES_LIGHT[t.status] || 'bg-slate-100 text-slate-600 border-slate-300')}>
                    {t.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// Detalhe do chamado na visão do cliente (só ver e responder; sem ferramentas de agente / anotações internas)
function ClientePortalDetalhe({ ticketId, clienteNome, clienteEmail, onVoltar }: {
  ticketId: string
  clienteNome: string
  clienteEmail: string
  onVoltar: () => void
}) {
  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [mensagens, setMensagens] = useState<TicketMensagem[]>([])
  const [anexos, setAnexos] = useState<TicketAnexo[]>([])
  const [loading, setLoading] = useState(true)
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = async () => {
    setLoading(true)
    try {
      const data = await api.getTicketById(ticketId)
      setTicket(data)
      // Cliente NÃO vê anotações internas
      setMensagens((data.mensagens || []).filter(m => m.tipo !== 'anotacao'))
      setAnexos(data.anexos || [])
    } catch (err) {
      console.error('Erro ao carregar chamado:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { carregar() }, [ticketId])

  const anexosDoTicket = anexos.filter(a => !a.mensagem_id)
  const anexosDaMensagem = (msgId: string) => anexos.filter(a => a.mensagem_id === msgId)

  const enviar = async () => {
    if (!texto.trim()) { alert('Escreva sua mensagem.'); return }
    setEnviando(true)
    try {
      await api.addTicketMensagem({
        ticket_id: ticketId,
        tipo: 'cliente',
        conteudo: texto.trim(),
        autor_nome: clienteNome || clienteEmail,
        autor_tipo: 'cliente'
      })
      // Notifica os agentes que o cliente respondeu
      if (ticket) {
        await api.createNotificacao({
          titulo: `💬 Resposta do cliente no #${ticket.numero}`,
          mensagem: `${clienteNome || clienteEmail} respondeu no chamado "${ticket.titulo}".`,
          tipo: 'ticket'
        }).catch(() => {})
      }
      setTexto('')
      await carregar()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao enviar: ' + (err.message || 'Desconhecido'))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="text-slate-800 h-full flex flex-col min-h-0">
      <div className="max-w-4xl mx-auto w-full min-w-0 flex flex-col flex-1 min-h-0">
        {/* Cabeçalho */}
        <div className="shrink-0 flex items-center gap-3 pb-4">
          <button type="button" onClick={onVoltar} className="w-9 h-9 rounded-xl bg-white border border-slate-300 flex items-center justify-center text-slate-500 hover:text-brand-600 hover:border-brand-400 transition-colors cursor-pointer shrink-0">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-black text-slate-900 truncate">{ticket?.titulo || 'Chamado'}</h1>
            {ticket && (
              <p className="text-[11px] text-slate-500">
                #{ticket.numero} · <span className={clsx('font-semibold', 'px-1.5 py-0.5 rounded border', STATUS_CLASSES_LIGHT[ticket.status] || 'bg-slate-100 text-slate-600 border-slate-300')}>{ticket.status}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-clean space-y-3">
          {loading ? (
            <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando...</div>
          ) : (
            <>
              {/* Descrição inicial */}
              {ticket?.descricao && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-bold text-slate-800">{ticket.cliente_nome || 'Você'}</span>
                    <span className="text-[11px] text-slate-400 ml-auto">{formatDataHora(ticket.created_at)}</span>
                  </div>
                  {pareceHtml(ticket.descricao) ? (
                    <div className="rte-content text-sm text-slate-700" dangerouslySetInnerHTML={{ __html: sanitizeHtml(ticket.descricao || '') }} />
                  ) : (
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">{ticket.descricao}</p>
                  )}
                  {anexosDoTicket.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">{anexosDoTicket.map(a => <AnexoChip key={a.id} anexo={a} />)}</div>
                  )}
                </div>
              )}

              {/* Thread (sem anotações internas) */}
              {mensagens.map(m => {
                const doCliente = m.autor_tipo === 'cliente'
                return (
                  <div key={m.id} className={clsx('rounded-2xl p-4 border shadow-sm', doCliente ? 'bg-brand-50 border-brand-200' : 'bg-white border-slate-200')}>
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-xs font-bold text-slate-800">{doCliente ? (m.autor_nome || 'Você') : 'Suporte Mantran'}</span>
                      <span className="text-[11px] text-slate-400 ml-auto">{formatDataHora(m.created_at)}</span>
                    </div>
                    {pareceHtml(m.conteudo) ? (
                      <div className="rte-content text-sm text-slate-700" dangerouslySetInnerHTML={{ __html: sanitizeHtml(m.conteudo || '') }} />
                    ) : (
                      <p className="text-sm text-slate-700 whitespace-pre-wrap">{m.conteudo}</p>
                    )}
                    {anexosDaMensagem(m.id).length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">{anexosDaMensagem(m.id).map(a => <AnexoChip key={a.id} anexo={a} />)}</div>
                    )}
                  </div>
                )
              })}

              {/* Responder (só para chamados não fechados) */}
              {ticket && ticket.status !== 'Fechado' ? (
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  <div className="p-2 border-b border-slate-200 bg-slate-50">
                    <span className="text-xs font-bold text-brand-700 px-2">Responder</span>
                  </div>
                  <div className="p-3">
                    <textarea
                      value={texto}
                      onChange={e => setTexto(e.target.value)}
                      placeholder="Escreva sua resposta ao suporte..."
                      rows={4}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500 resize-y"
                    />
                    <div className="flex justify-end mt-2">
                      <button
                        type="button"
                        onClick={enviar}
                        disabled={enviando || !texto.trim()}
                        className="py-2 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer flex items-center gap-2"
                      >
                        <Send className="w-4 h-4" /> {enviando ? 'Enviando...' : 'Enviar'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-center text-sm text-slate-500">
                  Este chamado está fechado. Para uma nova solicitação, envie um e-mail para o suporte.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ============================================================
// Barra flutuante de navegação (estilo Freshdesk)
// ============================================================
function TicketsNavRail({ aberto, onToggle, view, onSelect }: {
  aberto: boolean
  onToggle: () => void
  view: 'painel' | 'tickets' | 'contatos' | 'empresas' | 'admin'
  onSelect: (v: 'painel' | 'tickets' | 'contatos' | 'empresas' | 'admin') => void
}) {
  const itens: { key: string; label: string; icon: any; target: 'painel' | 'tickets' | 'contatos' | 'empresas' | 'admin' }[] = [
    { key: 'painel', label: 'Painel de Controle', icon: LayoutDashboard, target: 'painel' },
    { key: 'tickets', label: 'Tickets', icon: TicketIcon, target: 'tickets' },
    { key: 'contatos', label: 'Contatos', icon: Users, target: 'contatos' },
    { key: 'empresas', label: 'Empresas', icon: Building2, target: 'empresas' },
    { key: 'admin', label: 'Admin', icon: Settings, target: 'admin' }
  ]

  return (
    <>
      {/* Botão flutuante (visível quando recolhido) */}
      {!aberto && (
        <button
          type="button"
          onClick={onToggle}
          title="Abrir navegação"
          className="absolute left-0 top-24 z-30 flex items-center justify-center w-9 h-10 rounded-r-xl bg-brand-600 hover:bg-brand-700 text-white shadow-lg transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      )}

      {/* Painel expandido */}
      {aberto && (
        <>
          {/* Overlay para fechar ao clicar fora */}
          <div className="absolute inset-0 z-30 bg-slate-900/5" onClick={onToggle} />
          <div className="absolute left-0 top-16 z-40 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 animate-[fadeIn_.12s_ease-out]">
            <div className="flex items-center justify-between px-2 py-1.5 mb-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wide text-slate-400">Navegação</span>
              </div>
              <button
                type="button"
                onClick={onToggle}
                title="Recolher"
                className="w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              {itens.map(it => {
                const ativo = view === it.target
                return (
                  <button
                    key={it.key}
                    type="button"
                    onClick={() => onSelect(it.target)}
                    className={clsx(
                      'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer',
                      ativo
                        ? 'bg-brand-50 text-brand-700 border border-brand-200'
                        : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                    )}
                  >
                    <it.icon className={clsx('w-4 h-4 shrink-0', ativo ? 'text-brand-600' : 'text-slate-400')} />
                    <span>{it.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
    </>
  )
}

// ============================================================
// View: Painel de Controle (dashboard)
// ============================================================
function PainelControleView({ tickets, agentes, tecnicos, loading }: {
  tickets: Ticket[]
  agentes: UsuarioSistema[]
  tecnicos: UsuarioSistema[]
  loading: boolean
}) {
  // Considera "fechado" os status Fechado e Resolvido
  const isFechado = (s: string) => s === 'Fechado' || s === 'Resolvido'

  const resumo = useMemo(() => {
    const naoResolvidos = tickets.filter(t => !isFechado(t.status)).length
    const abertos = tickets.filter(t => t.status === 'Aberto').length
    const emEspera = tickets.filter(t => t.status === 'Pendente' || t.status === 'Aguardando cliente' || t.status === 'Aguardando terceiros').length
    const naoAtribuido = tickets.filter(t => !t.agente_id && !t.agente_nome).length
    const resolvidos = tickets.filter(t => t.status === 'Resolvido').length
    const fechados = tickets.filter(t => t.status === 'Fechado').length
    return { total: tickets.length, naoResolvidos, abertos, emEspera, naoAtribuido, resolvidos, fechados }
  }, [tickets])

  // Tickets fechados agrupados por agente
  const fechadosPorAgente = useMemo(() => {
    const mapa = new Map<string, { nome: string; qtd: number }>()
    tickets.filter(t => isFechado(t.status)).forEach(t => {
      const chave = t.agente_id || t.agente_nome || '__sem__'
      const nome = t.agente_nome || 'Sem agente'
      const atual = mapa.get(chave)
      if (atual) atual.qtd += 1
      else mapa.set(chave, { nome, qtd: 1 })
    })
    // Garante que agentes sem tickets fechados também apareçam com 0
    agentes.forEach(a => {
      if (!mapa.has(a.id) && !Array.from(mapa.values()).some(v => v.nome === a.nome)) {
        mapa.set(a.id, { nome: a.nome, qtd: 0 })
      }
    })
    return Array.from(mapa.values()).sort((a, b) => b.qtd - a.qtd)
  }, [tickets, agentes])

  // Tickets encerrados agrupados por Responsável (Técnico)
  const fechadosPorTecnico = useMemo(() => {
    const mapa = new Map<string, { nome: string; qtd: number }>()
    tickets.filter(t => isFechado(t.status)).forEach(t => {
      if (!t.tecnico_id && !t.tecnico_nome) return // só conta chamados com técnico definido
      const chave = t.tecnico_id || t.tecnico_nome!
      const nome = t.tecnico_nome || 'Técnico'
      const atual = mapa.get(chave)
      if (atual) atual.qtd += 1
      else mapa.set(chave, { nome, qtd: 1 })
    })
    // Garante que técnicos sem tickets encerrados também apareçam com 0
    tecnicos.forEach(t => {
      if (!mapa.has(t.id) && !Array.from(mapa.values()).some(v => v.nome === t.nome)) {
        mapa.set(t.id, { nome: t.nome, qtd: 0 })
      }
    })
    return Array.from(mapa.values()).sort((a, b) => b.qtd - a.qtd)
  }, [tickets, tecnicos])

  const maxQtd = Math.max(1, ...fechadosPorAgente.map(a => a.qtd))
  const maxQtdTec = Math.max(1, ...fechadosPorTecnico.map(a => a.qtd))
  const totalFechados = resumo.resolvidos + resumo.fechados
  const totalFechadosTec = fechadosPorTecnico.reduce((s, a) => s + a.qtd, 0)

  // Tendências: tickets criados por hora — hoje x ontem
  const tendencias = useMemo(() => {
    const hoje = new Array(24).fill(0)
    const ontem = new Array(24).fill(0)
    const agora = new Date()
    const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
    const inicioOntem = new Date(inicioHoje); inicioOntem.setDate(inicioOntem.getDate() - 1)
    const fimOntem = new Date(inicioHoje)

    tickets.forEach(t => {
      if (!t.created_at) return
      const d = new Date(t.created_at)
      if (d >= inicioHoje) hoje[d.getHours()] += 1
      else if (d >= inicioOntem && d < fimOntem) ontem[d.getHours()] += 1
    })
    return { hoje, ontem, totalHoje: hoje.reduce((a, b) => a + b, 0), totalOntem: ontem.reduce((a, b) => a + b, 0) }
  }, [tickets])

  const cards = [
    { label: 'Não resolvido', valor: resumo.naoResolvidos, cor: 'text-slate-900' },
    { label: 'Aberto', valor: resumo.abertos, cor: 'text-emerald-600' },
    { label: 'Em espera', valor: resumo.emEspera, cor: 'text-amber-600' },
    { label: 'Resolvidos', valor: resumo.resolvidos, cor: 'text-teal-600' },
    { label: 'Fechados', valor: resumo.fechados, cor: 'text-slate-500' },
    { label: 'Não atribuído', valor: resumo.naoAtribuido, cor: 'text-slate-900' }
  ]

  const iniciais = (nome: string) => nome.split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase()

  return (
    <div className="max-w-none w-full min-w-0 flex flex-col flex-1 min-h-0 pl-12">
      <div className="shrink-0 flex items-center gap-3 pb-4">
        <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
          <LayoutDashboard className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2">
            <span>Painel de Controle</span>
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500">Visão geral dos chamados</p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-clean space-y-4">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando painel...</div>
        ) : (
          <>
            {/* Cards de resumo */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {cards.map(c => (
                <div key={c.label} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                  <p className="text-[11px] font-semibold text-slate-500 mb-1">{c.label}</p>
                  <p className={clsx('text-2xl font-black', c.cor)}>{c.valor}</p>
                </div>
              ))}
            </div>

            {/* Card: Tendências de hoje (tickets entrando por hora) */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-black text-slate-800">Tendências de hoje</h2>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="flex items-center gap-1.5 text-slate-600">
                    <span className="w-3 h-1 rounded-full bg-red-600" /> Hoje ({tendencias.totalHoje})
                  </span>
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <span className="w-3 h-1 rounded-full bg-sky-300" /> Ontem ({tendencias.totalOntem})
                  </span>
                </div>
              </div>
              <TendenciasChart hoje={tendencias.hoje} ontem={tendencias.ontem} />
            </div>

            {/* Card: Tickets fechados por agente */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-black text-slate-800">Tickets fechados por agente</h2>
                  <p className="text-[11px] text-slate-500">Inclui chamados Resolvidos e Fechados</p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-black text-brand-600 leading-none">{totalFechados}</p>
                  <p className="text-[11px] text-slate-500">no total</p>
                </div>
              </div>

              {fechadosPorAgente.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">Nenhum agente com tickets fechados.</p>
              ) : (
                <div className="space-y-2.5">
                  {fechadosPorAgente.map(a => (
                    <div key={a.nome} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-[11px] font-bold text-brand-600 shrink-0">
                        {iniciais(a.nome)}
                      </div>
                      <span className="text-sm font-semibold text-slate-700 w-40 truncate shrink-0">{a.nome}</span>
                      <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-brand-500 rounded-full transition-all"
                          style={{ width: `${(a.qtd / maxQtd) * 100}%` }}
                        />
                      </div>
                      <span className="text-sm font-black text-slate-800 w-8 text-right shrink-0">{a.qtd}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Card: Tickets encerrados por técnico */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-black text-slate-800">Tickets encerrados por técnico</h2>
                  <p className="text-[11px] text-slate-500">Conta pelo Responsável (Técnico) do chamado · Resolvidos e Fechados</p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-black text-emerald-600 leading-none">{totalFechadosTec}</p>
                  <p className="text-[11px] text-slate-500">no total</p>
                </div>
              </div>

              {fechadosPorTecnico.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">Nenhum técnico com tickets encerrados.</p>
              ) : (
                <div className="space-y-2.5">
                  {fechadosPorTecnico.map(a => (
                    <div key={a.nome} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-[11px] font-bold text-emerald-600 shrink-0">
                        {iniciais(a.nome)}
                      </div>
                      <span className="text-sm font-semibold text-slate-700 w-40 truncate shrink-0">{a.nome}</span>
                      <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all"
                          style={{ width: `${(a.qtd / maxQtdTec) * 100}%` }}
                        />
                      </div>
                      <span className="text-sm font-black text-slate-800 w-8 text-right shrink-0">{a.qtd}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// Gráfico de linha (SVG) para as tendências por hora do dia
function TendenciasChart({ hoje, ontem }: { hoje: number[]; ontem: number[] }) {
  const W = 900
  const H = 220
  const padL = 28
  const padB = 24
  const padT = 10
  const padR = 10
  const maxVal = Math.max(1, ...hoje, ...ontem)
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const x = (i: number) => padL + (i / 23) * plotW
  const y = (v: number) => padT + plotH - (v / maxVal) * plotH

  const linha = (serie: number[]) => serie.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')

  // Linhas de grade (0 até maxVal em passos inteiros, no máximo 4 marcações)
  const passo = Math.max(1, Math.ceil(maxVal / 4))
  const ticks: number[] = []
  for (let v = 0; v <= maxVal; v += passo) ticks.push(v)

  return (
    <div className="w-full overflow-x-auto scrollbar-clean">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[640px]" style={{ height: H }}>
        {/* Grade horizontal + eixo Y */}
        {ticks.map(v => (
          <g key={v}>
            <line x1={padL} y1={y(v)} x2={W - padR} y2={y(v)} stroke="#f1f5f9" strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="#94a3b8">{v}</text>
          </g>
        ))}
        {/* Rótulos do eixo X (horas) */}
        {Array.from({ length: 24 }, (_, i) => i).map(i => (
          <text key={i} x={x(i)} y={H - padB + 14} textAnchor="middle" fontSize={9} fill="#cbd5e1">{i}</text>
        ))}
        {/* Linha de ontem (fundo) */}
        <path d={linha(ontem)} fill="none" stroke="#7dd3fc" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {ontem.map((v, i) => <circle key={`o${i}`} cx={x(i)} cy={y(v)} r={2} fill="#7dd3fc" />)}
        {/* Linha de hoje (destaque) */}
        <path d={linha(hoje)} fill="none" stroke="#dc2626" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {hoje.map((v, i) => <circle key={`h${i}`} cx={x(i)} cy={y(v)} r={2.5} fill="#dc2626" />)}
      </svg>
      <p className="text-center text-[11px] text-slate-400 mt-1">Data de criação · Hora do dia</p>
    </div>
  )
}

// ============================================================
// View: Contatos (lista + perfil)
// ============================================================
// Janela do filtro "Novos cadastros"
const DIAS_NOVOS_CADASTROS = 30

function ContatosView({ clientes, leoEmpresas = [], grupos, emailsFuncionarios, onChange, somenteNovosInicial = false }: {
  clientes: any[]
  leoEmpresas?: any[]
  grupos: any[]
  emailsFuncionarios: string[]
  onChange: () => void
  somenteNovosInicial?: boolean // vem do link da notificação (?view=contatos&novos=1)
}) {
  const [contatos, setContatos] = useState<TicketContato[]>([])
  const [loading, setLoading] = useState(true)
  const [busca, setBusca] = useState('')
  const [selecionado, setSelecionado] = useState<TicketContato | null>(null)
  const [importarAberto, setImportarAberto] = useState(false)
  const [novoContatoAberto, setNovoContatoAberto] = useState(false)
  const [porPagina, setPorPagina] = useState(30)
  const [pagina, setPagina] = useState(1)
  type OrdenarCampo = 'contato' | 'classificacao' | 'empresa' | 'grupo' | 'email' | 'celular' | 'telefone'
  const [ordenarPor, setOrdenarPor] = useState<OrdenarCampo | null>(null)
  const [direcao, setDirecao] = useState<'asc' | 'desc'>('asc')

  // Acesso ao portal (login = e-mail do contato). Só Administrador e Suporte liberam acessos.
  const podeLiberarAcesso = isAdminUser() || isSuporteUser()
  const [acessos, setAcessos] = useState<Record<string, AcessoPortal>>({})
  const [temOrigem, setTemOrigem] = useState(true) // false = colunas de origem/data ainda não criadas no banco
  const [soNovos, setSoNovos] = useState(somenteNovosInicial)
  const [soSemEmpresa, setSoSemEmpresa] = useState(false)
  const [clientesDesativados, setClientesDesativados] = useState<any[]>([])
  const [liberandoId, setLiberandoId] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null)

  // Quando chega pelo sino de notificações, liga/desliga o filtro conforme o link
  useEffect(() => { setSoNovos(somenteNovosInicial) }, [somenteNovosInicial])

  const recarregarAcessos = () =>
    api.getAcessosPortal()
      .then(r => { setAcessos(r.mapa); setTemOrigem(r.temOrigem) })
      .catch(err => console.error('Erro ao carregar acessos:', err))

  const alternarOrdenacao = (campo: OrdenarCampo) => {
    if (ordenarPor === campo) {
      setDirecao(d => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setOrdenarPor(campo)
      setDirecao('asc')
    }
  }

  const carregar = async () => {
    setLoading(true)
    try {
      const [cs, cds] = await Promise.all([
        api.getContatos(),
        api.getClientesDesativados()
      ])
      setContatos(cs as TicketContato[])
      setClientesDesativados(cds || [])
    } catch (err) {
      console.error('Erro ao carregar contatos:', err)
    } finally {
      setLoading(false)
    }
    // Situação dos acessos (não bloqueia a lista se falhar)
    recarregarAcessos()
  }

  useEffect(() => { carregar() }, [])

  const emailDe = (c: TicketContato) => (c.email || '').trim().toLowerCase()

  // 'interno' = e-mail de funcionário da Mantran (já tem login próprio)
  // 'inativo' = contato ou usuário desativado
  const situacaoAcesso = (c: TicketContato): 'interno' | 'inativo' | 'ativo' | 'pendente' | 'sem' => {
    if (c.ativo === false) return 'inativo'
    const email = emailDe(c)
    if (email && emailsFuncionarios.includes(email)) return 'interno'
    return acessos[email]?.estado || 'sem'
  }

  const fmtDataCadastro = (iso?: string | null) => {
    if (!iso) return ''
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  }

  // Data do cadastro do acesso (confirmação do e-mail / criação da senha); sem as colunas novas, usa a criação do registro
  const dataCadastro = (c: TicketContato): string | null => {
    const a = acessos[emailDe(c)]
    if (!a || a.estado !== 'ativo') return null
    return a.ativadoEm || a.criadoEm || null
  }

  // "Novo cadastro": acesso ativo, criado pela tela de login, nos últimos DIAS_NOVOS_CADASTROS dias.
  // Enquanto as colunas de origem não existem no banco, vale qualquer acesso ativo recente.
  const ehNovoCadastro = (c: TicketContato): boolean => {
    const a = acessos[emailDe(c)]
    if (!a || a.estado !== 'ativo') return false
    if (temOrigem && a.origem !== 'autocadastro') return false
    const iso = dataCadastro(c)
    if (!iso) return false
    return Date.now() - new Date(iso).getTime() <= DIAS_NOVOS_CADASTROS * 24 * 60 * 60 * 1000
  }

  // Motivo pelo qual o botão não pode ser usado (null = pode).
  // Liberar acesso exige e-mail válido E empresa vinculada; redefinir senha só o e-mail
  // (quem já tem acesso foi liberado com empresa).
  const motivoSemBotao = (c: TicketContato, exigirEmpresa = false): string | null => {
    if (!/^[^\s@,;<>()|]+@[^\s@,;<>()|]+\.[^\s@,;<>()|]{2,}$/.test(emailDe(c))) {
      return 'O e-mail deste contato está vazio, inválido ou tem mais de um endereço. Ajuste o contato antes de liberar o acesso.'
    }
    const temEmpresaVinculada = Boolean(
      (c.empresa_id && (clientes.some(cl => cl.id === c.empresa_id) || (leoEmpresas || []).some((le: any) => le.id === c.empresa_id))) ||
      (c.empresa_nome && (clientes.some(cl => (cl.nome_empresa || '').trim().toLowerCase() === c.empresa_nome?.trim().toLowerCase()) || (leoEmpresas || []).some((le: any) => (le.nome_empresa || '').trim().toLowerCase() === c.empresa_nome?.trim().toLowerCase())))
    )
    if (exigirEmpresa && !temEmpresaVinculada) {
      return 'Informe a empresa deste contato (Editar contato) antes de liberar o acesso.'
    }
    return null
  }

  const redefinirSenha = async (c: TicketContato) => {
    if (liberandoId) return
    const motivo = motivoSemBotao(c)
    if (motivo) { setAviso({ tipo: 'erro', texto: motivo }); return }
    const pergunta =
      `Enviar um link de redefinição de senha para ${c.nome} (${c.email})?\n\n` +
      `A senha atual continua valendo até ele criar a nova. O link vale por 24 horas.`
    if (!window.confirm(pergunta)) return

    setLiberandoId(c.id)
    setAviso(null)
    try {
      const r = await api.redefinirSenhaContato(c.id)
      if (!r.ok) {
        setAviso({ tipo: 'erro', texto: r.erro || 'Não foi possível enviar o link.' })
        recarregarAcessos()
        return
      }
      setAviso({ tipo: 'sucesso', texto: `Link de redefinição enviado para ${r.email || c.email}.` })
    } finally {
      setLiberandoId(null)
    }
  }

  const liberarAcesso = async (c: TicketContato) => {
    if (liberandoId) return
    const motivo = motivoSemBotao(c, true)
    if (motivo) { setAviso({ tipo: 'erro', texto: motivo }); return }

    const reenvio = acessos[emailDe(c)]?.estado === 'pendente'
    const empresa = clientes.find(cl => cl.id === c.empresa_id)?.nome_empresa || (leoEmpresas || []).find((le: any) => le.id === c.empresa_id)?.nome_empresa || c.empresa_nome || ''
    const pergunta =
      `${reenvio ? 'Reenviar o convite de acesso' : 'Liberar o acesso'} para ${c.nome} (${c.email}) da empresa ${empresa}?\n\n` +
      `Ele receberá um e-mail com o link do Portal Mantran Clientes e o botão para criar a própria senha. O login será o e-mail dele.`
    if (!window.confirm(pergunta)) return

    setLiberandoId(c.id)
    setAviso(null)
    try {
      const r = await api.liberarAcessoContato(c.id)
      if (!r.ok) {
        setAviso({ tipo: 'erro', texto: r.erro || 'Não foi possível liberar o acesso.' })
        // Pode já ter mudado (ex.: já tinha acesso): atualiza a situação
        recarregarAcessos()
        return
      }
      setAcessos(prev => ({
        ...prev,
        [emailDe(c)]: { estado: 'pendente', origem: prev[emailDe(c)]?.origem ?? 'convite', ativadoEm: null, criadoEm: new Date().toISOString() }
      }))
      setAviso({ tipo: 'sucesso', texto: `Convite enviado para ${r.email || c.email}. Ele precisa abrir o e-mail e criar a senha.` })
    } finally {
      setLiberandoId(null)
    }
  }

  const empresaNome = (c: TicketContato) => {
    const email = (c.email || '').trim().toLowerCase()
    if (email && (emailsFuncionarios.includes(email) || email.endsWith('@mantran.com.br') || email.endsWith('@mantran.eti.br'))) {
      return 'Mantran'
    }
    if (c.empresa_id) {
      const deCliente = clientes.find(cl => cl.id === c.empresa_id)?.nome_empresa
      if (deCliente) return deCliente
      const deLeo = (leoEmpresas || []).find((le: any) => le.id === c.empresa_id)?.nome_empresa
      if (deLeo) return deLeo
      const deDesativado = clientesDesativados.find((cd: any) => cd.cliente_id_original === c.empresa_id || cd.id === c.empresa_id)?.nome_empresa
      if (deDesativado) return deDesativado
    }
    return c.empresa_nome || ''
  }

  const ehEmpresaDesativada = (c: TicketContato): boolean => {
    if (c.empresa_id && clientesDesativados.some((cd: any) => cd.cliente_id_original === c.empresa_id || cd.id === c.empresa_id)) {
      return true
    }
    if (c.empresa_nome && clientesDesativados.some((cd: any) => (cd.nome_empresa || '').trim().toLowerCase() === c.empresa_nome?.trim().toLowerCase())) {
      return true
    }
    return false
  }

  const grupoNome = (c: TicketContato) =>
    (c.grupo_id ? grupos.find(g => g.id === c.grupo_id)?.nome : null) || ''

  // Classificação = "Mantran" se o e-mail for de funcionário; senão, o "tipo" da empresa vinculada
  const classificacaoCliente = (c: TicketContato) => {
    const email = (c.email || '').trim().toLowerCase()
    if (email && (emailsFuncionarios.includes(email) || email.endsWith('@mantran.com.br') || email.endsWith('@mantran.eti.br'))) {
      return 'Mantran'
    }
    if (c.empresa_id) {
      const tipoCli = clientes.find(cl => cl.id === c.empresa_id)?.tipo
      if (tipoCli) return tipoCli
      const ehLeo = (leoEmpresas || []).some((le: any) => le.id === c.empresa_id)
      if (ehLeo) return 'LÉO MADEIRAS'
      const tipoDesativado = clientesDesativados.find((cd: any) => cd.cliente_id_original === c.empresa_id || cd.id === c.empresa_id)?.tipo
      if (tipoDesativado) return tipoDesativado
    }
    if (c.empresa_nome) {
      const ehLeoNome = (leoEmpresas || []).some((le: any) => (le.nome_empresa || '').trim().toLowerCase() === c.empresa_nome?.trim().toLowerCase())
      if (ehLeoNome) return 'LÉO MADEIRAS'
      const tipoDesativadoPorNome = clientesDesativados.find((cd: any) => (cd.nome_empresa || '').trim().toLowerCase() === c.empresa_nome?.trim().toLowerCase())?.tipo
      if (tipoDesativadoPorNome) return tipoDesativadoPorNome
    }
    return ''
  }

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    let base = contatos
    if (soNovos) {
      base = base.filter(ehNovoCadastro)
    }
    if (soSemEmpresa) {
      base = base.filter(c => !empresaNome(c).trim())
    }
    if (!termo) return base
    return base.filter(c =>
      (c.nome || '').toLowerCase().includes(termo) ||
      (c.email || '').toLowerCase().includes(termo) ||
      empresaNome(c).toLowerCase().includes(termo) ||
      grupoNome(c).toLowerCase().includes(termo)
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contatos, busca, clientes, leoEmpresas, clientesDesativados, grupos, soNovos, soSemEmpresa, acessos, temOrigem])

  // Quantos "novos cadastros" existem (contador do botão do filtro)
  const qtdNovos = useMemo(
    () => contatos.filter(ehNovoCadastro).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contatos, acessos, temOrigem]
  )

  // Quantos contatos não possuem empresa vinculada
  const qtdSemEmpresa = useMemo(
    () => contatos.filter(c => !empresaNome(c).trim()).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contatos, clientes, leoEmpresas, clientesDesativados, emailsFuncionarios]
  )

  // Ordenação pela coluna clicada no cabeçalho
  const ordenados = useMemo(() => {
    if (!ordenarPor) {
      // No filtro "Novos cadastros", os mais recentes primeiro
      if (soNovos) {
        return [...filtrados].sort((a, b) => (dataCadastro(b) || '').localeCompare(dataCadastro(a) || ''))
      }
      return filtrados
    }
    const valor = (c: TicketContato): string => {
      switch (ordenarPor) {
        case 'contato': return c.nome || ''
        case 'classificacao': return classificacaoCliente(c)
        case 'empresa': return empresaNome(c)
        case 'grupo': return grupoNome(c)
        case 'email': return c.email || ''
        case 'celular': return c.celular || ''
        case 'telefone': return c.telefone_comercial || ''
        default: return ''
      }
    }
    const fator = direcao === 'asc' ? 1 : -1
    return [...filtrados].sort((a, b) => {
      const va = valor(a).trim()
      const vb = valor(b).trim()
      // vazios sempre ao final, independente da direção
      if (!va && !vb) return 0
      if (!va) return 1
      if (!vb) return -1
      return va.localeCompare(vb, 'pt-BR', { sensitivity: 'base', numeric: true }) * fator
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtrados, ordenarPor, direcao, clientes, grupos, emailsFuncionarios, soNovos, acessos])

  // Volta para a página 1 ao filtrar, ordenar ou mudar itens por página
  useEffect(() => { setPagina(1) }, [busca, porPagina, ordenarPor, direcao, soNovos, soSemEmpresa])

  const totalRegistros = ordenados.length
  const totalPaginas = Math.max(1, Math.ceil(totalRegistros / porPagina))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const inicio = (paginaAtual - 1) * porPagina
  const contatosPagina = ordenados.slice(inicio, inicio + porPagina)

  const exportar = async () => {
    try {
      const XLSX = await import('xlsx')
      const linhas = filtrados.map(c => ({
        'Contato': c.nome || '',
        'Classificação': classificacaoCliente(c),
        'Empresa': empresaNome(c),
        'Grupo': grupoNome(c),
        'E-mail': c.email || '',
        'E-mail secundário': c.email_secundario || '',
        'Telemóvel': formatTelefone(c.celular),
        'Telefone fixo': formatTelefone(c.telefone_comercial),
        'Acesso': ({ interno: 'Interno', inativo: 'Inativo', ativo: 'Ativo', pendente: 'Convite enviado', sem: 'Sem acesso' } as const)[situacaoAcesso(c)],
        'Origem do cadastro': acessos[emailDe(c)]?.origem === 'autocadastro' ? 'Autocadastro' : acessos[emailDe(c)]?.origem === 'convite' ? 'Convite do Suporte' : '',
        'Cadastro em': fmtDataCadastro(dataCadastro(c))
      }))
      const ws = XLSX.utils.json_to_sheet(linhas)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Contatos')
      XLSX.writeFile(wb, `contatos_${new Date().toISOString().slice(0, 10)}.xlsx`)
    } catch (err) {
      console.error('Erro ao exportar contatos:', err)
      alert('Erro ao exportar os contatos.')
    }
  }

  const COLS = 'minmax(200px,1.6fr) minmax(90px,0.8fr) minmax(180px,1.4fr) minmax(120px,1fr) minmax(200px,1.6fr) minmax(130px,1fr) minmax(130px,1fr) minmax(170px,1.1fr) minmax(110px,0.7fr)'

  return (
    <div className="max-w-none w-full min-w-0 flex flex-col flex-1 min-h-0 pl-12">
      <div className="shrink-0 space-y-4 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2">
                <span>Contatos</span>
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                <span>{contatos.length} contato(s) cadastrado(s)</span>
                {qtdSemEmpresa > 0 && (
                  <>
                    <span className="text-slate-300">•</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSoSemEmpresa(true)
                        setSoNovos(false)
                      }}
                      className="text-amber-600 hover:text-amber-700 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                      title="Clique para filtrar apenas contatos sem empresa associada"
                    >
                      <AlertCircle className="w-3 h-3 text-amber-500" />
                      {qtdSemEmpresa} sem empresa
                    </button>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            <button
              type="button"
              onClick={() => setNovoContatoAberto(true)}
              className="py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-brand-600 text-white hover:bg-brand-700 shadow-sm transition-colors cursor-pointer"
              title="Cadastrar novo contato"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Novo Contato</span>
            </button>
            <button
              type="button"
              onClick={() => setImportarAberto(true)}
              className="py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 shadow-sm transition-colors cursor-pointer"
              title="Importar contatos de planilha Excel"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>Importar</span>
            </button>
            <button
              type="button"
              onClick={exportar}
              className="py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 shadow-sm transition-colors cursor-pointer"
              title="Exportar contatos para Excel"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Exportar</span>
            </button>
          </div>
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Pesquisar por nome, e-mail ou empresa..."
            value={busca}
            onChange={e => setBusca(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500 shadow-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSoNovos(v => !v)
              if (!soNovos) setSoSemEmpresa(false)
            }}
            aria-pressed={soNovos}
            title={`Contatos que se cadastraram sozinhos pela tela de login nos últimos ${DIAS_NOVOS_CADASTROS} dias`}
            className={clsx(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer',
              soNovos
                ? 'bg-brand-600 border-brand-600 text-white shadow-xs'
                : 'bg-white border-slate-300 text-slate-600 hover:border-brand-400 hover:text-brand-600'
            )}
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            Novos cadastros
            <span className={clsx('px-1.5 rounded-full text-[10px]', soNovos ? 'bg-white/25' : 'bg-slate-100 text-slate-600')}>{qtdNovos}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSoSemEmpresa(v => !v)
              if (!soSemEmpresa) setSoNovos(false)
            }}
            aria-pressed={soSemEmpresa}
            title="Filtrar apenas contatos sem nenhuma empresa associada para correção"
            className={clsx(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer',
              soSemEmpresa
                ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                : 'bg-white border-amber-300 text-amber-700 hover:bg-amber-50 hover:border-amber-400'
            )}
          >
            <AlertCircle className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            Sem empresa associada
            <span className={clsx(
              'px-1.5 py-0.2 rounded-full text-[10px] font-bold',
              soSemEmpresa ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
            )}>
              {qtdSemEmpresa}
            </span>
          </button>

          {soSemEmpresa && (
            <div className="flex items-center gap-2 text-xs text-amber-700 font-medium ml-1">
              <span>Exibindo <strong>{totalRegistros}</strong> contato(s) sem empresa vinculada. Clique na linha para associar a empresa.</span>
              <button
                type="button"
                onClick={() => setSoSemEmpresa(false)}
                className="underline hover:text-amber-900 cursor-pointer font-bold"
              >
                Limpar filtro
              </button>
            </div>
          )}

          {soNovos && (
            <span className="text-[11px] text-slate-500">
              {temOrigem
                ? `Cadastros pela tela de login nos últimos ${DIAS_NOVOS_CADASTROS} dias, do mais recente ao mais antigo.`
                : 'Atenção: rode o script scripts/adicionar_origem_cadastro_usuario.sql para separar cadastros pela tela de login. Por enquanto aparecem todos os acessos ativos recentes.'}
            </span>
          )}
        </div>

        {aviso && (
          <div
            role={aviso.tipo === 'erro' ? 'alert' : 'status'}
            className={clsx(
              'flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-sm',
              aviso.tipo === 'sucesso'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            )}
          >
            <span className="flex items-start gap-2">
              {aviso.tipo === 'sucesso'
                ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
              {aviso.texto}
            </span>
            <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso" className="shrink-0 opacity-60 hover:opacity-100 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Tabela com cabeçalho fixo e scroll interno */}
      <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col">
        <div className="flex-1 min-h-0 overflow-auto scrollbar-clean">
          <div className="min-w-[1330px]">
            {/* Cabeçalho (sempre visível) — clique para ordenar */}
            <div
              className="grid sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wide text-slate-500"
              style={{ gridTemplateColumns: COLS }}
            >
              {([
                { campo: 'contato', label: 'Contato' },
                { campo: 'classificacao', label: 'Classificação' },
                { campo: 'empresa', label: 'Empresa' },
                { campo: 'grupo', label: 'Grupo' },
                { campo: 'email', label: 'Endereço de e-mail' },
                { campo: 'celular', label: 'Telemóvel' },
                { campo: 'telefone', label: 'Telefone fixo' }
              ] as { campo: OrdenarCampo; label: string }[]).map(col => (
                <button
                  key={col.campo}
                  type="button"
                  onClick={() => alternarOrdenacao(col.campo)}
                  className={clsx(
                    'px-4 py-3 flex items-center gap-1 text-left uppercase tracking-wide transition-colors hover:text-brand-600 cursor-pointer select-none',
                    ordenarPor === col.campo ? 'text-brand-600' : 'text-slate-500'
                  )}
                  title={`Ordenar por ${col.label}`}
                >
                  <span className="truncate">{col.label}</span>
                  {ordenarPor === col.campo
                    ? (direcao === 'asc' ? <ArrowUp className="w-3 h-3 shrink-0" /> : <ArrowDown className="w-3 h-3 shrink-0" />)
                    : <ArrowUp className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-40" />}
                </button>
              ))}
              <div className="px-4 py-3 flex items-center text-left uppercase tracking-wide text-slate-500">
                <span className="truncate">Acesso</span>
              </div>
              <div className="px-4 py-3 flex items-center text-left uppercase tracking-wide text-slate-500">
                <span className="truncate">Cadastro em</span>
              </div>
            </div>

            {/* Linhas */}
            {loading ? (
              <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando contatos...</div>
            ) : contatosPagina.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">Nenhum contato encontrado.</div>
            ) : (
              contatosPagina.map(c => (
                <div
                  key={c.id}
                  onClick={() => setSelecionado(c)}
                  className="grid items-center border-b border-slate-100 text-sm text-slate-600 hover:bg-brand-50/40 cursor-pointer transition-colors"
                  style={{ gridTemplateColumns: COLS }}
                >
                  <div className="px-4 py-3 flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-500 uppercase shrink-0 overflow-hidden">
                      {c.foto_url ? <img src={c.foto_url} alt={c.nome} className="w-full h-full object-cover" /> : (c.nome || '?').charAt(0)}
                    </div>
                    <span className={clsx("font-semibold truncate", c.ativo === false ? "text-slate-400 line-through" : "text-brand-700")}>{c.nome}</span>
                  </div>
                  <div className="px-4 py-3 truncate">{classificacaoCliente(c) || '- -'}</div>
                  <div className="px-4 py-3 truncate">
                    {empresaNome(c) ? (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={clsx("truncate", c.ativo === false ? "text-slate-400" : "text-slate-700")}>
                          {empresaNome(c)}
                        </span>
                        {ehEmpresaDesativada(c) && (
                          <span
                            className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 shrink-0"
                            title="A base desta empresa foi desativada no sistema. O vínculo permanece guardado para caso o cliente retorne."
                          >
                            Base desativada
                          </span>
                        )}
                      </div>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold shadow-2xs group-hover:border-amber-300"
                        title="Nenhuma empresa associada a este contato. Clique para editar e associar a empresa."
                      >
                        <AlertCircle className="w-3 h-3 text-amber-500 shrink-0" />
                        Sem empresa
                      </span>
                    )}
                  </div>
                  <div className="px-4 py-3 truncate">
                    {grupoNome(c)
                      ? <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold max-w-full truncate">{grupoNome(c)}</span>
                      : '- -'}
                  </div>
                  <div className="px-4 py-3 truncate">{c.email || '- -'}</div>
                  <div className="px-4 py-3 truncate">{formatTelefone(c.celular) || '- -'}</div>
                  <div className="px-4 py-3 truncate">{formatTelefone(c.telefone_comercial) || '- -'}</div>
                  <div className="px-4 py-2 flex items-center">
                    {(() => {
                      const sit = situacaoAcesso(c)
                      if (sit === 'interno') {
                        return <span className="text-xs text-slate-400" title="Funcionário Mantran: usa o login interno">Interno</span>
                      }
                      if (sit === 'inativo') {
                        return (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold" title="Usuário/contato desativado">
                            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> Inativo
                          </span>
                        )
                      }
                      if (sit === 'ativo') {
                        const motivoReset = motivoSemBotao(c)
                        return (
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Acesso ativo
                            </span>
                            {podeLiberarAcesso && (
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); redefinirSenha(c) }}
                                disabled={!!motivoReset || !!liberandoId}
                                title={motivoReset || 'Redefinir senha: envia um link para o contato criar uma nova senha'}
                                aria-label={`Redefinir senha de ${c.nome}`}
                                className={clsx(
                                  'inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-300 bg-white text-slate-500 hover:text-brand-600 hover:border-brand-400 transition-colors',
                                  (motivoReset || liberandoId) ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                                )}
                              >
                                {liberandoId === c.id
                                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  : <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
                              </button>
                            )}
                          </div>
                        )
                      }
                      if (!podeLiberarAcesso) {
                        return <span className="text-xs text-slate-400">{sit === 'pendente' ? 'Convite enviado' : 'Sem acesso'}</span>
                      }
                      const motivo = motivoSemBotao(c, true)
                      const carregando = liberandoId === c.id
                      return (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); liberarAcesso(c) }}
                          disabled={!!motivo || !!liberandoId}
                          title={motivo || (sit === 'pendente' ? 'Convite enviado, aguardando a criação da senha. Clique para reenviar.' : 'Enviar e-mail para o contato criar a senha de acesso')}
                          className={clsx(
                            'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors',
                            sit === 'pendente'
                              ? 'bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100'
                              : 'bg-white border-brand-300 text-brand-700 hover:bg-brand-50',
                            (motivo || liberandoId) ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                          )}
                        >
                          {carregando
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            : <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
                          {carregando ? 'Enviando…' : sit === 'pendente' ? 'Reenviar convite' : 'Liberar Acesso'}
                        </button>
                      )
                    })()}
                  </div>
                  <div className="px-4 py-3 truncate text-xs" title={acessos[emailDe(c)]?.origem === 'autocadastro' ? 'Cadastrou-se pela tela de login' : acessos[emailDe(c)]?.origem === 'convite' ? 'Acesso liberado pelo Suporte' : undefined}>
                    {fmtDataCadastro(dataCadastro(c)) || '- -'}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Paginação */}
      {!loading && totalRegistros > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 mt-1 text-xs shrink-0">
          <div className="flex items-center gap-2 text-slate-500">
            <span>Mostrando</span>
            <select
              value={porPagina}
              onChange={e => setPorPagina(Number(e.target.value))}
              className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 font-semibold focus:outline-none focus:border-brand-500"
            >
              <option value={30}>30 / página</option>
              <option value={50}>50 / página</option>
              <option value={100}>100 / página</option>
            </select>
            <span>
              {inicio + 1}–{Math.min(inicio + porPagina, totalRegistros)} de {totalRegistros}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPagina(p => Math.max(1, p - 1))}
              disabled={paginaAtual <= 1}
              className="w-8 h-8 flex items-center justify-center rounded-lg bg-white border border-slate-300 text-slate-600 disabled:opacity-40 hover:border-brand-400 hover:text-brand-600 transition-colors cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-semibold text-slate-600">{paginaAtual} / {totalPaginas}</span>
            <button
              type="button"
              onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))}
              disabled={paginaAtual >= totalPaginas}
              className="w-8 h-8 flex items-center justify-center rounded-lg bg-white border border-slate-300 text-slate-600 disabled:opacity-40 hover:border-brand-400 hover:text-brand-600 transition-colors cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="w-4 h-4 rotate-180" />
            </button>
          </div>
        </div>
      )}

      {selecionado && (
        <ContatoModal
          contato={selecionado}
          clientes={clientes}
          leoEmpresas={leoEmpresas}
          grupos={grupos}
          onClose={() => setSelecionado(null)}
          onChange={() => { carregar(); onChange() }}
          acesso={situacaoAcesso(selecionado)}
          liberarBloqueadoMotivo={motivoSemBotao(selecionado, true)}
          liberandoAcesso={liberandoId === selecionado.id}
          onLiberarAcesso={podeLiberarAcesso ? async () => {
            // Fecha o perfil para o resultado (aviso no topo da lista) ficar visível
            const alvo = selecionado
            setSelecionado(null)
            await liberarAcesso(alvo)
          } : undefined}
          onRedefinirSenha={podeLiberarAcesso ? async () => {
            const alvo = selecionado
            setSelecionado(null)
            await redefinirSenha(alvo)
          } : undefined}
        />
      )}

      {importarAberto && (
        <ImportarContatosModal
          clientes={clientes}
          contatosExistentes={contatos}
          onClose={() => setImportarAberto(false)}
          onConcluido={() => { setImportarAberto(false); carregar(); onChange() }}
        />
      )}

      {novoContatoAberto && (
        <NovoContatoModal
          clientes={clientes}
          leoEmpresas={leoEmpresas}
          grupos={grupos}
          onClose={() => setNovoContatoAberto(false)}
          onSalvo={async (novo) => {
            setNovoContatoAberto(false)
            await carregar()
            onChange()
            setAviso({ tipo: 'sucesso', texto: `Contato "${novo.nome}" cadastrado com sucesso!` })
          }}
          podeLiberarAcesso={podeLiberarAcesso}
        />
      )}
    </div>
  )
}

// ============================================================
// Modal: Cadastrar Novo Contato Geral (Tela de Contatos)
// ============================================================
function NovoContatoModal({
  clientes,
  leoEmpresas = [],
  grupos = [],
  onClose,
  onSalvo,
  podeLiberarAcesso = false
}: {
  clientes: any[]
  leoEmpresas?: any[]
  grupos: any[]
  onClose: () => void
  onSalvo: (novo: TicketContato) => void
  podeLiberarAcesso?: boolean
}) {
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [emailSecundario, setEmailSecundario] = useState('')
  const [telefoneComercial, setTelefoneComercial] = useState('')
  const [celular, setCelular] = useState('')
  const [cargo, setCargo] = useState('')
  const [empresaId, setEmpresaId] = useState('')
  const [empresaNome, setEmpresaNome] = useState('')
  const [grupoId, setGrupoId] = useState('')
  const [veTodos, setVeTodos] = useState(false)
  const [enviarConviteAcesso, setEnviarConviteAcesso] = useState(false)

  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  // Unifica clientes da base com empresas da Léo Madeiras para a combobox
  const empresasUnificadas = useMemo(() => {
    const base = (clientes || []).map((c: any) => ({
      id: c.id,
      nome_empresa: c.nome_empresa,
      origem: 'cliente' as const,
      tipo: c.tipo_cliente || c.tipo || 'NORMAL',
      cd_empresa: c.cd_empresa || null
    }))

    const nomesVistos = new Set(base.map(c => (c.nome_empresa || '').trim().toLowerCase()))

    const leo = (leoEmpresas || [])
      .filter((e: any) => !nomesVistos.has((e.nome_empresa || '').trim().toLowerCase()))
      .map((e: any) => ({
        id: e.id,
        nome_empresa: e.nome_empresa,
        origem: 'leo' as const,
        tipo: 'LÉO MADEIRAS',
        cd_empresa: e.cd_empresa || null
      }))

    return [...base, ...leo]
  }, [clientes, leoEmpresas])

  const inputCls = 'w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-xs sm:text-sm focus:outline-none focus:border-brand-500 focus:bg-white transition-colors'
  const labelCls = 'block text-xs font-bold text-slate-700 mb-1'

  const salvar = async () => {
    if (!nome.trim()) { setErro('Informe o nome do contato.'); return }
    if (!email.trim()) { setErro('Informe o e-mail principal do contato.'); return }

    // Validação de formato de e-mail
    const emailNorm = email.trim().toLowerCase()
    if (!/^[^\s@,;<>()|]+@[^\s@,;<>()|]+\.[^\s@,;<>()|]{2,}$/.test(emailNorm)) {
      setErro('O formato do e-mail é inválido.')
      return
    }

    setErro('')
    setSalvando(true)

    try {
      // Valida se já existe contato com este e-mail
      const existentes = await api.getContatos()
      const duplicado = (existentes || []).some((c: any) => (c.email || '').trim().toLowerCase() === emailNorm)
      if (duplicado) {
        setErro('Já existe um contato cadastrado com este e-mail.')
        setSalvando(false)
        return
      }

      const novo = await api.createContato({
        nome: nome.trim(),
        email: emailNorm,
        email_secundario: emailSecundario.trim() || null,
        telefone_comercial: telefoneComercial.trim() || null,
        celular: celular.trim() || null,
        cargo: cargo.trim() || null,
        empresa_id: empresaId || null,
        empresa_nome: (empresaNome && empresaNome.trim()) || null,
        grupo_id: grupoId || null,
        ve_todos_empresa: veTodos
      })

      // Se marcou para enviar convite de acesso ao portal e tem permissão
      if (enviarConviteAcesso && podeLiberarAcesso && novo?.id) {
        try {
          await api.liberarAcessoContato(novo.id)
        } catch (conviteErr) {
          console.warn('Contato criado, mas ocorreu um erro ao enviar o convite de acesso:', conviteErr)
        }
      }

      onSalvo(novo)
    } catch (e: any) {
      setErro('Erro ao cadastrar contato: ' + (e?.message || 'Erro desconhecido'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden">
        
        {/* Topo */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">Novo Contato</h2>
              <p className="text-xs text-slate-500">Cadastre um contato e associe à empresa e permissões</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Formulário */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {erro && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
              <span>{erro}</span>
            </div>
          )}

          <div>
            <label className={labelCls}>Nome Completo <span className="text-red-500">*</span></label>
            <input
              type="text"
              value={nome}
              onChange={e => setNome(e.target.value)}
              placeholder="Ex.: Carlos Alberto"
              className={inputCls}
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>E-mail Principal <span className="text-red-500">*</span></label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="contato@empresa.com.br"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>E-mail Secundário</label>
              <input
                type="email"
                value={emailSecundario}
                onChange={e => setEmailSecundario(e.target.value)}
                placeholder="Ex.: financeiro@empresa.com.br"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Celular / WhatsApp</label>
              <input
                type="text"
                value={celular}
                onChange={e => setCelular(formatTelefone(e.target.value))}
                placeholder="(11) 91234-5678"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Telefone Comercial / Fixo</label>
              <input
                type="text"
                value={telefoneComercial}
                onChange={e => setTelefoneComercial(formatTelefone(e.target.value))}
                placeholder="(11) 2345-6789"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Cargo / Função</label>
              <input
                type="text"
                value={cargo}
                onChange={e => setCargo(e.target.value)}
                placeholder="Ex.: Gerente de Operações"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Grupo</label>
              <select
                value={grupoId}
                onChange={e => setGrupoId(e.target.value)}
                className={inputCls}
              >
                <option value="">-- Sem grupo --</option>
                {grupos.map(g => (
                  <option key={g.id} value={g.id}>{g.nome}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>Empresa</label>
            <EmpresaComboboxContato
              empresas={empresasUnificadas}
              empresaId={empresaId}
              empresaNome={empresaNome}
              onSelecionar={cli => {
                setEmpresaId(cli ? cli.id : '')
                setEmpresaNome(cli ? cli.nome_empresa : '')
              }}
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Busca automática entre Clientes cadastrados e empresas da base Léo Madeiras.
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={veTodos}
                onChange={e => setVeTodos(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
              />
              <span className="text-xs sm:text-sm text-slate-700">
                Pode visualizar todos os tickets da empresa
              </span>
            </label>

            {podeLiberarAcesso && (
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enviarConviteAcesso}
                  onChange={e => setEnviarConviteAcesso(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                />
                <span className="text-xs sm:text-sm text-slate-700">
                  Enviar convite de acesso ao Portal Mantran Clientes imediatamente por e-mail
                </span>
              </label>
            )}
          </div>
        </div>

        {/* Rodapé de Ações */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={salvando}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={salvar}
            disabled={salvando}
            className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
            <span>{salvando ? 'Salvando...' : 'Cadastrar Contato'}</span>
          </button>
        </div>

      </div>
    </div>
  )
}

// ============================================================
// Matching de empresa da planilha com o Cadastro de Clientes.
// Conservador para não criar vínculos errados:
//  1) exato (normalizado)  2) 1ª palavra do termo == nome de cliente
//  3) único cliente que começa com o termo  4) único cliente que contém o termo
// Em ambiguidade ou termo curto (<3), retorna null (empresa fica em branco).
// ============================================================
const _normEmpresa = (v: any) =>
  (v ?? '').toString().trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')

function acharEmpresaCliente(termoRaw: string, clientes: any[]): any | null {
  const termo = _normEmpresa(termoRaw)
  if (!termo) return null

  const exato = clientes.find(c => _normEmpresa(c.nome_empresa) === termo)
  if (exato) return exato

  const primeira = termo.split(' ')[0]
  if (primeira.length >= 3) {
    const porPrimeira = clientes.filter(c => _normEmpresa(c.nome_empresa) === primeira)
    if (porPrimeira.length === 1) return porPrimeira[0]
  }

  if (termo.length < 3) return null

  const comecaCom = clientes.filter(c => _normEmpresa(c.nome_empresa).startsWith(termo))
  if (comecaCom.length === 1) return comecaCom[0]

  const contem = clientes.filter(c => _normEmpresa(c.nome_empresa).includes(termo))
  if (contem.length === 1) return contem[0]

  return null
}

// ============================================================
// Modal: Importar Contatos via planilha (xlsx/csv)
// Colunas aceitas: Email (obrigatória), Nome, Empresa, Telefone.
// Regras: email é chave única (não repete). Novo email -> cria.
// Email existente sem empresa -> atualiza a empresa (se casar no cadastro).
// Empresa só vincula se existir no Cadastro de Clientes; senão fica em branco.
// ============================================================
type LinhaImport = {
  email: string
  nome: string
  empresaTexto: string
  telefone: string
  acao: 'criar' | 'atualizar' | 'pular'
  motivo: string
  empresaId: string | null
  empresaNomeFinal: string | null
  contatoId?: string
  ajusteManual?: boolean
}

function ImportarContatosModal({ clientes, contatosExistentes, onClose, onConcluido }: {
  clientes: any[]
  contatosExistentes: TicketContato[]
  onClose: () => void
  onConcluido: () => void
}) {
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [linhas, setLinhas] = useState<LinhaImport[]>([])
  const [erro, setErro] = useState('')
  const [lendo, setLendo] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [progresso, setProgresso] = useState(0)
  const [concluido, setConcluido] = useState<{ criados: number; atualizados: number; pulados: number } | null>(null)
  const [leoEmpresas, setLeoEmpresas] = useState<any[]>([])
  const inputRef = useRef<HTMLInputElement>(null)

  // Carrega também as empresas da Léo Madeiras para o matching/busca
  // (há empresas que existem só na Léo e não no Cadastro de Clientes).
  useEffect(() => {
    api.getLeoEmpresas().then(es => setLeoEmpresas(es || [])).catch(() => {})
  }, [])

  // Base unificada de empresas pesquisáveis: Cadastro de Clientes + Léo Madeiras.
  // origem 'cliente' -> vincula por empresa_id; origem 'leo' -> vincula só por nome.
  const empresasBusca = useMemo(() => {
    const base = (clientes || []).map((c: any) => ({ id: c.id, nome_empresa: c.nome_empresa, origem: 'cliente' as const }))
    const nomesClientes = new Set(base.map(c => (c.nome_empresa || '').trim().toLowerCase()))
    const leo = (leoEmpresas || [])
      .filter((e: any) => !nomesClientes.has((e.nome_empresa || '').trim().toLowerCase()))
      .map((e: any) => ({ id: null, nome_empresa: e.nome_empresa, origem: 'leo' as const }))
    return [...base, ...leo]
  }, [clientes, leoEmpresas])

  const emailMap = useMemo(() => {
    const m = new Map<string, TicketContato>()
    contatosExistentes.forEach(c => { if (c.email) m.set(c.email.trim().toLowerCase(), c) })
    return m
  }, [contatosExistentes])

  const pick = (row: any, nomes: string[]): string => {
    for (const key of Object.keys(row)) {
      const kn = key.trim().toLowerCase()
      if (nomes.some(n => kn === n || kn.includes(n))) {
        const v = row[key]
        if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim()
      }
    }
    return ''
  }

  const processarArquivo = async (file: File) => {
    setErro(''); setLendo(true); setConcluido(null); setLinhas([])
    try {
      const XLSX = await import('xlsx')
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows: any[] = XLSX.utils.sheet_to_json(ws, { defval: '' })
      if (!rows.length) { setErro('A planilha está vazia ou não tem cabeçalho reconhecível.'); setLendo(false); return }

      const vistosNaPlanilha = new Set<string>()
      const resultado: LinhaImport[] = []

      for (const row of rows) {
        const email = pick(row, ['e-mail', 'email', 'endereço de e-mail', 'endereco de e-mail']).toLowerCase()
        const nomeRaw = pick(row, ['nome', 'contato'])
        const sobrenome = pick(row, ['sobrenome'])
        const nome = [nomeRaw, sobrenome].filter(Boolean).join(' ').trim()
        const empresaTexto = pick(row, ['empresa'])
        const telefone = pick(row, ['telefone', 'telemóvel', 'telemovel', 'celular', 'fone'])

        if (!email) continue // sem email, ignora
        if (vistosNaPlanilha.has(email)) continue // duplicado na própria planilha
        vistosNaPlanilha.add(email)

        const empresa = empresaTexto ? acharEmpresaCliente(empresaTexto, empresasBusca) : null
        const empresaId = empresa ? empresa.id : null
        const empresaNomeFinal = empresa ? empresa.nome_empresa : null

        const existente = emailMap.get(email)
        let acao: LinhaImport['acao']
        let motivo = ''
        if (!existente) {
          acao = 'criar'
          motivo = empresa ? `Empresa: ${empresaNomeFinal}` : (empresaTexto ? 'Empresa não encontrada → em branco' : 'Sem empresa')
        } else {
          const faltaEmpresa = !existente.empresa_id && !(existente.empresa_nome || '').trim()
          if (faltaEmpresa && empresa) {
            acao = 'atualizar'
            motivo = `Vincular empresa: ${empresaNomeFinal}`
          } else {
            acao = 'pular'
            motivo = existente.empresa_id || existente.empresa_nome ? 'Já existe (com empresa)' : 'Já existe'
          }
        }

        resultado.push({
          email, nome: nome || email, empresaTexto, telefone,
          acao, motivo, empresaId, empresaNomeFinal, contatoId: existente?.id
        })
      }

      setLinhas(resultado)
      if (!resultado.length) setErro('Nenhuma linha com e-mail válido foi encontrada.')
    } catch (e: any) {
      console.error(e)
      setErro('Não foi possível ler a planilha: ' + (e?.message || 'formato inválido'))
    } finally {
      setLendo(false)
    }
  }

  const onSelecionarArquivo = (file: File | null) => {
    if (!file) return
    setArquivo(file)
    processarArquivo(file)
  }

  // Ajuste manual do vínculo de empresa de uma linha (recalcula a ação).
  const definirEmpresaManual = (index: number, cliente: any | null) => {
    setLinhas(prev => prev.map((l, i) => {
      if (i !== index) return l
      const empresaId = cliente ? cliente.id : null
      const empresaNomeFinal = cliente ? cliente.nome_empresa : null
      const existente = l.contatoId ? emailMap.get(l.email) : undefined

      let acao: LinhaImport['acao']
      let motivo: string
      if (!existente) {
        // contato novo: sempre será criado (com ou sem empresa)
        acao = 'criar'
        motivo = cliente ? `Empresa: ${empresaNomeFinal}` : (l.empresaTexto ? 'Empresa não encontrada → em branco' : 'Sem empresa')
      } else {
        const tinhaEmpresa = !!existente.empresa_id || !!(existente.empresa_nome || '').trim()
        if (tinhaEmpresa) {
          // já tinha empresa no cadastro: não mexe (mantém como ignorado)
          acao = 'pular'
          motivo = 'Já existe (com empresa)'
        } else if (cliente) {
          acao = 'atualizar'
          motivo = `Vincular empresa: ${empresaNomeFinal}`
        } else {
          acao = 'pular'
          motivo = 'Já existe'
        }
      }
      return { ...l, empresaId, empresaNomeFinal, acao, motivo, ajusteManual: true }
    }))
  }

  const resumo = useMemo(() => ({
    criar: linhas.filter(l => l.acao === 'criar').length,
    atualizar: linhas.filter(l => l.acao === 'atualizar').length,
    pular: linhas.filter(l => l.acao === 'pular').length,
    comEmpresa: linhas.filter(l => l.empresaId || (l.empresaNomeFinal || '').trim()).length
  }), [linhas])

  const executar = async () => {
    const aGravar = linhas.filter(l => l.acao === 'criar' || l.acao === 'atualizar')
    if (!aGravar.length) return
    setGravando(true); setProgresso(0)
    let criados = 0, atualizados = 0
    try {
      for (let i = 0; i < aGravar.length; i++) {
        const l = aGravar[i]
        if (l.acao === 'criar') {
          await api.createContato({
            nome: l.nome,
            email: l.email,
            telefone_comercial: l.telefone || null,
            empresa_id: l.empresaId,
            empresa_nome: l.empresaNomeFinal
          })
          criados++
        } else if (l.acao === 'atualizar' && l.contatoId) {
          await api.updateContato(l.contatoId, {
            empresa_id: l.empresaId,
            empresa_nome: l.empresaNomeFinal
          })
          atualizados++
        }
        setProgresso(Math.round(((i + 1) / aGravar.length) * 100))
      }
      setConcluido({ criados, atualizados, pulados: resumo.pular })
    } catch (e: any) {
      setErro('Erro ao gravar: ' + (e?.message || 'desconhecido') + ` (gravados: ${criados + atualizados})`)
    } finally {
      setGravando(false)
    }
  }

  const badge = (acao: LinhaImport['acao']) => {
    if (acao === 'criar') return 'bg-emerald-50 text-emerald-700 border-emerald-200'
    if (acao === 'atualizar') return 'bg-amber-50 text-amber-700 border-amber-200'
    return 'bg-slate-100 text-slate-500 border-slate-200'
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Importar contatos</h2>
              <p className="text-[11px] text-slate-500">Planilha .xlsx ou .csv com colunas: E-mail, Nome, Empresa, Telefone</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-clean p-5 space-y-4">
          {concluido ? (
            <div className="py-8 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold text-slate-800">Importação concluída</h3>
              <p className="text-sm text-slate-600">
                <strong>{concluido.criados}</strong> criados • <strong>{concluido.atualizados}</strong> atualizados • <strong>{concluido.pulados}</strong> ignorados
              </p>
            </div>
          ) : (
            <>
              {/* Seletor de arquivo */}
              <label
                className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed border-slate-300 hover:border-brand-400 cursor-pointer transition-colors text-center"
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); onSelecionarArquivo(e.dataTransfer.files?.[0] || null) }}
              >
                <FileSpreadsheet className="w-8 h-8 text-slate-400" />
                <div className="text-sm text-slate-600">
                  {arquivo ? <span className="font-semibold text-slate-800">{arquivo.name}</span> : 'Clique para escolher ou arraste a planilha aqui'}
                </div>
                <div className="text-[11px] text-slate-400">.xlsx ou .csv</div>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={e => onSelecionarArquivo(e.target.files?.[0] || null)}
                />
              </label>

              {lendo && (
                <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Lendo planilha…</div>
              )}
              {erro && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {erro}
                </div>
              )}

              {linhas.length > 0 && (
                <>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">{resumo.criar} a criar</span>
                    <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-semibold">{resumo.atualizar} a atualizar empresa</span>
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 border border-slate-200 font-semibold">{resumo.pular} ignorados</span>
                    <span className="px-2.5 py-1 rounded-full bg-brand-50 text-brand-700 border border-brand-200 font-semibold">{resumo.comEmpresa} com empresa vinculada</span>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="max-h-[38vh] overflow-auto scrollbar-clean">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-slate-500 font-bold uppercase text-[10px]">
                          <tr>
                            <th className="text-left px-3 py-2">Ação</th>
                            <th className="text-left px-3 py-2">Nome</th>
                            <th className="text-left px-3 py-2">E-mail</th>
                            <th className="text-left px-3 py-2">Empresa (planilha → vínculo)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {linhas.slice(0, 300).map((l, i) => (
                            <tr key={i} className="hover:bg-slate-50 align-top">
                              <td className="px-3 py-1.5">
                                <span className={clsx('px-2 py-0.5 rounded-full border text-[10px] font-bold capitalize', badge(l.acao))}>{l.acao}</span>
                              </td>
                              <td className="px-3 py-1.5 text-slate-700 truncate max-w-[130px]">{l.nome}</td>
                              <td className="px-3 py-1.5 text-slate-500 truncate max-w-[170px]">{l.email}</td>
                              <td className="px-3 py-1.5 text-slate-600">
                                <div className="flex flex-col gap-1 min-w-[230px]">
                                  <div className="text-[10px] text-slate-400 truncate">
                                    Planilha: {l.empresaTexto || '—'}
                                  </div>
                                  <EmpresaCombobox
                                    clientes={empresasBusca}
                                    empresaId={l.empresaId}
                                    empresaNome={l.empresaNomeFinal}
                                    temTextoPlanilha={!!l.empresaTexto}
                                    onSelecionar={(cli) => definirEmpresaManual(i, cli)}
                                  />
                                  {l.ajusteManual && (
                                    <span className="text-[9px] text-brand-500 font-semibold">ajustado manualmente</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {linhas.length > 300 && (
                      <div className="px-3 py-2 text-[11px] text-slate-400 bg-slate-50 border-t border-slate-200">
                        Mostrando as primeiras 300 de {linhas.length} linhas. Todas serão processadas.
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Dica: digite no campo de empresa de qualquer linha para filtrar os clientes do cadastro e clique no resultado para vincular. Só é possível vincular a uma empresa existente.
                  </p>
                </>
              )}
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-slate-400">
            {gravando ? `Gravando… ${progresso}%` : ''}
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-600 text-sm font-semibold hover:bg-slate-50">
              {concluido ? 'Fechar' : 'Cancelar'}
            </button>
            {concluido ? (
              <button onClick={onConcluido} className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold">Ver contatos</button>
            ) : (
              <button
                onClick={executar}
                disabled={gravando || (resumo.criar + resumo.atualizar) === 0}
                className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-50"
              >
                {gravando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {gravando ? 'Importando…' : `Importar ${resumo.criar + resumo.atualizar}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// Combobox de empresa: filtra os clientes conforme o usuário digita
// e vincula ao clicar numa opção. Só vincula a empresas existentes.
// ============================================================
function EmpresaCombobox({ clientes, empresaId, empresaNome, temTextoPlanilha, onSelecionar }: {
  clientes: any[]
  empresaId: string | null
  empresaNome: string | null
  temTextoPlanilha: boolean
  onSelecionar: (cliente: any | null) => void
}) {
  const [aberto, setAberto] = useState(false)
  const [termo, setTermo] = useState('')
  const [ativo, setAtivo] = useState(0) // índice destacado para navegação por teclado
  const wrapRef = useRef<HTMLDivElement>(null)
  const listaRef = useRef<HTMLDivElement>(null)

  // "tem vínculo" cobre empresas do Cadastro (com id) e da Léo (só nome, id nulo)
  const temVinculo = !!empresaId || !!(empresaNome || '').trim()
  const nomeVinculadoLower = (empresaNome || '').trim().toLowerCase()

  // texto exibido: quando fechado, mostra a empresa vinculada; ao focar, limpa para buscar
  const valorInput = aberto ? termo : (empresaNome || '')

  useEffect(() => {
    if (!aberto) return
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setAberto(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [aberto])

  const filtrados = useMemo(() => {
    const t = termo.trim().toLowerCase()
    const base = t
      ? clientes.filter(c => (c.nome_empresa || '').toLowerCase().includes(t))
      : clientes
    return base.slice(0, 50)
  }, [clientes, termo])

  // Reposiciona o destaque ao filtrar ou (re)abrir
  useEffect(() => { setAtivo(0) }, [termo, aberto])

  // Mantém o item destacado visível ao navegar com as setas
  useEffect(() => {
    if (!aberto || !listaRef.current) return
    const el = listaRef.current.children[ativo] as HTMLElement | undefined
    if (el) el.scrollIntoView({ block: 'nearest' })
  }, [ativo, aberto])

  const selecionar = (c: any) => { onSelecionar(c); setAberto(false); setTermo('') }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!aberto) { setAberto(true); return }
      setAtivo(i => Math.min(i + 1, filtrados.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAtivo(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      if (aberto && filtrados[ativo]) {
        e.preventDefault()
        selecionar(filtrados[ativo])
      }
    } else if (e.key === 'Escape') {
      if (aberto) { e.preventDefault(); setAberto(false) }
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={valorInput}
          placeholder={temTextoPlanilha ? 'Em branco — buscar empresa…' : 'Buscar empresa…'}
          onFocus={() => { setTermo(''); setAberto(true) }}
          onChange={e => { setTermo(e.target.value); setAberto(true) }}
          onKeyDown={onKeyDown}
          className={clsx(
            'w-full px-2 py-1 rounded-md border text-[11px] focus:outline-none focus:border-brand-500',
            temVinculo
              ? 'border-emerald-300 bg-emerald-50/60 text-emerald-700 font-semibold'
              : 'border-slate-300 bg-white text-slate-600'
          )}
        />
        {temVinculo && (
          <button
            type="button"
            title="Remover vínculo (deixar em branco)"
            onClick={() => { onSelecionar(null); setTermo(''); setAberto(false) }}
            className="shrink-0 text-slate-400 hover:text-red-500"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {aberto && (
        <div ref={listaRef} className="absolute z-20 mt-1 w-full max-h-52 overflow-auto scrollbar-clean bg-white border border-slate-200 rounded-lg shadow-lg">
          {filtrados.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-slate-400">Nenhuma empresa encontrada</div>
          ) : (
            filtrados.map((c, idx) => {
              const selecionado = (c.id && c.id === empresaId) ||
                (c.nome_empresa || '').trim().toLowerCase() === nomeVinculadoLower
              const destacado = idx === ativo
              return (
                <button
                  key={c.id || `leo-${c.nome_empresa}-${idx}`}
                  type="button"
                  onClick={() => selecionar(c)}
                  onMouseEnter={() => setAtivo(idx)}
                  className={clsx(
                    'w-full text-left px-3 py-1.5 text-[11px] transition-colors truncate flex items-center justify-between gap-2',
                    destacado ? 'bg-brand-50' : '',
                    selecionado ? 'text-emerald-700 font-semibold' : 'text-slate-700'
                  )}
                >
                  <span className="truncate">{c.nome_empresa}</span>
                  {c.origem === 'leo' && (
                    <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-orange-50 text-orange-600 border border-orange-200">Léo</span>
                  )}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

// ============================================================
// View: Empresas (Cadastro de Clientes + Léo Madeiras)
// Colunas: Empresa, Contatos (qtd de e-mails), Tipo, Tickets (total), Ativo
// ============================================================
type EmpresaLinha = {
  chave: string
  nome: string
  tipo: string              // NORMAL | SHOPEE | LÉO MADEIRAS (ou o tipo do cliente)
  origem: 'cliente' | 'leo'
  id: string | null         // id do cliente (ou da empresa Léo)
  ativo: boolean
  contatos: number          // Total efetivo (diretos + vinculados)
  contatosDiretos: number   // Contatos diretos desta empresa
  contatosVinculados: number // Contatos herdados de empresas vinculadas
  contatosDiretosLista: any[] // Lista detalhada de contatos diretos
  contatosVinculadosLista: any[] // Lista detalhada de contatos vinculados
  tickets: number
  vinculadas: { chave: string; nome: string; origem: 'cliente' | 'leo' }[]
}

function EmpresasView({ clientes, leoEmpresas, contatos, tickets, emailsFuncionarios, grupos = [], onChangeClientes, onChangeLeo, onChangeContatos }: {
  clientes: any[]
  leoEmpresas: any[]
  contatos: any[]
  tickets: Ticket[]
  emailsFuncionarios: string[]
  grupos?: any[]
  onChangeClientes: () => void
  onChangeLeo: () => void
  onChangeContatos: () => void
}) {
  const [busca, setBusca] = useState('')
  const [salvandoId, setSalvandoId] = useState<string | null>(null)
  const [ordenarPor, setOrdenarPor] = useState<'nome' | 'vinculadas' | 'contatos' | 'tipo' | 'tickets' | 'ativo'>('nome')
  const [direcao, setDirecao] = useState<'asc' | 'desc'>('asc')
  const [filtroTipo, setFiltroTipo] = useState<'TODOS' | 'NORMAL' | 'SHOPEE' | 'LEO'>('TODOS')
  const [filtroAtivo, setFiltroAtivo] = useState<'TODOS' | 'ATIVAS' | 'INATIVAS'>('TODOS')
  const [filtroVinculo, setFiltroVinculo] = useState<'TODOS' | 'COM_VINCULO' | 'SEM_VINCULO'>('TODOS')
  const [soSemContato, setSoSemContato] = useState(false)
  const [novoContatoEmpresa, setNovoContatoEmpresa] = useState<EmpresaLinha | null>(null)
  const [vincularEmpresaModal, setVincularEmpresaModal] = useState<EmpresaLinha | null>(null)
  const [verContatosEmpresaChave, setVerContatosEmpresaChave] = useState<string | null>(null)
  const [contatoParaEditar, setContatoParaEditar] = useState<TicketContato | null>(null)
  const [vinculos, setVinculos] = useState<EmpresaVinculoItem[]>([])
  const navegar = useNavigate()
  // Overrides otimistas do "ativo" (até o refresh dos dados vindos do pai)
  const [ativoLocal, setAtivoLocal] = useState<Record<string, boolean>>({})

  const carregarVinculos = () => {
    api.getEmpresaVinculos().then(setVinculos).catch(() => {})
  }

  useEffect(() => {
    carregarVinculos()
  }, [])

  // Map: grupo_id -> EmpresaVinculoItem[]
  const grupoMap = useMemo(() => {
    const m = new Map<string, EmpresaVinculoItem[]>()
    vinculos.forEach(v => {
      if (!m.has(v.grupo_id)) m.set(v.grupo_id, [])
      m.get(v.grupo_id)!.push(v)
    })
    return m
  }, [vinculos])

  // Map: empresa_chave -> EmpresaVinculoItem
  const vinculoPorChave = useMemo(() => {
    const m = new Map<string, EmpresaVinculoItem>()
    vinculos.forEach(v => m.set(v.empresa_chave, v))
    return m
  }, [vinculos])

  const norm = (v: any) => (v ?? '').toString().trim().toLowerCase()

  // Resolve a empresa de cada contato (nome normalizado) para contagem
  const empresaDoContato = (ct: any): string => {
    const email = norm(ct.email)
    if (email && emailsFuncionarios.includes(email)) return 'mantran'
    const nome = ct.empresa_id
      ? (clientes.find((c: any) => c.id === ct.empresa_id)?.nome_empresa || ct.empresa_nome)
      : ct.empresa_nome
    return norm(nome)
  }

  // contato_id -> nome de empresa normalizado (para casar tickets)
  const empresaPorContatoId = useMemo(() => {
    const m = new Map<string, string>()
    contatos.forEach((ct: any) => { if (ct.id) m.set(ct.id, empresaDoContato(ct)) })
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contatos, clientes, emailsFuncionarios])

  // email -> nome de empresa normalizado (fallback para tickets sem contato_id)
  const empresaPorEmail = useMemo(() => {
    const m = new Map<string, string>()
    contatos.forEach((ct: any) => { if (ct.email) m.set(norm(ct.email), empresaDoContato(ct)) })
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contatos, clientes, emailsFuncionarios])

  const empresaDoTicket = (t: Ticket): string => {
    if (t.contato_id && empresaPorContatoId.has(t.contato_id)) return empresaPorContatoId.get(t.contato_id)!
    const email = norm(t.cliente_email)
    if (email && empresaPorEmail.has(email)) return empresaPorEmail.get(email)!
    return ''
  }

  const getVinculadas = (chave: string) => {
    const vItem = vinculoPorChave.get(chave)
    if (!vItem) return []
    return (grupoMap.get(vItem.grupo_id) || [])
      .filter(m => m.empresa_chave !== chave)
      .map(m => ({ chave: m.empresa_chave, nome: m.empresa_nome, origem: m.origem as 'cliente' | 'leo' }))
  }

  const linhas = useMemo<EmpresaLinha[]>(() => {
    // 1) Contatos agrupados por nome normalizado e por empresa_id (cliente)
    const contatosPorNome = new Map<string, any[]>()
    const contatosPorClienteId = new Map<string, any[]>()
    contatos.forEach((ct: any) => {
      const email = norm(ct.email)
      if (email && emailsFuncionarios.includes(email)) return
      if (ct.empresa_id) {
        if (!contatosPorClienteId.has(ct.empresa_id)) contatosPorClienteId.set(ct.empresa_id, [])
        contatosPorClienteId.get(ct.empresa_id)!.push(ct)
      }
      const chaveNome = empresaDoContato(ct)
      if (chaveNome) {
        if (!contatosPorNome.has(chaveNome)) contatosPorNome.set(chaveNome, [])
        contatosPorNome.get(chaveNome)!.push(ct)
      }
    })

    const getContatosDiretos = (origem: 'cliente' | 'leo', id: string | null, nome: string): any[] => {
      const porNome = contatosPorNome.get(norm(nome)) || []
      if (origem === 'cliente' && id) {
        const porId = contatosPorClienteId.get(id) || []
        const vistos = new Set(porNome.map((c: any) => c.id || norm(c.email) || norm(c.nome)))
        const extras = porId.filter((c: any) => !vistos.has(c.id || norm(c.email) || norm(c.nome)))
        return [...porNome, ...extras]
      }
      return porNome
    }

    const ticketCount = new Map<string, number>()
    tickets.forEach((t: Ticket) => {
      const chave = empresaDoTicket(t)
      if (!chave) return
      ticketCount.set(chave, (ticketCount.get(chave) || 0) + 1)
    })

    const montarLinha = (
      origem: 'cliente' | 'leo',
      id: string | null,
      nome: string,
      tipo: string,
      chave: string
    ): EmpresaLinha => {
      const vinculadas = getVinculadas(chave)
      const contatosDiretosLista = getContatosDiretos(origem, id, nome)

      // Chaves para não duplicar contatos (por email ou id/nome)
      const chavesDiretas = new Set(
        contatosDiretosLista.map((c: any) => norm(c.email) || c.id || norm(c.nome)).filter(Boolean)
      )

      // Coleta contatos herdados das empresas vinculadas
      const contatosVinculadosLista: any[] = []
      const chavesVinculadasVistas = new Set(chavesDiretas)

      vinculadas.forEach(v => {
        const vId = v.chave.startsWith('cli:') || v.chave.startsWith('leo:') ? v.chave.slice(4) : null
        const cts = getContatosDiretos(v.origem, vId, v.nome)
        cts.forEach((ct: any) => {
          const key = norm(ct.email) || ct.id || norm(ct.nome)
          if (key && chavesVinculadasVistas.has(key)) return
          if (key) chavesVinculadasVistas.add(key)
          contatosVinculadosLista.push({
            ...ct,
            _origemEmpresaNome: v.nome,
            _origemEmpresaChave: v.chave
          })
        })
      })

      const contatosDiretos = contatosDiretosLista.length
      const contatosVinculados = contatosVinculadosLista.length
      const contatosTotal = contatosDiretos + contatosVinculados

      return {
        chave,
        nome: nome || '(sem nome)',
        tipo,
        origem,
        id,
        ativo: ativoLocal[chave] ?? true,
        contatos: contatosTotal,
        contatosDiretos,
        contatosVinculados,
        contatosDiretosLista,
        contatosVinculadosLista,
        tickets: ticketCount.get(norm(nome)) || 0,
        vinculadas
      }
    }

    // 2) Base unificada: clientes + leo (sem duplicar por nome)
    const nomesClientes = new Set(clientes.map((c: any) => norm(c.nome_empresa)))
    const base: EmpresaLinha[] = clientes.map((c: any) => {
      const chave = 'cli:' + c.id
      const linha = montarLinha('cliente', c.id, c.nome_empresa, c.tipo || 'NORMAL', chave)
      if (ativoLocal[chave] === undefined && c.ativo !== undefined) {
        linha.ativo = c.ativo !== false
      }
      return linha
    })

    const leo: EmpresaLinha[] = (leoEmpresas || [])
      .filter((e: any) => !nomesClientes.has(norm(e.nome_empresa)))
      .map((e: any) => {
        const chave = 'leo:' + e.id
        const linha = montarLinha('leo', e.id, e.nome_empresa, 'LÉO MADEIRAS', chave)
        if (ativoLocal[chave] === undefined && e.ativo !== undefined) {
          linha.ativo = e.ativo !== false
        }
        return linha
      })

    return [...base, ...leo]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientes, leoEmpresas, contatos, tickets, emailsFuncionarios, ativoLocal, vinculos, grupoMap, vinculoPorChave])

  const verContatosEmpresa = useMemo(() => {
    if (!verContatosEmpresaChave) return null
    return linhas.find(l => l.chave === verContatosEmpresaChave) || null
  }, [verContatosEmpresaChave, linhas])

  const tipoCasa = (tipoEmpresa: string): boolean => {
    if (filtroTipo === 'TODOS') return true
    const t = tipoEmpresa.toUpperCase()
    if (filtroTipo === 'LEO') return t.includes('LÉO') || t.includes('LEO')
    if (filtroTipo === 'SHOPEE') return t.includes('SHOPEE')
    if (filtroTipo === 'NORMAL') return !t.includes('SHOPEE') && !t.includes('LÉO') && !t.includes('LEO')
    return true
  }

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    const arr = linhas.filter(l => {
      if (t) {
        const bateNome = l.nome.toLowerCase().includes(t)
        const bateTipo = l.tipo.toLowerCase().includes(t)
        const bateVinculadas = l.vinculadas.some(v => v.nome.toLowerCase().includes(t))
        if (!bateNome && !bateTipo && !bateVinculadas) return false
      }
      if (!tipoCasa(l.tipo)) return false
      if (filtroAtivo === 'ATIVAS' && !l.ativo) return false
      if (filtroAtivo === 'INATIVAS' && l.ativo) return false
      if (filtroVinculo === 'COM_VINCULO' && l.vinculadas.length === 0) return false
      if (filtroVinculo === 'SEM_VINCULO' && l.vinculadas.length > 0) return false
      if (soSemContato && l.contatos > 0) return false
      return true
    })
    const fator = direcao === 'asc' ? 1 : -1
    return [...arr].sort((a, b) => {
      let r = 0
      if (ordenarPor === 'nome') r = a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' })
      else if (ordenarPor === 'vinculadas') r = a.vinculadas.length - b.vinculadas.length
      else if (ordenarPor === 'tipo') r = a.tipo.localeCompare(b.tipo, 'pt-BR', { sensitivity: 'base' })
      else if (ordenarPor === 'contatos') r = (a.contatos - b.contatos) || (a.contatosDiretos - b.contatosDiretos)
      else if (ordenarPor === 'tickets') r = a.tickets - b.tickets
      else if (ordenarPor === 'ativo') r = (a.ativo === b.ativo ? 0 : a.ativo ? -1 : 1)
      return r * fator
    })
  }, [linhas, busca, ordenarPor, direcao, filtroTipo, filtroAtivo, filtroVinculo, soSemContato])

  const alternarOrd = (campo: typeof ordenarPor) => {
    if (ordenarPor === campo) setDirecao(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setOrdenarPor(campo); setDirecao('asc') }
  }

  const toggleAtivo = async (l: EmpresaLinha) => {
    if (!l.id) return
    const novo = !l.ativo
    setAtivoLocal(prev => ({ ...prev, [l.chave]: novo }))
    setSalvandoId(l.chave)
    try {
      if (l.origem === 'cliente') await api.updateCliente(l.id, { ativo: novo })
      else await api.updateLeoEmpresa(l.id, { ativo: novo })
      if (l.origem === 'cliente') onChangeClientes(); else onChangeLeo()
    } catch (e: any) {
      setAtivoLocal(prev => ({ ...prev, [l.chave]: l.ativo })) // reverte
      alert('Não foi possível salvar o status. Verifique se a coluna "ativo" existe na tabela.\n\n' + (e?.message || ''))
    } finally {
      setSalvandoId(null)
    }
  }

  const tipoBadge = (tipo: string) => {
    const t = tipo.toUpperCase()
    if (t.includes('SHOPEE')) return 'bg-orange-50 text-orange-700 border-orange-200'
    if (t.includes('LÉO') || t.includes('LEO')) return 'bg-amber-50 text-amber-700 border-amber-200'
    return 'bg-blue-50 text-blue-700 border-blue-200'
  }

  const totalAtivas = linhas.filter(l => l.ativo).length
  const totalSemContato = linhas.filter(l => l.contatos === 0).length

  // Contadores que refletem o recorte atual (busca + ativo + sem-contato),
  // ignorando o próprio filtro de Tipo para que os cards funcionem como atalho.
  const contadores = useMemo(() => {
    const t = busca.trim().toLowerCase()
    const base = linhas.filter(l => {
      if (t) {
        const bateNome = l.nome.toLowerCase().includes(t)
        const bateTipo = l.tipo.toLowerCase().includes(t)
        const bateVinculadas = l.vinculadas.some(v => v.nome.toLowerCase().includes(t))
        if (!bateNome && !bateTipo && !bateVinculadas) return false
      }
      if (filtroAtivo === 'ATIVAS' && !l.ativo) return false
      if (filtroAtivo === 'INATIVAS' && l.ativo) return false
      if (filtroVinculo === 'COM_VINCULO' && l.vinculadas.length === 0) return false
      if (filtroVinculo === 'SEM_VINCULO' && l.vinculadas.length > 0) return false
      if (soSemContato && l.contatos > 0) return false
      return true
    })
    const ehLeo = (tp: string) => { const u = tp.toUpperCase(); return u.includes('LÉO') || u.includes('LEO') }
    const ehShopee = (tp: string) => tp.toUpperCase().includes('SHOPEE')
    return {
      total: base.length,
      normal: base.filter(l => !ehShopee(l.tipo) && !ehLeo(l.tipo)).length,
      shopee: base.filter(l => ehShopee(l.tipo)).length,
      leo: base.filter(l => ehLeo(l.tipo)).length,
      ativas: base.filter(l => l.ativo).length,
      inativas: base.filter(l => !l.ativo).length,
      vinculadas: base.filter(l => l.vinculadas.length > 0).length,
      semContato: base.filter(l => l.contatos === 0).length
    }
  }, [linhas, busca, filtroAtivo, filtroVinculo, soSemContato])

  const COLS = 'minmax(200px,2fr) minmax(95px,0.7fr) minmax(85px,0.6fr) minmax(120px,0.9fr) minmax(80px,0.6fr) minmax(70px,0.5fr) minmax(120px,0.8fr)'

  const Th = ({ campo, label, right }: { campo: typeof ordenarPor; label: string; right?: boolean }) => (
    <button
      type="button"
      onClick={() => alternarOrd(campo)}
      className={clsx(
        'px-4 py-3 flex items-center gap-1 uppercase tracking-wide transition-colors hover:text-brand-600 cursor-pointer select-none',
        right ? 'justify-end' : 'text-left',
        ordenarPor === campo ? 'text-brand-600' : 'text-slate-500'
      )}
    >
      <span className="truncate">{label}</span>
      {ordenarPor === campo && (direcao === 'asc' ? <ArrowUp className="w-3 h-3 shrink-0" /> : <ArrowDown className="w-3 h-3 shrink-0" />)}
    </button>
  )

  return (
    <div className="max-w-none w-full min-w-0 flex flex-col flex-1 min-h-0 pl-12">
      <div className="shrink-0 space-y-4 pb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2">
                <span>Empresas</span>
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500">{linhas.length} empresa(s) • {totalAtivas} ativa(s)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navegar(`/campanha-email${filtroTipo !== 'TODOS' ? `?tipo=${filtroTipo}` : ''}`)}
            className="shrink-0 py-2 px-3 sm:px-4 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-brand-600 text-white hover:bg-brand-700 shadow-sm transition-colors cursor-pointer"
            title="Criar campanha de e-mail"
          >
            <Mail className="w-4 h-4 shrink-0" />
            <span>Enviar e-mail</span>
          </button>
        </div>

        {/* Cards de contador (clicáveis — refletem os filtros atuais) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {([
            { key: 'total', label: 'Total', valor: contadores.total, cor: 'slate', ativo: filtroTipo === 'TODOS' && filtroAtivo === 'TODOS' && filtroVinculo === 'TODOS' && !soSemContato, onClick: () => { setFiltroTipo('TODOS'); setFiltroAtivo('TODOS'); setFiltroVinculo('TODOS'); setSoSemContato(false) } },
            { key: 'normal', label: 'Normal', valor: contadores.normal, cor: 'blue', ativo: filtroTipo === 'NORMAL', onClick: () => setFiltroTipo(filtroTipo === 'NORMAL' ? 'TODOS' : 'NORMAL') },
            { key: 'shopee', label: 'Shopee', valor: contadores.shopee, cor: 'orange', ativo: filtroTipo === 'SHOPEE', onClick: () => setFiltroTipo(filtroTipo === 'SHOPEE' ? 'TODOS' : 'SHOPEE') },
            { key: 'leo', label: 'Léo Madeiras', valor: contadores.leo, cor: 'amber', ativo: filtroTipo === 'LEO', onClick: () => setFiltroTipo(filtroTipo === 'LEO' ? 'TODOS' : 'LEO') },
            { key: 'ativas', label: 'Ativas', valor: contadores.ativas, cor: 'emerald', ativo: filtroAtivo === 'ATIVAS', onClick: () => setFiltroAtivo(filtroAtivo === 'ATIVAS' ? 'TODOS' : 'ATIVAS') },
            { key: 'inativas', label: 'Inativas', valor: contadores.inativas, cor: 'slate', ativo: filtroAtivo === 'INATIVAS', onClick: () => setFiltroAtivo(filtroAtivo === 'INATIVAS' ? 'TODOS' : 'INATIVAS') },
            { key: 'vinculadas', label: 'Vinculadas', valor: contadores.vinculadas, cor: 'indigo', ativo: filtroVinculo === 'COM_VINCULO', onClick: () => setFiltroVinculo(filtroVinculo === 'COM_VINCULO' ? 'TODOS' : 'COM_VINCULO') },
            { key: 'sem', label: 'Sem contato', valor: contadores.semContato, cor: 'rose', ativo: soSemContato, onClick: () => setSoSemContato(v => !v) }
          ] as { key: string; label: string; valor: number; cor: string; ativo: boolean; onClick: () => void }[]).map(card => {
            const cores: Record<string, { on: string; num: string }> = {
              slate: { on: 'border-slate-400 bg-slate-50', num: 'text-slate-700' },
              blue: { on: 'border-blue-400 bg-blue-50', num: 'text-blue-700' },
              orange: { on: 'border-orange-400 bg-orange-50', num: 'text-orange-700' },
              amber: { on: 'border-amber-400 bg-amber-50', num: 'text-amber-700' },
              emerald: { on: 'border-emerald-400 bg-emerald-50', num: 'text-emerald-700' },
              indigo: { on: 'border-indigo-400 bg-indigo-50', num: 'text-indigo-700' },
              rose: { on: 'border-rose-400 bg-rose-50', num: 'text-rose-700' }
            }
            const c = cores[card.cor] || cores.slate
            return (
              <button
                key={card.key}
                type="button"
                onClick={card.onClick}
                className={clsx(
                  'rounded-xl border p-2.5 text-left transition-all cursor-pointer',
                  card.ativo ? c.on + ' shadow-sm' : 'border-slate-200 bg-white hover:border-slate-300'
                )}
              >
                <div className={clsx('text-xl font-black tabular-nums', card.ativo ? c.num : 'text-slate-800')}>{card.valor}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 truncate">{card.label}</div>
              </button>
            )
          })}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Pesquisar por empresa, tipo ou empresas vinculadas..."
            value={busca}
            onChange={e => setBusca(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500 shadow-sm"
          />
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Tipo:</span>
            <select
              value={filtroTipo}
              onChange={e => setFiltroTipo(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              <option value="TODOS">Todos</option>
              <option value="NORMAL">Normal</option>
              <option value="SHOPEE">Shopee</option>
              <option value="LEO">Léo Madeiras</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Ativo:</span>
            <select
              value={filtroAtivo}
              onChange={e => setFiltroAtivo(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              <option value="TODOS">Todas</option>
              <option value="ATIVAS">Ativas</option>
              <option value="INATIVAS">Inativas</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Vínculo:</span>
            <select
              value={filtroVinculo}
              onChange={e => setFiltroVinculo(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              <option value="TODOS">Todos</option>
              <option value="COM_VINCULO">Com vínculo</option>
              <option value="SEM_VINCULO">Sem vínculo</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => setSoSemContato(v => !v)}
            className={clsx(
              'px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5',
              soSemContato
                ? 'bg-rose-50 border-rose-300 text-rose-700'
                : 'bg-white border-slate-300 text-slate-600 hover:border-rose-300 hover:text-rose-600'
            )}
            title="Mostrar apenas empresas sem nenhum contato"
          >
            <AlertCircle className="w-3.5 h-3.5" />
            Sem contato ({totalSemContato})
          </button>
          {(filtroTipo !== 'TODOS' || filtroAtivo !== 'TODOS' || filtroVinculo !== 'TODOS' || soSemContato || busca) && (
            <button
              type="button"
              onClick={() => { setFiltroTipo('TODOS'); setFiltroAtivo('TODOS'); setFiltroVinculo('TODOS'); setSoSemContato(false); setBusca('') }}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:text-brand-600 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Limpar filtros
            </button>
          )}
          <span className="ml-auto text-[11px] text-slate-400">{filtradas.length} de {linhas.length}</span>
        </div>
      </div>

      <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col">
        <div className="flex-1 min-h-0 overflow-auto scrollbar-clean">
          <div className="min-w-[760px]">
            <div
              className="grid sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wide text-slate-500"
              style={{ gridTemplateColumns: COLS }}
            >
              <Th campo="nome" label="Empresa" />
              <Th campo="vinculadas" label="Vinculadas" />
              <Th campo="contatos" label="Contatos" />
              <Th campo="tipo" label="Tipo" />
              <Th campo="tickets" label="Tickets" />
              <Th campo="ativo" label="Ativo" />
              <div className="px-4 py-3 text-right">Ações</div>
            </div>

            {filtradas.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">Nenhuma empresa encontrada.</div>
            ) : (
              filtradas.map(l => (
                <div
                  key={l.chave}
                  className="grid items-center border-b border-slate-100 text-sm text-slate-600 hover:bg-brand-50/30 transition-colors"
                  style={{ gridTemplateColumns: COLS }}
                >
                  <div className="px-4 py-3 flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-500 uppercase shrink-0">
                      {(l.nome || '?').charAt(0)}
                    </div>
                    <span className="font-semibold text-slate-800 truncate" title={l.nome}>{l.nome}</span>
                  </div>

                  {/* Coluna Empresas Vinculadas: Quantidade clicável + Botão '+' */}
                  <div className="px-4 py-3 flex items-center gap-1.5 min-w-0">
                    {l.vinculadas.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setVincularEmpresaModal(l)}
                        className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-black text-xs tabular-nums cursor-pointer transition-colors shadow-2xs"
                        title={`Clique para ver quais são as ${l.vinculadas.length} empresas vinculadas`}
                      >
                        {l.vinculadas.length}
                      </button>
                    ) : (
                      <span className="tabular-nums text-slate-400 text-xs px-1.5">0</span>
                    )}

                    <button
                      type="button"
                      onClick={() => setVincularEmpresaModal(l)}
                      className="w-5 h-5 rounded-md border border-slate-200 bg-white hover:border-indigo-400 hover:text-indigo-600 hover:bg-indigo-50/50 text-slate-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title={l.vinculadas.length > 0 ? 'Adicionar ou alterar empresas vinculadas' : 'Vincular empresas deste cliente'}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Coluna Contatos: Diretos + Herdados por Vínculo */}
                  <div className="px-4 py-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setVerContatosEmpresaChave(l.chave)}
                      className="group/cont inline-flex items-center gap-1.5 px-2 py-1 -mx-2 -my-1 rounded-lg hover:bg-brand-50/80 border border-transparent hover:border-brand-200 transition-all cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                      title={l.contatos > 0 ? `Clique para ver os ${l.contatos} contato(s) de ${l.nome}` : `Nenhum contato cadastrado. Clique para ver ou adicionar contatos de ${l.nome}`}
                    >
                      {l.contatosDiretos === 0 && l.contatosVinculados === 0 ? (
                        <span className="tabular-nums text-slate-400 group-hover/cont:text-brand-600 text-xs px-1 font-medium transition-colors">
                          0
                        </span>
                      ) : l.contatosDiretos === 0 && l.contatosVinculados > 0 ? (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold text-xs tabular-nums group-hover/cont:bg-indigo-100 group-hover/cont:border-indigo-300 shadow-2xs transition-colors"
                        >
                          <Link2 className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span>{l.contatosVinculados}</span>
                          <span className="text-[10px] font-medium text-indigo-500 hidden xl:inline">vinculado</span>
                        </span>
                      ) : l.contatosDiretos > 0 && l.contatosVinculados > 0 ? (
                        <div className="flex items-center gap-1.5 tabular-nums">
                          <span className="font-semibold text-slate-800 group-hover/cont:text-brand-700 text-xs underline-offset-2 group-hover/cont:underline transition-colors">{l.contatosDiretos}</span>
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold group-hover/cont:bg-indigo-100 group-hover/cont:border-indigo-300 shadow-2xs transition-colors"
                          >
                            <Link2 className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                            +{l.contatosVinculados}
                          </span>
                        </div>
                      ) : (
                        <span className="tabular-nums font-semibold text-slate-700 group-hover/cont:text-brand-700 text-xs px-1 underline-offset-2 group-hover/cont:underline transition-colors">
                          {l.contatosDiretos}
                        </span>
                      )}
                    </button>
                  </div>
                  <div className="px-4 py-3">
                    <span className={clsx('inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold', tipoBadge(l.tipo))}>
                      {l.tipo}
                    </span>
                  </div>
                  <div className="px-4 py-3 tabular-nums">{l.tickets}</div>
                  <div className="px-4 py-3">
                    <label className="inline-flex items-center cursor-pointer" title={l.ativo ? 'Ativa' : 'Inativa'}>
                      <input
                        type="checkbox"
                        checked={l.ativo}
                        disabled={salvandoId === l.chave}
                        onChange={() => toggleAtivo(l)}
                        className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer disabled:opacity-50"
                      />
                    </label>
                  </div>

                  {/* Ações (Apenas contato, sem botão extra de vincular) */}
                  <div className="px-4 py-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setNovoContatoEmpresa(l)}
                      className={clsx(
                        'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
                        l.contatos === 0
                          ? 'bg-brand-600 text-white border-brand-600 hover:bg-brand-700'
                          : 'bg-white text-slate-600 border-slate-300 hover:border-brand-400 hover:text-brand-600'
                      )}
                      title={
                        l.contatos === 0
                          ? 'Esta empresa não tem contato direto nem vinculado — clique para adicionar'
                          : l.contatosDiretos === 0 && l.contatosVinculados > 0
                            ? `Possui ${l.contatosVinculados} contato(s) via empresa vinculada. Clique para adicionar outro contato direto para esta empresa.`
                            : 'Adicionar outro contato'
                      }
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{l.contatos === 0 ? 'Adicionar contato' : 'Contato'}</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {novoContatoEmpresa && (
        <NovoContatoEmpresaModal
          empresa={novoContatoEmpresa}
          onClose={() => setNovoContatoEmpresa(null)}
          onSalvo={() => { setNovoContatoEmpresa(null); onChangeContatos() }}
        />
      )}

      {vincularEmpresaModal && (
        <VincularEmpresasModal
          empresa={vincularEmpresaModal}
          todasEmpresas={linhas}
          onClose={() => setVincularEmpresaModal(null)}
          onSalvo={() => {
            setVincularEmpresaModal(null)
            carregarVinculos()
          }}
        />
      )}

      {verContatosEmpresa && (
        <VerContatosEmpresaModal
          empresa={verContatosEmpresa}
          onClose={() => setVerContatosEmpresaChave(null)}
          onNovoContato={() => setNovoContatoEmpresa(verContatosEmpresa)}
          onEditarContato={c => setContatoParaEditar(c)}
        />
      )}

      {contatoParaEditar && (
        <ContatoModal
          contato={contatoParaEditar}
          clientes={clientes}
          leoEmpresas={leoEmpresas}
          grupos={grupos || []}
          onClose={() => setContatoParaEditar(null)}
          onChange={() => {
            onChangeContatos()
          }}
        />
      )}

    </div>
  )
}

// ============================================================
// Modal: Visualizar Contatos da Empresa
// ============================================================
function VerContatosEmpresaModal({
  empresa,
  onClose,
  onNovoContato,
  onEditarContato
}: {
  empresa: EmpresaLinha
  onClose: () => void
  onNovoContato: () => void
  onEditarContato: (c: TicketContato) => void
}) {
  const [busca, setBusca] = useState('')
  const [filtroAba, setFiltroAba] = useState<'todos' | 'diretos' | 'vinculados'>('todos')
  const [copiadoEmail, setCopiadoEmail] = useState<string | null>(null)

  const copiarEmail = (email: string) => {
    if (!email) return
    navigator.clipboard.writeText(email)
    setCopiadoEmail(email)
    setTimeout(() => setCopiadoEmail(null), 2000)
  }

  const diretosLista = empresa.contatosDiretosLista || []
  const vinculadosLista = empresa.contatosVinculadosLista || []
  const temVinculados = vinculadosLista.length > 0

  const todosContatos = useMemo(() => {
    const d = diretosLista.map((c: any) => ({
      ...c,
      _tipoRelacao: 'direto' as const,
      _origemNome: empresa.nome
    }))
    const v = vinculadosLista.map((c: any) => ({
      ...c,
      _tipoRelacao: 'vinculado' as const,
      _origemNome: c._origemEmpresaNome || 'Empresa Vinculada'
    }))
    return [...d, ...v]
  }, [diretosLista, vinculadosLista, empresa.nome])

  const contatosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    const qDigits = q.replace(/\D/g, '')

    return todosContatos.filter(c => {
      if (filtroAba === 'diretos' && c._tipoRelacao !== 'direto') return false
      if (filtroAba === 'vinculados' && c._tipoRelacao !== 'vinculado') return false
      if (!q) return true

      const matchNome = (c.nome || '').toLowerCase().includes(q)
      const matchEmail = (c.email || '').toLowerCase().includes(q) || (c.email_secundario || '').toLowerCase().includes(q)
      const matchCargo = (c.cargo || '').toLowerCase().includes(q)
      const matchOrigem = (c._origemNome || '').toLowerCase().includes(q)
      const matchTel = qDigits ? (
        ((c.celular || '').replace(/\D/g, '').includes(qDigits)) ||
        ((c.telefone_comercial || '').replace(/\D/g, '').includes(qDigits))
      ) : false

      return matchNome || matchEmail || matchCargo || matchOrigem || matchTel
    })
  }, [todosContatos, busca, filtroAba])

  const tipoBadgeModal = (tipo: string) => {
    const t = (tipo || '').toUpperCase()
    if (t.includes('SHOPEE')) return 'bg-amber-500/10 text-amber-700 border-amber-300'
    if (t.includes('LÉO') || t.includes('LEO')) return 'bg-emerald-500/10 text-emerald-700 border-emerald-300'
    return 'bg-blue-500/10 text-blue-700 border-blue-300'
  }

  const getIniciais = (nome: string) => {
    const partes = (nome || '').trim().split(/\s+/).filter(Boolean)
    if (partes.length === 0) return '?'
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase()
  }

  return (
    <div
      className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl flex flex-col max-h-[90vh] overflow-hidden">
        
        {/* Cabeçalho */}
        <div className="flex items-start justify-between p-4 sm:p-5 border-b border-slate-200 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-slate-900 text-base sm:text-lg leading-tight truncate">
                  {empresa.nome}
                </h3>
                <span className={clsx('inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold', tipoBadgeModal(empresa.tipo))}>
                  {empresa.tipo}
                </span>
                <span className={clsx('inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border', empresa.ativo ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200')}>
                  {empresa.ativo ? 'Ativa' : 'Inativa'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                <span>Total de <strong>{empresa.contatos}</strong> contato(s)</span>
                {temVinculados && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-600 font-medium">{diretosLista.length} direto(s)</span>
                    <span className="text-slate-300">•</span>
                    <span className="text-indigo-600 font-medium inline-flex items-center gap-1">
                      <Link2 className="w-3 h-3 text-indigo-500" />
                      {vinculadosLista.length} herdado(s) por vínculo
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onNovoContato}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              title="Cadastrar novo contato para esta empresa"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Novo Contato</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Barra de Filtro e Busca */}
        <div className="p-3 sm:p-4 border-b border-slate-100 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busca}
              onChange={e => setBusca(e.target.value)}
              placeholder="Pesquisar por nome, e-mail, cargo, celular..."
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs focus:outline-none focus:border-brand-500 focus:bg-white transition-colors"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {temVinculados && (
            <div className="flex items-center rounded-xl bg-slate-100 p-1 text-xs shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setFiltroAba('todos')}
                className={clsx(
                  'px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer',
                  filtroAba === 'todos' ? 'bg-white text-slate-800 shadow-2xs' : 'text-slate-500 hover:text-slate-700'
                )}
              >
                Todos ({todosContatos.length})
              </button>
              <button
                type="button"
                onClick={() => setFiltroAba('diretos')}
                className={clsx(
                  'px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer',
                  filtroAba === 'diretos' ? 'bg-white text-slate-800 shadow-2xs' : 'text-slate-500 hover:text-slate-700'
                )}
              >
                Diretos ({diretosLista.length})
              </button>
              <button
                type="button"
                onClick={() => setFiltroAba('vinculados')}
                className={clsx(
                  'inline-flex items-center gap-1 px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer',
                  filtroAba === 'vinculados' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-indigo-600 hover:text-indigo-800'
                )}
              >
                <Link2 className="w-3 h-3 text-indigo-500" />
                Vinculados ({vinculadosLista.length})
              </button>
            </div>
          )}
        </div>

        {/* Lista de Contatos */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5 min-h-0 bg-slate-50/50">
          {contatosFiltrados.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <Users className="w-6 h-6" />
              </div>
              {todosContatos.length === 0 ? (
                <>
                  <h4 className="font-semibold text-slate-800 text-sm mb-1">
                    Nenhum contato cadastrado
                  </h4>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto mb-4">
                    Esta empresa ainda não possui contatos associados. Cadastre o primeiro contato agora.
                  </p>
                  <button
                    type="button"
                    onClick={onNovoContato}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Cadastrar Primeiro Contato
                  </button>
                </>
              ) : (
                <>
                  <h4 className="font-semibold text-slate-800 text-sm mb-1">
                    Nenhum contato encontrado
                  </h4>
                  <p className="text-xs text-slate-500 mb-3">
                    Nenhum resultado corresponde à busca "{busca}".
                  </p>
                  <button
                    type="button"
                    onClick={() => { setBusca(''); setFiltroAba('todos') }}
                    className="text-xs text-brand-600 hover:text-brand-700 font-semibold underline underline-offset-2 cursor-pointer"
                  >
                    Limpar filtros de busca
                  </button>
                </>
              )}
            </div>
          ) : (
            contatosFiltrados.map((c: any) => {
              const whatsDigits = soDigitosTelefone(c.celular)
              const telComercialDigits = soDigitosTelefone(c.telefone_comercial)
              const temWhats = whatsDigits.length >= 10
              const linkWhats = temWhats ? `https://wa.me/55${whatsDigits}` : null

              return (
                <div
                  key={c.id || c.email || c.nome}
                  className="bg-white border border-slate-200 rounded-xl p-3 sm:p-3.5 hover:border-slate-300 hover:shadow-sm transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-brand-50 border border-brand-100 text-brand-700 font-bold flex items-center justify-center text-xs shrink-0 tracking-wider">
                      {getIniciais(c.nome)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 text-sm">
                          {c.nome || '(sem nome)'}
                        </span>
                        {c._tipoRelacao === 'vinculado' ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold"
                            title={`Contato pertencente à empresa vinculada: ${c._origemNome}`}
                          >
                            <Link2 className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span>via {c._origemNome}</span>
                          </span>
                        ) : temVinculados ? (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-medium">
                            Direto
                          </span>
                        ) : null}
                      </div>

                      {c.cargo && (
                        <div className="text-xs text-slate-500 font-medium mt-0.5">
                          {c.cargo}
                        </div>
                      )}

                      <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-600 flex-wrap">
                        {c.email ? (
                          <div className="inline-flex items-center gap-1.5 group/email">
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <a
                              href={`mailto:${c.email}`}
                              className="text-brand-600 hover:text-brand-700 hover:underline truncate max-w-[220px]"
                              title={`Enviar e-mail para ${c.email}`}
                            >
                              {c.email}
                            </a>
                            <button
                              type="button"
                              onClick={() => copiarEmail(c.email)}
                              className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                              title="Copiar e-mail"
                            >
                              {copiadoEmail === c.email ? (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-600">
                                  <Check className="w-3 h-3" /> Copiado!
                                </span>
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic text-[11px]">(sem e-mail)</span>
                        )}

                        {c.celular && (
                          <div className="inline-flex items-center gap-1.5">
                            {linkWhats ? (
                              <a
                                href={linkWhats}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-md font-semibold text-xs transition-colors"
                                title={`Abrir conversa no WhatsApp com ${c.nome} (${formatTelefone(c.celular)})`}
                              >
                                <MessageCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>{formatTelefone(c.celular)}</span>
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-slate-600">
                                <Phone className="w-3 h-3 text-slate-400" />
                                <span>{formatTelefone(c.celular)}</span>
                              </span>
                            )}
                          </div>
                        )}

                        {c.telefone_comercial && (
                          <a
                            href={telComercialDigits ? `tel:${telComercialDigits}` : undefined}
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                            title={`Ligar para ${formatTelefone(c.telefone_comercial)}`}
                          >
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{formatTelefone(c.telefone_comercial)}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      onClick={() => onEditarContato(c)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                      title={`Ver perfil completo e editar contato ${c.nome}`}
                    >
                      <Pencil className="w-3 h-3 text-slate-500" />
                      <span>Ver Perfil / Editar</span>
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Rodapé */}
        <div className="p-3 sm:p-4 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <span>
            Exibindo <strong>{contatosFiltrados.length}</strong> de <strong>{todosContatos.length}</strong> contato(s)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>

      </div>
    </div>
  )
}

// ============================================================
// Modal: Novo contato vinculado a uma empresa (a partir da aba Empresas)
// ============================================================
function NovoContatoEmpresaModal({ empresa, onClose, onSalvo }: {
  empresa: EmpresaLinha
  onClose: () => void
  onSalvo: () => void
}) {
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [telefone, setTelefone] = useState('')
  const [celular, setCelular] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  const inputCls = 'w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500'
  const labelCls = 'block text-xs font-bold text-slate-600 mb-1'

  const salvar = async () => {
    if (!nome.trim()) { setErro('Informe o nome do contato.'); return }
    if (!email.trim()) { setErro('Informe o e-mail do contato.'); return }
    setErro(''); setSalvando(true)
    try {
      // valida e-mail único (case-insensitive)
      const existentes = await api.getContatos()
      const dup = (existentes || []).some((c: any) => (c.email || '').trim().toLowerCase() === email.trim().toLowerCase())
      if (dup) { setErro('Já existe um contato com este e-mail.'); setSalvando(false); return }

      await api.createContato({
        nome: nome.trim(),
        email: email.trim(),
        telefone_comercial: telefone.trim() || null,
        celular: celular.trim() || null,
        // cliente -> vincula por id; Léo -> vincula só por nome
        empresa_id: empresa.origem === 'cliente' ? empresa.id : null,
        empresa_nome: empresa.nome
      })
      onSalvo()
    } catch (e: any) {
      setErro('Erro ao salvar: ' + (e?.message || 'desconhecido'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">Novo contato</h2>
              <p className="text-[11px] text-slate-500 truncate">Empresa: {empresa.nome}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5 space-y-3">
          {erro && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" /> {erro}
            </div>
          )}

          {empresa.contatosVinculados > 0 && (
            <div className="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl text-xs text-indigo-900 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                <Link2 className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Contatos já configurados via empresas vinculadas:</span>
              </div>
              <div className="space-y-1 pl-5">
                {(empresa.contatosVinculadosLista || []).map((ct: any, idx: number) => (
                  <div key={idx} className="flex flex-wrap items-center gap-1.5 text-[11px] text-indigo-800">
                    <span className="font-semibold text-slate-900">{ct.nome || 'Contato'}</span>
                    {ct.email && <span className="text-indigo-600 font-medium">({ct.email})</span>}
                    {ct.celular && <span className="text-slate-500">• {ct.celular}</span>}
                    <span className="text-[10px] bg-white text-indigo-700 px-1.5 py-0.2 rounded border border-indigo-200">
                      via {ct._origemEmpresaNome}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-slate-500 italic pl-5 pt-0.5">
                Nota: O e-mail não pode ser repetido. Caso queira cadastrar outro contato, utilize um e-mail diferente.
              </p>
            </div>
          )}

          <div>
            <label className={labelCls}>Nome <span className="text-red-500">*</span></label>
            <input value={nome} onChange={e => setNome(e.target.value)} autoFocus className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>E-mail <span className="text-red-500">*</span></label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Telefone comercial</label>
              <input value={telefone} onChange={e => setTelefone(formatTelefone(e.target.value))} placeholder="(11) 2345-6789" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Celular</label>
              <input value={celular} onChange={e => setCelular(formatTelefone(e.target.value))} placeholder="(11) 91234-5678" className={inputCls} />
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-600 text-sm font-semibold hover:bg-slate-50">Cancelar</button>
          <button onClick={salvar} disabled={salvando} className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-60">
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {salvando ? 'Salvando…' : 'Adicionar contato'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// Modal: Vincular empresas do mesmo cliente
// ============================================================
function VincularEmpresasModal({ empresa, todasEmpresas, onClose, onSalvo }: {
  empresa: EmpresaLinha
  todasEmpresas: EmpresaLinha[]
  onClose: () => void
  onSalvo: () => void
}) {
  const [selecionadasChaves, setSelecionadasChaves] = useState<Set<string>>(() => {
    return new Set(empresa.vinculadas.map(v => v.chave))
  })
  const [buscaModal, setBuscaModal] = useState('')
  const [filtroTipoModal, setFiltroTipoModal] = useState<'TODOS' | 'NORMAL' | 'SHOPEE' | 'LEO'>('TODOS')
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState<{ texto: string; tipo: 'sucesso' | 'erro' | 'info' } | null>(null)

  // Candidatas disponíveis para vínculo (todas exceto a própria empresa atual)
  const candidatas = useMemo(() => {
    return todasEmpresas.filter(e => e.chave !== empresa.chave)
  }, [todasEmpresas, empresa.chave])

  // Lista filtrada na busca interna do modal
  const candidatasFiltradas = useMemo(() => {
    const t = buscaModal.trim().toLowerCase()
    return candidatas.filter(e => {
      if (t && !(e.nome.toLowerCase().includes(t) || e.tipo.toLowerCase().includes(t))) return false
      if (filtroTipoModal === 'NORMAL' && (e.tipo.toUpperCase().includes('SHOPEE') || e.tipo.toUpperCase().includes('LEO') || e.tipo.toUpperCase().includes('LÉO'))) return false
      if (filtroTipoModal === 'SHOPEE' && !e.tipo.toUpperCase().includes('SHOPEE')) return false
      if (filtroTipoModal === 'LEO' && !e.tipo.toUpperCase().includes('LEO') && !e.tipo.toUpperCase().includes('LÉO')) return false
      return true
    })
  }, [candidatas, buscaModal, filtroTipoModal])

  // Empresas atualmente selecionadas para o vínculo
  const selecionadasLista = useMemo(() => {
    return candidatas.filter(e => selecionadasChaves.has(e.chave))
  }, [candidatas, selecionadasChaves])

  const toggleEmpresa = (chave: string) => {
    setSelecionadasChaves(prev => {
      const next = new Set(prev)
      if (next.has(chave)) next.delete(chave)
      else next.add(chave)
      return next
    })
  }

  const removerSelecionada = (chave: string) => {
    setSelecionadasChaves(prev => {
      const next = new Set(prev)
      next.delete(chave)
      return next
    })
  }

  const desvincularTudo = () => {
    setSelecionadasChaves(new Set())
  }

  const salvar = async () => {
    setSalvando(true)
    setMensagem(null)
    try {
      const vinculadasPayload = candidatas
        .filter(c => selecionadasChaves.has(c.chave))
        .map(c => ({ chave: c.chave, nome: c.nome, origem: c.origem }))

      const res = await api.salvarEmpresaVinculos(
        { chave: empresa.chave, nome: empresa.nome, origem: empresa.origem },
        vinculadasPayload
      )

      if (res.sucesso) {
        onSalvo()
      } else {
        setMensagem({ texto: 'Não foi possível salvar o vínculo.', tipo: 'erro' })
      }
    } catch (e: any) {
      setMensagem({ texto: 'Erro ao salvar: ' + (e?.message || 'desconhecido'), tipo: 'erro' })
    } finally {
      setSalvando(false)
    }
  }

  const tipoBadge = (tipo: string) => {
    const t = tipo.toUpperCase()
    if (t.includes('SHOPEE')) return 'bg-orange-50 text-orange-700 border-orange-200'
    if (t.includes('LÉO') || t.includes('LEO')) return 'bg-amber-50 text-amber-700 border-amber-200'
    return 'bg-blue-50 text-blue-700 border-blue-200'
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-200 shrink-0 bg-slate-50/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">Vincular Empresas</h2>
                <span className={clsx('inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold', tipoBadge(empresa.tipo))}>
                  {empresa.tipo}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">
                Empresa selecionada: <strong className="text-slate-800">{empresa.nome}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-xl text-xs text-indigo-900 leading-relaxed flex items-start gap-2.5">
            <Link2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-indigo-950">Vínculo Direto de Empresas do mesmo Cliente</p>
              <p className="text-indigo-800/90 text-[11px] mt-0.5">
                Se este cliente possui mais de uma empresa/filial na Mantran, selecione as outras empresas abaixo. O vínculo é mútuo: todas as empresas selecionadas saberão que pertencem ao mesmo cliente.
              </p>
            </div>
          </div>

          {/* Empresas atualmente vinculadas */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Empresas vinculadas a {empresa.nome} ({selecionadasLista.length})
              </span>
              {selecionadasLista.length > 0 && (
                <button
                  type="button"
                  onClick={desvincularTudo}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer flex items-center gap-1"
                >
                  <Unlink className="w-3 h-3" /> Desvincular todas
                </button>
              )}
            </div>

            {selecionadasLista.length === 0 ? (
              <div className="p-4 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-400">
                Nenhuma outra empresa vinculada a <strong>{empresa.nome}</strong> ainda. Selecione uma ou mais empresas abaixo para vinculá-las.
              </div>
            ) : (
              <div className="space-y-1.5 p-3 bg-slate-50 border border-slate-200 rounded-xl max-h-48 overflow-y-auto">
                {selecionadasLista.map(sel => (
                  <div
                    key={sel.chave}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-indigo-200/80 shadow-2xs text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-6 h-6 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center font-bold text-[10px] uppercase shrink-0">
                        {(sel.nome || '?').charAt(0)}
                      </div>
                      <span className="font-bold text-slate-800 truncate" title={sel.nome}>{sel.nome}</span>
                      <span className={clsx('text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0', tipoBadge(sel.tipo))}>
                        {sel.tipo}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {sel.contatosDiretos > 0 ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200"
                          title={`${sel.contatosDiretos} contato(s) cadastrado(s) diretamente nesta empresa`}
                        >
                          <User className="w-2.5 h-2.5" />
                          {sel.contatosDiretos} {sel.contatosDiretos === 1 ? 'contato' : 'contatos'}
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                          0 contatos
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removerSelecionada(sel.chave)}
                        className="p-1 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                        title="Desvincular esta empresa"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Se a empresa possui contatos via empresas vinculadas, exibe-os */}
          {empresa.contatosVinculadosLista && empresa.contatosVinculadosLista.length > 0 && (
            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs text-indigo-900 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                <User className="w-3.5 h-3.5 text-indigo-600" />
                <span>Contatos disponíveis via vínculo ({empresa.contatosVinculadosLista.length}):</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                {empresa.contatosVinculadosLista.map((ct: any, idx: number) => (
                  <div key={idx} className="p-2 rounded-lg bg-white border border-indigo-100 flex flex-col text-[11px] shadow-2xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-slate-800 truncate">{ct.nome || 'Contato'}</span>
                      <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-50 text-indigo-700 font-medium shrink-0">
                        {ct._origemEmpresaNome}
                      </span>
                    </div>
                    {ct.email && <span className="text-slate-600 truncate">{ct.email}</span>}
                    {(ct.celular || ct.telefone_comercial) && (
                      <span className="text-slate-400 text-[10px] truncate">{ct.celular || ct.telefone_comercial}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Seletor com busca para adicionar */}
          <div>
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wide block mb-2">
              Selecione as outras empresas do cliente
            </span>

            {/* Busca e filtros de tipo */}
            <div className="space-y-2 mb-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Pesquisar empresa para vincular..."
                  value={buscaModal}
                  onChange={e => setBuscaModal(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center gap-1.5">
                {(['TODOS', 'NORMAL', 'SHOPEE', 'LEO'] as const).map(tipo => {
                  const label = tipo === 'TODOS' ? 'Todas' : tipo === 'NORMAL' ? 'Normal' : tipo === 'SHOPEE' ? 'Shopee' : 'Léo Madeiras'
                  const ativo = filtroTipoModal === tipo
                  return (
                    <button
                      key={tipo}
                      type="button"
                      onClick={() => setFiltroTipoModal(tipo)}
                      className={clsx(
                        'px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer',
                        ativo
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
                <span className="ml-auto text-[11px] text-slate-400">
                  {candidatasFiltradas.length} encontrada(s)
                </span>
              </div>
            </div>

            {/* Lista das candidatas */}
            <div className="border border-slate-200 rounded-xl max-h-56 overflow-y-auto divide-y divide-slate-100 bg-white">
              {candidatasFiltradas.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">Nenhuma empresa encontrada com este filtro.</div>
              ) : (
                candidatasFiltradas.map(cand => {
                  const vinculada = selecionadasChaves.has(cand.chave)
                  const temOutrosVinculos = cand.vinculadas.length > 0 && !cand.vinculadas.some(v => v.chave === empresa.chave)
                  return (
                    <div
                      key={cand.chave}
                      onClick={() => toggleEmpresa(cand.chave)}
                      className={clsx(
                        'px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer select-none',
                        vinculada ? 'bg-indigo-50/60 hover:bg-indigo-50' : 'hover:bg-slate-50'
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={clsx(
                          'w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors',
                          vinculada
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'border-slate-300 bg-white'
                        )}>
                          {vinculada && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-500 uppercase shrink-0">
                          {(cand.nome || '?').charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={clsx('font-semibold truncate', vinculada ? 'text-indigo-950 font-bold' : 'text-slate-800')}>
                              {cand.nome}
                            </span>
                            <span className={clsx('text-[9px] font-bold px-1.5 py-0.2 rounded border shrink-0', tipoBadge(cand.tipo))}>
                              {cand.tipo}
                            </span>
                            {cand.contatosDiretos > 0 && (
                              <span
                                className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-0.5 shrink-0"
                                title={`${cand.contatosDiretos} contato(s) cadastrado(s)`}
                              >
                                <User className="w-2.5 h-2.5" /> {cand.contatosDiretos}
                              </span>
                            )}
                          </div>
                          {temOutrosVinculos && (
                            <p className="text-[10px] text-amber-600 truncate mt-0.5">
                              Possui vínculo com: {cand.vinculadas.map(v => v.nome).join(', ')}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); toggleEmpresa(cand.chave) }}
                        className={clsx(
                          'shrink-0 px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer',
                          vinculada
                            ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                            : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400 hover:text-indigo-600'
                        )}
                      >
                        {vinculada ? 'Vinculada' : 'Vincular'}
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {mensagem && (
            <div className={clsx(
              'p-3 rounded-xl text-xs flex items-center gap-2',
              mensagem.tipo === 'erro' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            )}>
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{mensagem.texto}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-4 border-t border-slate-200 shrink-0 bg-slate-50/50">
          <div className="text-xs text-slate-500">
            {selecionadasLista.length === 0
              ? 'Nenhuma empresa vinculada'
              : `${selecionadasLista.length} empresa(s) vinculada(s)`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={salvando}
              className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={salvar}
              disabled={salvando}
              className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {salvando ? (
                <>
                  <Spinner className="w-3.5 h-3.5 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Salvar Vínculos</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// View: Admin (cadastros de tipos, classificações, grupos, departamentos, customizações)
// ============================================================
function AdminCadastrosView({ cadastros, onChange }: {
  cadastros: { tipos: any[]; classificacoes: any[]; grupos: any[]; departamentos: any[]; customizacoes?: any[] }
  onChange: () => void
}) {
  const [abaAdmin, setAbaAdmin] = useState<'cadastros' | 'email' | 'threads'>('cadastros')

  const grupos = [
    { tabela: 'ticket_tipos' as const, titulo: 'Tipos', placeholder: 'Novo tipo...', itens: cadastros.tipos, fullWidth: false },
    { tabela: 'ticket_classificacoes' as const, titulo: 'Classificações', placeholder: 'Nova classificação...', itens: cadastros.classificacoes, fullWidth: false },
    { tabela: 'ticket_grupos' as const, titulo: 'Grupos', placeholder: 'Novo grupo...', itens: cadastros.grupos, fullWidth: false },
    { tabela: 'ticket_departamentos' as const, titulo: 'Departamentos', placeholder: 'Novo departamento...', itens: cadastros.departamentos, fullWidth: false },
    { tabela: 'ticket_customizacoes' as const, titulo: 'Customizações', placeholder: 'Nova customização...', itens: cadastros.customizacoes || [], fullWidth: true }
  ]

  const tabCls = (ativo: boolean) => clsx(
    'px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5',
    ativo ? 'bg-brand-50 text-brand-700 border border-brand-200' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-transparent'
  )

  return (
    <div className="max-w-5xl mx-auto w-full min-w-0 flex flex-col flex-1 min-h-0 pl-12">
      <div className="shrink-0 flex items-center gap-3 pb-4">
        <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2">
            <span>Admin</span>
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500">Configurações e cadastros do sistema de tickets</p>
        </div>
      </div>

      {/* Abas */}
      <div className="shrink-0 flex items-center gap-2 pb-4">
        <button type="button" onClick={() => setAbaAdmin('cadastros')} className={tabCls(abaAdmin === 'cadastros')}>
          <Settings className="w-3.5 h-3.5" /> Cadastros
        </button>
        <button type="button" onClick={() => setAbaAdmin('email')} className={tabCls(abaAdmin === 'email')}>
          <Mail className="w-3.5 h-3.5" /> E-mail
        </button>
        <button type="button" onClick={() => setAbaAdmin('threads')} className={tabCls(abaAdmin === 'threads')}>
          <Forward className="w-3.5 h-3.5" /> Threads
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-clean">
        {abaAdmin === 'cadastros' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {grupos.map(g => (
              <CadastroCard
                key={g.tabela}
                tabela={g.tabela}
                titulo={g.titulo}
                placeholder={g.placeholder}
                itens={g.itens}
                fullWidth={g.fullWidth}
                onChange={onChange}
              />
            ))}
          </div>
        ) : abaAdmin === 'email' ? (
          <ConfigEmailForm />
        ) : (
          <ConfigThreadsForm />
        )}
      </div>
    </div>
  )
}

// Formulário de "Threads" — destinos de encaminhamento automático por tipo de chamado.
// Customização -> e-mail de customização | Suporte Estendido -> e-mail do financeiro.
function ConfigThreadsForm() {
  const [cfg, setCfg] = useState<ConfigEmail>({
    id: 'default',
    email_customizacao: '',
    email_suporte_estendido: ''
  })
  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    api.getConfigEmail().then(c => { if (c) setCfg(prev => ({ ...prev, ...c })) }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const set = <K extends keyof ConfigEmail>(campo: K, valor: ConfigEmail[K]) => setCfg(prev => ({ ...prev, [campo]: valor }))

  const salvar = async () => {
    setSalvando(true)
    try {
      // Salva apenas os campos de threads, preservando o resto da config de e-mail
      await api.saveConfigEmail({
        id: 'default',
        email_customizacao: (cfg.email_customizacao || '').trim() || null,
        email_suporte_estendido: (cfg.email_suporte_estendido || '').trim() || null
      })
      alert('Threads salvas com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar: ' + (err.message || 'desconhecido'))
    } finally {
      setSalvando(false)
    }
  }

  const inputCls = 'w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500'
  const labelCls = 'block text-xs font-semibold text-slate-600 mb-1'

  if (loading) return <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando configuração...</div>

  return (
    <div className="max-w-2xl space-y-4">
      {/* Customização */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
        <div className="flex items-center gap-2 mb-1">
          <Forward className="w-4 h-4 text-brand-600" />
          <h3 className="text-sm font-black text-slate-800">Customização</h3>
        </div>
        <p className="text-[11px] text-slate-500 mb-4">
          Quando um chamado for de <b>Customização</b>, o e-mail será disparado para este endereço com o
          título <code className="text-slate-600">#Número - Título do chamado</code>.
        </p>
        <label className={labelCls}>E-mail de destino</label>
        <input
          type="email"
          className={inputCls}
          value={cfg.email_customizacao || ''}
          onChange={e => set('email_customizacao', e.target.value)}
          placeholder="customizacao@mantran.com.br"
        />
      </div>

      {/* Suporte Estendido */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
        <div className="flex items-center gap-2 mb-1">
          <Forward className="w-4 h-4 text-brand-600" />
          <h3 className="text-sm font-black text-slate-800">Suporte Estendido</h3>
        </div>
        <p className="text-[11px] text-slate-500 mb-4">
          Quando um chamado for de <b>Suporte Estendido</b>, o e-mail será disparado para este endereço com o
          título <code className="text-slate-600">Suporte Estendido</code>.
        </p>
        <label className={labelCls}>E-mail de destino</label>
        <input
          type="email"
          className={inputCls}
          value={cfg.email_suporte_estendido || ''}
          onChange={e => set('email_suporte_estendido', e.target.value)}
          placeholder="financeiro@mantran.com.br"
        />
      </div>

      {/* Ações */}
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={salvar}
          disabled={salvando}
          className="py-2 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer"
        >
          {salvando ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
    </div>
  )
}

// Formulário de configuração de E-mail (SMTP/entrada) — Admin
function ConfigEmailForm() {
  const [cfg, setCfg] = useState<ConfigEmail>({
    id: 'default',
    smtp_host: '', smtp_porta: 587, smtp_seguranca: 'STARTTLS',
    smtp_usuario: '', smtp_senha: '',
    remetente_nome: '', remetente_email: '',
    entrada_protocolo: 'IMAP', entrada_host: '', entrada_porta: 993, entrada_ssl: true,
    ativo: false
  })
  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [enviandoTeste, setEnviandoTeste] = useState(false)
  const [mostrarSenha, setMostrarSenha] = useState(false)

  useEffect(() => {
    api.getConfigEmail().then(c => { if (c) setCfg(prev => ({ ...prev, ...c })) }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const enviarTeste = async () => {
    const destino = window.prompt('Enviar e-mail de teste para qual endereço?', cfg.remetente_email || cfg.smtp_usuario || '')
    if (!destino) return
    setEnviandoTeste(true)
    try {
      // Salva antes, para o backend usar a config atual
      await api.saveConfigEmail(cfg)
      const r = await api.enviarEmail({
        para: destino.trim(),
        assunto: 'Teste de e-mail — Mantran Tickets',
        html: '<p>Este é um <b>e-mail de teste</b> do sistema de Tickets da Mantran.</p><p>Se você recebeu esta mensagem, a configuração de SMTP está funcionando. 🎉</p>'
      })
      if (r.ok) alert('E-mail de teste enviado com sucesso! Verifique a caixa de entrada.')
      else alert('Não foi possível enviar o teste:\n\n' + (r.erro || 'erro desconhecido'))
    } finally {
      setEnviandoTeste(false)
    }
  }

  const set = <K extends keyof ConfigEmail>(campo: K, valor: ConfigEmail[K]) => setCfg(prev => ({ ...prev, [campo]: valor }))

  const salvar = async () => {
    setSalvando(true)
    try {
      await api.saveConfigEmail(cfg)
      alert('Configuração de e-mail salva com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar a configuração: ' + (err.message || 'desconhecido'))
    } finally {
      setSalvando(false)
    }
  }

  const inputCls = 'w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500'
  const labelCls = 'block text-xs font-semibold text-slate-600 mb-1'

  if (loading) return <div className="py-16 text-center text-slate-400 text-sm animate-pulse">Carregando configuração...</div>

  return (
    <div className="max-w-2xl space-y-4">
      {/* Envio (SMTP) */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
        <div className="flex items-center gap-2 mb-4">
          <Mail className="w-4 h-4 text-brand-600" />
          <h3 className="text-sm font-black text-slate-800">Envio de e-mail (SMTP)</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>Servidor SMTP</label>
            <input className={inputCls} value={cfg.smtp_host || ''} onChange={e => set('smtp_host', e.target.value)} placeholder="ex: smtp.amantran.com.br" />
          </div>
          <div>
            <label className={labelCls}>Porta</label>
            <input type="number" className={inputCls} value={cfg.smtp_porta ?? ''} onChange={e => set('smtp_porta', e.target.value ? Number(e.target.value) : null)} placeholder="587" />
          </div>
          <div>
            <label className={labelCls}>Segurança</label>
            <select className={inputCls} value={cfg.smtp_seguranca || 'STARTTLS'} onChange={e => set('smtp_seguranca', e.target.value as any)}>
              <option value="STARTTLS">STARTTLS (587)</option>
              <option value="SSL">SSL/TLS (465)</option>
              <option value="NENHUMA">Nenhuma</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Usuário (e-mail)</label>
            <input className={inputCls} value={cfg.smtp_usuario || ''} onChange={e => set('smtp_usuario', e.target.value)} placeholder="nivel2@amantran.com.br" />
          </div>
          <div>
            <label className={labelCls}>Senha</label>
            <div className="relative">
              <input type={mostrarSenha ? 'text' : 'password'} className={inputCls + ' pr-10'} value={cfg.smtp_senha || ''} onChange={e => set('smtp_senha', e.target.value)} placeholder="••••••••" />
              <button type="button" onClick={() => setMostrarSenha(v => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-semibold">
                {mostrarSenha ? 'ocultar' : 'ver'}
              </button>
            </div>
          </div>
          <div>
            <label className={labelCls}>Nome do remetente</label>
            <input className={inputCls} value={cfg.remetente_nome || ''} onChange={e => set('remetente_nome', e.target.value)} placeholder="Suporte Mantran" />
          </div>
          <div>
            <label className={labelCls}>E-mail do remetente</label>
            <input className={inputCls} value={cfg.remetente_email || ''} onChange={e => set('remetente_email', e.target.value)} placeholder="nivel2@amantran.com.br" />
          </div>
        </div>
      </div>

      {/* Recebimento (IMAP/POP) */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
        <div className="flex items-center gap-2 mb-1">
          <Mail className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-black text-slate-800">Recebimento (e-mail vira chamado)</h3>
        </div>
        <p className="text-[11px] text-slate-500 mb-4">Usado na próxima fase, quando o e-mail recebido abrir um chamado automaticamente.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Protocolo</label>
            <select className={inputCls} value={cfg.entrada_protocolo || 'IMAP'} onChange={e => set('entrada_protocolo', e.target.value as any)}>
              <option value="IMAP">IMAP</option>
              <option value="POP">POP</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Servidor de entrada</label>
            <input className={inputCls} value={cfg.entrada_host || ''} onChange={e => set('entrada_host', e.target.value)} placeholder="mail.amantran.com.br" />
          </div>
          <div>
            <label className={labelCls}>Porta</label>
            <input type="number" className={inputCls} value={cfg.entrada_porta ?? ''} onChange={e => set('entrada_porta', e.target.value ? Number(e.target.value) : null)} placeholder="993" />
          </div>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
              <input type="checkbox" checked={!!cfg.entrada_ssl} onChange={e => set('entrada_ssl', e.target.checked)} className="w-4 h-4 accent-brand-600" />
              Usar SSL/TLS
            </label>
          </div>
        </div>
      </div>

      {/* Ações */}
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer mr-auto">
          <input type="checkbox" checked={!!cfg.ativo} onChange={e => set('ativo', e.target.checked)} className="w-4 h-4 accent-brand-600" />
          Ativar processamento de e-mail
        </label>
        <button
          type="button"
          onClick={enviarTeste}
          disabled={enviandoTeste || !cfg.smtp_host || !cfg.smtp_usuario}
          title="Envia um e-mail de teste usando a configuração atual"
          className="py-2 px-4 rounded-xl bg-white border border-slate-300 text-slate-700 hover:border-brand-400 hover:text-brand-600 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-bold transition-colors cursor-pointer"
        >
          {enviandoTeste ? 'Enviando...' : 'Enviar e-mail de teste'}
        </button>
        <button
          type="button"
          onClick={salvar}
          disabled={salvando}
          className="py-2 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer"
        >
          {salvando ? 'Salvando...' : 'Salvar'}
        </button>
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Observação de segurança: o envio de e-mails acontece no servidor (backend), nunca no navegador — a senha não é usada no seu computador. O botão "Enviar e-mail de teste" funciona após publicar a nova versão na Vercel.
      </p>
    </div>
  )
}

function CadastroCard({ tabela, titulo, placeholder, itens, fullWidth, onChange }: {
  tabela: 'ticket_tipos' | 'ticket_classificacoes' | 'ticket_grupos' | 'ticket_departamentos' | 'ticket_customizacoes'
  titulo: string
  placeholder?: string
  itens: any[]
  fullWidth?: boolean
  onChange: () => void
}) {
  const [novo, setNovo] = useState('')
  const [filtro, setFiltro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const adicionar = async () => {
    const nome = novo.trim()
    if (!nome) return
    setSalvando(true)
    try {
      await api.createTicketCadastro(tabela, nome)
      setNovo('')
      onChange()
    } catch (err) {
      console.error('Erro ao criar cadastro:', err)
      alert('Erro ao adicionar. Verifique se já existe.')
    } finally {
      setSalvando(false)
    }
  }

  const remover = async (id: string, nome: string) => {
    if (!confirm(`Remover "${nome}"?`)) return
    try {
      await api.deleteTicketCadastro(tabela, id)
      onChange()
    } catch (err) {
      console.error('Erro ao remover cadastro:', err)
      alert('Erro ao remover.')
    }
  }

  const itensFiltrados = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    if (!q) return itens
    return itens.filter(it => String(it.nome || '').toLowerCase().includes(q))
  }, [itens, filtro])

  return (
    <div className={clsx('bg-white border border-slate-200 rounded-2xl shadow-sm p-4 flex flex-col', fullWidth && 'md:col-span-2')}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
          <span>{titulo}</span>
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
            {itens.length}
          </span>
        </h3>
        {itens.length > 8 && (
          <div className="relative w-52 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filtro}
              onChange={e => setFiltro(e.target.value)}
              placeholder={`Filtrar ${titulo.toLowerCase()}...`}
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs focus:outline-none focus:border-brand-500 focus:bg-white"
            />
          </div>
        )}
      </div>
      <div className="flex gap-2 mb-3">
        <input
          type="text"
          value={novo}
          onChange={e => setNovo(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); adicionar() } }}
          placeholder={placeholder || `Novo ${titulo.toLowerCase().replace(/s$/, '')}...`}
          className="flex-1 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500"
        />
        <button
          type="button"
          onClick={adicionar}
          disabled={salvando || !novo.trim()}
          className="px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1"
        >
          {salvando ? <Spinner className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
        </button>
      </div>
      <div className={clsx(
        'overflow-y-auto scrollbar-clean pr-1',
        fullWidth ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-80' : 'space-y-1.5 max-h-56'
      )}>
        {itensFiltrados.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">
            {filtro.trim() ? 'Nenhum item encontrado para o filtro.' : 'Nenhum registro.'}
          </p>
        ) : (
          itensFiltrados.map(it => (
            <div key={it.id} className="group flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-sm text-slate-700 truncate" title={it.nome}>{it.nome}</span>
              <button
                type="button"
                onClick={() => remover(it.id, it.nome)}
                title="Remover"
                className="w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

// ============================================================
// Modal de criação manual de ticket
// ============================================================
function NovoTicketTela({ agentes, tecnicos, clientes, leoEmpresas = [], contatos, cadastros, onVoltar, onCreated }: {
  agentes: UsuarioSistema[]
  tecnicos: UsuarioSistema[]
  clientes: any[]
  leoEmpresas?: any[]
  contatos: any[]
  cadastros: { tipos: any[]; classificacoes: any[]; grupos: any[]; departamentos: any[] }
  onVoltar: () => void
  onCreated: () => void
}) {
  const [contatoTexto, setContatoTexto] = useState('')
  const [contatoNome, setContatoNome] = useState('')
  const [contatoEmail, setContatoEmail] = useState('')
  const [telefone, setTelefone] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [tipoId, setTipoId] = useState('')
  const [departamentoId, setDepartamentoId] = useState('')
  const [status, setStatus] = useState('Aberto')
  const [prioridade, setPrioridade] = useState('Baixa')
  const [grupoId, setGrupoId] = useState('')
  const [agenteId, setAgenteId] = useState('')
  const [classificacaoId, setClassificacaoId] = useState('')
  const [tecnicoId, setTecnicoId] = useState('')
  const [assunto, setAssunto] = useState('')
  const [descricao, setDescricao] = useState('')
  const [tags, setTags] = useState('')
  const [anexos, setAnexos] = useState<{ nome: string; tipo: string; url: string; tamanho: number }[]>([])
  const [salvando, setSalvando] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const empresasLista = useMemo(() => {
    const base = (clientes || []).map((c: any) => ({ id: c.id, nome_empresa: c.nome_empresa }))
    const nomesVistos = new Set(base.map(c => (c.nome_empresa || '').trim().toLowerCase()))
    const leo = (leoEmpresas || [])
      .filter((e: any) => !nomesVistos.has((e.nome_empresa || '').trim().toLowerCase()))
      .map((e: any) => ({ id: e.id, nome_empresa: e.nome_empresa }))
    return [...base, ...leo]
  }, [clientes, leoEmpresas])

  const adicionarArquivos = (files: File[]) => {
    files.forEach(file => {
      if (file.size > 8 * 1024 * 1024) { alert(`"${file.name}" excede 8MB.`); return }
      const reader = new FileReader()
      reader.onload = ev => {
        setAnexos(prev => [...prev, { nome: file.name || `imagem-${Date.now()}.png`, tipo: file.type, url: ev.target?.result as string, tamanho: file.size }])
      }
      reader.readAsDataURL(file)
    })
  }
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    adicionarArquivos(files)
  }
  const handlePaste = (e: React.ClipboardEvent) => {
    const imgs = Array.from(e.clipboardData?.items || []).filter(i => i.type.startsWith('image/'))
    if (imgs.length) {
      const arqs = imgs.map(i => i.getAsFile()).filter(Boolean) as File[]
      if (arqs.length) { e.preventDefault(); adicionarArquivos(arqs) }
    }
  }

  const inputCls = 'w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500'
  const labelCls = 'block text-xs font-semibold text-slate-600 mb-1'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!assunto.trim()) { alert('Informe o assunto do ticket.'); return }
    if (!htmlTemTexto(descricao)) { alert('Informe a descrição do ticket.'); return }
    setSalvando(true)
    try {
      const empresaMatch = empresasLista.find(c => (c.nome_empresa || '').toLowerCase() === empresa.trim().toLowerCase())
      const agente = agentes.find(a => a.id === agenteId)
      const tecnico = tecnicos.find(t => t.id === tecnicoId)
      const novo = await api.createTicket({
        titulo: assunto.trim(),
        descricao: descricao.trim() || null,
        cliente_nome: contatoNome.trim() || null,
        cliente_email: contatoEmail.trim() || null,
        cliente_telefone: telefone.trim() || null,
        // (HTML enviado; renderização segura no detalhe do ticket)
        cliente_id: empresaMatch ? empresaMatch.id : null,
        prioridade,
        status,
        origem: 'manual',
        tipo_id: tipoId || null,
        departamento_id: departamentoId || null,
        grupo_id: grupoId || null,
        classificacao_id: classificacaoId || null,
        agente_id: agenteId || null,
        agente_nome: agente ? agente.nome : null,
        tecnico_id: tecnicoId || null,
        tecnico_nome: tecnico ? tecnico.nome : null,
        tags: tags.trim() || null
      })
      // Vincula os anexos ao ticket recém-criado
      for (const a of anexos) {
        await api.addTicketAnexo({
          ticket_id: novo.id,
          arquivo_nome: a.nome,
          arquivo_tipo: a.tipo,
          arquivo_url: a.url,
          tamanho_bytes: a.tamanho
        })
      }
      onCreated()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao criar ticket: ' + (err.message || 'Desconhecido'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="text-slate-800 h-full flex flex-col min-h-0">
      {/* Cabeçalho fixo */}
      <div className="flex items-center gap-3 shrink-0 pb-4">
        <button onClick={onVoltar} className="p-2 rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-brand-600 hover:border-brand-400 transition-colors shrink-0 shadow-sm">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-brand-100 border border-brand-200 flex items-center justify-center text-brand-600 shrink-0">
            <TicketIcon className="w-5 h-5" />
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">Novo Ticket</h1>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-clean">
        <div className="w-full bg-white border border-slate-200 rounded-2xl shadow-sm">
          <form onSubmit={handleSubmit} className="p-6 space-y-3.5">
          {/* Contato (autocomplete) */}
          <div>
            <label className={labelCls}>Contato <span className="text-red-500">*</span></label>
            <input
              type="text"
              list="lista-contatos-novo"
              value={contatoTexto}
              onChange={e => {
                const v = e.target.value
                setContatoTexto(v)

                // Extrai nome/email do formato "Nome" <email> (ou texto livre)
                let nome = v.trim()
                let email = ''
                const match = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
                if (match) {
                  nome = match[1].trim()
                  email = match[2].trim()
                }
                setContatoNome(nome)
                setContatoEmail(email)

                // Procura o contato correspondente (por email ou nome) para preencher a empresa
                const ct = contatos.find(c =>
                  (email && (c.email || '').toLowerCase() === email.toLowerCase()) ||
                  (c.nome || '').toLowerCase() === nome.toLowerCase()
                )
                if (ct) {
                  if (!email && ct.email) setContatoEmail(ct.email)
                  // Preenche a empresa automaticamente
                  if (ct.empresa_id) {
                    const emp = empresasLista.find(c => c.id === ct.empresa_id)
                    if (emp) setEmpresa(emp.nome_empresa)
                  } else if (ct.empresa_nome) {
                    setEmpresa(ct.empresa_nome)
                  }
                }
              }}
              placeholder="Digite o nome ou e-mail do contato..."
              required
              className={inputCls}
            />
            <datalist id="lista-contatos-novo">
              {contatos.map(c => (
                <option key={c.id} value={c.email ? `"${c.nome}" <${c.email}>` : c.nome} />
              ))}
            </datalist>
          </div>

          <div>
            <label className={labelCls}>Telefone</label>
            <input type="text" value={telefone} onChange={e => setTelefone(formatTelefone(e.target.value))} placeholder="(11) 91234-5678" className={inputCls} />
          </div>

          {/* Empresa (autocomplete) */}
          <div>
            <label className={labelCls}>Empresa</label>
            <input
              type="text"
              list="lista-empresas-novo"
              value={empresa}
              onChange={e => setEmpresa(e.target.value)}
              placeholder="Digite o nome do cliente..."
              className={inputCls}
            />
            <datalist id="lista-empresas-novo">
              {empresasLista.map(c => <option key={c.id} value={c.nome_empresa} />)}
            </datalist>
          </div>

          <div>
            <label className={labelCls}>Tipo</label>
            <select value={tipoId} onChange={e => setTipoId(e.target.value)} className={inputCls}>
              <option value="">--</option>
              {cadastros.tipos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Departamento</label>
            <select value={departamentoId} onChange={e => setDepartamentoId(e.target.value)} className={inputCls}>
              <option value="">--</option>
              {cadastros.departamentos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Status <span className="text-red-500">*</span></label>
            <select value={status} onChange={e => setStatus(e.target.value)} className={inputCls}>
              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Prioridade <span className="text-red-500">*</span></label>
            <select value={prioridade} onChange={e => setPrioridade(e.target.value)} className={inputCls}>
              {PRIORIDADE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Grupo</label>
            <select value={grupoId} onChange={e => setGrupoId(e.target.value)} className={inputCls}>
              <option value="">--</option>
              {cadastros.grupos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Agente</label>
            <select value={agenteId} onChange={e => setAgenteId(e.target.value)} className={inputCls}>
              <option value="">-- Sem agente --</option>
              {agentes.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Classificação Cliente</label>
            <select value={classificacaoId} onChange={e => setClassificacaoId(e.target.value)} className={inputCls}>
              <option value="">--</option>
              {cadastros.classificacoes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Responsável (Técnico)</label>
            <select value={tecnicoId} onChange={e => setTecnicoId(e.target.value)} className={inputCls}>
              <option value="">--</option>
              {tecnicos.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </select>
          </div>

          {/* Assunto */}
          <div>
            <label className={labelCls}>Assunto <span className="text-red-500">*</span></label>
            <input type="text" value={assunto} onChange={e => setAssunto(e.target.value)} placeholder="Ex: Liberar novos usuários" required className={inputCls} />
          </div>

          {/* Descrição */}
          <div>
            <label className={labelCls}>Descrição <span className="text-red-500">*</span></label>
            <RichTextEditor
              value={descricao}
              onChange={setDescricao}
              onPaste={handlePaste}
              placeholder="Descreva o chamado... (você pode colar prints com Ctrl+V)"
              minHeight={160}
            />
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600 hover:text-brand-600 hover:border-brand-300 transition-colors"
              >
                <Paperclip className="w-3.5 h-3.5" /> Anexar imagem/arquivo
              </button>
              <span className="text-[11px] text-slate-400">ou cole um print (Ctrl+V)</span>
            </div>
            <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip" onChange={handleFile} className="hidden" />

            {anexos.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {anexos.map((a, i) => (
                  <div key={i} className="relative">
                    {a.tipo.startsWith('image/') ? (
                      <img src={a.url} alt={a.nome} className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
                    ) : (
                      <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-600">
                        <Paperclip className="w-3 h-3 text-brand-500" />
                        <span className="max-w-[120px] truncate">{a.nome}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setAnexos(prev => prev.filter((_, idx) => idx !== i))}
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-700 text-white flex items-center justify-center hover:bg-red-500"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tags */}
          <div>
            <label className={labelCls}>Tags</label>
            <TagsInput value={tags} onChange={setTags} />
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
            <button type="button" onClick={onVoltar} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-600 text-sm font-semibold hover:bg-slate-50">Cancelar</button>
            <button type="submit" disabled={salvando} className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-60">
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>{salvando ? 'Criando...' : 'Criar Ticket'}</span>
            </button>
          </div>
          </form>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// Detalhe do ticket
// ============================================================
function TicketDetalhe({ ticketId, agentes, tecnicos, clientes, leoEmpresas = [], contatos, emailsFuncionarios, cadastros, onVoltar, onProximo, onChange }: {
  ticketId: string
  agentes: UsuarioSistema[]
  tecnicos: UsuarioSistema[]
  clientes: any[]
  leoEmpresas?: any[]
  contatos: any[]
  emailsFuncionarios: string[]
  cadastros: { tipos: any[]; classificacoes: any[]; grupos: any[]; departamentos: any[]; customizacoes?: any[] }
  onVoltar: () => void
  onProximo?: () => void
  onChange: () => void
}) {
  const user = getLoggedUser()
  const navigate = useNavigate()
  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [mensagens, setMensagens] = useState<TicketMensagem[]>([])
  const [anexos, setAnexos] = useState<TicketAnexo[]>([])
  const [historicoTicket, setHistoricoTicket] = useState<TicketHistorico[]>([])
  const [loading, setLoading] = useState(true)

  // Composer
  const [modo, setModo] = useState<'resposta' | 'anotacao'>('resposta')
  // Sub-tipo da anotação interna: simples | customizacao | suporte_estendido
  const [subAnotacao, setSubAnotacao] = useState<'simples' | 'customizacao' | 'suporte_estendido'>('simples')
  // Modalidade da Customização: por horas ou por compra de componentes
  const [modCustomizacao, setModCustomizacao] = useState<'horas' | 'componentes'>('horas')
  const [horasCustomizacao, setHorasCustomizacao] = useState('')
  const [componentesSel, setComponentesSel] = useState<string[]>([])
  const [cnpjComponentes, setCnpjComponentes] = useState('')
  // Suporte Estendido: problema relatado e solução aplicada
  const [problemaSE, setProblemaSE] = useState('')
  const [solucaoSE, setSolucaoSE] = useState('')
  const [texto, setTexto] = useState('')
  const [respostaPara, setRespostaPara] = useState('')
  const [respostaCc, setRespostaCc] = useState('')
  const [mostrarCc, setMostrarCc] = useState(false)
  const [menuEnviarAberto, setMenuEnviarAberto] = useState(false)
  // Expande o composer (ocupa a área toda) ao focar na caixa de texto
  const [composerExpandido, setComposerExpandido] = useState(false)
  // Mostra/oculta a pré-visualização da assinatura (recolhida por padrão)
  const [assinaturaExpandida, setAssinaturaExpandida] = useState(false)
  const [anexosPend, setAnexosPend] = useState<{ nome: string; tipo: string; url: string; tamanho: number }[]>([])
  const [enviando, setEnviando] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // Div editável da pré-visualização da tabela de Customização (contentEditable)
  const tabelaRef = useRef<HTMLDivElement>(null)

  // Drawer de edição do ticket (contato, assunto, descrição, anexos)
  const [editOpen, setEditOpen] = useState(false)
  const [editContatoNome, setEditContatoNome] = useState('')
  const [editContatoEmail, setEditContatoEmail] = useState('')
  const [editAssunto, setEditAssunto] = useState('')
  const [editDescricao, setEditDescricao] = useState('')
  const [editAnexos, setEditAnexos] = useState<{ nome: string; tipo: string; url: string; tamanho: number }[]>([])
  const [salvandoEdit, setSalvandoEdit] = useState(false)
  const editFileRef = useRef<HTMLInputElement>(null)

  // Perfil do contato (modal)
  const [contatoAberto, setContatoAberto] = useState<any | null>(null)
  // Contato vinculado ao ticket (para exibir empresa no cabeçalho)
  const [contatoDoTicket, setContatoDoTicket] = useState<any | null>(null)
  // Modal de seleção de Componentes/Customizações (Tipo = Comercial + Departamento = Customização)
  const [modalCustomizacoesAberto, setModalCustomizacoesAberto] = useState(false)

  const normTextoProp = (s?: string | null) =>
    (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

  const ehComercialCustomizacao = (tipoId?: string | null, depId?: string | null) => {
    if (!tipoId || !depId) return false
    const tipoNome = cadastros.tipos.find(t => t.id === tipoId)?.nome
    const depNome = cadastros.departamentos.find(d => d.id === depId)?.nome
    return normTextoProp(tipoNome) === 'comercial' && normTextoProp(depNome) === 'customizacao'
  }

  const customizacoesTicket = useMemo<TicketCustomizacaoItem[]>(() => {
    const raw: any = ticket?.customizacoes_itens
    if (Array.isArray(raw)) return raw
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }
    return []
  }, [ticket?.customizacoes_itens])

  const ticketEhComercialCustomizacao = useMemo(
    () => ehComercialCustomizacao(ticket?.tipo_id, ticket?.departamento_id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ticket?.tipo_id, ticket?.departamento_id, cadastros.tipos, cadastros.departamentos]
  )

  // Menu "..." do cabeçalho + fluxo de mesclagem
  const [menuAcoesAberto, setMenuAcoesAberto] = useState(false)
  const [mergeAberto, setMergeAberto] = useState(false)
  const [mergeEtapa, setMergeEtapa] = useState<'selecao' | 'revisao'>('selecao')
  const [mergeBusca, setMergeBusca] = useState('')
  const [mergeSelecionados, setMergeSelecionados] = useState<Ticket[]>([]) // inclui o principal e secundários
  const [mergePrincipalId, setMergePrincipalId] = useState<string>('')
  const [mergeAddCc, setMergeAddCc] = useState(false)
  const [mesclando, setMesclando] = useState(false)
  const [todosTickets, setTodosTickets] = useState<Ticket[]>([])

  const abrirContato = async () => {
    if (!ticket) return
    try {
      let contato = null
      if (ticket.contato_id) contato = await api.getContatoById(ticket.contato_id)
      if (!contato) {
        contato = await api.getOrCreateContatoByEmail(ticket.cliente_email || '', ticket.cliente_nome || 'Contato')
        // vincula o ticket ao contato resolvido
        if (contato && ticket.contato_id !== contato.id) {
          await api.updateTicket(ticket.id, { contato_id: contato.id })
        }
      }
      setContatoAberto(contato)
    } catch (err: any) {
      alert('Erro ao abrir contato: ' + (err.message || 'Desconhecido'))
    }
  }

  const carregar = async () => {
    setLoading(true)
    try {
      const data = await api.getTicketById(ticketId)
      setTicket(data)
      setMensagens(data.mensagens)
      setAnexos(data.anexos)
      api.getTicketHistorico(ticketId).then(setHistoricoTicket).catch(() => setHistoricoTicket([]))
      // Contato vinculado (para exibir a empresa/telefone). Se o ticket não tem
      // contato_id, tenta resolver pelo e-mail do cliente (chamados antigos/por e-mail).
      if (data.contato_id) {
        api.getContatoById(data.contato_id).then(setContatoDoTicket).catch(() => setContatoDoTicket(null))
      } else {
        const emailCli = (data.cliente_email || '').trim().toLowerCase()
        const achado = emailCli
          ? contatos.find(c => (c.email || '').trim().toLowerCase() === emailCli
              || (c.email_secundario || '').trim().toLowerCase() === emailCli)
          : null
        if (achado) {
          setContatoDoTicket(achado)
        } else if (emailCli) {
          // Busca direta no banco (a lista local pode não estar carregada)
          api.getOrCreateContatoByEmail(data.cliente_email || '', data.cliente_nome || 'Contato')
            .then(setContatoDoTicket)
            .catch(() => setContatoDoTicket(null))
        } else {
          setContatoDoTicket(null)
        }
      }
      // Marca como lido ao abrir
      if (!data.lido) {
        await api.marcarTicketLido(ticketId).catch(() => {})
      }
    } catch (err) {
      console.error('Erro ao carregar ticket:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId])

  // Pré-preenche Para/Cc da resposta com os dados do chamado
  useEffect(() => {
    if (ticket) {
      setRespostaPara(ticket.cliente_email || '')
      setRespostaCc(ticket.cliente_cc || '')
      setMostrarCc(!!ticket.cliente_cc)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket?.id])

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    files.forEach(file => {
      if (file.size > 8 * 1024 * 1024) { alert(`"${file.name}" excede 8MB.`); return }
      const reader = new FileReader()
      reader.onload = ev => {
        setAnexosPend(prev => [...prev, { nome: file.name, tipo: file.type, url: ev.target?.result as string, tamanho: file.size }])
      }
      reader.readAsDataURL(file)
    })
  }

  // Telefone do contato vinculado ao chamado (fallback: telefone do próprio ticket)
  const telefoneDoChamado = () =>
    (contatoDoTicket?.celular || contatoDoTicket?.telefone_comercial || ticket?.cliente_telefone || '').trim()

  // Monta a TABELA HTML da anotação de Customização, no estilo "Serviços Adicionais"
  // (cabeçalho verde + linhas rótulo/valor), para renderizar bonito na thread e no e-mail.
  // Modalidade "horas": linha Customização = Nº de horas.
  // Modalidade "componentes": Solicitação = "Compra de Componentes CNPJ xxx" e linha Componentes.
  const montarTabelaCustomizacao = (
    modalidade: 'horas' | 'componentes',
    horas: string,
    componentes: string[],
    cnpj: string
  ) => {
    if (!ticket) return ''
    const esc = (v: string) =>
      String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const telefone = telefoneDoChamado()
    const email = ticket.cliente_email || ''
    const linha = (rotulo: string, valor: string) => `
      <tr>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;background:#f8fafc;font-weight:bold;color:#334155;width:140px;vertical-align:top">${rotulo}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;color:#334155;vertical-align:top">${valor}</td>
      </tr>`

    // Solicitação e linhas específicas variam conforme a modalidade
    const solicitacao = modalidade === 'componentes'
      ? `Compra de Componentes CNPJ ${esc((cnpj || '').trim() || '____')}`
      : esc(ticket.titulo || '')
    const linhaValor = modalidade === 'componentes'
      ? linha('Componentes', esc(componentes.join(' – ') || '____'))
      : linha('Customização', `${esc((horas || '').trim() || '____')} horas`)

    return `
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:13px;width:100%;max-width:640px">
  <tr>
    <td colspan="2" style="border:1px solid #9cc19c;background:#e2efda;padding:7px 10px;font-weight:bold;color:#2e5a2e;letter-spacing:.3px">SERVIÇOS ADICIONAIS</td>
  </tr>
  ${linha('Nº Ticket', `#${ticket.numero}`)}
  ${linha('Referência', esc(ticket.titulo || ''))}
  ${linha('Solicitação', solicitacao)}
  ${linhaValor}
  ${linha('Contato', esc(ticket.cliente_nome || ''))}
  ${linha('Telefone', esc(telefone || ''))}
  ${linha('E-mail', email ? `<a href="mailto:${esc(email)}" style="color:#2563eb">${esc(email)}</a>` : '')}
</table>`.trim()
  }

  // Nome da empresa vinculada ao contato do chamado (mesma regra do cabeçalho)
  const empresaDoChamado = () => {
    const ct = contatoDoTicket
    if (!ct) return ''
    return (ct.empresa_id ? (clientes.find(c => c.id === ct.empresa_id)?.nome_empresa || ct.empresa_nome) : ct.empresa_nome) || ''
  }

  // Monta o bloco HTML do Suporte Estendido: Problema + Solução + tabela "Serviços Adicionais".
  const montarBlocoSuporteEstendido = (problema: string, solucao: string) => {
    if (!ticket) return ''
    const esc = (v: string) =>
      String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const telefone = telefoneDoChamado()
    const empresa = empresaDoChamado()
    const email = ticket.cliente_email || ''
    const analista = user?.nome || user?.login || ''
    const linha = (rotulo: string, valor: string) => `
      <tr>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;background:#f8fafc;font-weight:bold;color:#334155;width:180px;vertical-align:top">${rotulo}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 10px;color:#334155;vertical-align:top">${valor}</td>
      </tr>`
    return `
<p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#334155;margin:0 0 8px"><b>Problema:</b> ${esc((problema || '').trim() || '____')}</p>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#334155;margin:0 0 12px"><b>Solução:</b> ${esc((solucao || '').trim() || '____')}</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:13px;width:100%;max-width:640px">
  <tr>
    <td colspan="2" style="border:1px solid #9cc19c;background:#e2efda;padding:7px 10px;font-weight:bold;color:#2e5a2e;letter-spacing:.3px">SERVIÇOS ADICIONAIS</td>
  </tr>
  ${linha('Nº Ticket', `#${ticket.numero}`)}
  ${linha('Referência', 'Suporte Estendido – WhatsApp')}
  ${linha('Solicitante', esc(ticket.cliente_nome || ''))}
  ${linha('Analista que fez o atendimento', esc(analista))}
  ${linha('Empresa', esc(empresa))}
  ${linha('Telefone', esc(telefone || ''))}
  ${linha('E-mail', email ? `<a href="mailto:${esc(email)}" style="color:#2563eb">${esc(email)}</a>` : '')}
</table>`.trim()
  }

  // Ao escolher um sub-tipo de anotação, preenche o conteúdo com o modelo correspondente.
  const selecionarSubAnotacao = (sub: 'simples' | 'customizacao' | 'suporte_estendido') => {
    setSubAnotacao(sub)
    if (sub === 'customizacao') {
      setTexto(montarTabelaCustomizacao(modCustomizacao, horasCustomizacao, componentesSel, cnpjComponentes))
    } else if (sub === 'suporte_estendido') {
      setTexto(montarBlocoSuporteEstendido(problemaSE, solucaoSE))
    } else {
      // Volta para anotação simples: limpa o modelo (mantém se o usuário já digitou algo manual)
      setTexto('')
    }
  }

  // Mantém a tabela/bloco sincronizados com os campos informados
  useEffect(() => {
    if (modo !== 'anotacao') return
    if (subAnotacao === 'customizacao') {
      setTexto(montarTabelaCustomizacao(modCustomizacao, horasCustomizacao, componentesSel, cnpjComponentes))
    } else if (subAnotacao === 'suporte_estendido') {
      setTexto(montarBlocoSuporteEstendido(problemaSE, solucaoSE))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modCustomizacao, horasCustomizacao, componentesSel, cnpjComponentes, problemaSE, solucaoSE])

  // Reflete o HTML da tabela na div editável SEM reescrever enquanto o usuário digita nela
  // (evita o cursor "pular"). Só atualiza o DOM quando a tabela não está focada — ou seja,
  // quando a mudança veio dos campos (componentes/horas/CNPJ) e não da edição manual.
  useEffect(() => {
    const el = tabelaRef.current
    if (!el) return
    const estaEditando = document.activeElement === el || el.contains(document.activeElement)
    if (!estaEditando && el.innerHTML !== texto) {
      el.innerHTML = sanitizeHtml(texto)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, subAnotacao, modCustomizacao])

  const enviar = async (novoStatus?: string) => {
    // Na resposta o texto é HTML (editor rico); na anotação é texto puro.
    // Limpa parágrafos vazios no fim (ex.: <div><br></div>) só na resposta.
    const textoResposta = modo === 'resposta' ? limparHtmlResposta(texto) : texto
    const temTexto = modo === 'resposta' ? htmlTemTexto(textoResposta) : !!texto.trim()
    const semConteudo = !temTexto && anexosPend.length === 0
    // Permitido "definir status" sem escrever mensagem (ex.: apenas Fechar o chamado)
    if (semConteudo && !novoStatus) { alert('Escreva uma mensagem ou anexe um arquivo.'); return }
    if (semConteudo && novoStatus) {
      // Só muda o status, sem criar mensagem vazia. Reaproveita a lógica de e-mail de fechamento.
      const extra = novoStatus === 'Fechado' ? { fechado_at: new Date().toISOString() }
        : novoStatus === 'Resolvido' ? { resolvido_at: new Date().toISOString() } : {}
      await atualizarPropriedade({ status: novoStatus, ...extra })
      // Resolvido/Fechado: pula para o próximo chamado em aberto
      if (novoStatus === 'Resolvido' || novoStatus === 'Fechado') (onProximo || onVoltar)()
      return
    }
    setEnviando(true)
    try {
      const msg = await api.addTicketMensagem({
        ticket_id: ticketId,
        tipo: modo,
        conteudo: (temTexto ? (modo === 'resposta' ? textoResposta : texto.trim()) : '(anexo)'),
        autor_id: user?.id || null,
        autor_nome: user?.nome || user?.login || 'Agente',
        autor_tipo: 'agente',
        // O status é aplicado via atualizarPropriedade (abaixo), para passar pela
        // lógica única de histórico + regra de fechamento (agente/fechado_por).
        novo_status: null,
        para: modo === 'resposta' ? (respostaPara || '').trim() || null : null,
        cc: modo === 'resposta' ? (respostaCc || '').trim() || null : null
      })
      // Se o envio define um novo status, aplica aqui (registra histórico/fechamento).
      // Suprime o e-mail de encerramento se já enviamos uma resposta ao cliente agora.
      if (novoStatus) {
        const extra = novoStatus === 'Fechado' ? { fechado_at: new Date().toISOString() }
          : novoStatus === 'Resolvido' ? { resolvido_at: new Date().toISOString() } : {}
        const respondeuAgora = modo === 'resposta' && htmlTemTexto(textoResposta)
        await atualizarPropriedade({ status: novoStatus, ...extra }, { suprimirEmailFechamento: respondeuAgora })
      }
      // Anexos
      for (const a of anexosPend) {
        await api.addTicketAnexo({
          ticket_id: ticketId,
          mensagem_id: msg.id,
          arquivo_nome: a.nome,
          arquivo_tipo: a.tipo,
          arquivo_url: a.url,
          tamanho_bytes: a.tamanho
        })
      }
      // Se for ANOTAÇÃO de Customização ou Suporte Estendido, encaminha para o
      // e-mail configurado em Admin → Threads, com título/corpo conforme o tipo.
      if (modo === 'anotacao' && (subAnotacao === 'customizacao' || subAnotacao === 'suporte_estendido')) {
        try {
          const cfg = await api.getConfigEmail()
          const destino = ((subAnotacao === 'customizacao'
            ? cfg?.email_customizacao
            : cfg?.email_suporte_estendido) || '').trim()

          if (!destino) {
            alert(
              `A anotação foi salva, mas não há e-mail de destino configurado para ${subAnotacao === 'customizacao' ? 'Customização' : 'Suporte Estendido'}.\n` +
              'Configure em Admin → Threads.'
            )
          } else {
            // Título: Customização = "#Número - Título"; Suporte Estendido = "Suporte Estendido"
            const assunto = subAnotacao === 'customizacao'
              ? `#${ticket!.numero} - ${ticket!.titulo || 'Chamado'}`
              : 'Suporte Estendido'

            // Corpo: o próprio conteúdo da anotação (tabela de Customização ou
            // bloco Problema/Solução + tabela do Suporte Estendido), já montado/editado.
            const linkChamado = `${window.location.origin}/tickets/${ticket!.numero}`
            const corpoHtml = `
              <div style="font-family:Arial,Helvetica,sans-serif;color:#334155;line-height:1.6;max-width:680px">
                ${texto.trim()}
                <p style="font-size:12px;color:#94a3b8;margin-top:16px">
                  Chamado <b>#${ticket!.numero}</b> — <a href="${linkChamado}" style="color:#2563eb">abrir no portal</a>
                </p>
              </div>`
            const corpoTexto = `Chamado #${ticket!.numero} - ${ticket!.titulo || ''}\nAbrir no portal: ${linkChamado}`

            const anexosEmail = anexosPend.map(a => ({ nome: a.nome, tipo: a.tipo, conteudo: a.url }))
            // Envio assíncrono: não trava a tela
            api.enviarEmail({
              para: destino,
              assunto,
              html: corpoHtml,
              texto: corpoTexto,
              anexos: anexosEmail
            }).then(r => {
              if (!r.ok) console.warn('Falha ao encaminhar anotação por e-mail:', r.erro)
            }).catch(() => {})
          }
        } catch (err) {
          console.warn('Erro ao encaminhar anotação por e-mail:', err)
        }
      }

      // Se for RESPOSTA (não anotação interna), envia por e-mail ao cliente.
      // Destino: campo "Para" do composer (pré-preenchido com o e-mail do chamado); Cc opcional.
      if (modo === 'resposta' && htmlTemTexto(textoResposta)) {
        const destino = (respostaPara || '').trim()
        const ccLimpo = (respostaCc || '').trim()

        if (!destino) {
          alert('A resposta foi salva no chamado, mas não há um e-mail de destino. Preencha o campo "Para".')
        } else {
          // Persiste o Cc no chamado (para aparecer registrado e pré-preencher nas próximas respostas)
          if (ccLimpo !== (ticket!.cliente_cc || '')) {
            api.updateTicket(ticketId, { cliente_cc: ccLimpo || null }).catch(() => {})
            setTicket(prev => prev ? { ...prev, cliente_cc: ccLimpo || null } : prev)
          }

          const assunto = `[#${ticket!.numero}] ${ticket!.titulo || 'Seu chamado'}`
          const linkChamado = `${window.location.origin}/tickets/${ticket!.numero}`
          const corpoTexto = `Chamado #${ticket!.numero} - ${ticket!.titulo || ''}\nAcompanhe seu chamado: ${linkChamado}\n\nResponda a este e-mail mantendo o assunto para dar continuidade ao atendimento.`
          const corpoHtml = `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#334155;line-height:1.6;max-width:620px">
              <div style="font-size:15px;color:#1e293b">
                ${textoResposta}
              </div>

              ${montarAssinatura(user)}

              <div style="margin-top:24px;padding:16px 18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px">
                <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:#94a3b8;font-weight:bold">Seu chamado</p>
                <p style="margin:0 0 12px;font-size:14px;color:#334155"><b>#${ticket!.numero}</b> — ${ticket!.titulo || ''}</p>
                <a href="${linkChamado}" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:10px 18px;border-radius:10px">
                  Acompanhar chamado
                </a>
              </div>

              <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0">
              <p style="font-size:12px;color:#94a3b8;margin:0">
                Este é um retorno referente ao seu chamado #${ticket!.numero}. Responda a este e-mail mantendo o assunto para dar continuidade ao atendimento.
              </p>
            </div>`
          // Anexos da resposta vão junto no e-mail (nome + conteúdo em Data URL)
          const anexosEmail = anexosPend.map(a => ({ nome: a.nome, tipo: a.tipo, conteudo: a.url }))
          // ENVIO ASSÍNCRONO: não travamos a tela esperando o e-mail. Dispara em background.
          api.enviarEmail({
            para: destino,
            cc: ccLimpo || undefined,
            assunto,
            html: corpoHtml,
            texto: corpoTexto,
            anexos: anexosEmail
          }).then(r => {
            if (!r.ok) console.warn('Falha ao enviar e-mail da resposta:', r.erro)
          }).catch(() => {})
        }
      }

      setTexto('')
      setAnexosPend([])
      setSubAnotacao('simples')
      setModCustomizacao('horas')
      setHorasCustomizacao('')
      setComponentesSel([])
      setCnpjComponentes('')
      setProblemaSE('')
      setSolucaoSE('')
      onChange()
      // Se foi resolvido/fechado, pula para o próximo chamado em aberto
      if (novoStatus === 'Resolvido' || novoStatus === 'Fechado') {
        (onProximo || onVoltar)()
        return
      }
      await carregar()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao enviar: ' + (err.message || 'Desconhecido'))
    } finally {
      setEnviando(false)
    }
  }

  const atualizarPropriedade = async (
    updates: Partial<Ticket>,
    opts?: { suprimirEmailFechamento?: boolean; avancarSeEncerrado?: boolean }
  ) => {
    const anterior = ticket
    const usuarioNome = user?.nome || user?.login || 'Usuário'
    const usuarioId = user?.id || null
    // Encerramento = marcar como Resolvido ou Fechado (ambos contam no dashboard).
    const encerrados = ['Resolvido', 'Fechado']
    const vaiFechar = !!updates.status && encerrados.includes(updates.status)
      && (!anterior || anterior.status !== updates.status)

    // Regra: ao ENCERRAR o chamado (Resolvido/Fechado), o Agente Responsável
    // passa a ser quem encerrou (independente de com quem estava antes), e registramos fechado_por_*.
    const updatesFinais: Partial<Ticket> = { ...updates }
    if (vaiFechar) {
      updatesFinais.agente_id = usuarioId
      updatesFinais.agente_nome = usuarioNome
      updatesFinais.fechado_por_id = usuarioId
      updatesFinais.fechado_por_nome = usuarioNome
    }

    // Atualização otimista instantânea (0ms na UI) — reverte se a gravação falhar
    setTicket(prev => prev ? { ...prev, ...updatesFinais } : prev)

    // Regra: sempre que Tipo = "Comercial" e Departamento = "Customização", abre modal de Componentes/Customizações
    if ('tipo_id' in updates || 'departamento_id' in updates) {
      const novoTipoId = 'tipo_id' in updates ? updates.tipo_id : anterior?.tipo_id
      const novoDepId = 'departamento_id' in updates ? updates.departamento_id : anterior?.departamento_id
      if (ehComercialCustomizacao(novoTipoId, novoDepId)) {
        setModalCustomizacoesAberto(true)
      }
    }

    try {
      await api.updateTicket(ticketId, updatesFinais)
      onChange()

      // ---- Histórico: registra os eventos relevantes desta alteração em paralelo ----
      const registros: { tipo: 'agente' | 'tecnico' | 'status' | 'fechamento'; descricao: string }[] = []
      if (anterior) {
        // Troca de Agente Responsável (ignora a troca automática do fechamento, tratada abaixo)
        if (!vaiFechar && 'agente_nome' in updates && (updates.agente_nome || null) !== (anterior.agente_nome || null)) {
          const de = anterior.agente_nome || 'Sem agente'
          const para = updates.agente_nome || 'Sem agente'
          registros.push({ tipo: 'agente', descricao: `Agente responsável alterado de "${de}" para "${para}"` })
        }
        // Troca de Responsável Técnico
        if ('tecnico_nome' in updates && (updates.tecnico_nome || null) !== (anterior.tecnico_nome || null)) {
          const de = anterior.tecnico_nome || 'Sem técnico'
          const para = updates.tecnico_nome || 'Sem técnico'
          registros.push({ tipo: 'tecnico', descricao: `Responsável técnico alterado de "${de}" para "${para}"` })
        }
        // Mudança de status
        if ('status' in updates && updates.status && updates.status !== anterior.status) {
          if (vaiFechar) {
            registros.push({ tipo: 'fechamento', descricao: `Chamado ${updates.status === 'Resolvido' ? 'resolvido' : 'fechado'} por ${usuarioNome}. Agente responsável definido como "${usuarioNome}".` })
          } else {
            registros.push({ tipo: 'status', descricao: `Status alterado de "${anterior.status}" para "${updates.status}"` })
          }
        }
      }
      if (registros.length) {
        Promise.all(registros.map(r => api.addTicketHistorico({
          ticket_id: ticketId,
          tipo: r.tipo,
          descricao: r.descricao,
          usuario_id: usuarioId,
          usuario_nome: usuarioNome
        }).catch(() => {}))).then(() => {
          api.getTicketHistorico(ticketId).then(setHistoricoTicket).catch(() => {})
        })
      }

      // Ao mudar o status para "Fechado", envia e-mail de encerramento ao cliente
      // (pulado quando o fechamento acompanha uma resposta já enviada ao cliente)
      if (!opts?.suprimirEmailFechamento && updates.status === 'Fechado' && anterior && anterior.status !== 'Fechado') {
        const ehEmail = (s?: string | null) => !!s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())
        const destino = ehEmail(anterior.cliente_email) ? anterior.cliente_email!.trim()
          : ehEmail(anterior.cliente_nome) ? anterior.cliente_nome!.trim()
          : ''
        if (destino) {
          const nomeCliente = anterior.cliente_nome || 'Cliente'
          const assunto = `[#${anterior.numero}] ${anterior.titulo || 'Seu chamado'}`
          const html = `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#334155;line-height:1.6;max-width:600px">
              <p>Prezado(a) ${nomeCliente},</p>
              <p>Seu ticket - <b>${anterior.titulo || ''}</b> - foi fechado.</p>
              <p>Esperamos que seu ticket tenha sido resolvido satisfatoriamente. Se você acha que o ticket não deveria ter sido fechado ou não foi resolvido ainda, por favor responda este e-mail.</p>
              <p style="margin-top:20px">Atenciosamente,<br>Time de Suporte - Mantran</p>
              <hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0">
              <p style="font-size:12px;color:#94a3b8">Chamado #${anterior.numero}. Para reabrir, responda este e-mail mantendo o assunto.</p>
            </div>`
          api.enviarEmail({
            para: destino,
            assunto,
            html,
            texto: `Prezado(a) ${nomeCliente}, seu ticket - ${anterior.titulo || ''} - foi fechado. Se acha que não deveria ter sido fechado ou não foi resolvido, responda este e-mail. Time de Suporte - Mantran. Chamado #${anterior.numero}.`
          }).catch(() => {})
        }
      }

      // Quando alterado pelo dropdown Status para Resolvido/Fechado, avança para o próximo chamado em aberto
      if (opts?.avancarSeEncerrado && vaiFechar) {
        (onProximo || onVoltar)()
      }
    } catch (err: any) {
      // Reverte estado visual se houver falha na gravação
      if (anterior) setTicket(anterior)
      alert('Erro ao atualizar: ' + (err.message || 'Desconhecido'))
    }
  }

  // ---- Mesclagem de tickets ----
  const abrirMerge = async () => {
    if (!ticket) return
    setMenuAcoesAberto(false)
    setMergeEtapa('selecao')
    setMergeBusca('')
    setMergeAddCc(false)
    // Começa com o ticket atual já selecionado e marcado como principal
    setMergeSelecionados([ticket])
    setMergePrincipalId(ticket.id)
    setMergeAberto(true)
    // Carrega a lista para a busca (se ainda não tiver)
    try {
      const todos = await api.getTickets()
      setTodosTickets(todos)
    } catch { /* a busca fica vazia se falhar */ }
  }

  const mergeResultadosBusca = (() => {
    const termo = mergeBusca.trim().toLowerCase()
    if (!termo) return []
    const jaSel = new Set(mergeSelecionados.map(t => t.id))
    return todosTickets.filter(t =>
      !jaSel.has(t.id) &&
      t.status !== 'Fechado' &&
      (String(t.numero).includes(termo)
        || t.titulo?.toLowerCase().includes(termo)
        || t.cliente_nome?.toLowerCase().includes(termo))
    ).slice(0, 8)
  })()

  const adicionarAoMerge = (t: Ticket) => {
    setMergeSelecionados(prev => prev.some(x => x.id === t.id) ? prev : [...prev, t])
    setMergeBusca('')
  }

  const removerDoMerge = (id: string) => {
    setMergeSelecionados(prev => {
      const novo = prev.filter(t => t.id !== id)
      // Se removeu o principal, elege o primeiro restante
      if (id === mergePrincipalId && novo.length) setMergePrincipalId(novo[0].id)
      return novo
    })
  }

  const executarMerge = async () => {
    const principal = mergeSelecionados.find(t => t.id === mergePrincipalId)
    const secundarios = mergeSelecionados.filter(t => t.id !== mergePrincipalId)
    if (!principal || secundarios.length === 0) {
      alert('Selecione ao menos um ticket secundário para mesclar.')
      return
    }
    setMesclando(true)
    try {
      await api.mergeTickets(principal.id, secundarios.map(t => t.id), {
        usuarioId: user?.id || null,
        usuarioNome: user?.nome || user?.login || 'Usuário',
        adicionarCcSecundarios: mergeAddCc
      })
      setMergeAberto(false)
      setMergeSelecionados([])
      onChange()
      // Vai para o chamado principal resultante
      if (principal.id === ticketId) {
        await carregar()
      } else {
        navigate(`/tickets/${principal.numero}`)
      }
    } catch (err: any) {
      console.error(err)
      alert('Erro ao mesclar: ' + (err.message || 'Desconhecido'))
    } finally {
      setMesclando(false)
    }
  }

  const anexosDaMensagem = (mensagemId: string) => anexos.filter(a => a.mensagem_id === mensagemId)
  const anexosDoTicket = anexos.filter(a => !a.mensagem_id)

  // Abrir drawer de edição preenchendo com os dados atuais
  const abrirEdicao = () => {
    if (!ticket) return
    setEditContatoNome(ticket.cliente_nome || '')
    setEditContatoEmail(ticket.cliente_email || '')
    setEditAssunto(ticket.titulo || '')
    setEditDescricao(ticket.descricao || '')
    setEditAnexos([])
    setEditOpen(true)
  }

  // Adiciona arquivos (input ou colar) à edição
  const adicionarArquivosEdit = (files: File[]) => {
    files.forEach(file => {
      if (file.size > 8 * 1024 * 1024) { alert(`"${file.name}" excede 8MB.`); return }
      const reader = new FileReader()
      reader.onload = ev => {
        setEditAnexos(prev => [...prev, { nome: file.name || `imagem-${Date.now()}.png`, tipo: file.type, url: ev.target?.result as string, tamanho: file.size }])
      }
      reader.readAsDataURL(file)
    })
  }

  const handleEditFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    adicionarArquivosEdit(files)
  }

  // Colar print/imagem direto no campo de descrição
  const handlePasteDescricao = (e: React.ClipboardEvent) => {
    const itens = Array.from(e.clipboardData?.items || [])
    const imagens = itens.filter(i => i.type.startsWith('image/'))
    if (imagens.length > 0) {
      const arquivos = imagens.map(i => i.getAsFile()).filter(Boolean) as File[]
      if (arquivos.length) {
        e.preventDefault()
        adicionarArquivosEdit(arquivos)
      }
    }
  }

  const salvarEdicao = async () => {
    if (!ticket) return
    if (!editAssunto.trim()) { alert('O assunto é obrigatório.'); return }
    setSalvandoEdit(true)
    try {
      await api.updateTicket(ticket.id, {
        titulo: editAssunto.trim(),
        descricao: editDescricao.trim() || null,
        cliente_nome: editContatoNome.trim() || null,
        cliente_email: editContatoEmail.trim() || null
      })
      // Anexos adicionados na edição ficam vinculados ao ticket (sem mensagem)
      for (const a of editAnexos) {
        await api.addTicketAnexo({
          ticket_id: ticket.id,
          arquivo_nome: a.nome,
          arquivo_tipo: a.tipo,
          arquivo_url: a.url,
          tamanho_bytes: a.tamanho
        })
      }
      setEditOpen(false)
      await carregar()
      onChange()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar edição: ' + (err.message || 'Desconhecido'))
    } finally {
      setSalvandoEdit(false)
    }
  }

  if (loading || !ticket) {
    return (
      <div className="max-w-7xl mx-auto py-16 text-center text-slate-400 text-sm animate-pulse">Carregando ticket...</div>
    )
  }

  const inputLight = 'w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500'
  const labelLight = 'block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1'

  return (
    <div className="text-slate-800 h-full flex flex-col min-h-0">
      {/* Cabeçalho fixo */}
      <div className="flex items-center gap-3 shrink-0 pb-4">
        <button onClick={onVoltar} className="p-2 rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-brand-600 hover:border-brand-400 transition-colors shrink-0 shadow-sm">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate" title={ticket.titulo}>
            {ticket.titulo}
            {(() => {
              const empresa = contatoDoTicket
                ? (contatoDoTicket.empresa_id ? (clientes.find(c => c.id === contatoDoTicket.empresa_id)?.nome_empresa || contatoDoTicket.empresa_nome) : contatoDoTicket.empresa_nome)
                : null
              return empresa ? <span className="ml-2 text-sm font-semibold text-brand-600">• {empresa}</span> : null
            })()}
          </h1>
          <p className="text-xs text-slate-500"><span className="font-bold text-brand-600 font-mono">#{ticket.numero}</span> • aberto {tempoRelativo(ticket.created_at)}</p>
        </div>
        <span className={clsx('text-[11px] font-bold px-2.5 py-1 rounded-full border shrink-0', STATUS_CLASSES_LIGHT[ticket.status] || 'bg-slate-100 text-slate-600 border-slate-300')}>
          {ticket.status}
        </span>
        {/* Menu de ações "..." */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuAcoesAberto(v => !v)}
            title="Mais ações"
            className="p-2 rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-brand-600 hover:border-brand-400 transition-colors shadow-sm cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
          {menuAcoesAberto && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuAcoesAberto(false)} />
              <div className="absolute right-0 top-full mt-2 z-40 w-52 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 animate-[fadeIn_.12s_ease-out]">
                <button
                  type="button"
                  onClick={abrirMerge}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-brand-50 hover:text-brand-700 transition-colors cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5" /> Mesclar
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 flex-1 min-h-0">
        {/* Coluna principal: thread + composer (com scroll próprio) */}
        <div className="lg:col-span-3 flex flex-col min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-clean pr-1 space-y-3">
            {/* Descrição inicial */}
            {ticket.descricao && (
              <div className="group relative bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                {/* Ações no hover: Editar / Encaminhar */}
                <div className="absolute top-3 right-3 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={abrirEdicao}
                    title="Editar ticket"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-brand-600 hover:border-brand-300 shadow-sm transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled
                    title="Encaminhar (disponível na integração de e-mail)"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-300 shadow-sm cursor-not-allowed"
                  >
                    <Forward className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2 mb-2">
                  <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-500 uppercase">
                    {(ticket.cliente_nome || '?').charAt(0)}
                  </div>
                  {/* Nome do contato: hover mostra resumo, clique abre o perfil */}
                  <span className="relative group/contato">
                    <button
                      type="button"
                      onClick={abrirContato}
                      className="text-xs font-bold text-brand-700 hover:underline"
                    >
                      {ticket.cliente_nome || 'Cliente'}
                    </button>
                    {/* Tooltip */}
                    <span className="pointer-events-none group-hover/contato:pointer-events-auto absolute left-0 top-6 z-20 w-64 opacity-0 group-hover/contato:opacity-100 transition-opacity">
                      <span className="block bg-white border border-slate-200 rounded-xl shadow-lg p-3">
                        <span className="flex items-center gap-2.5">
                          <span className="w-9 h-9 rounded-full bg-brand-100 border border-brand-200 flex items-center justify-center text-sm font-black text-brand-600 uppercase shrink-0">
                            {(ticket.cliente_nome || '?').charAt(0)}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-bold text-slate-800 truncate">{ticket.cliente_nome || 'Cliente'}</span>
                            <button type="button" onClick={abrirContato} className="text-xs text-brand-600 hover:underline">Exibir tickets</button>
                          </span>
                        </span>
                        {ticket.cliente_email && (
                          <span className="mt-2 pt-2 border-t border-slate-100 flex items-center gap-1.5 text-xs text-slate-500 break-all">
                            <Mail className="w-3.5 h-3.5 shrink-0" /> {ticket.cliente_email}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-400">relatado por e-mail • {formatDataHora(ticket.created_at)}</span>
                </div>
                {/* Conteúdo alinhado com o nome do remetente (recuo do avatar: 28px + gap 8px = pl-9) */}
                <div className="pl-9">
                  {/* Para / Cc (como no Freshdesk) */}
                  <div className="text-[11px] text-slate-500 mb-2 space-y-0.5">
                    {ticket.cliente_email && (
                      <div><span className="font-semibold text-slate-600">Para:</span> {ticket.cliente_email}</div>
                    )}
                    {ticket.cliente_cc && (
                      <div className="break-all"><span className="font-semibold text-slate-600">Cc:</span> {ticket.cliente_cc}</div>
                    )}
                  </div>
                  {pareceHtml(ticket.descricao) ? (
                    <div
                      className="rte-content text-sm text-slate-700"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(ticket.descricao || '') }}
                    />
                  ) : (
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">{ticket.descricao}</p>
                  )}
                  {anexosDoTicket.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {anexosDoTicket.map(a => <AnexoChip key={a.id} anexo={a} />)}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Thread */}
            {mensagens.map(m => {
              const isAnotacao = m.tipo === 'anotacao'
              const isAgente = m.autor_tipo === 'agente' && !isAnotacao
              return (
                <div
                  key={m.id}
                  className={clsx(
                    'rounded-2xl p-4 border shadow-sm',
                    isAnotacao ? 'bg-amber-50 border-amber-200'
                      : isAgente ? 'bg-slate-200/70 border-slate-300'  // resposta da Mantran: cinza mais escuro que o fundo
                      : 'bg-white border-slate-200'                    // cliente/abertura: branco
                  )}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-500 uppercase">
                      {(m.autor_nome || '?').charAt(0)}
                    </div>
                    <span className="text-xs font-bold text-slate-800">{m.autor_nome || 'Agente'}</span>
                    {isAnotacao && (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-300">
                        Anotação interna
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400 ml-auto">{formatDataHora(m.created_at)}</span>
                  </div>
                  <div className="pl-9">
                    {/* Destinatários desta resposta (Para / Cc) */}
                    {(m.para || m.cc) && (
                      <div className="text-[11px] text-slate-500 mb-1.5 space-y-0.5">
                        {m.para && <div><span className="font-semibold text-slate-600">Para:</span> {m.para}</div>}
                        {m.cc && <div className="break-all"><span className="font-semibold text-slate-600">Cc:</span> {m.cc}</div>}
                      </div>
                    )}
                    {pareceHtml(m.conteudo) ? (
                      <div className="rte-content text-sm text-slate-700" dangerouslySetInnerHTML={{ __html: sanitizeHtml(m.conteudo || '') }} />
                    ) : (
                      <p className="text-sm text-slate-700 whitespace-pre-wrap">{m.conteudo}</p>
                    )}
                    {anexosDaMensagem(m.id).length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {anexosDaMensagem(m.id).map(a => <AnexoChip key={a.id} anexo={a} />)}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}

            {/* Composer */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm mt-3 shrink-0">
              {/* Abas Responder / Anotação */}
              <div className="flex items-center gap-1 p-2 border-b border-slate-200 bg-slate-50 shrink-0">
                <button
                  type="button"
                  onClick={() => { setModo('resposta'); setSubAnotacao('simples') }}
                  className={clsx(
                    'px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors',
                    modo === 'resposta' ? 'bg-brand-50 text-brand-700 border border-brand-200' : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  <Send className="w-3.5 h-3.5" /> Responder
                </button>
                <button
                  type="button"
                  onClick={() => setModo('anotacao')}
                  className={clsx(
                    'px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors',
                    modo === 'anotacao' ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  <StickyNote className="w-3.5 h-3.5" /> Anotação Interna
                </button>
                <button
                  type="button"
                  onClick={() => setComposerExpandido(v => !v)}
                  title={composerExpandido ? 'Recolher' : 'Expandir'}
                  className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  {composerExpandido ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>

              <div className={clsx('p-3', modo === 'anotacao' && 'bg-amber-50/50', composerExpandido && 'max-h-[55vh] overflow-y-auto scrollbar-clean')}>
                {modo === 'anotacao' ? (
                  <>
                    <p className="text-[11px] text-amber-700 mb-2 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5" /> Esta anotação é visível apenas para a equipe, não para o cliente.
                    </p>

                    {/* Sub-tipos da anotação interna */}
                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                      {([
                        { v: 'simples', label: 'Anotação' },
                        { v: 'customizacao', label: 'Customização' },
                        { v: 'suporte_estendido', label: 'Suporte Estendido' }
                      ] as const).map(opt => (
                        <button
                          key={opt.v}
                          type="button"
                          onClick={() => selecionarSubAnotacao(opt.v)}
                          className={clsx(
                            'px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer',
                            subAnotacao === opt.v
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-white text-slate-500 border-slate-200 hover:text-slate-700 hover:border-slate-300'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {subAnotacao === 'customizacao' ? (
                      <>
                        {/* Modalidade: Qtd de horas | Componentes */}
                        <div className="flex flex-wrap items-center gap-1.5 mb-2">
                          {([
                            { v: 'horas', label: 'Qtd de horas' },
                            { v: 'componentes', label: 'Componentes' }
                          ] as const).map(opt => (
                            <button
                              key={opt.v}
                              type="button"
                              onClick={() => setModCustomizacao(opt.v)}
                              className={clsx(
                                'px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer',
                                modCustomizacao === opt.v
                                  ? 'bg-amber-200/70 text-amber-900 border-amber-300'
                                  : 'bg-white text-slate-500 border-slate-200 hover:text-slate-700 hover:border-slate-300'
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        {modCustomizacao === 'horas' ? (
                          /* Campo de horas */
                          <div className="mb-2">
                            <label className="block text-[11px] font-semibold text-amber-700 mb-1">Customização (horas)</label>
                            <input
                              type="text"
                              value={horasCustomizacao}
                              onChange={e => setHorasCustomizacao(e.target.value)}
                              placeholder="ex: 8"
                              className="w-32 px-3 py-2 rounded-lg bg-white border border-amber-200 text-slate-700 text-sm focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        ) : (
                          /* Seleção de componentes + CNPJ */
                          <div className="mb-2 space-y-2">
                            <div>
                              <label className="block text-[11px] font-semibold text-amber-700 mb-1">Componentes solicitados</label>
                              <div className="flex flex-wrap gap-1.5">
                                {['CTe', 'MDFe', 'NFSe', 'NF'].map(comp => {
                                  const marcado = componentesSel.includes(comp)
                                  return (
                                    <button
                                      key={comp}
                                      type="button"
                                      onClick={() => setComponentesSel(prev =>
                                        prev.includes(comp) ? prev.filter(c => c !== comp) : [...prev, comp]
                                      )}
                                      className={clsx(
                                        'px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer',
                                        marcado
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                          : 'bg-white text-slate-500 border-slate-200 hover:text-slate-700 hover:border-slate-300'
                                      )}
                                    >
                                      {marcado ? '✓ ' : ''}{comp}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-amber-700 mb-1">CNPJ</label>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={cnpjComponentes}
                                onChange={e => setCnpjComponentes(formatarCnpj(e.target.value))}
                                placeholder="ex: 60.839.572/0001-90"
                                maxLength={18}
                                className="w-56 px-3 py-2 rounded-lg bg-white border border-amber-200 text-slate-700 text-sm focus:outline-none focus:border-amber-400"
                              />
                            </div>
                          </div>
                        )}
                      </>
                    ) : subAnotacao === 'suporte_estendido' ? (
                      /* Campos do Suporte Estendido: Problema e Solução */
                      <div className="mb-2 space-y-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-amber-700 mb-1">Problema</label>
                          <textarea
                            value={problemaSE}
                            onChange={e => setProblemaSE(e.target.value)}
                            onFocus={() => setComposerExpandido(true)}
                            placeholder="Descreva o problema relatado pelo cliente..."
                            rows={2}
                            className="w-full px-3 py-2 rounded-lg bg-white border border-amber-200 text-slate-700 text-sm focus:outline-none focus:border-amber-400 resize-y"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-amber-700 mb-1">Solução</label>
                          <textarea
                            value={solucaoSE}
                            onChange={e => setSolucaoSE(e.target.value)}
                            onFocus={() => setComposerExpandido(true)}
                            placeholder="Descreva a solução aplicada..."
                            rows={2}
                            className="w-full px-3 py-2 rounded-lg bg-white border border-amber-200 text-slate-700 text-sm focus:outline-none focus:border-amber-400 resize-y"
                          />
                        </div>
                      </div>
                    ) : null}

                    {subAnotacao === 'simples' ? (
                      <textarea
                        value={texto}
                        onChange={e => setTexto(e.target.value)}
                        onFocus={() => setComposerExpandido(true)}
                        placeholder="Digite uma anotação interna..."
                        rows={composerExpandido ? 12 : 4}
                        className="w-full px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-slate-700 text-sm focus:outline-none focus:border-amber-400 resize-y"
                      />
                    ) : (
                      <>
                        {/* Pré-visualização EDITÁVEL (Customização e Suporte Estendido).
                            O conteúdo é populado pelo useEffect (tabelaRef); edições manuais
                            são capturadas no onInput sem reescrever o DOM. */}
                        <p className="text-[10px] uppercase tracking-wide text-amber-700/80 font-bold mb-1">
                          Pré-visualização <span className="font-semibold text-amber-600/70 normal-case tracking-normal">(clique para editar)</span>
                        </p>
                        <div
                          ref={tabelaRef}
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setComposerExpandido(true)}
                          onInput={e => setTexto((e.currentTarget as HTMLDivElement).innerHTML)}
                          className="rte-content bg-white border border-amber-200 rounded-xl p-3 overflow-x-auto focus:outline-none focus:border-amber-400"
                        />
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {/* Destinatários: Para / Cc (chips — Enter/vírgula para adicionar) */}
                    <div className="space-y-1.5 mb-2 text-xs">
                      <div className="flex items-start gap-2">
                        <span className="font-semibold text-slate-500 w-8 pt-2 shrink-0">Para</span>
                        <div className="flex-1">
                          <EmailsInput value={respostaPara} onChange={setRespostaPara} placeholder="email@cliente.com" />
                        </div>
                        {!mostrarCc && (
                          <button type="button" onClick={() => setMostrarCc(true)} className="text-brand-600 hover:underline font-semibold pt-2 shrink-0">
                            + Cc
                          </button>
                        )}
                      </div>
                      {mostrarCc && (
                        <div className="flex items-start gap-2">
                          <span className="font-semibold text-slate-500 w-8 pt-2 shrink-0">Cc</span>
                          <div className="flex-1">
                            <EmailsInput value={respostaCc} onChange={setRespostaCc} placeholder="Digite e Enter para adicionar" />
                          </div>
                          <button type="button" onClick={() => { setRespostaCc(''); setMostrarCc(false) }} className="text-slate-400 hover:text-red-500 font-semibold pt-2 shrink-0">
                            Limpar
                          </button>
                        </div>
                      )}
                    </div>
                    {/* Editor com formatação (igual ao Novo Ticket) */}
                    <div onFocusCapture={() => setComposerExpandido(true)}>
                      <RichTextEditor
                        value={texto}
                        onChange={setTexto}
                        placeholder="Digite sua resposta ao cliente..."
                        minHeight={composerExpandido ? 300 : 140}
                      />
                    </div>
                    {/* Pré-visualização da assinatura que será anexada ao e-mail */}
                    <div className="mt-2 border-t border-dashed border-slate-200 pt-2">
                      <button
                        type="button"
                        onClick={() => setAssinaturaExpandida(v => !v)}
                        className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400 font-bold hover:text-slate-600 transition-colors cursor-pointer"
                      >
                        <ChevronDown className={clsx('w-3 h-3 transition-transform', assinaturaExpandida && 'rotate-180')} />
                        Assinatura (anexada automaticamente)
                      </button>
                      {assinaturaExpandida && (
                        <div className="rte-content opacity-90 scale-[0.92] origin-top-left mt-1" dangerouslySetInnerHTML={{ __html: sanitizeHtml(montarAssinatura(user)) }} />
                      )}
                    </div>
                  </>
                )}

                {/* Anexos pendentes */}
                {anexosPend.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {anexosPend.map((a, i) => (
                      <div key={i} className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-600">
                        <Paperclip className="w-3 h-3 text-brand-500" />
                        <span className="max-w-[140px] truncate">{a.nome}</span>
                        <button type="button" onClick={() => setAnexosPend(prev => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-500">
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between mt-3">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="p-2 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-slate-100 transition-colors"
                    title="Anexar arquivo, imagem ou GIF"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip" onChange={handleFile} className="hidden" />

                  <div className="flex items-center gap-2">
                    {modo === 'resposta' ? (
                      <div className="relative flex items-stretch">
                        {/* Botão principal: só Enviar (responde, sem mudar status) */}
                        <button
                          type="button"
                          disabled={enviando}
                          onClick={() => { setMenuEnviarAberto(false); enviar() }}
                          className="py-2 pl-4 pr-3 text-xs font-bold rounded-l-lg bg-brand-600 hover:bg-brand-700 text-white flex items-center gap-1.5 transition-colors disabled:opacity-60"
                        >
                          {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          Enviar
                        </button>
                        {/* Divisória + seta que abre o menu "Enviar e definir como" */}
                        <button
                          type="button"
                          disabled={enviando}
                          onClick={() => setMenuEnviarAberto(v => !v)}
                          title="Enviar e definir como..."
                          className="py-2 px-2 rounded-r-lg bg-brand-600 hover:bg-brand-700 text-white border-l border-brand-500/60 flex items-center transition-colors disabled:opacity-60"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>

                        {menuEnviarAberto && (
                          <>
                            <div className="fixed inset-0 z-30" onClick={() => setMenuEnviarAberto(false)} />
                            <div className="absolute right-0 bottom-full mb-2 z-40 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 animate-[fadeIn_.12s_ease-out]">
                              <p className="px-3 py-1 text-[10px] font-black uppercase tracking-wide text-slate-400">Enviar e definir como</p>
                              {['Pendente', 'Resolvido', 'Fechado', 'Aguardando cliente', 'Aguardando terceiros'].map(st => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => { setMenuEnviarAberto(false); enviar(st) }}
                                  className="w-full text-left px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-brand-50 hover:text-brand-700 transition-colors cursor-pointer"
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={enviando}
                        onClick={() => enviar()}
                        className="py-2 px-4 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1.5"
                      >
                        {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : subAnotacao === 'simples' ? <StickyNote className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                        {subAnotacao === 'simples' ? 'Salvar Anotação' : 'Salvar e Enviar'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Coluna lateral: propriedades (scroll próprio) */}
        <div className="flex flex-col min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-clean pr-1 space-y-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider">Propriedades</h3>

              <div>
                <label className={labelLight}>Status</label>
                <select
                  value={ticket.status}
                  onChange={e => atualizarPropriedade(
                    {
                      status: e.target.value,
                      ...(e.target.value === 'Fechado' ? { fechado_at: new Date().toISOString() } : e.target.value === 'Resolvido' ? { resolvido_at: new Date().toISOString() } : {})
                    },
                    { avancarSeEncerrado: true }
                  )}
                  className={inputLight}
                >
                  {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Prioridade</label>
                <select value={ticket.prioridade} onChange={e => atualizarPropriedade({ prioridade: e.target.value })} className={inputLight}>
                  {PRIORIDADE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Agente Responsável</label>
                <select
                  value={ticket.agente_id || ''}
                  onChange={e => {
                    const ag = agentes.find(a => a.id === e.target.value)
                    atualizarPropriedade({ agente_id: e.target.value || null, agente_nome: ag ? ag.nome : null })
                  }}
                  className={inputLight}
                >
                  <option value="">-- Sem agente --</option>
                  {agentes.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Responsável (Técnico)</label>
                <select
                  value={ticket.tecnico_id || ''}
                  onChange={e => {
                    const tc = tecnicos.find(a => a.id === e.target.value)
                    atualizarPropriedade({ tecnico_id: e.target.value || null, tecnico_nome: tc ? tc.nome : null })
                  }}
                  className={inputLight}
                >
                  <option value="">-- Sem técnico --</option>
                  {tecnicos.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Tipo</label>
                <select value={ticket.tipo_id || ''} onChange={e => atualizarPropriedade({ tipo_id: e.target.value || null })} className={inputLight}>
                  <option value="">--</option>
                  {cadastros.tipos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Departamento</label>
                <select value={ticket.departamento_id || ''} onChange={e => atualizarPropriedade({ departamento_id: e.target.value || null })} className={inputLight}>
                  <option value="">--</option>
                  {cadastros.departamentos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Data de Implantação</label>
                <input
                  type="date"
                  value={ticket.data_implantacao ? String(ticket.data_implantacao).slice(0, 10) : ''}
                  onChange={e => atualizarPropriedade({ data_implantacao: e.target.value || null })}
                  className={inputLight}
                />
              </div>

              <div>
                <label className={labelLight}>Classificação Cliente</label>
                {(() => {
                  // Derivada automaticamente (igual à lista/contatos): Mantran se funcionário,
                  // senão o "tipo" da empresa do contato vinculado ao ticket.
                  const email = (contatoDoTicket?.email || ticket.cliente_email || '').trim().toLowerCase()
                  const nome = (ticket.cliente_nome || '').trim().toLowerCase()
                  const ct = contatoDoTicket || contatos.find(c =>
                    (ticket.contato_id && c.id === ticket.contato_id) ||
                    (email && (c.email || '').toLowerCase() === email) ||
                    (nome && (c.nome || '').toLowerCase() === nome)
                  )
                  let classificacao = ''
                  if (email && emailsFuncionarios.includes(email)) classificacao = 'Mantran'
                  else if (ct?.empresa_id) classificacao = clientes.find(c => c.id === ct.empresa_id)?.tipo || ''
                  return (
                    <div className={clsx(inputLight, 'flex items-center')}>
                      {classificacao
                        ? <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold">{classificacao}</span>
                        : <span className="text-slate-400">--</span>}
                    </div>
                  )
                })()}
              </div>

              <div>
                <label className={labelLight}>Grupo</label>
                <select value={ticket.grupo_id || ''} onChange={e => atualizarPropriedade({ grupo_id: e.target.value || null })} className={inputLight}>
                  <option value="">--</option>
                  {cadastros.grupos.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>

              <div>
                <label className={labelLight}>Tags</label>
                <TagsInput
                  value={ticket.tags || ''}
                  onChange={novo => atualizarPropriedade({ tags: novo || null })}
                />
              </div>

              {ticket.fechado_por_nome && (
                <div>
                  <label className={labelLight}>Fechado por</label>
                  <div className={clsx(inputLight, 'flex items-center text-slate-700')}>{ticket.fechado_por_nome}</div>
                </div>
              )}
            </div>

            {/* Histórico (troca de agente/técnico, status, fechamento) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 shadow-sm">
              <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Histórico
              </h3>
              {historicoTicket.length === 0 ? (
                <p className="text-xs text-slate-400 py-1">Nenhum evento registrado.</p>
              ) : (
                <ul className="space-y-2 max-h-64 overflow-y-auto scrollbar-clean pr-1">
                  {historicoTicket.map(h => (
                    <li key={h.id} className="relative pl-4 border-l-2 border-slate-200">
                      <span className={clsx(
                        'absolute -left-[5px] top-1 w-2 h-2 rounded-full',
                        h.tipo === 'fechamento' ? 'bg-slate-500'
                          : h.tipo === 'agente' ? 'bg-brand-500'
                          : h.tipo === 'tecnico' ? 'bg-emerald-500'
                          : 'bg-amber-500'
                      )} />
                      <p className="text-xs text-slate-700 leading-snug">{h.descricao}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {h.usuario_nome ? `${h.usuario_nome} • ` : ''}{formatDataHora(h.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Card de Customizações (antes do card Solicitante) */}
            {(customizacoesTicket.length > 0 || ticketEhComercialCustomizacao) && (
              <div className="bg-white border border-brand-200 rounded-2xl p-4 space-y-2.5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-black text-brand-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-brand-600" />
                    <span>Customizações</span>
                    {customizacoesTicket.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-brand-50 text-brand-700 border border-brand-200 text-[10px] font-bold">
                        {customizacoesTicket.length}
                      </span>
                    )}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setModalCustomizacoesAberto(true)}
                    className="px-2 py-1 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>{customizacoesTicket.length > 0 ? 'Editar' : 'Selecionar'}</span>
                  </button>
                </div>

                {customizacoesTicket.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setModalCustomizacoesAberto(true)}
                    className="w-full py-3 px-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 hover:bg-brand-50 text-xs font-semibold text-brand-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Informar componentes contratados</span>
                  </button>
                ) : (
                  <>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
                      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-100/80 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <span>Componente</span>
                        <span>Qtd</span>
                      </div>
                      {customizacoesTicket.map(item => (
                        <div
                          key={item.id || item.nome}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-white hover:bg-slate-50/80"
                        >
                          <span className="text-slate-700 font-semibold leading-snug break-words min-w-0">
                            {item.nome}
                          </span>
                          <span className="shrink-0 px-2 py-0.5 rounded-md bg-brand-50 border border-brand-200 text-brand-700 font-mono font-black text-[11px]">
                            {item.quantidade}x
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5 px-0.5">
                      <span>{customizacoesTicket.length} componente(s)</span>
                      <strong className="text-slate-700 font-mono">
                        Total: {customizacoesTicket.reduce((acc, i) => acc + (Number(i.quantidade) || 0), 0)} unid.
                      </strong>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Solicitante */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 shadow-sm">
              <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider">Solicitante</h3>
              <div>
                <label className={labelLight}>Empresa (Cliente)</label>
                <input
                  type="text"
                  list="lista-empresas-ticket"
                  defaultValue={ticket.cliente_nome || ''}
                  onBlur={e => { if (e.target.value !== (ticket.cliente_nome || '')) atualizarPropriedade({ cliente_nome: e.target.value.trim() || null }) }}
                  placeholder="Digite o nome do cliente..."
                  className={inputLight}
                />
                <datalist id="lista-empresas-ticket">
                  {clientes.map(c => <option key={c.id} value={c.nome_empresa} />)}
                </datalist>
              </div>
              <div>
                <label className={labelLight}>Telefone</label>
                <input
                  type="text"
                  defaultValue={ticket.cliente_telefone || ''}
                  onBlur={e => { if (e.target.value !== (ticket.cliente_telefone || '')) atualizarPropriedade({ cliente_telefone: e.target.value.trim() || null }) }}
                  className={inputLight}
                />
              </div>
              {ticket.cliente_email && <div className="text-xs text-slate-500 break-all pt-1">{ticket.cliente_email}</div>}
              <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-100 mt-1">
                Origem: {ticket.origem === 'email' ? '📧 E-mail' : '✍️ Manual'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ===== Modal: Mesclar tickets ===== */}
      {mergeAberto && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4" onClick={() => !mesclando && setMergeAberto(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            {/* Cabeçalho */}
            <div className="flex items-center gap-2 p-5 border-b border-slate-200 shrink-0">
              {mergeEtapa === 'revisao' && (
                <button type="button" onClick={() => setMergeEtapa('selecao')} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100">
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <GitMerge className="w-5 h-5 text-brand-600" />
              <h2 className="text-base font-bold text-slate-900">Mesclar ticket</h2>
              <button onClick={() => !mesclando && setMergeAberto(false)} className="ml-auto text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {mergeEtapa === 'selecao' ? (
              <>
                <div className="p-5 space-y-3 overflow-y-auto scrollbar-clean flex-1 min-h-0">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {Math.max(0, mergeSelecionados.length - 1)} ticket(s) secundário(s) selecionado(s). As interações dos tickets secundários serão movidas para o principal e os secundários serão fechados.
                  </p>

                  {/* Busca */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={mergeBusca}
                      onChange={e => setMergeBusca(e.target.value)}
                      placeholder="Procurar tickets por ID, título ou cliente..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500"
                    />
                    {mergeResultadosBusca.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-10 bg-white border border-slate-200 rounded-xl shadow-xl py-1 max-h-64 overflow-y-auto scrollbar-clean">
                        {mergeResultadosBusca.map(t => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => adicionarAoMerge(t)}
                            className="w-full flex items-start gap-2 px-3 py-2 text-left hover:bg-brand-50 transition-colors cursor-pointer"
                          >
                            <PlusIcon className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                            <span className="min-w-0">
                              <span className="block text-[11px] text-slate-400 font-mono">#{t.numero}</span>
                              <span className="block text-xs font-bold text-brand-700 truncate">{t.titulo}</span>
                              <span className="block text-[11px] text-slate-500 truncate">{t.cliente_nome || ''} • {t.status}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Lista de selecionados */}
                  <div className="space-y-2">
                    {mergeSelecionados.map(t => {
                      const ehPrincipal = t.id === mergePrincipalId
                      return (
                        <div key={t.id} className={clsx('flex items-center gap-2 p-3 rounded-xl border', ehPrincipal ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200 bg-white')}>
                          <button
                            type="button"
                            onClick={() => removerDoMerge(t.id)}
                            title="Remover"
                            className="w-6 h-6 flex items-center justify-center rounded-full bg-red-50 border border-red-200 text-red-500 hover:bg-red-100 shrink-0 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <span className="block text-[11px] text-slate-400 font-mono">#{t.numero}</span>
                            <span className="block text-xs font-bold text-brand-700 truncate">{t.titulo}</span>
                            <span className="block text-[11px] text-slate-500 truncate">{t.cliente_nome || ''} • {t.status}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setMergePrincipalId(t.id)}
                            title={ehPrincipal ? 'Chamado principal' : 'Definir como principal'}
                            className={clsx('flex flex-col items-center gap-0.5 shrink-0 cursor-pointer', ehPrincipal ? 'text-brand-600' : 'text-slate-300 hover:text-slate-500')}
                          >
                            <BadgeCheck className="w-5 h-5" />
                            {ehPrincipal && <span className="text-[9px] font-bold">Principal</span>}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Rodapé seleção */}
                <div className="flex items-center gap-3 p-4 border-t border-slate-200 shrink-0">
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer mr-auto">
                    <input type="checkbox" checked={mergeAddCc} onChange={e => setMergeAddCc(e.target.checked)} className="w-4 h-4 accent-brand-600" />
                    Adicionar destinatários dos tickets secundários no campo Cc
                  </label>
                  <button type="button" onClick={() => setMergeAberto(false)} className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-sm font-bold hover:bg-slate-50 cursor-pointer">
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => setMergeEtapa('revisao')}
                    disabled={mergeSelecionados.length < 2}
                    className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold cursor-pointer"
                  >
                    Continuar
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Revisão */}
                <div className="p-5 space-y-3 overflow-y-auto scrollbar-clean flex-1 min-h-0">
                  <p className="text-xs text-slate-500">Revise o ticket que você está mesclando. Os secundários serão fechados e suas interações movidas para o principal.</p>
                  {(() => {
                    const principal = mergeSelecionados.find(t => t.id === mergePrincipalId)
                    const secundarios = mergeSelecionados.filter(t => t.id !== mergePrincipalId)
                    return (
                      <>
                        {principal && (
                          <div className="p-3 rounded-xl border border-brand-300 bg-brand-50/40">
                            <span className="block text-[11px] text-slate-400 font-mono">#{principal.numero}</span>
                            <span className="block text-sm font-bold text-brand-700">{principal.titulo}</span>
                            <span className="block text-[11px] text-brand-600 font-semibold mt-0.5">Chamado principal</span>
                          </div>
                        )}
                        <div className="pl-3 border-l-2 border-slate-200 ml-2 space-y-2">
                          <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Tickets secundários ({secundarios.length})</p>
                          {secundarios.map(t => (
                            <div key={t.id} className="p-3 rounded-xl border border-slate-200 bg-white">
                              <span className="block text-[11px] text-slate-400 font-mono">#{t.numero}</span>
                              <span className="block text-sm font-bold text-slate-700">{t.titulo}</span>
                              <span className="block text-[11px] text-slate-500 mt-0.5">{t.cliente_nome || ''} • {t.status}</span>
                            </div>
                          ))}
                        </div>
                      </>
                    )
                  })()}
                </div>
                {/* Rodapé revisão */}
                <div className="flex items-center gap-3 p-4 border-t border-slate-200 shrink-0">
                  <button type="button" onClick={() => setMergeEtapa('selecao')} className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-sm font-bold hover:bg-slate-50 ml-auto cursor-pointer">
                    Voltar
                  </button>
                  <button
                    type="button"
                    onClick={executarMerge}
                    disabled={mesclando}
                    className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
                  >
                    {mesclando ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitMerge className="w-4 h-4" />}
                    {mesclando ? 'Mesclando...' : 'Mesclar'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===== Drawer lateral: Editar ticket ===== */}
      {editOpen && (
        <div className="fixed inset-0 z-[9999] flex justify-end">
          {/* backdrop */}
          <div className="absolute inset-0 bg-black/40" onClick={() => setEditOpen(false)} />
          {/* painel */}
          <div className="relative w-full max-w-md bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between p-5 border-b border-slate-200 shrink-0">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-brand-600" /> Editar ticket
              </h2>
              <button onClick={() => setEditOpen(false)} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-clean p-5 space-y-4">
              {/* Contato */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Contato <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  list="lista-empresas-edit"
                  value={editContatoNome}
                  onChange={e => setEditContatoNome(e.target.value)}
                  placeholder="Nome do contato / cliente"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500"
                />
                <datalist id="lista-empresas-edit">
                  {clientes.map(c => <option key={c.id} value={c.nome_empresa} />)}
                </datalist>
                <input
                  type="email"
                  value={editContatoEmail}
                  onChange={e => setEditContatoEmail(e.target.value)}
                  placeholder="E-mail do contato"
                  className="w-full mt-2 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500"
                />
              </div>

              {/* Assunto */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Assunto <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={editAssunto}
                  onChange={e => setEditAssunto(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm focus:outline-none focus:border-brand-500"
                />
              </div>

              {/* Descrição (com colar print) */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Descrição <span className="text-red-500">*</span></label>
                <RichTextEditor
                  value={editDescricao}
                  onChange={setEditDescricao}
                  onPaste={handlePasteDescricao}
                  placeholder="Descreva o chamado... (você pode colar prints com Ctrl+V)"
                  minHeight={200}
                />
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => editFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600 hover:text-brand-600 hover:border-brand-300 transition-colors"
                  >
                    <Paperclip className="w-3.5 h-3.5" /> Anexar imagem/arquivo
                  </button>
                  <span className="text-[11px] text-slate-400">ou cole um print (Ctrl+V)</span>
                </div>
                <input ref={editFileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip" onChange={handleEditFile} className="hidden" />

                {/* Anexos pendentes na edição */}
                {editAnexos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {editAnexos.map((a, i) => (
                      <div key={i} className="relative">
                        {a.tipo.startsWith('image/') ? (
                          <img src={a.url} alt={a.nome} className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
                        ) : (
                          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-600">
                            <Paperclip className="w-3 h-3 text-brand-500" />
                            <span className="max-w-[120px] truncate">{a.nome}</span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditAnexos(prev => prev.filter((_, idx) => idx !== i))}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-700 text-white flex items-center justify-center hover:bg-red-500"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button type="button" onClick={() => setEditOpen(false)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-600 text-sm font-semibold hover:bg-slate-50">
                Cancelar
              </button>
              <button
                type="button"
                onClick={salvarEdicao}
                disabled={salvandoEdit}
                className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-60"
              >
                {salvandoEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {salvandoEdit ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Modal de perfil do contato ===== */}
      {contatoAberto && (
        <ContatoModal
          contato={contatoAberto}
          clientes={clientes}
          leoEmpresas={leoEmpresas}
          grupos={cadastros.grupos}
          onClose={() => setContatoAberto(null)}
          onChange={() => { carregar(); onChange() }}
        />
      )}

      {/* ===== Modal de seleção de Componentes / Customizações ===== */}
      {modalCustomizacoesAberto && ticket && (
        <ModalCustomizacoesTicket
          opcoes={cadastros.customizacoes || []}
          itensAtuais={customizacoesTicket}
          cnpjInicial={(() => {
            const empId = contatoDoTicket?.empresa_id || ticket.cliente_id
            const cli = empId ? clientes.find(c => c.id === empId) : null
            return (cli?.cnpj || '').trim()
          })()}
          onClose={() => setModalCustomizacoesAberto(false)}
          onSalvar={async (itensSelecionados, cnpjInformado) => {
            await atualizarPropriedade({ customizacoes_itens: itensSelecionados })
            if (itensSelecionados.length > 0) {
              // 1. Cria automaticamente a anotação interna no padrão "SERVIÇOS ADICIONAIS"
              const esc = (v: string) =>
                String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
              const telefone = telefoneDoChamado()
              const email = ticket.cliente_email || ''
              const linha = (rotulo: string, valor: string) => `
                <tr>
                  <td style="border:1px solid #cbd5e1;padding:6px 10px;background:#f8fafc;font-weight:bold;color:#334155;width:140px;vertical-align:top">${rotulo}</td>
                  <td style="border:1px solid #cbd5e1;padding:6px 10px;color:#334155;vertical-align:top">${valor}</td>
                </tr>`
              const componentesHtml = itensSelecionados
                .map(i => `${esc(i.nome)} <b>(${i.quantidade}x)</b>`)
                .join('<br/>')
              const tabelaHtml = `
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:13px;width:100%;max-width:640px">
  <tr>
    <td colspan="2" style="border:1px solid #9cc19c;background:#e2efda;padding:7px 10px;font-weight:bold;color:#2e5a2e;letter-spacing:.3px">SERVIÇOS ADICIONAIS</td>
  </tr>
  ${linha('Nº Ticket', `#${ticket.numero}`)}
  ${linha('Referência', esc(ticket.titulo || ''))}
  ${linha('Solicitação', `Compra de Componentes CNPJ ${esc((cnpjInformado || '').trim() || '____')}`)}
  ${linha('Componentes', componentesHtml)}
  ${linha('Contato', esc(ticket.cliente_nome || ''))}
  ${linha('Telefone', esc(telefone || ''))}
  ${linha('E-mail', email ? `<a href="mailto:${esc(email)}" style="color:#2563eb">${esc(email)}</a>` : '')}
</table>`.trim()

              try {
                const novaMsg = await api.addTicketMensagem({
                  ticket_id: ticketId,
                  tipo: 'anotacao',
                  conteudo: tabelaHtml,
                  autor_id: user?.id || null,
                  autor_nome: user?.nome || user?.login || 'Agente',
                  autor_tipo: 'agente',
                  novo_status: null,
                  para: null,
                  cc: null
                })
                setMensagens(prev => [...prev, novaMsg])
              } catch (errMsg) {
                console.error('Erro ao criar anotação interna de customizações:', errMsg)
              }

              // 2. Registra também no Histórico do ticket
              const resumo = itensSelecionados.map(i => `${i.nome} (${i.quantidade}x)`).join(', ')
              api.addTicketHistorico({
                ticket_id: ticketId,
                tipo: 'status',
                descricao: `Customizações definidas: ${resumo}`,
                usuario_id: user?.id || null,
                usuario_nome: user?.nome || user?.login || 'Usuário'
              }).then(() => {
                api.getTicketHistorico(ticketId).then(setHistoricoTicket).catch(() => {})
              }).catch(() => {})
            }
            setModalCustomizacoesAberto(false)
          }}
        />
      )}
    </div>
  )
}

function ModalCustomizacoesTicket({
  opcoes,
  itensAtuais,
  cnpjInicial = '',
  onClose,
  onSalvar
}: {
  opcoes: { id: string; nome: string }[]
  itensAtuais: TicketCustomizacaoItem[]
  cnpjInicial?: string
  onClose: () => void
  onSalvar: (itens: TicketCustomizacaoItem[], cnpj: string) => Promise<void>
}) {
  const [busca, setBusca] = useState('')
  const [cnpj, setCnpj] = useState(cnpjInicial)
  const [apenasSelecionados, setApenasSelecionados] = useState(false)
  const [salvando, setSalvando] = useState(false)
  // Mapa de id -> { id, nome, quantidade }
  const [selecionados, setSelecionados] = useState<Map<string, TicketCustomizacaoItem>>(() => {
    const map = new Map<string, TicketCustomizacaoItem>()
    itensAtuais.forEach(i => {
      if (i && i.nome && (Number(i.quantidade) || 0) > 0) {
        const key = i.id || i.nome
        map.set(key, { id: key, nome: i.nome, quantidade: Math.max(1, Number(i.quantidade) || 1) })
      }
    })
    return map
  })

  // Une opções cadastradas com eventuais itens já salvos que possam ter sido removidos do cadastro depois
  const listaCompleta = useMemo(() => {
    const map = new Map<string, { id: string; nome: string }>()
    opcoes.forEach(o => map.set(o.id || o.nome, { id: o.id || o.nome, nome: o.nome }))
    selecionados.forEach((v, k) => {
      if (!map.has(k)) map.set(k, { id: k, nome: v.nome })
    })
    return Array.from(map.values()).sort((a, b) => a.nome.localeCompare(b.nome))
  }, [opcoes, selecionados])

  const listaFiltrada = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return listaCompleta.filter(item => {
      if (apenasSelecionados && !selecionados.has(item.id)) return false
      if (!q) return true
      return item.nome.toLowerCase().includes(q)
    })
  }, [listaCompleta, busca, apenasSelecionados, selecionados])

  const toggleItem = (item: { id: string; nome: string }) => {
    setSelecionados(prev => {
      const next = new Map(prev)
      if (next.has(item.id)) {
        next.delete(item.id)
      } else {
        next.set(item.id, { id: item.id, nome: item.nome, quantidade: 1 })
      }
      return next
    })
  }

  const alterarQtd = (item: { id: string; nome: string }, novaQtd: number) => {
    setSelecionados(prev => {
      const next = new Map(prev)
      if (novaQtd <= 0) {
        next.delete(item.id)
      } else {
        next.set(item.id, { id: item.id, nome: item.nome, quantidade: Math.min(999, Math.floor(novaQtd)) })
      }
      return next
    })
  }

  const totalItens = selecionados.size
  const totalUnidades = Array.from(selecionados.values()).reduce((s, i) => s + i.quantidade, 0)

  const handleConfirmar = async () => {
    setSalvando(true)
    try {
      const arr = Array.from(selecionados.values()).sort((a, b) => a.nome.localeCompare(b.nome))
      await onSalvar(arr, cnpj)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in duration-150"
        onClick={e => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="p-4 sm:p-5 border-b border-slate-200 bg-gradient-to-r from-brand-50/70 to-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-brand-100 border border-brand-200 flex items-center justify-center text-brand-600 shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 leading-tight">
                Componentes &amp; Customizações Solicitadas
              </h3>
              <p className="text-xs text-slate-500">
                Selecione os componentes contratados e informe a quantidade de cada um.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de busca, CNPJ e filtro */}
        <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Buscar componente ou customização..."
                autoFocus
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm focus:outline-none focus:border-brand-500"
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 text-xs font-bold shrink-0">
              <button
                type="button"
                onClick={() => setApenasSelecionados(false)}
                className={clsx(
                  'px-3 py-1.5 rounded-lg transition-colors cursor-pointer',
                  !apenasSelecionados ? 'bg-brand-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Todos ({listaCompleta.length})
              </button>
              <button
                type="button"
                onClick={() => setApenasSelecionados(true)}
                className={clsx(
                  'px-3 py-1.5 rounded-lg transition-colors cursor-pointer',
                  apenasSelecionados ? 'bg-brand-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Selecionados ({totalItens})
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0">
              CNPJ (opcional):
            </label>
            <input
              type="text"
              value={cnpj}
              onChange={e => setCnpj(e.target.value)}
              placeholder="00.000.000/0000-00 (usado na anotação Serviços Adicionais)"
              className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-mono focus:outline-none focus:border-brand-500"
            />
          </div>
        </div>

        {/* Lista de componentes */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-1.5 scrollbar-clean">
          {listaFiltrada.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              {busca.trim()
                ? `Nenhum componente encontrado para "${busca.trim()}".`
                : apenasSelecionados
                  ? 'Nenhum componente selecionado ainda.'
                  : 'Nenhum componente cadastrado em Admin → Cadastros → Customizações.'}
            </div>
          ) : (
            listaFiltrada.map(item => {
              const sel = selecionados.get(item.id)
              const marcado = !!sel
              return (
                <div
                  key={item.id}
                  onClick={() => toggleItem(item)}
                  className={clsx(
                    'flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer select-none',
                    marcado
                      ? 'bg-brand-50/70 border-brand-300 shadow-2xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={clsx(
                        'w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors',
                        marcado
                          ? 'bg-brand-600 border-brand-600 text-white'
                          : 'bg-white border-slate-300 text-transparent'
                      )}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <span className={clsx('text-sm leading-snug break-words', marcado ? 'font-bold text-slate-900' : 'text-slate-700')}>
                      {item.nome}
                    </span>
                  </div>

                  {/* Controle de quantidade */}
                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    onClick={e => e.stopPropagation()}
                  >
                    {marcado ? (
                      <>
                        <span className="text-[10px] font-bold uppercase text-slate-500 mr-0.5">Qtd:</span>
                        <button
                          type="button"
                          onClick={() => alterarQtd(item, sel.quantidade - 1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-300 hover:border-brand-400 hover:text-brand-700 flex items-center justify-center text-slate-600 cursor-pointer"
                          title="Diminuir quantidade"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={sel.quantidade}
                          onChange={e => alterarQtd(item, Math.max(1, Number(e.target.value) || 1))}
                          className="w-14 text-center py-1 rounded-lg bg-white border border-brand-300 text-slate-900 font-mono text-sm font-black focus:outline-none focus:border-brand-500"
                        />
                        <button
                          type="button"
                          onClick={() => alterarQtd(item, sel.quantidade + 1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-300 hover:border-brand-400 hover:text-brand-700 flex items-center justify-center text-slate-600 cursor-pointer"
                          title="Aumentar quantidade"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] font-semibold text-slate-400">Clique para adicionar</span>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Rodapé */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600">
            {totalItens === 0 ? (
              <span>Nenhum componente selecionado</span>
            ) : (
              <span>
                <strong className="text-brand-700">{totalItens} componente(s)</strong> selecionado(s) •{' '}
                <strong className="text-slate-900 font-mono">{totalUnidades} unid.</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={salvando}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmar}
              disabled={salvando}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{salvando ? 'Salvando...' : 'Salvar Customizações'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Input de tags (chips). Guarda/retorna como texto separado por vírgula.
// Input de e-mails em chips (Para/Cc). Enter ou vírgula adiciona; Backspace remove o último.
function EmailsInput({ value, onChange, placeholder }: { value: string; onChange: (csv: string) => void; placeholder?: string }) {
  const emails = (value || '').split(',').map(e => e.trim()).filter(Boolean)
  const [texto, setTexto] = useState('')

  const commit = (novos: string[]) => onChange(novos.join(', '))

  const adicionar = () => {
    const e = texto.trim().replace(/[,;]+$/, '')
    if (!e) { setTexto(''); return }
    if (emails.some(x => x.toLowerCase() === e.toLowerCase())) { setTexto(''); return }
    commit([...emails, e])
    setTexto('')
  }

  const remover = (email: string) => commit(emails.filter(e => e !== email))

  const ehValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

  return (
    <div className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 focus-within:border-brand-500 flex flex-wrap gap-1.5 items-center">
      {emails.map(email => (
        <span key={email} className={clsx(
          'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs',
          ehValido(email) ? 'bg-white border-slate-200 text-slate-700' : 'bg-red-50 border-red-200 text-red-600'
        )}>
          {email}
          <button type="button" onClick={() => remover(email)} className="text-slate-400 hover:text-red-500">
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={texto}
        onChange={e => setTexto(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); adicionar() }
          else if (e.key === 'Backspace' && !texto && emails.length) { remover(emails[emails.length - 1]) }
        }}
        onBlur={adicionar}
        placeholder={emails.length ? '' : (placeholder || 'Digite e Enter')}
        className="flex-1 min-w-[120px] px-1 py-0.5 text-sm text-slate-700 bg-transparent focus:outline-none"
      />
    </div>
  )
}

function TagsInput({ value, onChange }: { value: string; onChange: (csv: string) => void }) {
  const tags = (value || '').split(',').map(t => t.trim()).filter(Boolean)
  const [texto, setTexto] = useState('')

  const commit = (novas: string[]) => onChange(novas.join(', '))

  const adicionar = () => {
    const t = texto.trim()
    if (!t) return
    if (tags.some(x => x.toLowerCase() === t.toLowerCase())) { setTexto(''); return }
    commit([...tags, t])
    setTexto('')
  }

  const remover = (tag: string) => commit(tags.filter(t => t !== tag))

  return (
    <div className="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-300 focus-within:border-brand-500 flex flex-wrap gap-1.5 items-center">
      {tags.map(tag => (
        <span key={tag} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs text-slate-700">
          {tag}
          <button type="button" onClick={() => remover(tag)} className="text-slate-400 hover:text-red-500">
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={texto}
        onChange={e => setTexto(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); adicionar() }
          else if (e.key === 'Backspace' && !texto && tags.length) { remover(tags[tags.length - 1]) }
        }}
        onBlur={adicionar}
        placeholder={tags.length ? '' : 'Digite e Enter'}
        className="flex-1 min-w-[80px] px-1 py-0.5 text-sm text-slate-700 bg-transparent focus:outline-none"
      />
    </div>
  )
}

// Chip de anexo (com preview de imagem)
function AnexoChip({ anexo }: { anexo: TicketAnexo }) {
  const isImg = (anexo.arquivo_tipo || '').startsWith('image/')
  if (isImg) {
    return (
      <a href={anexo.arquivo_url} target="_blank" rel="noreferrer" className="block">
        <img src={anexo.arquivo_url} alt={anexo.arquivo_nome} className="max-h-32 rounded-lg border border-slate-200 object-cover" />
      </a>
    )
  }
  return (
    <a
      href={anexo.arquivo_url}
      download={anexo.arquivo_nome}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-600 hover:border-brand-300 hover:text-brand-600 transition-colors"
    >
      <Download className="w-3.5 h-3.5 text-brand-500" />
      <span className="max-w-[160px] truncate">{anexo.arquivo_nome}</span>
    </a>
  )
}
