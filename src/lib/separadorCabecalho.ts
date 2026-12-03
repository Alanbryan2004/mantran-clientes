import * as XLSX from 'xlsx'

// Layout padrão anterior (53 colunas: A até BA)
export const CABECALHO_53 = [
  "tipo do serviço", "operação", "soc", "hub", "rota", "período(ano_mês_quinzena)",
  "3pl tracking number / número etiqueta / ordem (shopee)",
  "3pl tracking number (enviado por api pela transportadora)",
  "data da prestação do serviço", "nome tomador do serviço", "cnpj tomador",
  "nome transportadora (3pl)", "cnpj emitente (3pl)", "cep origem", "cidade origem",
  "uf origem", "cep entrega", "cidade entrega", "uf entrega", "dados do seller",
  "data da entrega", "quantidade volume", "peso real", "peso cubado",
  "peso calculado/cobrado", "km rodado", "tipo do veículo",
  "fator agrupador (p/ cobrança por veiculo)", "placa", "valor nota fiscal mercadoria",
  "tarifa aplicada", "frete/tarifa base (peso/km/veículo)", "frete calculado", "adv",
  "gris", "aliquota icms/iss", "base calc icms/iss", "valor icms/iss", "icms subst",
  "outros valores", "descontos", "valor final à receber", "data emissão cte/nf",
  "fatura", "número cte", "número nf", "serie cte/ nf", "chave de acesso cte",
  "motivo rejeição cte", "prefeitura nfse", "comentários", "payment orders", "nome motorista"
]

// Novo layout oficial (54 colunas: A até BB, incluindo "imposto")
export const CABECALHO_54 = [
  ...CABECALHO_53,
  "imposto"
]

// Alias compatível com importações existentes
export const CABECALHO_ESPERADO = CABECALHO_54

export const COLUNA_OPERACAO = "operação"
export const COLUNA_VALOR = "valor final à receber"

const rawStr = (v: any) => String(v ?? "").replace(/\u00a0/g, " ").normalize("NFC")
const norm = (v: any) => rawStr(v).trim().toLowerCase()
const normCompacto = (v: any) => norm(v).replace(/\s+/g, "")

const LAYOUTS = [
  { total: CABECALHO_54.length, nomes: CABECALHO_54, norm: CABECALHO_54.map(norm), compacto: CABECALHO_54.map(normCompacto) },
  { total: CABECALHO_53.length, nomes: CABECALHO_53, norm: CABECALHO_53.map(norm), compacto: CABECALHO_53.map(normCompacto) },
]

export const IDX_OP = CABECALHO_53.map(norm).indexOf(norm(COLUNA_OPERACAO))
export const IDX_VALOR = CABECALHO_53.map(norm).indexOf(norm(COLUNA_VALOR))

export const COL_LETTERS: string[] = []
for (let i = 0; i <= 150; i++) {
  COL_LETTERS.push(XLSX.utils.encode_col(i))
}
export const colName = (i: number) => COL_LETTERS[i] || XLSX.utils.encode_col(i)

const LINHAS_BUSCA = 15

export interface DiagItem {
  col: string
  nome: string
  esperado?: string
}

export interface DiagEspacoItem {
  col: string
  celula: string
  encontradoRaw: string
  esperado: string
  tipoProblema: string
  instrucao: string
  espacoInicio: boolean
  espacoFim: boolean
  espacoMeio: boolean
}

export interface DiagResult {
  espacos: DiagEspacoItem[]
  faltando: DiagItem[]
  extras: DiagItem[]
  repetidas: DiagItem[]
  foraPosicao: DiagItem[]
}

export interface AbaValidacao {
  nome: string
  ok: boolean
  motivo?: string
  linhaCab?: number
  linhaTxt?: string
  totalColunas?: number
  range?: any
  diag?: DiagResult
}

