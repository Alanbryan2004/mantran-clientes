import { useState, useRef } from 'react'
import * as XLSX from 'xlsx'
import JSZip from 'jszip'
import { 
  FileSpreadsheet, 
  Upload, 
  Download, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  ChevronDown, 
  ChevronUp, 
  FileArchive, 
  FileText,
  ShieldCheck,
  Trash2,
  RefreshCw,
  Info,
  Check,
  ShieldAlert,
  X,
  Copy
} from 'lucide-react'
import clsx from 'clsx'
import {
  CABECALHO_ESPERADO,
  COL_LETTERS,
  IDX_OP,
  IDX_VALOR,
  validarCabecalho,
  type AbaValidacao,
  type DiagItem,
  type DiagEspacoItem,
  type DiagResult,
} from '../lib/separadorCabecalho'

export { CABECALHO_ESPERADO }
export type { AbaValidacao, DiagItem, DiagEspacoItem, DiagResult }

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
const intFmt = new Intl.NumberFormat("pt-BR")

export interface GrupoOperacao {
  op: string
  linhas: number[]
  total: number
  filename: string
  fileBytes?: Uint8Array
  build?: () => Uint8Array | ArrayBuffer
}

export interface ResultadoProcessamento {
  id: string
  nomeArquivo: string
  tamanhoFormatado: string
  abas: AbaValidacao[]
  abaUsada?: string
  avisos: string[]
  grupos: GrupoOperacao[]
  totalLinhas: number
  erro: string | null
}

// Renderiza o texto bruto do cabeçalho destacando visualmente espaços no início, fim ou extras no meio
function renderTextoComEspacosDestacados(raw: string, esperado: string) {
  const parts: Array<{ texto: string; destaque: boolean; title?: string }> = []
  const leadingMatch = raw.match(/^\s+/)
  const trailingMatch = raw.match(/\s+$/)
  const leadLen = leadingMatch ? leadingMatch[0].length : 0
  const trailLen = trailingMatch ? trailingMatch[0].length : 0

  if (leadLen > 0) {
    parts.push({
      texto: '␣'.repeat(leadLen),
      destaque: true,
      title: leadLen === 1 ? 'Espaço indevido no início' : `${leadLen} espaços indevidos no início`,
    })
  }

  const meio = raw.slice(leadLen, trailLen > 0 ? raw.length - trailLen : raw.length)
  const esperadoLower = esperado.trim().toLowerCase()
  const meioLower = meio.toLowerCase()

  if (meio.length > 0) {
    if (meioLower === esperadoLower) {
      parts.push({ texto: meio, destaque: false })
    } else {
      // Percorre comparando caractere a caractere ignorando espaços extras no texto encontrado
      let ei = 0
      let bufNormal = ''
      const flushNormal = () => {
        if (bufNormal) {
          parts.push({ texto: bufNormal, destaque: false })
          bufNormal = ''
        }
      }
      for (let i = 0; i < meio.length; i++) {
        const ch = meio[i]
        const chLower = ch.toLowerCase()
        if (/\s/.test(ch)) {
          if (ei < esperadoLower.length && /\s/.test(esperadoLower[ei])) {
            bufNormal += ch
            ei++
          } else {
            flushNormal()
            parts.push({ texto: '␣', destaque: true, title: 'Espaço extra no meio — remover' })
          }
        } else {
          // Pula espaços do esperado que faltaram no texto encontrado
          while (ei < esperadoLower.length && /\s/.test(esperadoLower[ei])) {
            ei++
          }
          bufNormal += ch
          if (ei < esperadoLower.length && esperadoLower[ei] === chLower) {
            ei++
          }
        }
      }
      flushNormal()
    }
  }

  if (trailLen > 0 && raw.trim().length > 0) {
    parts.push({
      texto: '␣'.repeat(trailLen),
      destaque: true,
      title: trailLen === 1 ? 'Espaço indevido no final' : `${trailLen} espaços indevidos no final`,
    })
  }

  return (
    <span className="font-mono text-xs break-all">
      "
      {parts.map((p, idx) =>
        p.destaque ? (
          <span
            key={idx}
            title={p.title}
            className="inline-block px-1 mx-0.5 rounded bg-rose-600 text-white font-black align-baseline shadow-2xs"
          >
            {p.texto}
          </span>
        ) : (
          <span key={idx}>{p.texto}</span>
        )
      )}
      "
    </span>
  )
}

function linhaVazia(ws: any, rowNumStr: string, c0: number, c1: number): boolean {
  // Verificação rápida nas colunas mais comuns primeiro (operacao, tracking, tipo, valor)
  const colOp = COL_LETTERS[IDX_OP] || XLSX.utils.encode_col(IDX_OP)
  const cellOp = ws[colOp + rowNumStr]
  if (cellOp && cellOp.v !== undefined && cellOp.v !== null && String(cellOp.v).trim() !== "") return false

  const col0 = COL_LETTERS[0] || "A"
  const cell0 = ws[col0 + rowNumStr]
  if (cell0 && cell0.v !== undefined && cell0.v !== null && String(cell0.v).trim() !== "") return false

  const colValor = COL_LETTERS[IDX_VALOR] || XLSX.utils.encode_col(IDX_VALOR)
  const cellValor = ws[colValor + rowNumStr]
  if (cellValor && cellValor.v !== undefined && cellValor.v !== null && String(cellValor.v).trim() !== "") return false

  // Se nenhum dos 3 principais tem valor, checa as demais colunas
  for (let c = c0; c <= c1; c++) {
    if (c === IDX_OP || c === 0 || c === IDX_VALOR) continue
    const col = COL_LETTERS[c] || XLSX.utils.encode_col(c)
    const cell = ws[col + rowNumStr]
    if (cell && cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== "") return false
  }
  return true
}

