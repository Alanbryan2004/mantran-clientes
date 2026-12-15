import type { FaqCategoria, FaqProcedimento, FaqBotao, AcademiaVideo, TipoClienteAcademia } from './api'

const ORIGIN_PADRAO = 'https://mantran-clientes-five.vercel.app'

export function slugifyFaqMd(titulo: string): string {
  return (titulo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function escaparYaml(valor: string): string {
  return (valor || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').trim()
}

function decodificarEntidadesHtml(texto: string): string {
  return texto
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
}

/**
 * Converte o texto salvo de um passo do FAQ (HTML simples com <b>, <strong>, <a>, <br>)
 * em Markdown limpo e legível para LLMs (Claude).
 */
export function htmlPassoParaMarkdown(raw?: string | null): string {
  if (!raw) return ''
  let md = String(raw)

  // Quebras de linha HTML -> \n
  md = md.replace(/<br\s*\/?>/gi, '\n')
  md = md.replace(/<\/(p|div|li)>/gi, '\n')

  // Links <a href="...">label</a> -> [label](url)
  md = md.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
    const cleanLabel = String(label || '').replace(/<[^>]+>/g, '').trim()
    const cleanHref = String(href || '').trim()
    if (!cleanHref) return cleanLabel
    return `[${cleanLabel || cleanHref}](${cleanHref})`
  })

  // Negrito <b> / <strong> -> **...**
  md = md.replace(/<(?:b|strong)[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, (_m, inner) => {
    const t = String(inner || '').trim()
    return t ? `**${t}**` : ''
  })

  // Itálico <i> / <em> -> *...*
  md = md.replace(/<(?:i|em)[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, (_m, inner) => {
    const t = String(inner || '').trim()
    return t ? `*${t}*` : ''
  })

  // Remove qualquer outra tag HTML residual
  md = md.replace(/<[^>]+>/g, '')

  // Decodifica entidades HTML
  md = decodificarEntidadesHtml(md)

  // Normaliza espaços e múltiplas linhas em branco
  md = md
    .split('\n')
    .map(l => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return md
}

/**
 * Formata um passo numerado. Se a primeira linha for um título curto em negrito
 * (ex.: "**Abra o cadastro de Filial**"), promove-a para subtítulo do passo.
 */
function formatarPassoMarkdown(index: number, textoRaw?: string | null, imagemUrl?: string | null): string {
  const md = htmlPassoParaMarkdown(textoRaw)
  const linhas = md ? md.split('\n') : []
  let tituloPasso = ''
  let corpoLinhas = linhas

  if (linhas.length > 0) {
    const primeira = linhas[0].trim()
    const matchBold = primeira.match(/^\*\*(.+?)\*\*$/)
    if (matchBold && matchBold[1].length <= 120) {
      tituloPasso = matchBold[1].trim()
      corpoLinhas = linhas.slice(1)
    } else if (linhas.length > 1 && primeira.length <= 90 && !/[.;!?]$/.test(primeira)) {
      tituloPasso = primeira.replace(/\*\*/g, '').trim()
      corpoLinhas = linhas.slice(1)
    }
  }

  const cabecalho = tituloPasso
    ? `### Passo ${index + 1} — ${tituloPasso}`
    : `### Passo ${index + 1}`

  const partes: string[] = [cabecalho]
  const corpo = corpoLinhas.join('\n').replace(/^\n+/, '').trim()
  if (corpo) {
    partes.push(corpo)
  }

  // Inclui apenas URLs externas/Storage (nunca data:image/base64 para não desperdiçar tokens da IA)
  if (imagemUrl && /^https?:\/\//i.test(imagemUrl.trim())) {
    partes.push(`![Ilustração do Passo ${index + 1}](${imagemUrl.trim()})`)
  }

  return partes.join('\n\n')
}

function getOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return ORIGIN_PADRAO
}

/**
 * Gera o documento Markdown (.md) estruturado de UM manual do FAQ,
 * otimizado para ingestão em bases de conhecimento de IA (Claude / MantranWeb).
 */
export function gerarMarkdownProcedimento(
  proc: FaqProcedimento,
  categoria?: FaqCategoria | null,
  botoesExtras?: Array<{ label: string; href: string }>
): string {
  const slug = slugifyFaqMd(proc.titulo)
  const modulo = (categoria?.modulo || '').trim()
  const secao = (categoria?.nome || '').trim()
  const caminhoMenu = (proc.caminho_menu || '')
    .split(/›|>/)
    .map(p => p.trim())
    .filter(Boolean)
    .join(' > ')
  const urlManual = `${getOrigin()}/faq/${slug}`
  const dataRef = (proc.updated_at || proc.created_at || '').slice(0, 10)

  const linhas: string[] = [
    '---',
    `id: "${escaparYaml(proc.id)}"`,
    `slug: "${escaparYaml(slug)}"`,
    `titulo: "${escaparYaml(proc.titulo)}"`,
    ...(modulo ? [`modulo: "${escaparYaml(modulo)}"`] : []),
    ...(secao ? [`secao: "${escaparYaml(secao)}"`] : []),
    ...(caminhoMenu ? [`caminho_menu: "${escaparYaml(caminhoMenu)}"`] : []),
    `url_manual: "${escaparYaml(urlManual)}"`,
    ...(dataRef ? [`atualizado_em: "${dataRef}"`] : []),
    'sistema: "MantranWeb"',
    'fonte: "FAQ Oficial Mantran"',
    '---',
    '',
    `# ${proc.titulo.trim()}`,
  ]

  if (proc.descricao?.trim()) {
    linhas.push('', '## Objetivo', '', htmlPassoParaMarkdown(proc.descricao))
  }

  const locais: string[] = []
  if (modulo) locais.push(`- **Módulo:** ${modulo}`)
  if (secao) locais.push(`- **Seção:** ${secao}`)
  if (caminhoMenu) locais.push(`- **Caminho no menu:** ${caminhoMenu}`)
  if (locais.length > 0) {
    linhas.push('', '## Onde acessar no sistema', '', ...locais)
  }

  const passos = [...(proc.passos || [])].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
  if (passos.length > 0) {
    linhas.push('', '## Passo a passo')
    passos.forEach((p, idx) => {
      linhas.push('', formatarPassoMarkdown(idx, p.texto, p.imagem_url))
    })
  }

  // Botões / arquivos para download (do banco ou extras)
  const linksMap = new Map<string, string>()
  ;(proc.botoes || []).forEach((b: FaqBotao) => {
    if (b?.label && b?.url) linksMap.set(b.url, b.label)
  })
  ;(botoesExtras || []).forEach(b => {
    if (b?.label && b?.href) {
      const fullHref = b.href.startsWith('/') ? `${getOrigin()}${b.href}` : b.href
      linksMap.set(fullHref, b.label)
    }
  })

  if (linksMap.size > 0) {
    linhas.push('', '## Arquivos e links relacionados', '')
    for (const [href, label] of linksMap.entries()) {
      linhas.push(`- [${label}](${href})`)
    }
  }

  linhas.push('', '## Referência oficial', '', `- Link direto do manual: ${urlManual}`, '')

  return linhas.join('\n')
}

/**
 * Gera um único arquivo Markdown (.md) consolidando TODA a base de conhecimento do FAQ
 * (índice + instruções para a IA + todos os manuais), pronto para carga em lote no Claude.
 */
export function gerarMarkdownBaseCompleta(categorias: FaqCategoria[]): string {
  const hoje = new Date().toISOString().slice(0, 10)
  const todosProcedimentos: Array<{ cat: FaqCategoria; proc: FaqProcedimento }> = []

  const catsOrdenadas = [...categorias].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
  for (const cat of catsOrdenadas) {
    const procs = [...(cat.procedimentos || [])].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
    for (const proc of procs) {
      todosProcedimentos.push({ cat, proc })
    }
  }

  const header: string[] = [
    '# Base de Conhecimento — FAQ Oficial MantranWeb',
    '',
    `> Gerado automaticamente em ${hoje} • Total de manuais: **${todosProcedimentos.length}**`,
    '> Utilize este documento como fonte de verdade para responder dúvidas operacionais de usuários do sistema MantranWeb.',
    '> Ao orientar o usuário, cite o caminho no menu, siga os passos na ordem exata e informe o link oficial do manual quando disponível.',
    '',
    '## Índice de Procedimentos',
    '',
  ]

  for (const cat of catsOrdenadas) {
    const procs = [...(cat.procedimentos || [])].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
    if (procs.length === 0) continue
    const prefixo = cat.modulo ? `${cat.modulo} › ${cat.nome}` : cat.nome
    header.push(`### ${prefixo}`)
    for (const p of procs) {
      header.push(`- ${p.titulo} (\`${slugifyFaqMd(p.titulo)}\`)`)
    }
    header.push('')
  }

  const blocos = todosProcedimentos.map(({ cat, proc }) =>
    gerarMarkdownProcedimento(proc, cat)
  )

  return `${header.join('\n')}\n---\n\n${blocos.join('\n\n---\n\n')}`
}

export function baixarArquivoMarkdown(conteudo: string, nomeArquivo: string): void {
  const filename = nomeArquivo.endsWith('.md') ? nomeArquivo : `${nomeArquivo}.md`
  const blob = new Blob([conteudo], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const LABELS_TIPO_CLIENTE: Record<TipoClienteAcademia, string> = {
  SHOPEE: 'Shopee',
  NORMAL: 'Normais',
  LEO: 'Léo Madeiras',
}

function formatarTiposClienteTexto(tipos?: TipoClienteAcademia[] | null): string {
  const arr = (tipos || []).filter(Boolean)
  if (arr.length === 0) return 'Todos os tipos de cliente (Shopee, Normais e Léo Madeiras)'
  return arr.map(t => LABELS_TIPO_CLIENTE[t] || t).join(', ')
}

/**
 * Gera o documento Markdown (.md) estruturado de UM vídeo de treinamento da Academia Mantran,
 * otimizado para ingestão na Base de Conhecimento IA (Claude / MantranWeb).
 */
export function gerarMarkdownVideoAcademia(video: AcademiaVideo): string {
  const slug = slugifyFaqMd(video.titulo)
  const secao = (video.secao || '').trim()
  const modulos = (video.modulos || []).map(m => m.trim()).filter(Boolean)
  const tipos = (video.tipos_cliente || []).filter(Boolean)
  const urlAcademia = `${getOrigin()}/academia/${slug}`
  const urlYoutube = (video.youtube_url || '').trim() || (video.youtube_id ? `https://www.youtube.com/watch?v=${video.youtube_id}` : '')
  const dataRef = (video.updated_at || video.created_at || '').slice(0, 10)

  const linhas: string[] = [
    '---',
    `id: "${escaparYaml(video.id)}"`,
    `slug: "${escaparYaml(slug)}"`,
    `titulo: "${escaparYaml(video.titulo)}"`,
    'tipo_conteudo: "video_treinamento"',
    ...(secao ? [`secao: "${escaparYaml(secao)}"`] : []),
    `modulos: [${modulos.map(m => `"${escaparYaml(m)}"`).join(', ')}]`,
    `tipos_cliente: [${tipos.map(t => `"${escaparYaml(t)}"`).join(', ')}]`,
    `url_academia: "${escaparYaml(urlAcademia)}"`,
    ...(urlYoutube ? [`url_youtube: "${escaparYaml(urlYoutube)}"`] : []),
    ...(dataRef ? [`atualizado_em: "${dataRef}"`] : []),
    'sistema: "MantranWeb"',
    'fonte: "Academia Mantran"',
    '---',
    '',
    `# ${video.titulo.trim()}`,
  ]

  if (video.descricao?.trim()) {
    linhas.push('', '## Sobre o treinamento', '', video.descricao.trim())
  }

  linhas.push('', '## Classificação e público-alvo', '')
  if (secao) linhas.push(`- **Seção:** ${secao}`)
  if (modulos.length > 0) linhas.push(`- **Módulos:** ${modulos.join(', ')}`)
  linhas.push(`- **Clientes autorizados:** ${formatarTiposClienteTexto(tipos)}`)

  if (tipos.length > 0) {
    linhas.push(
      '',
      `> **Regra de recomendação para a IA:** recomende este vídeo **apenas** para clientes do tipo **${formatarTiposClienteTexto(tipos)}**. Não indique este treinamento para clientes de outros perfis.`
    )
  }

  linhas.push('', '## Links oficiais do treinamento', '')
  linhas.push(`- **Assistir na Academia Mantran:** ${urlAcademia}`)
  if (urlYoutube) {
    linhas.push(`- **Link direto no YouTube:** ${urlYoutube}`)
  }
  linhas.push('')

  return linhas.join('\n')
}

/**
 * Gera um único arquivo Markdown (.md) consolidando TODOS os vídeos da Academia Mantran,
 * pronto para carga em lote na Base de Conhecimento IA (Claude / MantranWeb).
 */
export function gerarMarkdownBaseAcademia(videos: AcademiaVideo[]): string {
  const hoje = new Date().toISOString().slice(0, 10)
  const ordenados = [...videos].sort((a, b) => {
    const sA = (a.secao || 'Outros').trim()
    const sB = (b.secao || 'Outros').trim()
    if (sA !== sB) return sA.localeCompare(sB, 'pt-BR')
    return (a.ordem ?? 0) - (b.ordem ?? 0) || a.titulo.localeCompare(b.titulo, 'pt-BR')
  })

  const porSecao = new Map<string, AcademiaVideo[]>()
  for (const v of ordenados) {
    const sec = (v.secao || 'Geral').trim()
    if (!porSecao.has(sec)) porSecao.set(sec, [])
    porSecao.get(sec)!.push(v)
  }

  const header: string[] = [
    '# Base de Conhecimento — Vídeos da Academia Mantran',
    '',
    `> Gerado automaticamente em ${hoje} • Total de vídeos: **${ordenados.length}**`,
    '> Utilize este catálogo para recomendar vídeos de treinamento oficiais do MantranWeb aos usuários.',
    '> Respeite rigorosamente o campo `tipos_cliente` de cada vídeo: nunca recomende vídeos exclusivos de um tipo de cliente (ex.: Léo Madeiras ou Shopee) para clientes de outro tipo.',
    '',
    '## Índice de Vídeos',
    '',
  ]

  for (const [sec, lista] of porSecao.entries()) {
    header.push(`### ${sec}`)
    for (const v of lista) {
      const tiposTxt = v.tipos_cliente?.length
        ? ` [${v.tipos_cliente.map(t => LABELS_TIPO_CLIENTE[t] || t).join(', ')}]`
        : ''
      header.push(`- ${v.titulo}${tiposTxt} (\`${slugifyFaqMd(v.titulo)}\`)`)
    }
    header.push('')
  }

  const blocos = ordenados.map(v => gerarMarkdownVideoAcademia(v))
  return `${header.join('\n')}\n---\n\n${blocos.join('\n\n---\n\n')}`
}