function descreverProblemaEspaco(
  raw: string,
  esperado: string,
  celula: string
): {
  tipoProblema: string
  instrucao: string
  espacoInicio: boolean
  espacoFim: boolean
  espacoMeio: boolean
} {
  const espacoInicio = /^\s/.test(raw)
  const espacoFim = /\s$/.test(raw)
  const trimmedLower = raw.trim().toLowerCase()
  const esperadoLower = esperado.trim().toLowerCase()
  const espacoMeio = trimmedLower !== esperadoLower

  const partesTipo: string[] = []
  const partesAcao: string[] = []

  if (espacoInicio && espacoFim) {
    partesTipo.push('espaço no início e no final do cabeçalho')
    partesAcao.push('remova o espaço no início e no final')
  } else if (espacoInicio) {
    partesTipo.push('espaço no início do cabeçalho')
    partesAcao.push('remova o espaço no início')
  } else if (espacoFim) {
    partesTipo.push('espaço no final do cabeçalho')
    partesAcao.push('remova o espaço no final')
  }

  if (espacoMeio) {
    const temDuplo = /\s{2,}/.test(trimmedLower)
    if (temDuplo) {
      partesTipo.push('espaço duplicado no meio do texto')
      partesAcao.push('remova o espaço duplicado')
    } else if (trimmedLower.length > esperadoLower.length) {
      partesTipo.push('espaço extra no meio do cabeçalho')
      partesAcao.push('remova o espaço extra no meio')
    } else if (trimmedLower.length < esperadoLower.length) {
      partesTipo.push('falta espaço no meio do cabeçalho')
      partesAcao.push('ajuste o espaço no meio')
    } else {
      partesTipo.push('diferença de espaço no cabeçalho')
      partesAcao.push('ajuste os espaços')
    }
  }

  const tipoCap = partesTipo.length
    ? partesTipo.join(' e ').replace(/^./, s => s.toUpperCase())
    : 'Espaço indevido no cabeçalho'

  const acaoTxt = partesAcao.length ? partesAcao.join(' e ') : 'remova o espaço indevido'
  const instrucao = `Abra a planilha, acesse a célula ${celula} e ${acaoTxt} para ficar exatamente "${esperado}".`

  return {
    tipoProblema: tipoCap,
    instrucao,
    espacoInicio,
    espacoFim,
    espacoMeio,
  }
}