function copiarCelula(cell: any) {
  const n: any = { t: cell.t, v: cell.v }
  if (cell.z) n.z = cell.z
  if (cell.t === 's' && cell.v === undefined) n.v = ''
  return n
}

function montarArquivo(ws: any, nomeAba: string, linhaCab: number, linhas: number[], totalColunas: number) {
  const out: any = {}
  const lastC = Math.max(0, totalColunas - 1)
  let outR = 0
  const copiarLinha = (r: number) => {
    const rowNumStr = String(r + 1)
    const outRowNumStr = String(outR + 1)
    for (let c = 0; c <= lastC; c++) {
      const col = COL_LETTERS[c] || XLSX.utils.encode_col(c)
      const cell = ws[col + rowNumStr]
      if (cell) out[col + outRowNumStr] = copiarCelula(cell)
    }
    outR++
  }

  copiarLinha(linhaCab)
  linhas.forEach(copiarLinha)

  const ref = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(outR - 1, 0), c: lastC } })
  out["!ref"] = ref
  out["!autofilter"] = { ref }
  if (ws["!cols"]) out["!cols"] = ws["!cols"].slice(0, totalColunas)

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, out, (nomeAba || "Planilha1").slice(0, 31))
  return XLSX.write(wb, { bookType: "xlsx", type: "array", compression: true })
}

const limparNome = (s: any) => String(s).replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim()