function avaliarLinhaComLayout(
  r: number,
  lidoRaw: string[],
  lidoNorm: string[],
  layout: (typeof LAYOUTS)[number],
  range: any
) {
  const linhaNum = r + 1
  const linhaTxt = `linha ${linhaNum}`
  const esperadoNorm = layout.norm
  const esperadoSet = new Set(esperadoNorm)

  const posicoes = new Map<string, number[]>()
  lidoNorm.forEach((v, i) => {
    if (v) {
      if (!posicoes.has(v)) posicoes.set(v, [])
      posicoes.get(v)!.push(i)
    }
  })

  const espacos: DiagEspacoItem[] = []
  const faltandoRaw: Array<{ idx: number; col: string; nome: string; compacto: string }> = []
  const extrasRaw: Array<{ idx: number; col: string; nome: string; raw: string; compacto: string }> = []
  const repetidas: DiagItem[] = []
  const foraPosicao: DiagItem[] = []

  // 1) Verifica colunas esperadas faltando, repetidas OU com espaço no início/fim mesmo batendo no trim()
  esperadoNorm.forEach((nomeNorm, i) => {
    const pos = posicoes.get(nomeNorm)
    if (!pos) {
      faltandoRaw.push({
        idx: i,
        col: colName(i),
        nome: layout.nomes[i],
        compacto: layout.compacto[i],
      })
    } else {
      if (pos.length > 1) {
        repetidas.push({ col: pos.map(colName).join(", "), nome: layout.nomes[i] })
      }
      // Mesmo tendo batido após .trim(), verifica se a célula original tinha espaço no início ou no final!
      for (const p of pos) {
        const raw = lidoRaw[p] || ''
        if (raw && raw !== raw.trim()) {
          const col = colName(p)
          const celula = `${col}${linhaNum}`
          const info = descreverProblemaEspaco(raw, layout.nomes[i], celula)
          espacos.push({
            col,
            celula,
            encontradoRaw: raw,
            esperado: layout.nomes[i],
            ...info,
          })
        }
      }
    }
  })

  // 2) Coleta extras (colunas que não bateram exatamente com o esperado)
  lidoNorm.forEach((v, i) => {
    if (v && !esperadoSet.has(v)) {
      extrasRaw.push({
        idx: i,
        col: colName(i),
        nome: v,
        raw: lidoRaw[i] || v,
        compacto: normCompacto(v),
      })
    }
  })

  // 3) Pareia extras x faltando que diferem APENAS por espaços (ex.: "período (ano_mês_quinzena)" vs "período(ano_mês_quinzena)")
  const faltandoConsumidos = new Set<number>()
  const extrasConsumidos = new Set<number>()

  for (let ei = 0; ei < extrasRaw.length; ei++) {
    const ext = extrasRaw[ei]
    // Prioriza match na mesma posição (coluna), depois em qualquer posição
    let fiMatch = faltandoRaw.findIndex(
      (f, idx) => !faltandoConsumidos.has(idx) && f.idx === ext.idx && f.compacto === ext.compacto
    )
    if (fiMatch === -1) {
      fiMatch = faltandoRaw.findIndex(
        (f, idx) => !faltandoConsumidos.has(idx) && f.compacto === ext.compacto
      )
    }

    if (fiMatch !== -1) {
      const falt = faltandoRaw[fiMatch]
      faltandoConsumidos.add(fiMatch)
      extrasConsumidos.add(ei)
      const celula = `${ext.col}${linhaNum}`
      const info = descreverProblemaEspaco(ext.raw, falt.nome, celula)
      espacos.push({
        col: ext.col,
        celula,
        encontradoRaw: ext.raw,
        esperado: falt.nome,
        ...info,
      })
    }
  }

  const faltando: DiagItem[] = faltandoRaw
    .filter((_, idx) => !faltandoConsumidos.has(idx))
    .map(f => ({ col: f.col, nome: f.nome }))

  const extras: DiagItem[] = extrasRaw
    .filter((_, idx) => !extrasConsumidos.has(idx))
    .map(e => ({ col: e.col, nome: e.nome }))

  if (!faltando.length && !extras.length && !repetidas.length && !espacos.length) {
    esperadoNorm.forEach((nomeNorm, i) => {
      const p = posicoes.get(nomeNorm)![0]
      if (p !== i) {
        foraPosicao.push({ col: colName(p), nome: layout.nomes[i], esperado: colName(i) })
      }
    })
  }

  const totalDiffs = espacos.length + faltando.length + extras.length + repetidas.length + foraPosicao.length
  if (!totalDiffs) {
    return {
      ok: true,
      linhaCab: r,
      range,
      linhaTxt,
      totalColunas: layout.total,
      totalDiffs: 0,
    }
  }

  const partes: string[] = []
  if (espacos.length) {
    partes.push(
      `${espacos.length} ${espacos.length === 1 ? 'coluna com espaço indevido no cabeçalho' : 'colunas com espaço indevido no cabeçalho'}`
    )
  }
  if (faltando.length) partes.push(`${faltando.length} ${faltando.length === 1 ? 'coluna faltando' : 'colunas faltando'}`)
  if (extras.length) partes.push(`${extras.length} ${extras.length === 1 ? 'coluna a mais' : 'colunas a mais'}`)
  if (repetidas.length) partes.push(`${repetidas.length} ${repetidas.length === 1 ? 'coluna repetida' : 'colunas repetidas'}`)
  if (foraPosicao.length) partes.push(`${foraPosicao.length} ${foraPosicao.length === 1 ? 'coluna fora de posição' : 'colunas fora de posição'}`)

  return {
    ok: false,
    motivo: `Cabeçalho encontrado na ${linhaTxt}, mas com ${partes.join(', ')}`,
    totalColunas: layout.total,
    totalDiffs,
    diag: { espacos, faltando, extras, repetidas, foraPosicao },
  }
}

export function validarCabecalho(ws: any): Omit<AbaValidacao, 'nome'> {
  if (!ws || !ws["!ref"]) return { ok: false, motivo: "Aba vazia ou sem dados" }
  const range = XLSX.utils.decode_range(ws["!ref"])
  const data = ws["!data"]
  const maxLayoutCols = CABECALHO_54.length
  const ultimaCol = Math.max(range.e.c, maxLayoutCols - 1)

  const lerLinha = (r: number) => {
    const rawArr: string[] = []
    const normArr: string[] = []
    if (data && data[r]) {
      const row = data[r]
      for (let c = 0; c <= ultimaCol; c++) {
        const cell = row[c]
        const raw = cell && cell.v !== undefined && cell.v !== null ? rawStr(cell.v) : ""
        rawArr.push(raw)
        normArr.push(raw.trim().toLowerCase())
      }
    } else {
      const rowNumStr = String(r + 1)
      for (let c = 0; c <= ultimaCol; c++) {
        const col = COL_LETTERS[c] || XLSX.utils.encode_col(c)
        const cell = ws[col + rowNumStr]
        const raw = cell && cell.v !== undefined && cell.v !== null ? rawStr(cell.v) : ""
        rawArr.push(raw)
        normArr.push(raw.trim().toLowerCase())
      }
    }
    return { rawArr, normArr }
  }

  const esperadoCompacto54 = new Set(LAYOUTS[0].compacto)
  const minReconhecidas = Math.ceil(CABECALHO_53.length / 3)

  let melhorLinha: { r: number; rawArr: string[]; normArr: string[]; score: number } | null = null
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + LINHAS_BUSCA - 1); r++) {
    const { rawArr, normArr } = lerLinha(r)
    // Usa versão sem espaços para encontrar a linha mesmo se houver espaço no meio
    const score = new Set(normArr.map(v => v.replace(/\s+/g, '')).filter(x => x && esperadoCompacto54.has(x))).size
    if (!melhorLinha || score > melhorLinha.score) {
      melhorLinha = { r, rawArr, normArr, score }
    }
    if (score >= CABECALHO_54.length) break
  }

  if (!melhorLinha || melhorLinha.score === 0) {
    return { ok: false, motivo: "Nenhuma coluna do cabeçalho Shopee foi encontrada nesta aba" }
  }
  if (melhorLinha.score < minReconhecidas) {
    return {
      ok: false,
      motivo: `Não parece ser a planilha Shopee: apenas ${melhorLinha.score} de ${CABECALHO_53.length} colunas reconhecidas`
    }
  }

  // Avalia a melhor linha encontrada nos 2 layouts oficiais (54 colunas com "imposto" e 53 colunas sem "imposto")
  const aval54 = avaliarLinhaComLayout(melhorLinha.r, melhorLinha.rawArr, melhorLinha.normArr, LAYOUTS[0], range)
  const aval53 = avaliarLinhaComLayout(melhorLinha.r, melhorLinha.rawArr, melhorLinha.normArr, LAYOUTS[1], range)

  // Se um deles passou 100%, retorna imediatamente!
  if (aval54.ok) {
    const { totalDiffs: _, ...rest } = aval54
    return rest
  }
  if (aval53.ok) {
    const { totalDiffs: _, ...rest } = aval53
    return rest
  }

  // Nenhum passou 100%: escolhe o que tem menos divergências para dar o diagnóstico mais assertivo
  // (Se empatar, escolhe 54 se a linha tem a 54ª coluna preenchida ou menciona "imposto", senão 53)
  const temCol54Preenchida = !!melhorLinha.normArr[53] || melhorLinha.normArr.some(v => v.replace(/\s+/g, '') === 'imposto')
  const escolhido =
    aval54.totalDiffs < aval53.totalDiffs
      ? aval54
      : aval53.totalDiffs < aval54.totalDiffs
      ? aval53
      : temCol54Preenchida
      ? aval54
      : aval53

  const { totalDiffs: _, ...rest } = escolhido
  return rest
}