function salvarBlob(filename: string, data: any) {
  const blob = data instanceof Blob ? data : new Blob([data as any], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 Bytes'
  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

export function SeparadorPlanilhas() {
  const [resultados, setResultados] = useState<ResultadoProcessamento[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [openAbasMap, setOpenAbasMap] = useState<Record<string, boolean>>({})
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Barra de Progresso
  const [progress, setProgress] = useState<{
    percent: number
    currentFile: string
    stageText: string
    totalFiles: number
    currentIndex: number
  } | null>(null)

  // Modal de Validação dos Dados & Termo de Responsabilidade
  const [showValidationAlertModal, setShowValidationAlertModal] = useState(false)
  const [acknowledgedResponsibility, setAcknowledgedResponsibility] = useState(false)
  const [lastProcessedSummary, setLastProcessedSummary] = useState<{
    totalArquivos: number
    totalOperacoes: number
    totalLinhas: number
    totalValor: number
    arquivosComErro: number
  } | null>(null)

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 3200)
  }

  const toggleAbas = (id: string) => {
    setOpenAbasMap(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const processarBuffer = async (
    file: File, 
    buffer: ArrayBuffer,
    onRowProgress?: (processed: number, total: number) => void
  ): Promise<ResultadoProcessamento> => {
    // Dá um respiro para a UI antes do processamento
    await new Promise(resolve => setTimeout(resolve, 30))

    const wb = XLSX.read(buffer, { 
      type: "array", 
      cellNF: true, 
      cellDates: false, 
      cellStyles: false,
      cellFormula: false,
      cellHTML: false
    })
    
    // Libera a UI logo após o parsing do arquivo binário
    await new Promise(resolve => setTimeout(resolve, 30))

    const abas: AbaValidacao[] = wb.SheetNames.map(nome => ({
      nome,
      ...validarCabecalho(wb.Sheets[nome])
    }))
    const validas = abas.filter(a => a.ok)
    const res: ResultadoProcessamento = {
      id: Math.random().toString(36).substring(2, 9),
      nomeArquivo: file.name,
      tamanhoFormatado: formatBytes(file.size),
      abas,
      avisos: [],
      grupos: [],
      totalLinhas: 0,
      erro: null
    }

    if (!validas.length) {
      res.erro = "Nenhuma aba tem o cabeçalho Shopee correto. Confira os erros diagnosticados em cada aba abaixo."
      return res
    }

    if (validas.length > 1) {
      res.avisos.push(`Mais de uma aba possui o cabeçalho correto (${validas.map(a => `"${a.nome}"`).join(", ")}). Foi utilizada a aba "${validas[0].nome}".`)
    }

    const alvo = validas[0]
    res.abaUsada = alvo.nome
    const totalColunas = alvo.totalColunas || 53
    const ws = wb.Sheets[alvo.nome]
    const { linhaCab, range } = alvo

    if (linhaCab === undefined || !range) {
      res.erro = "Erro ao localizar dados da linha de cabeçalho."
      return res
    }

    const mapa = new Map<string, { op: string; linhas: number[]; total: number }>()
    let semOp = 0
    const colOpKey = COL_LETTERS[IDX_OP] || XLSX.utils.encode_col(IDX_OP)
    const colValorKey = COL_LETTERS[IDX_VALOR] || XLSX.utils.encode_col(IDX_VALOR)

    const totalLinhasParaProcessar = Math.max(1, range.e.r - linhaCab)
    const CHUNK_SIZE = 1200 // Cede a CPU a cada 1.200 linhas para impedir que o navegador considere a página travada

    for (let r = linhaCab + 1; r <= range.e.r; r++) {
      const offset = r - linhaCab
      if (offset % CHUNK_SIZE === 0) {
        if (onRowProgress) {
          onRowProgress(offset, totalLinhasParaProcessar)
        }
        // Yield para o navegador respirar e não disparar "Página sem resposta"
        await new Promise(resolve => setTimeout(resolve, 0))
      }

      const rowNumStr = String(r + 1)
      if (linhaVazia(ws, rowNumStr, 0, totalColunas - 1)) continue

      const cOp = ws[colOpKey + rowNumStr]
      let op = cOp ? String(cOp.v ?? "").replace(/\u00a0/g, " ").trim() : ""
      if (!op) {
        op = "Sem operação"
        semOp++
      }

      if (!mapa.has(op)) {
        mapa.set(op, { op, linhas: [], total: 0 })
      }
      const g = mapa.get(op)!
      g.linhas.push(r)

      const cV = ws[colValorKey + rowNumStr]
      if (cV && typeof cV.v === "number") {
        g.total += cV.v
      } else if (cV && typeof cV.v === "string") {
        const numParsed = parseFloat(cV.v.replace(/\./g, '').replace(',', '.'))
        if (!isNaN(numParsed)) g.total += numParsed
      }
    }

    if (semOp > 0) {
      res.avisos.push(`${intFmt.format(semOp)} linha(s) sem valor preenchido na coluna "operação" foram agrupadas em "Sem operação".`)
    }

    if (!mapa.size) {
      res.erro = "A aba com cabeçalho correto foi encontrada, mas não contém nenhuma linha de dados abaixo do cabeçalho."
      return res
    }

    const base = limparNome(file.name.replace(/\.[^.]+$/, ""))
    res.grupos = [...mapa.values()]
      .sort((a, b) => a.op.localeCompare(b.op, "pt-BR"))
      .map(g => ({
        ...g,
        filename: `${base} - ${limparNome(g.op)}.xlsx`,
        build: () => montarArquivo(ws, alvo.nome, linhaCab, g.linhas, totalColunas)
      }))

    res.totalLinhas = [...mapa.values()].reduce((s, g) => s + g.linhas.length, 0)
    return res
  }

  const processarArquivoViaWorker = (
    file: File,
    buf: ArrayBuffer,
    fileIndex: number,
    totalFiles: number
  ): Promise<ResultadoProcessamento> => {
    return new Promise((resolve, reject) => {
      let worker: Worker | null = null
      try {
        worker = new Worker(new URL('../workers/separadorWorker.ts', import.meta.url), { type: 'module' })
      } catch (e) {
        reject(e)
        return
      }

      const fileId = Math.random().toString(36).substring(2, 9)

      worker.onmessage = (e: MessageEvent) => {
        const data = e.data
        if (data.type === 'PROGRESS') {
          setProgress({
            percent: data.percent,
            currentFile: file.name,
            stageText: data.stageText,
            totalFiles,
            currentIndex: fileIndex
          })
        } else if (data.type === 'DONE') {
          const result = data.result
          const resFinal: ResultadoProcessamento = {
            id: result.id,
            nomeArquivo: result.nomeArquivo,
            tamanhoFormatado: formatBytes(file.size),
            abas: result.abas || [],
            abaUsada: result.abaUsada,
            avisos: result.avisos || [],
            grupos: (result.grupos || []).map((g: any) => {
              const bytes = g.fileBytes ? new Uint8Array(g.fileBytes) : undefined
              return {
                op: g.op,
                linhas: g.linhas,
                total: g.total,
                filename: g.filename,
                fileBytes: bytes,
                build: () => bytes || new Uint8Array()
              }
            }),
            totalLinhas: result.totalLinhas || 0,
            erro: result.erro || null
          }
          worker?.terminate()
          resolve(resFinal)
        } else if (data.type === 'ERROR') {
          worker?.terminate()
          reject(new Error(data.error || 'Erro no processamento da planilha'))
        }
      }

      worker.onerror = (err) => {
        worker?.terminate()
        reject(err)
      }

      worker.postMessage({
        id: fileId,
        fileName: file.name,
        fileBuffer: buf
      })
    })
  }

  const handleFiles = async (files: File[]) => {
    if (!files || files.length === 0) return
    setIsProcessing(true)
    setAcknowledgedResponsibility(false)

    const novosResultados: ResultadoProcessamento[] = []
    let totalOps = 0
    let totalLinhasGeral = 0
    let totalValorGeral = 0
    let errosCount = 0

    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      const fileIndex = i + 1

      // Etapa 1: Leitura inicial do arquivo
      setProgress({
        percent: 15,
        currentFile: f.name,
        stageText: 'Carregando arquivo e iniciando processamento sem travar o navegador...',
        totalFiles: files.length,
        currentIndex: fileIndex
      })
      await new Promise(r => setTimeout(r, 60))

      try {
        const buf = await f.arrayBuffer()
        
        let res: ResultadoProcessamento
        if (typeof Worker !== 'undefined') {
          res = await processarArquivoViaWorker(f, buf, fileIndex, files.length)
        } else {
          setProgress({
            percent: 45,
            currentFile: f.name,
            stageText: 'Lendo abas e conferindo conformidade das colunas oficiais da Shopee (53 ou 54 colunas)...',
            totalFiles: files.length,
            currentIndex: fileIndex
          })

          res = await processarBuffer(f, buf, (processed, total) => {
            const rowPct = Math.min(94, Math.round(50 + (processed / total) * 42))
            setProgress({
              percent: rowPct,
              currentFile: f.name,
              stageText: `Analisando linhas: ${intFmt.format(processed)} de ${intFmt.format(total)}...`,
              totalFiles: files.length,
              currentIndex: fileIndex
            })
          })
        }

        novosResultados.push(res)

        if (res.erro) {
          errosCount++
        } else {
          totalOps += res.grupos.length
          totalLinhasGeral += res.totalLinhas
          totalValorGeral += res.grupos.reduce((sum, g) => sum + g.total, 0)
        }

      } catch (err: any) {
        errosCount++
        novosResultados.push({
          id: Math.random().toString(36).substring(2, 9),
          nomeArquivo: f.name,
          tamanhoFormatado: formatBytes(f.size),
          abas: [],
          avisos: [],
          grupos: [],
          totalLinhas: 0,
          erro: err?.message || "Não foi possível ler este arquivo. Verifique se é uma planilha Excel válida (.xlsx) e se não está corrompida ou protegida por senha."
        })
      }
    }

    // Etapa 4: Conclusão total
    setProgress({
      percent: 100,
      currentFile: files[files.length - 1].name,
      stageText: 'Leitura e diagnóstico finalizados com sucesso!',
      totalFiles: files.length,
      currentIndex: files.length
    })
    await new Promise(r => setTimeout(r, 300))

    setResultados(prev => [...novosResultados, ...prev])
    setIsProcessing(false)
    setProgress(null)

    // Configura o resumo do lote e abre o modal de validação obrigatória
    setLastProcessedSummary({
      totalArquivos: files.length,
      totalOperacoes: totalOps,
      totalLinhas: totalLinhasGeral,
      totalValor: totalValorGeral,
      arquivosComErro: errosCount
    })
    setShowValidationAlertModal(true)
    showToast(`${files.length} planilha(s) analisada(s) com sucesso.`)
  }

  const handleDownloadSingle = async (grupo: GrupoOperacao) => {
    try {
      const data = grupo.fileBytes || (grupo.build ? grupo.build() : null)
      if (!data) throw new Error("Arquivo não encontrado")
      salvarBlob(grupo.filename, data)
      showToast(`Arquivo baixado: ${grupo.filename}`)
    } catch (err) {
      console.error(err)
      alert("Erro ao gerar arquivo da operação.")
    }
  }

  const handleDownloadAllZip = async (res: ResultadoProcessamento) => {
    try {
      const zip = new JSZip()
      res.grupos.forEach(g => {
        const data = g.fileBytes || (g.build ? g.build() : null)
        if (data) zip.file(g.filename, data)
      })
      const blob = await zip.generateAsync({ type: "blob" })
      const base = limparNome(res.nomeArquivo.replace(/\.[^.]+$/, ""))
      salvarBlob(`${base} - separado por operação.zip`, blob)
      showToast(`Pacote ZIP gerado com ${res.grupos.length} planilhas!`)
    } catch (err) {
      console.error(err)
      alert("Erro ao criar arquivo ZIP.")
    }
  }

  const handleRemoveResultado = (id: string) => {
    setResultados(prev => prev.filter(r => r.id !== id))
  }

  const handleClearAll = () => {
    if (confirm("Deseja limpar todos os resultados?")) {
      setResultados([])
    }
  }

  return (
    <div className="max-w-none w-full min-w-0 bg-slate-50 rounded-2xl p-4 sm:p-6 min-h-full space-y-6">
      
      {/* Cabeçalho Padrão FAQ / Cidades */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
          <div className="h-10 sm:h-11 px-2.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center shrink-0">
            <img 
              src="/Logo_Mantran.png" 
              alt="Mantran" 
              className="h-6 sm:h-7 w-auto object-contain select-none"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-tight">
                Separador de Planilhas
              </h1>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-orange-700 flex items-center gap-1">
                Shopee 4PL
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              Valida o layout de pré-fatura (53 ou 54 colunas) e divide automaticamente por operação para importação no Mantran.
            </p>
          </div>
        </div>

        {/* Badges de Destaque */}
        <div className="flex items-center gap-2 self-start md:self-auto shrink-0 flex-wrap">
          <div className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 flex items-center gap-2 shadow-2xs">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Processamento Seguro <strong className="text-slate-900 font-bold">100% Local</strong></span>
          </div>
          {resultados.length > 0 && (
            <button
              onClick={handleClearAll}
              className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar Resultados
            </button>
          )}
        </div>
      </div>

      {/* Cards de Etapas / Guia Rápido */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex items-start gap-3">
          <div className="w-7 h-7 rounded-lg bg-orange-50 border border-orange-200 text-orange-600 flex items-center justify-center font-bold text-xs shrink-0">
            1
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">Envie a Planilha</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">Arraste ou selecione a planilha bruta da Shopee (.xlsx)</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex items-start gap-3">
          <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0">
            2
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">Diagnóstico Automático</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">O sistema confere as 53 ou 54 colunas e aponta qualquer divergência ou espaço indevido</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex items-start gap-3">
          <div className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center font-bold text-xs shrink-0">
            3
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">Download Separado</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">Baixe cada operação individualmente ou em um arquivo .zip</p>
          </div>
        </div>
      </div>

      {/* Área de Dropzone / Upload */}
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={e => { e.preventDefault(); setDragOver(false) }}
        onDrop={e => {
          e.preventDefault()
          setDragOver(false)
          const droppedFiles = Array.from(e.dataTransfer.files)
          handleFiles(droppedFiles)
        }}
        onClick={() => fileInputRef.current?.click()}
        className={clsx(
          "border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 select-none",
          dragOver 
            ? "border-orange-500 bg-orange-50/70 scale-[0.99]" 
            : "border-slate-300 bg-white hover:border-orange-400 hover:bg-slate-50/60 shadow-2xs"
        )}
      >
        <input 
          ref={fileInputRef}
          type="file" 
          accept=".xlsx,.xlsm,.xls" 
          multiple
          className="hidden"
          onChange={e => {
            if (e.target.files) handleFiles(Array.from(e.target.files))
            e.target.value = ''
          }}
        />

        <div className={clsx(
          "w-14 h-14 rounded-2xl flex items-center justify-center transition-transform",
          dragOver ? "bg-orange-500 text-white scale-110" : "bg-orange-100 text-orange-600"
        )}>
          {isProcessing ? (
            <RefreshCw className="w-7 h-7 animate-spin" />
          ) : (
            <Upload className="w-7 h-7" />
          )}
        </div>

        <div>
          <strong className="text-base sm:text-lg font-bold text-slate-800 block">
            {isProcessing ? 'Processando e analisando planilha...' : 'Arraste as planilhas da Shopee aqui'}
          </strong>
          <span className="text-xs sm:text-sm text-slate-500 mt-1 block">
            ou clique para escolher no seu computador (pode enviar mais de uma de uma vez)
          </span>
        </div>

        <div className="pt-2">
          <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 text-white font-bold text-xs shadow-sm hover:bg-orange-600 transition-colors">
            <FileSpreadsheet className="w-4 h-4" />
            Escolher Arquivos (.xlsx)
          </span>
        </div>
      </div>

      {/* Barra de Progresso Durante a Leitura da Planilha */}
      {isProcessing && progress && (
        <div className="bg-white border-2 border-orange-400 rounded-2xl p-5 sm:p-6 shadow-md space-y-3.5 animate-in fade-in zoom-in-95">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-orange-100 border border-orange-200 text-orange-600 flex items-center justify-center shrink-0">
                <RefreshCw className="w-5 h-5 animate-spin text-orange-600" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    Lendo Planilha: <span className="text-orange-600 font-mono">{progress.currentFile}</span>
                  </h3>
                  {progress.totalFiles > 1 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      Arquivo {progress.currentIndex} de {progress.totalFiles}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-full bg-orange-500 animate-pulse"></span>
                  {progress.stageText}
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-xl sm:text-2xl font-black text-orange-600 font-mono">
                {progress.percent}%
              </span>
            </div>
          </div>

          {/* Barra Visual com Gradiente */}
          <div className="w-full bg-slate-100 rounded-full h-3 sm:h-3.5 overflow-hidden p-0.5 border border-slate-200">
            <div 
              className="bg-gradient-to-r from-amber-500 to-orange-500 h-full rounded-full transition-all duration-300 ease-out shadow-sm relative overflow-hidden"
              style={{ width: `${Math.max(6, progress.percent)}%` }}
            >
              <div className="absolute inset-0 bg-white/20 animate-pulse"></div>
            </div>
          </div>

          {/* Etapas de Leitura */}
          <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] text-slate-500">
            <div className={clsx("flex items-center gap-1.5 font-medium", progress.percent >= 25 ? "text-orange-600 font-bold" : "")}>
              <CheckCircle2 className={clsx("w-3.5 h-3.5", progress.percent >= 25 ? "text-orange-600" : "text-slate-300")} />
              <span>1. Leitura do arquivo</span>
            </div>
            <div className={clsx("flex items-center gap-1.5 justify-center font-medium", progress.percent >= 60 ? "text-orange-600 font-bold" : "")}>
              <CheckCircle2 className={clsx("w-3.5 h-3.5", progress.percent >= 60 ? "text-orange-600" : "text-slate-300")} />
              <span>2. Validação do cabeçalho</span>
            </div>
            <div className={clsx("flex items-center gap-1.5 justify-end font-medium", progress.percent >= 95 ? "text-orange-600 font-bold" : "")}>
              <CheckCircle2 className={clsx("w-3.5 h-3.5", progress.percent >= 95 ? "text-orange-600" : "text-slate-300")} />
              <span>3. Separação por operação</span>
            </div>
          </div>
        </div>
      )}

      {/* Resultados do Processamento */}
      {resultados.length > 0 && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-orange-600" />
              Resultados da Análise ({resultados.length})
            </h2>
            <button
              onClick={() => setShowValidationAlertModal(true)}
              className="text-xs font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100/70 border border-amber-200 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
              Ver Termo de Responsabilidade
            </button>
          </div>

          {/* Banner Permanente de Validação Obrigatória e Responsabilidade */}
          <div className="bg-gradient-to-r from-amber-50 via-amber-50/80 to-orange-50 border border-amber-300 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-amber-950 flex items-center gap-2">
                  <span>Conferência Obrigatória dos Dados</span>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-900 border border-amber-300">
                    Atenção
                  </span>
                </h3>
                <p className="text-xs sm:text-sm text-amber-900/90 mt-1 leading-relaxed">
                  Antes de importar qualquer planilha no sistema Mantran, confira a quantidade de linhas, operações e valores apurados.
                  <strong> É de inteira responsabilidade do Usuário validar os dados da planilha a ser importada.</strong>
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowValidationAlertModal(true)}
              className="shrink-0 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-100/60 text-amber-900 border border-amber-300 text-xs font-bold shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap self-stretch sm:self-auto justify-center"
            >
              <Info className="w-4 h-4 text-amber-600" />
              Conferir Detalhes
            </button>
          </div>

          <div className="space-y-5">
            {resultados.map(res => {
              const hasError = !!res.erro
              const hasWarnings = res.avisos.length > 0
              const isAbasOpen = openAbasMap[res.id] || hasError
              const totalValor = res.grupos.reduce((sum, g) => sum + g.total, 0)

              return (
                <div 
                  key={res.id} 
                  className={clsx(
                    "bg-white border rounded-2xl overflow-hidden shadow-sm transition-all",
                    hasError ? "border-rose-200" : "border-slate-200"
                  )}
                >
                  {/* Top Bar do Card do Arquivo */}
                  <div className={clsx(
                    "p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b",
                    hasError ? "bg-rose-50/40 border-rose-100" : "bg-slate-50/50 border-slate-100"
                  )}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={clsx(
                        "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                        hasError ? "bg-rose-100 text-rose-600" : "bg-emerald-100 text-emerald-600"
                      )}>
                        {hasError ? <XCircle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-sm sm:text-base text-slate-900 truncate">
                            {res.nomeArquivo}
                          </h3>
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200/70 text-slate-600">
                            {res.tamanhoFormatado}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {hasError ? 'Arquivo com erros no cabeçalho' : `Aba utilizada: "${res.abaUsada}"`}
                        </p>
                      </div>
                    </div>

                    {/* Estatísticas ou Botão Excluir */}
                    <div className="flex items-center gap-4 self-start md:self-auto shrink-0 flex-wrap">
                      {!hasError && (
                        <div className="flex items-center gap-3 text-xs">
                          <div className="bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-2xs">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold">Linhas</span>
                            <span className="font-black text-slate-900">{intFmt.format(res.totalLinhas)}</span>
                          </div>
                          <div className="bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-2xs">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold">Operações</span>
                            <span className="font-black text-slate-900">{res.grupos.length}</span>
                          </div>
                          <div className="bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-2xs">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold">Valor Final</span>
                            <span className="font-black text-emerald-600">{brl.format(totalValor)}</span>
                          </div>
                        </div>
                      )}

                      <button
                        onClick={() => handleRemoveResultado(res.id)}
                        className="text-slate-400 hover:text-rose-500 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                        title="Remover este resultado"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Avisos e Mensagens de Erro */}
                  {(hasError || hasWarnings) && (
                    <div className="p-4 sm:p-5 border-b border-slate-100 space-y-2.5">
                      {hasError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2.5">
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <div>
                            <strong className="block font-bold">Erro de Estrutura do Arquivo:</strong>
                            <span>{res.erro}</span>
                          </div>
                        </div>
                      )}

                      {res.avisos.map((aviso, idx) => (
                        <div key={idx} className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex items-start gap-2.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>{aviso}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Abas Encontradas e Diagnóstico de Colunas */}
                  {res.abas.length > 0 && (
                    <div className="border-b border-slate-100">
                      <button
                        type="button"
                        onClick={() => toggleAbas(res.id)}
                        className="w-full px-4 sm:px-5 py-3 flex items-center justify-between text-xs font-bold text-slate-700 bg-slate-50/50 hover:bg-slate-100/60 transition-colors text-left"
                      >
                        <span className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-slate-500" />
                          Verificação de Abas ({res.abas.length} {res.abas.length === 1 ? 'aba' : 'abas'})
                        </span>
                        <div className="flex items-center gap-1 text-slate-500">
                          <span>{isAbasOpen ? 'Ocultar detalhes' : 'Ver detalhes das colunas'}</span>
                          {isAbasOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </button>

                      {isAbasOpen && (
                        <div className="p-4 sm:p-5 space-y-4 bg-white">
                          <ul className="divide-y divide-slate-100">
                            {res.abas.map((a, aIdx) => {
                              const isUsada = a.ok && a.nome === res.abaUsada
                              return (
                                <li key={aIdx} className="py-3 first:pt-0 last:pb-0 space-y-2.5">
                                  <div className="flex items-center gap-2.5 flex-wrap">
                                    <span className={clsx(
                                      "text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border",
                                      isUsada 
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                                        : a.ok 
                                        ? "bg-slate-100 text-slate-600 border-slate-200" 
                                        : "bg-rose-50 text-rose-700 border-rose-200"
                                    )}>
                                      {isUsada ? 'Aba Utilizada' : a.ok ? 'Válida (Ignorada)' : 'Descartada'}
                                    </span>
                                    <strong className="text-xs sm:text-sm font-bold text-slate-800">
                                      "{a.nome}"
                                    </strong>
                                    {a.ok && isUsada && (
                                      <span className="text-xs text-slate-500">
                                        • Cabeçalho na {a.linhaTxt} confere com as {a.totalColunas || 53} colunas exigidas
                                      </span>
                                    )}
                                  </div>

                                  {!a.ok && a.motivo && (
                                    <p className="text-xs text-rose-600 font-medium pl-1">
                                      {a.motivo}
                                    </p>
                                  )}

                                  {/* Diagnóstico Detalhado */}
                                  {a.diag && (
                                    <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                                      {a.diag.espacos && a.diag.espacos.length > 0 && (
                                        <div className="p-3 rounded-xl bg-amber-50/90 border-2 border-amber-300 space-y-2.5">
                                          <div>
                                            <h5 className="font-black text-amber-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                                              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                              Espaço Indevido no Cabeçalho ({a.diag.espacos.length}) — Remova o espaço para corrigir
                                            </h5>
                                            <p className="text-[11px] text-amber-900/90 mt-1">
                                              O nome da coluna está certo, mas há <strong>espaço a mais (ou faltando)</strong> no cabeçalho. O marcador{' '}
                                              <span className="inline-block px-1 rounded bg-rose-600 text-white font-mono font-black text-[10px]">␣</span>{' '}
                                              mostra exatamente onde está o espaço para remover:
                                            </p>
                                          </div>
                                          <div className="space-y-2">
                                            {a.diag.espacos.map((it, i) => (
                                              <div key={i} className="p-2.5 rounded-lg bg-white border border-amber-200 space-y-1.5 shadow-2xs">
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                  <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-mono font-black text-[11px] px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                                                      Célula {it.celula}
                                                    </span>
                                                    <span className="font-bold text-rose-700 text-xs">
                                                      {it.tipoProblema}
                                                    </span>
                                                  </div>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      navigator.clipboard?.writeText(it.esperado).catch(() => {})
                                                      showToast(`Nome correto copiado: "${it.esperado}"`)
                                                    }}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition-colors cursor-pointer"
                                                    title="Copiar nome correto do cabeçalho para colar na planilha"
                                                  >
                                                    <Copy className="w-3 h-3" />
                                                    Copiar nome correto
                                                  </button>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-0.5">
                                                  <div className="p-2 rounded bg-rose-50/70 border border-rose-200/80">
                                                    <span className="block text-[10px] font-bold uppercase tracking-wider text-rose-700 mb-0.5">
                                                      Como está na sua planilha (errado)
                                                    </span>
                                                    <div className="text-rose-950">
                                                      {renderTextoComEspacosDestacados(it.encontradoRaw, it.esperado)}
                                                    </div>
                                                  </div>
                                                  <div className="p-2 rounded bg-emerald-50/70 border border-emerald-200/80">
                                                    <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700 mb-0.5">
                                                      Como deve ficar (correto)
                                                    </span>
                                                    <div className="font-mono text-xs font-bold text-emerald-950 break-all">
                                                      "{it.esperado}"
                                                    </div>
                                                  </div>
                                                </div>

                                                <p className="text-[11px] text-slate-600 pt-0.5">
                                                  <strong className="text-slate-800">Como corrigir:</strong> {it.instrucao}
                                                </p>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {a.diag.faltando.length > 0 && (
                                        <div>
                                          <h5 className="font-bold text-rose-700 uppercase tracking-wider text-[11px] mb-1.5 flex items-center gap-1">
                                            <XCircle className="w-3.5 h-3.5" /> Colunas Faltando ({a.diag.faltando.length})
                                          </h5>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                                            {a.diag.faltando.map((it, i) => (
                                              <div key={i} className="flex items-center gap-1.5 p-1.5 rounded bg-white border border-rose-100">
                                                <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                                  {it.col}
                                                </span>
                                                <span className="truncate text-slate-700" title={it.nome}>{it.nome}</span>
                                              </div>
                                            ))}
                                          </div>
                                          <p className="text-[10px] text-slate-400 mt-1 italic">A letra indica a coluna onde o campo deveria estar.</p>
                                        </div>
                                      )}

                                      {a.diag.foraPosicao.length > 0 && (
                                        <div>
                                          <h5 className="font-bold text-amber-700 uppercase tracking-wider text-[11px] mb-1.5 flex items-center gap-1">
                                            <AlertTriangle className="w-3.5 h-3.5" /> Colunas Fora de Posição ({a.diag.foraPosicao.length})
                                          </h5>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                            {a.diag.foraPosicao.map((it, i) => (
                                              <div key={i} className="flex items-center gap-1.5 p-1.5 rounded bg-white border border-amber-100">
                                                <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">
                                                  {it.col}
                                                </span>
                                                <span className="truncate text-slate-700">
                                                  {it.nome} <strong className="text-amber-800 font-bold">(deveria ser {it.esperado})</strong>
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {a.diag.extras.length > 0 && (
                                        <div>
                                          <h5 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] mb-1.5">
                                            Colunas a mais não reconhecidas ({a.diag.extras.length})
                                          </h5>
                                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                                            {a.diag.extras.map((it, i) => (
                                              <div key={i} className="flex items-center gap-1.5 p-1.5 rounded bg-white border border-slate-200">
                                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                                                  {it.col}
                                                </span>
                                                <span className="truncate text-slate-600" title={it.nome}>"{it.nome}"</span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {a.diag.repetidas.length > 0 && (
                                        <div>
                                          <h5 className="font-bold text-purple-700 uppercase tracking-wider text-[11px] mb-1.5">
                                            Colunas Repetidas ({a.diag.repetidas.length})
                                          </h5>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                            {a.diag.repetidas.map((it, i) => (
                                              <div key={i} className="flex items-center gap-1.5 p-1.5 rounded bg-white border border-purple-100">
                                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">
                                                  {it.col}
                                                </span>
                                                <span className="truncate text-purple-900 font-semibold">{it.nome}</span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tabela de Operações Separadas */}
                  {!hasError && res.grupos.length > 0 && (
                    <div className="p-4 sm:p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            Planilhas Geradas por Operação ({res.grupos.length})
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Cada arquivo gerado possui o cabeçalho original com autofiltro pronto para ser importado no Mantran.
                          </p>
                        </div>

                        {/* Botão Baixar Todos em ZIP */}
                        <button
                          onClick={() => handleDownloadAllZip(res)}
                          className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer whitespace-nowrap"
                        >
                          <FileArchive className="w-4 h-4" />
                          Baixar Todos em ZIP ({res.grupos.length})
                        </button>
                      </div>

                      {/* Tabela de Operações */}
                      <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100/70 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                              <th className="py-2.5 px-3">Operação</th>
                              <th className="py-2.5 px-3 text-right">Qtd. Linhas</th>
                              <th className="py-2.5 px-3 text-right">Valor Final a Receber</th>
                              <th className="py-2.5 px-3 text-right">Ação</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {res.grupos.map((g, gIdx) => (
                              <tr key={gIdx} className="hover:bg-slate-50/80 transition-colors">
                                <td className="py-2.5 px-3 font-bold text-slate-900 flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                                  <span className="truncate max-w-[280px]" title={g.op}>{g.op}</span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                  {intFmt.format(g.linhas.length)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                                  {brl.format(g.total)}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <button
                                    onClick={() => handleDownloadSingle(g)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-orange-50 hover:text-orange-600 text-slate-700 font-bold text-[11px] border border-slate-200 transition-colors inline-flex items-center gap-1 cursor-pointer"
                                    title={`Baixar ${g.filename}`}
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    Baixar .xlsx
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
                              <td className="py-2.5 px-3 uppercase text-[11px]">Total Geral</td>
                              <td className="py-2.5 px-3 text-right font-mono">{intFmt.format(res.totalLinhas)}</td>
                              <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{brl.format(totalValor)}</td>
                              <td className="py-2.5 px-3"></td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      {/* Alerta de Verificação Final */}
                      <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200/80 text-amber-900 text-xs flex items-center gap-2">
                        <Info className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          <strong>Atenção:</strong> Após exportar, confira as informações dos arquivos gerados (quantidade de linhas, operações e valores) antes de utilizá-los no módulo Shopee do Mantran.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Modal de Validação dos Dados e Termo de Responsabilidade */}
      {showValidationAlertModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl max-w-xl w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[92vh]">
            
            {/* Header do Modal */}
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 p-5 sm:p-6 text-white flex items-start justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-sm border border-white/30 flex items-center justify-center shrink-0 shadow-inner">
                  <ShieldAlert className="w-7 h-7 text-white" />
                </div>
                <div>
                  <span className="text-[11px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30 inline-block mb-1">
                    Conferência Obrigatória
                  </span>
                  <h3 className="text-lg sm:text-xl font-black text-white leading-tight">
                    Validação da Planilha Importada
                  </h3>
                </div>
              </div>
              <button 
                onClick={() => setShowValidationAlertModal(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Corpo do Modal */}
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto custom-scrollbar text-slate-700 text-sm">
              
              {/* Mensagem Principal */}
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                <div className="flex items-center gap-2 font-bold text-amber-900 text-sm">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Por favor, valide os dados da planilha antes da importação!</span>
                </div>
                <p className="text-xs leading-relaxed text-amber-900/90">
                  A leitura e a divisão da planilha foram realizadas. Para assegurar a precisão operacional e financeira do seu processo, é fundamental conferir atentamente as informações antes de prosseguir com a importação no Mantran.
                </p>
              </div>

              {/* Resumo da Leitura */}
              {lastProcessedSummary && lastProcessedSummary.totalLinhas > 0 && (
                <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 rounded-2xl border border-slate-200 text-center">
                  <div className="p-2.5 bg-white rounded-xl border border-slate-200/70 shadow-2xs">
                    <span className="text-[11px] text-slate-500 font-medium block">Operações</span>
                    <strong className="text-base font-black text-slate-900 font-mono">
                      {lastProcessedSummary.totalOperacoes}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-white rounded-xl border border-slate-200/70 shadow-2xs">
                    <span className="text-[11px] text-slate-500 font-medium block">Total Linhas</span>
                    <strong className="text-base font-black text-slate-900 font-mono">
                      {intFmt.format(lastProcessedSummary.totalLinhas)}
                    </strong>
                  </div>
                  <div className="p-2.5 bg-white rounded-xl border border-slate-200/70 shadow-2xs">
                    <span className="text-[11px] text-slate-500 font-medium block">Valor Total</span>
                    <strong className="text-base font-black text-emerald-700 font-mono truncate block" title={brl.format(lastProcessedSummary.totalValor)}>
                      {brl.format(lastProcessedSummary.totalValor)}
                    </strong>
                  </div>
                </div>
              )}

              {/* Instruções de Conferência */}
              <div className="space-y-2 pt-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Pontos fundamentais para você conferir:
                </h4>
                <div className="space-y-2 text-xs">
                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="w-5 h-5 rounded-md bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[11px] mt-0.5">
                      1
                    </div>
                    <div>
                      <strong className="text-slate-900">Total de Linhas / Registros:</strong> Conferir se a quantidade total de linhas separadas bate exatamente com o arquivo original fornecido pelo cliente/Shopee.
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="w-5 h-5 rounded-md bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[11px] mt-0.5">
                      2
                    </div>
                    <div>
                      <strong className="text-slate-900">Operações Separadas:</strong> Confirmar se as operações identificadas (Last Mile, Line Haul, First Mile, etc.) correspondem às filiais e serviços corretos.
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="w-5 h-5 rounded-md bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[11px] mt-0.5">
                      3
                    </div>
                    <div>
                      <strong className="text-slate-900">Valores Financeiros:</strong> Certificar-se de que a soma do campo <em>"valor final à receber"</em> coincide com o fechamento acordado.
                    </div>
                  </div>
                </div>
              </div>

              {/* Caixa Destacada de Responsabilidade */}
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 text-xs flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong className="font-bold block text-rose-900 mb-0.5">Declaração de Responsabilidade:</strong>
                  <span>
                    É de <strong>inteira responsabilidade do Usuário</strong> conferir e validar os dados da planilha a ser importada. O Separador de Planilhas é uma ferramenta de apoio à separação e diagnóstico de colunas, cabendo ao usuário a verificação e aprovação dos dados antes da importação definitiva.
                  </span>
                </div>
              </div>

              {/* Checkbox de Confirmação */}
              <label className="flex items-start gap-3 p-3 rounded-xl bg-slate-100 hover:bg-slate-200/70 cursor-pointer transition-colors border border-slate-300">
                <input
                  type="checkbox"
                  checked={acknowledgedResponsibility}
                  onChange={e => setAcknowledgedResponsibility(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-orange-600 focus:ring-orange-500 border-slate-300 cursor-pointer"
                />
                <span className="text-xs font-semibold text-slate-800 leading-snug select-none">
                  Estou ciente de que é de minha inteira responsabilidade validar os dados da planilha antes da importação.
                </span>
              </label>

            </div>

            {/* Rodapé do Modal */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3 shrink-0">
              <button
                onClick={() => setShowValidationAlertModal(false)}
                disabled={!acknowledgedResponsibility}
                className={clsx(
                  "px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-2 transition-all shadow-md",
                  acknowledgedResponsibility
                    ? "bg-orange-500 hover:bg-orange-600 text-white cursor-pointer active:scale-95"
                    : "bg-slate-300 text-slate-500 cursor-not-allowed"
                )}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Entendido, vou validar os dados</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Toast de Feedback */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 animate-fade-in border border-slate-700">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Nota de rodapé sobre privacidade */}
      <div className="pt-2 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
        <ShieldCheck className="w-4 h-4 text-emerald-600" />
        <span>Os arquivos são processados com segurança diretamente no seu navegador e não são enviados para nenhum servidor externo.</span>
      </div>

    </div>
  )
}
