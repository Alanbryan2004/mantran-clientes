import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Calendar as CalendarIcon, Clock, UserCheck, AlertCircle, CheckCircle2,
  History, Loader2, RefreshCw, Lock, Info, ChevronLeft, ChevronRight
} from 'lucide-react'
import clsx from 'clsx'
import { api } from '../lib/api'
import { getLoggedUser, isClienteUser } from '../lib/auth'
import { getMotivoNaoUtil } from '../lib/feriados'

export interface EtapaCronogramaItem {
  id: string
  nome: string
  ordem: number
  inicioISO: string | null
  fimISO: string | null
  isAutomatica?: boolean
  isFeedback?: boolean
}

interface Props {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void
  implantacao: any
  etapa: { id: string; nome_etapa: string } | null
  nomeEtapaNormalizado: string
  agendamentoAtual?: any | null
  etapasCronograma?: EtapaCronogramaItem[]
}

const EXPEDIENTE_INICIO_MIN = 8 * 60   // 08:00
const EXPEDIENTE_FIM_MIN = 18 * 60     // 18:00

const MESES_CAL = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]
const DIAS_SEMANA_CAL = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

const SLOTS_PADRAO = [
  { ini: '08:00', fim: '09:00' },
  { ini: '09:00', fim: '10:00' },
  { ini: '10:00', fim: '11:00' },
  { ini: '11:00', fim: '12:00' },
  { ini: '13:30', fim: '14:30' },
  { ini: '14:00', fim: '15:00' },
  { ini: '15:00', fim: '16:00' },
  { ini: '16:00', fim: '17:00' },
  { ini: '17:00', fim: '18:00' },
]

function extrairDataLocalYMD(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function extrairHoraLocalHM(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatBrYmd(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ''
  const [y, m, d] = ymd.split('-')
  return `${d}/${m}/${y}`
}

function hmParaMinutos(hm: string): number {
  if (!hm || !hm.includes(':')) return -1
  const [h, m] = hm.split(':').map(Number)
  if (isNaN(h) || isNaN(m)) return -1
  return h * 60 + m
}

function somarUmaHoraNoExpediente(hm: string): string {
  const minIni = hmParaMinutos(hm)
  if (minIni < 0) return '10:00'
  const totalMin = Math.min(EXPEDIENTE_FIM_MIN, minIni + 60)
  const nh = Math.floor(totalMin / 60)
  const nm = totalMin % 60
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`
}

function parseYmdLocal(ymd: string): Date | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d, 12, 0, 0, 0)
}

function verificarDiaNaoUtilYmd(ymd: string): { bloqueado: boolean; motivoTexto: string } {
  const dt = parseYmdLocal(ymd)
  if (!dt) return { bloqueado: false, motivoTexto: '' }
  const info = getMotivoNaoUtil(dt)
  if (info.motivo === 'sabado') return { bloqueado: true, motivoTexto: 'Sábado (fora do expediente)' }
  if (info.motivo === 'domingo') return { bloqueado: true, motivoTexto: 'Domingo (fora do expediente)' }
  if (info.motivo === 'feriado') return { bloqueado: true, motivoTexto: `Feriado: ${info.feriado?.nome || 'Nacional'}` }
  return { bloqueado: false, motivoTexto: '' }
}

function proximoDiaUtil(base: Date): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12, 0, 0, 0)
  while (getMotivoNaoUtil(d).motivo !== null) {
    d.setDate(d.getDate() + 1)
  }
  return d
}

function calcularProximoHorarioValidoCliente(): { horaIni: string; horaFim: string; precisaProximoDia: boolean } {
  const agora = new Date()
  const minimo = new Date(agora.getTime() + 2 * 60 * 60 * 1000)
  const m = minimo.getMinutes()
  if (m > 0 && m <= 30) {
    minimo.setMinutes(30, 0, 0)
  } else if (m > 30) {
    minimo.setHours(minimo.getHours() + 1, 0, 0, 0)
  } else {
    minimo.setSeconds(0, 0)
  }
  const minAtual = minimo.getHours() * 60 + minimo.getMinutes()
  // Se o mínimo + 1h ultrapassar 18:00 (ou virar o dia), joga para 08:00–09:00 do próximo dia útil
  if (minimo.getDate() !== agora.getDate() || minAtual > EXPEDIENTE_FIM_MIN - 60) {
    return { horaIni: '08:00', horaFim: '09:00', precisaProximoDia: true }
  }
  if (minAtual < EXPEDIENTE_INICIO_MIN) {
    return { horaIni: '08:00', horaFim: '09:00', precisaProximoDia: false }
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const horaIni = `${pad(minimo.getHours())}:${pad(minimo.getMinutes())}`
  const horaFim = somarUmaHoraNoExpediente(horaIni)
  return { horaIni, horaFim, precisaProximoDia: false }
}

interface BloqueioAgendamento {
  inicio: string
  fim: string
  motivo: string
  tipo: 'empresa' | 'analista'
}

function encontrarBloqueioAgenda(ymd: string, bloqueios: BloqueioAgendamento[]): BloqueioAgendamento | null {
  if (!ymd || !bloqueios.length) return null
  for (const b of bloqueios) {
    if (ymd >= b.inicio && ymd <= b.fim) return b
  }
  return null
}

function proximoDiaUtilLivre(base: Date, bloqueios: BloqueioAgendamento[] = []): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12, 0, 0, 0)
  let guarda = 0
  while (guarda < 90) {
    const ymd = extrairDataLocalYMD(d)
    if (getMotivoNaoUtil(d).motivo === null && !encontrarBloqueioAgenda(ymd, bloqueios)) {
      return d
    }
    d.setDate(d.getDate() + 1)
    guarda++
  }
  return d
}

function deslocarYmd(ymd: string, deltaDias: number): string {
  const dt = parseYmdLocal(ymd)
  if (!dt) return ymd
  dt.setDate(dt.getDate() + deltaDias)
  return extrairDataLocalYMD(dt)
}

function formatDataHoraBr(ms: number): string {
  const d = new Date(ms)
  return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}

// Calendário customizado de dias úteis (bloqueia visualmente sábados, domingos, feriados, dias sem expediente da empresa, ausências do analista e dias fora da sequência do cronograma)
function DiaUtilDatePicker({
  value,
  minYmd,
  maxYmd,
  minYmdMotivo,
  maxYmdMotivo,
  bloqueios = [],
  onChange,
  hasError
}: {
  value: string
  minYmd?: string
  maxYmd?: string
  minYmdMotivo?: string
  maxYmdMotivo?: string
  bloqueios?: BloqueioAgendamento[]
  onChange: (ymd: string) => void
  hasError?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const getInitMonth = () => {
    const dt = parseYmdLocal(value) || new Date()
    return { year: dt.getFullYear(), month: dt.getMonth() }
  }
  const [viewMonth, setViewMonth] = useState(getInitMonth)

  useEffect(() => {
    if (!open) return
    setViewMonth(getInitMonth())
    const calc = () => {
      if (!btnRef.current) return
      const r = btnRef.current.getBoundingClientRect()
      const popW = 290
      const popH = 330
      const margin = 12
      const openAbove = window.innerHeight - r.bottom < popH && r.top > popH * 0.6
      const top = openAbove
        ? Math.max(margin, r.top - popH - 6)
        : Math.min(window.innerHeight - popH - margin, r.bottom + 6)
      const left = Math.max(margin, Math.min(r.left, window.innerWidth - popW - margin))
      setPopoverPos({ top, left })
    }
    calc()
    window.addEventListener('resize', calc)
    window.addEventListener('scroll', calc, true)
    return () => {
      window.removeEventListener('resize', calc)
      window.removeEventListener('scroll', calc, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false)
    }
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  const cells = useMemo(() => {
    const first = new Date(viewMonth.year, viewMonth.month, 1)
    const startWeekday = first.getDay()
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate()
    const arr: ({ ymd: string; day: number; dow: number } | null)[] = []
    for (let i = 0; i < startWeekday; i++) {
      arr.push(null)
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(viewMonth.year, viewMonth.month, day)
      arr.push({
        ymd: extrairDataLocalYMD(d),
        day,
        dow: d.getDay()
      })
    }
    return arr
  }, [viewMonth])

  const hojeYmd = extrairDataLocalYMD(new Date())

  const bloqueiosNoMes = useMemo(() => {
    const firstYmd = extrairDataLocalYMD(new Date(viewMonth.year, viewMonth.month, 1))
    const lastYmd = extrairDataLocalYMD(new Date(viewMonth.year, viewMonth.month + 1, 0))
    return bloqueios.filter(b => b.inicio <= lastYmd && b.fim >= firstYmd)
  }, [bloqueios, viewMonth])

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        className={clsx(
          'w-full px-3 py-2 rounded-lg bg-slate-900 border text-xs font-mono flex items-center justify-between gap-2 transition-colors cursor-pointer text-left',
          hasError
            ? 'border-red-500 text-red-200'
            : open
              ? 'border-brand-500 ring-2 ring-brand-500/20 text-slate-100'
              : 'border-slate-700 hover:border-slate-600 text-slate-100'
        )}
      >
        <span>{value ? formatBrYmd(value) : 'dd/mm/aaaa'}</span>
        <CalendarIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && popoverPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={popRef}
          style={{ top: popoverPos.top, left: popoverPos.left }}
          className="fixed z-[10100] w-[290px] rounded-2xl bg-slate-950 border border-slate-700 shadow-2xl p-3.5 animate-in fade-in zoom-in-95 duration-150"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-1 mb-2.5">
            <button
              type="button"
              onClick={() => setViewMonth(v => v.month === 0 ? { year: v.year - 1, month: 11 } : { year: v.year, month: v.month - 1 })}
              className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-white">
              {MESES_CAL[viewMonth.month]} {viewMonth.year}
            </span>
            <button
              type="button"
              onClick={() => setViewMonth(v => v.month === 11 ? { year: v.year + 1, month: 0 } : { year: v.year, month: v.month + 1 })}
              className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {DIAS_SEMANA_CAL.map((d, idx) => (
              <div
                key={idx}
                className={clsx(
                  'text-center text-[10px] font-bold py-0.5',
                  idx === 0 || idx === 6 ? 'text-red-400/70' : 'text-slate-400'
                )}
              >
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((c, idx) => {
              if (!c) {
                return <div key={`empty-${idx}`} className="h-8 w-full" aria-hidden="true" />
              }
              const naoUtil = verificarDiaNaoUtilYmd(c.ymd)
              const bloqueioAgenda = encontrarBloqueioAgenda(c.ymd, bloqueios)
              const antesDoMin = !!(minYmd && c.ymd < minYmd)
              const depoisDoMax = !!(maxYmd && c.ymd > maxYmd)
              const disabled = naoUtil.bloqueado || !!bloqueioAgenda || antesDoMin || depoisDoMax
              const selected = value === c.ymd
              const isToday = c.ymd === hojeYmd

              const titleText = bloqueioAgenda
                ? `⛔ ${bloqueioAgenda.motivo}`
                : naoUtil.bloqueado
                  ? naoUtil.motivoTexto
                  : antesDoMin
                    ? (minYmdMotivo || 'Data anterior não permitida')
                    : depoisDoMax
                      ? (maxYmdMotivo || 'Data posterior não permitida pela ordem do cronograma')
                      : formatBrYmd(c.ymd)

              return (
                <button
                  key={c.ymd}
                  type="button"
                  disabled={disabled}
                  title={titleText}
                  onClick={() => {
                    onChange(c.ymd)
                    setOpen(false)
                  }}
                  className={clsx(
                    'relative h-8 w-full rounded-lg text-[11px] font-semibold flex items-center justify-center transition-all select-none',
                    bloqueioAgenda
                      ? 'bg-red-500/20 border border-red-500/45 text-red-300 cursor-not-allowed line-through decoration-red-400/80'
                      : disabled
                        ? 'bg-slate-900/40 text-slate-600 cursor-not-allowed line-through'
                        : selected
                          ? 'bg-brand-600 text-white font-black ring-2 ring-brand-400/50 cursor-pointer'
                          : 'text-slate-200 hover:bg-slate-800 cursor-pointer',
                    isToday && !selected && !disabled && 'ring-1 ring-sky-400/70'
                  )}
                >
                  <span>{c.day}</span>
                  {bloqueioAgenda && (
                    <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-red-400" />
                  )}
                </button>
              )
            })}
          </div>

          {bloqueiosNoMes.length > 0 && (
            <div className="mt-2.5 p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-[10px] text-red-200 space-y-1 max-h-24 overflow-y-auto">
              <span className="font-bold text-red-300 uppercase tracking-wider block">
                Indisponíveis neste mês:
              </span>
              {bloqueiosNoMes.map((b, i) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-200" title={b.motivo}>{b.motivo}</span>
                  <span className="font-mono text-red-300 shrink-0">
                    {b.inicio === b.fim
                      ? formatBrYmd(b.inicio).slice(0, 5)
                      : `${formatBrYmd(b.inicio).slice(0, 5)}–${formatBrYmd(b.fim).slice(0, 5)}`}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-2.5 pt-2 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
            <span>Seg a Sex • 08h00 às 18h00</span>
            <span className="text-red-400/80 font-semibold">Bloqueados indisponíveis</span>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

export function AgendarEtapaModal({
  isOpen,
  onClose,
  onSaved,
  implantacao,
  etapa,
  nomeEtapaNormalizado,
  agendamentoAtual,
  etapasCronograma = []
}: Props) {
  const usuarioLogado = getLoggedUser()
  const ehCliente = isClienteUser() || usuarioLogado?.perfil?.trim().toLowerCase() === 'cliente'
  const isReplanejamento = !!agendamentoAtual?.inicio

  const [dataYMD, setDataYMD] = useState('')
  const [horaInicio, setHoraInicio] = useState('09:00')
  const [horaFim, setHoraFim] = useState('10:00')
  const [motivo, setMotivo] = useState('')
  const [analista, setAnalista] = useState<{ id: string | null; nome: string; email: string | null }>({
    id: implantacao?.analista_responsavel_id || null,
    nome: implantacao?.analista_responsavel || 'Analista Responsável',
    email: null
  })
  const [ocupadosNoDia, setOcupadosNoDia] = useState<Array<{ id: string; inicio: string; fim: string; dia_inteiro: boolean; titulo: string }>>([])
  const [bloqueiosAgenda, setBloqueiosAgenda] = useState<BloqueioAgendamento[]>([])
  const [almocoAnalista, setAlmocoAnalista] = useState<{ inicioHM: string; fimHM: string; inicioMin: number; fimMin: number } | null>(null)
  const [carregandoAgenda, setCarregandoAgenda] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  // Calcula os limites sequenciais do cronograma com base nas etapas anteriores e posteriores já agendadas
  const restricaoSequencia = useMemo(() => {
    if (!etapa || !etapasCronograma.length) {
      return {
        anterior: null as null | { nome: string; limiteMs: number; ymd: string; hm: string },
        posterior: null as null | { nome: string; inicioMs: number; ymd: string; hm: string },
        janelaInvertida: false,
        minYmd: undefined as string | undefined,
        maxYmd: undefined as string | undefined,
      }
    }

    const idxAtual = etapasCronograma.findIndex(e => e.id === etapa.id)
    if (idxAtual < 0) {
      return { anterior: null, posterior: null, janelaInvertida: false, minYmd: undefined, maxYmd: undefined }
    }

    let anterior: { nome: string; limiteMs: number; ymd: string; hm: string } | null = null
    let posterior: { nome: string; inicioMs: number; ymd: string; hm: string } | null = null

    for (const item of etapasCronograma) {
      if (item.id === etapa.id || item.isFeedback || !item.inicioISO) continue
      const iniMs = new Date(item.inicioISO).getTime()
      if (isNaN(iniMs)) continue
      const fimMs = item.fimISO ? new Date(item.fimISO).getTime() : NaN
      const limiteAntMs = !item.isAutomatica && !isNaN(fimMs) && fimMs > iniMs ? fimMs : iniMs

      if (item.ordem < idxAtual) {
        if (!anterior || limiteAntMs > anterior.limiteMs) {
          const dt = new Date(limiteAntMs)
          anterior = {
            nome: item.nome,
            limiteMs: limiteAntMs,
            ymd: extrairDataLocalYMD(dt),
            hm: extrairHoraLocalHM(dt),
          }
        }
      } else if (item.ordem > idxAtual && !item.isAutomatica) {
        if (!posterior || iniMs < posterior.inicioMs) {
          const dt = new Date(iniMs)
          posterior = {
            nome: item.nome,
            inicioMs: iniMs,
            ymd: extrairDataLocalYMD(dt),
            hm: extrairHoraLocalHM(dt),
          }
        }
      }
    }

    const janelaInvertida = Boolean(anterior && posterior && anterior.limiteMs >= posterior.inicioMs)

    let minYmd: string | undefined
    if (anterior && !janelaInvertida) {
      const limMin = hmParaMinutos(anterior.hm)
      minYmd = limMin >= EXPEDIENTE_FIM_MIN ? deslocarYmd(anterior.ymd, 1) : anterior.ymd
    }

    let maxYmd: string | undefined
    if (posterior && !janelaInvertida) {
      const iniMin = hmParaMinutos(posterior.hm)
      // Precisa caber ao menos 30min antes da etapa posterior dentro do expediente
      maxYmd = iniMin <= EXPEDIENTE_INICIO_MIN ? deslocarYmd(posterior.ymd, -1) : posterior.ymd
    }

    return { anterior, posterior, janelaInvertida, minYmd, maxYmd }
  }, [etapa, etapasCronograma])

  const minYmdCalendario = useMemo(() => {
    const hojeYmd = ehCliente ? extrairDataLocalYMD(new Date()) : undefined
    const seqMin = restricaoSequencia.minYmd
    if (hojeYmd && seqMin) return hojeYmd > seqMin ? hojeYmd : seqMin
    return seqMin || hojeYmd
  }, [ehCliente, restricaoSequencia.minYmd])

  const maxYmdCalendario = restricaoSequencia.maxYmd

  // Verifica se um par (dataYMD, iniHM, fimHM) respeita a ordem sequencial do cronograma
  const verificarConflitoSequencia = (
    ymd: string,
    iniHM: string,
    fimHM: string
  ): { bloqueado: boolean; motivo: string } => {
    if (!ymd || !iniHM || !fimHM) return { bloqueado: false, motivo: '' }
    const { anterior, posterior, janelaInvertida } = restricaoSequencia

    if (janelaInvertida && anterior && posterior) {
      if (ehCliente) {
        return {
          bloqueado: true,
          motivo: `As etapas vizinhas estão com datas invertidas ("${anterior.nome}" em ${formatDataHoraBr(anterior.limiteMs)} e "${posterior.nome}" em ${formatDataHoraBr(posterior.inicioMs)}). Replaneje primeiro uma delas para manter a ordem do cronograma.`
        }
      }
      return { bloqueado: false, motivo: '' }
    }

    const [ano, mes, dia] = ymd.split('-').map(Number)
    const [hI, mI] = iniHM.split(':').map(Number)
    const [hF, mF] = fimHM.split(':').map(Number)
    if (!ano || isNaN(hI) || isNaN(mI) || isNaN(hF) || isNaN(mF)) {
      return { bloqueado: false, motivo: '' }
    }

    const dtIniMs = new Date(ano, mes - 1, dia, hI, mI, 0, 0).getTime()
    const dtFimMs = new Date(ano, mes - 1, dia, hF, mF, 0, 0).getTime()

    if (anterior && dtIniMs < anterior.limiteMs) {
      return {
        bloqueado: true,
        motivo: `Esta etapa vem depois de "${anterior.nome}" (${formatDataHoraBr(anterior.limiteMs)}) e deve ser agendada após esse horário ou em uma data posterior.`
      }
    }

    if (posterior && (dtIniMs >= posterior.inicioMs || dtFimMs > posterior.inicioMs)) {
      return {
        bloqueado: true,
        motivo: `Esta etapa vem antes de "${posterior.nome}" (${formatDataHoraBr(posterior.inicioMs)}) e deve ser agendada em data anterior ou no mesmo dia com horário anterior.`
      }
    }

    return { bloqueado: false, motivo: '' }
  }

  // Inicializa campos ao abrir o modal (sempre garantindo dia útil, expediente 08:00–18:00 e ordem sequencial)
  useEffect(() => {
    if (!isOpen || !etapa) return
    setErro('')
    setMotivo('')

    if (agendamentoAtual?.inicio) {
      const dtIni = new Date(agendamentoAtual.inicio)
      const dtFim = agendamentoAtual.fim ? new Date(agendamentoAtual.fim) : new Date(dtIni.getTime() + 60 * 60000)
      setDataYMD(extrairDataLocalYMD(dtIni))
      setHoraInicio(extrairHoraLocalHM(dtIni))
      setHoraFim(extrairHoraLocalHM(dtFim))
    } else {
      const amanha = new Date()
      amanha.setDate(amanha.getDate() + 1)
      let diaSugerido = proximoDiaUtil(amanha)
      let ymdSugerido = extrairDataLocalYMD(diaSugerido)
      let iniSug = '09:00'
      let fimSug = '10:00'

      if (restricaoSequencia.minYmd && ymdSugerido < restricaoSequencia.minYmd) {
        const dtMin = parseYmdLocal(restricaoSequencia.minYmd)
        if (dtMin) {
          diaSugerido = proximoDiaUtil(dtMin)
          ymdSugerido = extrairDataLocalYMD(diaSugerido)
        }
      }
      if (restricaoSequencia.maxYmd && ymdSugerido > restricaoSequencia.maxYmd) {
        const dtMax = parseYmdLocal(restricaoSequencia.maxYmd)
        if (dtMax) {
          // Retrocede até achar dia útil <= maxYmd
          const d = new Date(dtMax.getTime())
          while (getMotivoNaoUtil(d).motivo !== null) d.setDate(d.getDate() - 1)
          ymdSugerido = extrairDataLocalYMD(d)
        }
      }

      // Escolhe o primeiro slot padrão que respeita a sequência na data sugerida
      const slotValido = SLOTS_PADRAO.find(s => !verificarConflitoSequencia(ymdSugerido, s.ini, s.fim).bloqueado)
      if (slotValido) {
        iniSug = slotValido.ini
        fimSug = slotValido.fim
      }

      setDataYMD(ymdSugerido)
      setHoraInicio(iniSug)
      setHoraFim(fimSug)
    }

    api.resolverAnalistaImplantacao(implantacao)
      .then(a => setAnalista(a))
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, etapa, agendamentoAtual, implantacao, restricaoSequencia.minYmd, restricaoSequencia.maxYmd])

  // Carrega bloqueios da Empresa (Sem Expediente) + Ausências/Recesso/Férias do Analista Responsável
  useEffect(() => {
    if (!isOpen) return
    let ativo = true
    api.getDiasBloqueadosAgendamento(analista.id, analista.nome)
      .then(lista => {
        if (!ativo) return
        setBloqueiosAgenda(lista || [])
        // Se for um agendamento novo e a data sugerida caiu em dia bloqueado, avança para o próximo dia útil livre
        if (!isReplanejamento && lista.length > 0) {
          setDataYMD(prev => {
            if (!prev) return prev
            if (encontrarBloqueioAgenda(prev, lista)) {
              const dtPrev = parseYmdLocal(prev) || new Date()
              return extrairDataLocalYMD(proximoDiaUtilLivre(dtPrev, lista))
            }
            return prev
          })
        }
      })
      .catch(() => {
        if (ativo) setBloqueiosAgenda([])
      })
    return () => { ativo = false }
  }, [isOpen, analista.id, analista.nome, isReplanejamento])

  // Carrega horário de almoço do Analista Responsável a partir da jornada cadastrada no RH (rh_jornada)
  useEffect(() => {
    if (!isOpen) return
    let ativo = true

    const extrairAlmoco = (j: { almoco_inicio?: string | null; almoco_fim?: string | null } | null) => {
      const iniHM = (j?.almoco_inicio || '').slice(0, 5)
      const fimHM = (j?.almoco_fim || '').slice(0, 5)
      const iniMin = hmParaMinutos(iniHM)
      const fimMin = hmParaMinutos(fimHM)
      if (iniMin >= 0 && fimMin > iniMin) {
        return { inicioHM: iniHM, fimHM: fimHM, inicioMin: iniMin, fimMin: fimMin }
      }
      return null
    }

    const carregarJornada = async () => {
      try {
        let jornada = analista.id ? await api.getJornadaPorUsuario(analista.id) : null
        if (!jornada && analista.nome) {
          const todas = await api.getJornadas()
          const alvo = analista.nome.trim().toLowerCase()
          jornada =
            todas.find(j => (j.usuario_nome || '').trim().toLowerCase() === alvo) ||
            todas.find(j => {
              const n = (j.usuario_nome || '').trim().toLowerCase()
              return !!n && (alvo.startsWith(n) || n.startsWith(alvo))
            }) ||
            null
        }
        if (ativo) setAlmocoAnalista(extrairAlmoco(jornada))
      } catch {
        if (ativo) setAlmocoAnalista(null)
      }
    }

    carregarJornada()
    return () => { ativo = false }
  }, [isOpen, analista.id, analista.nome])

  // Consulta os horários ocupados do analista sempre que a data ou o analista mudar
  useEffect(() => {
    if (!isOpen || !dataYMD || !analista.id) {
      setOcupadosNoDia([])
      return
    }
    let ativo = true
    setCarregandoAgenda(true)
    api.getHorariosOcupadosAnalistaNoDia(analista.id, dataYMD, agendamentoAtual?.evento_calendario_id)
      .then(lista => {
        if (ativo) setOcupadosNoDia(lista)
      })
      .catch(() => {
        if (ativo) setOcupadosNoDia([])
      })
      .finally(() => {
        if (ativo) setCarregandoAgenda(false)
      })
    return () => { ativo = false }
  }, [isOpen, dataYMD, analista.id, agendamentoAtual?.evento_calendario_id])

  // Validação de dia útil + bloqueios da empresa (Sem Expediente) + recesso/férias/ausências do analista
  const validacaoDia = useMemo(() => {
    const base = verificarDiaNaoUtilYmd(dataYMD)
    if (base.bloqueado) return base
    const bloq = encontrarBloqueioAgenda(dataYMD, bloqueiosAgenda)
    if (bloq) return { bloqueado: true, motivoTexto: bloq.motivo }
    return { bloqueado: false, motivoTexto: '' }
  }, [dataYMD, bloqueiosAgenda])

  // Validação de horário comercial (segunda a sexta das 08:00 às 18:00)
  const horarioForaExpediente = useMemo(() => {
    const minI = hmParaMinutos(horaInicio)
    const minF = hmParaMinutos(horaFim)
    if (minI < 0 || minF < 0) return false
    return minI < EXPEDIENTE_INICIO_MIN || minI >= EXPEDIENTE_FIM_MIN || minF <= EXPEDIENTE_INICIO_MIN || minF > EXPEDIENTE_FIM_MIN
  }, [horaInicio, horaFim])

  // Verifica se um slot na data selecionada possui menos de 2 horas de diferença do horário atual (para perfil Cliente)
  const verificarSlotMenosDe2h = (iniHM: string): boolean => {
    if (!ehCliente || !dataYMD || !iniHM) return false
    const [ano, mes, dia] = dataYMD.split('-').map(Number)
    const [hI, mI] = iniHM.split(':').map(Number)
    if (!ano || isNaN(hI) || isNaN(mI)) return false

    const slotIniMs = new Date(ano, mes - 1, dia, hI, mI, 0, 0).getTime()
    const agoraMais2hMs = Date.now() + 2 * 60 * 60 * 1000
    return slotIniMs < agoraMais2hMs
  }

  // Verifica se o horário atualmente selecionado nos inputs tem menos de 2h de antecedência
  const horarioMenosDeDuasHoras = useMemo(() => {
    if (!ehCliente || !dataYMD || !horaInicio) return false
    const [ano, mes, dia] = dataYMD.split('-').map(Number)
    const [hI, mI] = horaInicio.split(':').map(Number)
    if (!ano || isNaN(hI) || isNaN(mI)) return false

    const dtIniMs = new Date(ano, mes - 1, dia, hI, mI, 0, 0).getTime()
    const agoraMais2hMs = Date.now() + 2 * 60 * 60 * 1000
    return dtIniMs < agoraMais2hMs
  }, [ehCliente, dataYMD, horaInicio])

  const handleDataChange = (novaData: string) => {
    setDataYMD(novaData)
    setErro('')
    let iniAtual = horaInicio
    let fimAtual = horaFim

    // Se for cliente e escolheu a data de hoje, garante que o horário sugerido seja >= agora + 2h dentro de 08:00–18:00
    if (ehCliente && novaData === extrairDataLocalYMD(new Date())) {
      const [ano, mes, dia] = novaData.split('-').map(Number)
      const [hI, mI] = horaInicio.split(':').map(Number)
      const slotIniMs = new Date(ano, mes - 1, dia, hI, mI, 0, 0).getTime()
      if (slotIniMs < Date.now() + 2 * 60 * 60 * 1000) {
        const calc = calcularProximoHorarioValidoCliente()
        if (calc.precisaProximoDia) {
          const amanha = new Date()
          amanha.setDate(amanha.getDate() + 1)
          setDataYMD(extrairDataLocalYMD(proximoDiaUtilLivre(amanha, bloqueiosAgenda)))
        }
        iniAtual = calc.horaIni
        fimAtual = calc.horaFim
        setHoraInicio(iniAtual)
        setHoraFim(fimAtual)
      }
    }

    // Se o horário atual violar a ordem sequencial ou o almoço do analista na nova data, ajusta para o 1º slot válido do dia
    if (
      verificarConflitoSequencia(novaData, iniAtual, fimAtual).bloqueado ||
      (ehCliente && verificarConflitoAlmoco(iniAtual, fimAtual))
    ) {
      const slotValido = slotsExibidos.find(
        s =>
          !verificarConflitoSequencia(novaData, s.ini, s.fim).bloqueado &&
          !(ehCliente && verificarConflitoAlmoco(s.ini, s.fim))
      )
      if (slotValido) {
        setHoraInicio(slotValido.ini)
        setHoraFim(slotValido.fim)
      }
    }
  }

  // Verifica se um intervalo [iniHM, fimHM) coincide com o horário de almoço do Analista Responsável
  const verificarConflitoAlmoco = (iniHM: string, fimHM: string): boolean => {
    if (!almocoAnalista || !iniHM || !fimHM) return false
    const minI = hmParaMinutos(iniHM)
    const minF = hmParaMinutos(fimHM)
    if (minI < 0 || minF <= minI) return false
    return minI < almocoAnalista.fimMin && almocoAnalista.inicioMin < minF
  }

  // Slots exibidos na grade: inclui 12:00–13:00 quando o almoço do analista começa às 13:00 ou depois
  const slotsExibidos = useMemo(() => {
    if (almocoAnalista && almocoAnalista.inicioMin >= 13 * 60) {
      return [
        ...SLOTS_PADRAO.slice(0, 4),
        { ini: '12:00', fim: '13:00' },
        ...SLOTS_PADRAO.slice(4),
      ]
    }
    return SLOTS_PADRAO
  }, [almocoAnalista])

  const horarioSelecionadoConflitaAlmoco = useMemo(() => {
    return verificarConflitoAlmoco(horaInicio, horaFim)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [horaInicio, horaFim, almocoAnalista])

  const bloqueioAlmocoCliente = ehCliente && horarioSelecionadoConflitaAlmoco

  // Se for cliente em um novo agendamento e o horário sugerido caiu no almoço do analista, ajusta para um slot livre
  useEffect(() => {
    if (!isOpen || isReplanejamento || !ehCliente || !almocoAnalista) return
    if (verificarConflitoAlmoco(horaInicio, horaFim)) {
      const slotLivre = slotsExibidos.find(
        s =>
          !verificarConflitoAlmoco(s.ini, s.fim) &&
          !verificarConflitoSequencia(dataYMD, s.ini, s.fim).bloqueado &&
          !verificarSlotMenosDe2h(s.ini)
      )
      if (slotLivre) {
        setHoraInicio(slotLivre.ini)
        setHoraFim(slotLivre.fim)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isReplanejamento, ehCliente, almocoAnalista])

  // Verifica se um intervalo [iniHM, fimHM) na dataYMD conflita com algum evento ocupado do analista
  const verificarSlotOcupado = (iniHM: string, fimHM: string): boolean => {
    if (!dataYMD || !iniHM || !fimHM || ocupadosNoDia.length === 0) return false
    const [ano, mes, dia] = dataYMD.split('-').map(Number)
    const [hI, mI] = iniHM.split(':').map(Number)
    const [hF, mF] = fimHM.split(':').map(Number)
    if (!ano || isNaN(hI) || isNaN(hF)) return false

    const slotIniMs = new Date(ano, mes - 1, dia, hI, mI, 0, 0).getTime()
    const slotFimMs = new Date(ano, mes - 1, dia, hF, mF, 0, 0).getTime()
    if (slotFimMs <= slotIniMs) return false

    return ocupadosNoDia.some(ev => {
      if (ev.dia_inteiro) return true
      const evIniMs = new Date(ev.inicio).getTime()
      const evFimMs = new Date(ev.fim).getTime()
      return slotIniMs < evFimMs && evIniMs < slotFimMs
    })
  }

  const horarioSelecionadoConflita = useMemo(() => {
    return verificarSlotOcupado(horaInicio, horaFim)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataYMD, horaInicio, horaFim, ocupadosNoDia])

  const conflitoSequenciaAtual = useMemo(() => {
    return verificarConflitoSequencia(dataYMD, horaInicio, horaFim)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataYMD, horaInicio, horaFim, restricaoSequencia, ehCliente])

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!etapa) return
    setErro('')

    if (!dataYMD) {
      setErro('Selecione a data em que realizará este processo.')
      return
    }

    // Regra Mantran: somente dias úteis (segunda a sexta, sem feriados) e fora de dias bloqueados (empresa / recesso / férias do analista)
    const checkDia = verificarDiaNaoUtilYmd(dataYMD)
    if (checkDia.bloqueado) {
      setErro(`Não é permitido agendar em ${checkDia.motivoTexto}. Nosso horário de expediente é de segunda a sexta-feira, das 08h00 às 18h00.`)
      return
    }
    const bloqData = encontrarBloqueioAgenda(dataYMD, bloqueiosAgenda)
    if (bloqData) {
      setErro(`Data indisponível para agendamento (${bloqData.motivo}). Por favor, escolha outra data disponível.`)
      return
    }

    if (!horaInicio || !horaFim) {
      setErro('Informe o horário de início e término.')
      return
    }

    // Regra Mantran: horário de expediente das 08h00 às 18h00
    const minI = hmParaMinutos(horaInicio)
    const minF = hmParaMinutos(horaFim)
    if (minI < EXPEDIENTE_INICIO_MIN || minI >= EXPEDIENTE_FIM_MIN || minF <= EXPEDIENTE_INICIO_MIN || minF > EXPEDIENTE_FIM_MIN) {
      setErro('Horário fora do expediente. Os agendamentos devem ocorrer de segunda a sexta-feira, entre 08h00 e 18h00.')
      return
    }

    const [ano, mes, dia] = dataYMD.split('-').map(Number)
    const [hI, mI] = horaInicio.split(':').map(Number)
    const [hF, mF] = horaFim.split(':').map(Number)
    const dtIni = new Date(ano, mes - 1, dia, hI, mI, 0, 0)
    const dtFim = new Date(ano, mes - 1, dia, hF, mF, 0, 0)

    if (dtFim <= dtIni) {
      setErro('O horário de término deve ser maior que o horário de início.')
      return
    }

    // Regra de antecedência de no mínimo 2 horas para perfil Cliente
    if (ehCliente) {
      const agoraMais2h = new Date(Date.now() + 2 * 60 * 60 * 1000)
      if (dtIni.getTime() < agoraMais2h.getTime()) {
        const horaMinimaStr = agoraMais2h.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        setErro(
          dtIni.toDateString() === new Date().toDateString()
            ? `Por política de agendamento, clientes devem agendar com no mínimo 2 horas de antecedência. Para hoje, escolha um horário a partir das ${horaMinimaStr}.`
            : `Não é possível agendar em datas ou horários que já passaram. Escolha uma data futura ou com no mínimo 2 horas de antecedência.`
        )
        return
      }
    }

    // Bloqueia horário de almoço do Analista Responsável para o Cliente
    if (ehCliente && almocoAnalista && verificarConflitoAlmoco(horaInicio, horaFim)) {
      setErro(
        `Horário indisponível: o intervalo das ${horaInicio} às ${horaFim} coincide com o horário de almoço do analista ${analista.nome} (${almocoAnalista.inicioHM} às ${almocoAnalista.fimHM}). Por favor, escolha outro horário.`
      )
      return
    }

    if (horarioSelecionadoConflita) {
      setErro(`O horário das ${horaInicio} às ${horaFim} já está preenchido no calendário do analista ${analista.nome}. Escolha um horário livre.`)
      return
    }

    const checkSeq = verificarConflitoSequencia(dataYMD, horaInicio, horaFim)
    if (checkSeq.bloqueado) {
      setErro(checkSeq.motivo)
      return
    }

    if (isReplanejamento && !motivo.trim()) {
      setErro('Informe brevemente o motivo do replanejamento para registro no histórico da implantação.')
      return
    }

    setSalvando(true)
    try {
      await api.agendarEtapaImplantacao({
        implantacao,
        etapa: { id: etapa.id, nome_etapa: nomeEtapaNormalizado },
        inicioISO: dtIni.toISOString(),
        fimISO: dtFim.toISOString(),
        motivoReplanejamento: motivo.trim() || undefined,
        usuarioLogado
      })
      onSaved()
      onClose()
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível salvar o agendamento.')
    } finally {
      setSalvando(false)
    }
  }

  if (!isOpen || !etapa) return null

  const bloqueioEnvio =
    salvando ||
    horarioSelecionadoConflita ||
    horarioMenosDeDuasHoras ||
    validacaoDia.bloqueado ||
    horarioForaExpediente ||
    conflitoSequenciaAtual.bloqueado ||
    bloqueioAlmocoCliente

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-dark-card border border-slate-700 rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-900/60 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className={clsx(
              "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
              isReplanejamento
                ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                : "bg-brand-500/15 border-brand-500/30 text-brand-400"
            )}>
              {isReplanejamento ? <RefreshCw className="w-5 h-5" /> : <CalendarIcon className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-white truncate">
                {isReplanejamento ? 'Replanejar Data da Etapa' : 'Agendar Data da Etapa'}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Etapa: <strong className="text-slate-200">{nomeEtapaNormalizado}</strong> • {implantacao?.nome_empresa}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <form onSubmit={handleSalvar} className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {/* Analista Responsável vinculado */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserCheck className="w-4 h-4 text-brand-400 shrink-0" />
              <div className="text-xs">
                <span className="text-slate-400">Agenda sincronizada com o Analista Responsável: </span>
                <strong className="text-white font-bold">{analista.nome}</strong>
                {almocoAnalista && (
                  <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[10px] font-mono font-semibold">
                    Almoço: {almocoAnalista.inicioHM}–{almocoAnalista.fimHM}
                  </span>
                )}
              </div>
            </div>
            {carregandoAgenda && (
              <Loader2 className="w-4 h-4 text-brand-400 animate-spin shrink-0" />
            )}
          </div>

          {/* Info de agendamento atual se for replanejamento */}
          {isReplanejamento && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Data atualmente agendada:
                </span>
                <span className="font-mono font-bold text-white bg-slate-900/80 px-2.5 py-0.5 rounded border border-amber-500/30">
                  {new Date(agendamentoAtual.inicio).toLocaleDateString('pt-BR')} das{' '}
                  {new Date(agendamentoAtual.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  {agendamentoAtual.fim ? ` às ${new Date(agendamentoAtual.fim).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                </span>
              </div>
              {Array.isArray(agendamentoAtual.replanejamentos) && agendamentoAtual.replanejamentos.length > 0 && (
                <div className="pt-2 border-t border-amber-500/20 text-[11px] text-amber-200/80 space-y-1">
                  <div className="font-bold flex items-center gap-1">
                    <History className="w-3 h-3" />
                    Replanejamentos anteriores ({agendamentoAtual.replanejamentos.length}):
                  </div>
                  {agendamentoAtual.replanejamentos.slice(-3).map((rep: any, i: number) => (
                    <div key={i} className="text-[10px] text-slate-300 font-mono">
                      • {new Date(rep.de_inicio).toLocaleDateString('pt-BR')} {new Date(rep.de_inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      {' → '}
                      {new Date(rep.para_inicio).toLocaleDateString('pt-BR')} {new Date(rep.para_inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      {rep.motivo ? ` (${rep.motivo})` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(nomeEtapaNormalizado || '').trim().toLowerCase() === 'kickoff' ? (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>
                A reunião de <strong>Kickoff</strong> é o primeiro encontro do Cliente com o <strong>Analista Responsável</strong> para apresentação da equipe, cronograma e alinhamento do projeto de implantação.
              </span>
            </div>
          ) : (nomeEtapaNormalizado || '').trim().toLowerCase() === 'checkpoint' ? (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Ao definir a data do <strong>Checkpoint</strong>, as etapas de <strong>Configurar Base</strong> (1 dia útil após o Checkpoint) e <strong>Testes</strong> (1 dia útil após Configurar Base) serão programadas automaticamente.
              </span>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                A etapa de <strong>Feedback</strong> será programada automaticamente para <strong>15 dias após a última data definida pelo cliente</strong>.
              </span>
            </div>
          )}

          {/* Aviso de expediente + prazo mínimo de 2 horas */}
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-200 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-white block mb-0.5">
                Horário de Atendimento: Segunda a Sexta, das 08h00 às 18h00
              </span>
              <span>
                Agendamentos estão disponíveis apenas em dias úteis dentro do horário comercial.
                {ehCliente && (
                  <> O planejamento de treinamentos deve ter no mínimo <strong>2 horas de antecedência</strong> em relação ao horário atual.</>
                )}
              </span>
            </div>
          </div>

          {/* Orientação da ordem sequencial do cronograma */}
          {(restricaoSequencia.anterior || restricaoSequencia.posterior) && (
            <div className={clsx(
              'p-3 rounded-xl border text-xs flex items-start gap-2.5',
              restricaoSequencia.janelaInvertida
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200'
            )}>
              <Info className={clsx('w-4 h-4 shrink-0 mt-0.5', restricaoSequencia.janelaInvertida ? 'text-amber-400' : 'text-indigo-400')} />
              <div className="space-y-0.5">
                <span className="font-bold text-white block">
                  Ordem sequencial do cronograma
                </span>
                {restricaoSequencia.janelaInvertida && restricaoSequencia.anterior && restricaoSequencia.posterior ? (
                  <span>
                    As etapas vizinhas estão fora de ordem (<strong>{restricaoSequencia.anterior.nome}</strong> em {formatDataHoraBr(restricaoSequencia.anterior.limiteMs)} e <strong>{restricaoSequencia.posterior.nome}</strong> em {formatDataHoraBr(restricaoSequencia.posterior.inicioMs)}). Replaneje primeiro uma delas para normalizar a sequência.
                  </span>
                ) : (
                  <span>
                    Esta etapa deve respeitar a sequência do cronograma:
                    {restricaoSequencia.anterior && (
                      <> a partir de <strong className="text-white">{formatDataHoraBr(restricaoSequencia.anterior.limiteMs)}</strong> (após <strong>{restricaoSequencia.anterior.nome}</strong>)</>
                    )}
                    {restricaoSequencia.anterior && restricaoSequencia.posterior && ' e '}
                    {restricaoSequencia.posterior && (
                      <> até <strong className="text-white">{formatDataHoraBr(restricaoSequencia.posterior.inicioMs)}</strong> (antes de <strong>{restricaoSequencia.posterior.nome}</strong>)</>
                    )}
                    .
                  </span>
                )}
              </div>
            </div>
          )}

          {erro && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          {/* Seleção de Data (Calendário de Dias Úteis) e Horário (08:00 às 18:00) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                Data <span className="text-red-400">*</span>
              </label>
              <DiaUtilDatePicker
                value={dataYMD}
                minYmd={minYmdCalendario}
                maxYmd={maxYmdCalendario}
                minYmdMotivo={
                  restricaoSequencia.anterior && minYmdCalendario === restricaoSequencia.minYmd
                    ? `Deve ser após "${restricaoSequencia.anterior.nome}" (${formatDataHoraBr(restricaoSequencia.anterior.limiteMs)})`
                    : 'Data anterior não permitida'
                }
                maxYmdMotivo={
                  restricaoSequencia.posterior
                    ? `Deve ser até ${formatDataHoraBr(restricaoSequencia.posterior.inicioMs)} (antes de "${restricaoSequencia.posterior.nome}")`
                    : undefined
                }
                bloqueios={bloqueiosAgenda}
                onChange={handleDataChange}
                hasError={validacaoDia.bloqueado || conflitoSequenciaAtual.bloqueado}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                Hora Início <span className="text-red-400">*</span>
              </label>
              <input
                type="time"
                min="08:00"
                max="17:30"
                value={horaInicio}
                onChange={e => {
                  const novoIni = e.target.value
                  setHoraInicio(novoIni)
                  setHoraFim(somarUmaHoraNoExpediente(novoIni))
                }}
                required
                className={clsx(
                  "w-full px-3 py-2 rounded-lg bg-slate-900 border text-slate-100 text-xs font-mono focus:outline-none",
                  horarioForaExpediente || bloqueioAlmocoCliente ? "border-red-500 focus:border-red-400" : "border-slate-700 focus:border-brand-500"
                )}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                Hora Término <span className="text-red-400">*</span>
              </label>
              <input
                type="time"
                min="08:30"
                max="18:00"
                value={horaFim}
                onChange={e => setHoraFim(e.target.value)}
                required
                className={clsx(
                  "w-full px-3 py-2 rounded-lg bg-slate-900 border text-slate-100 text-xs font-mono focus:outline-none",
                  horarioForaExpediente || bloqueioAlmocoCliente ? "border-red-500 focus:border-red-400" : "border-slate-700 focus:border-brand-500"
                )}
              />
            </div>
          </div>

          {validacaoDia.bloqueado && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                Data indisponível: <strong>{validacaoDia.motivoTexto}</strong>. Escolha outra data disponível no calendário.
              </span>
            </div>
          )}

          {horarioForaExpediente && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 text-xs font-semibold flex items-center gap-2">
              <Clock className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                Horário fora do expediente. Escolha um intervalo entre <strong>08:00 e 18:00</strong>.
              </span>
            </div>
          )}

          {/* Grade visual de horários livres vs ocupados no dia */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Sugestões de Horário ({dataYMD ? new Date(`${dataYMD}T12:00:00`).toLocaleDateString('pt-BR') : 'Selecione o dia'})
              </span>
              <span className="text-[11px] text-slate-500">
                {validacaoDia.bloqueado
                  ? 'Dia fora do expediente'
                  : ocupadosNoDia.length === 0
                    ? 'Todos os horários livres'
                    : `${ocupadosNoDia.length} compromisso(s) na agenda do analista`}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {slotsExibidos.map(slot => {
                const ocupado = verificarSlotOcupado(slot.ini, slot.fim)
                const menosDe2h = verificarSlotMenosDe2h(slot.ini)
                const seqCheck = verificarConflitoSequencia(dataYMD, slot.ini, slot.fim)
                const almoco = verificarConflitoAlmoco(slot.ini, slot.fim)
                const almocoBloqueado = ehCliente && almoco
                const desabilitado = validacaoDia.bloqueado || ocupado || menosDe2h || seqCheck.bloqueado || almocoBloqueado
                const selecionado = !validacaoDia.bloqueado && !seqCheck.bloqueado && !almocoBloqueado && horaInicio === slot.ini && horaFim === slot.fim
                return (
                  <button
                    key={slot.ini}
                    type="button"
                    disabled={desabilitado}
                    onClick={() => {
                      setHoraInicio(slot.ini)
                      setHoraFim(slot.fim)
                      setErro('')
                    }}
                    title={
                      validacaoDia.bloqueado
                        ? validacaoDia.motivoTexto
                        : almocoBloqueado && almocoAnalista
                        ? `Horário de almoço do analista ${analista.nome} (${almocoAnalista.inicioHM} às ${almocoAnalista.fimHM})`
                        : seqCheck.bloqueado
                        ? seqCheck.motivo
                        : ocupado
                        ? `Horário ocupado na agenda de ${analista.nome}`
                        : menosDe2h
                        ? 'Disponível apenas com no mínimo 2 horas de antecedência em relação ao horário atual'
                        : almoco && almocoAnalista
                        ? `Atenção: coincide com o horário de almoço do analista ${analista.nome} (${almocoAnalista.inicioHM}–${almocoAnalista.fimHM})`
                        : `Selecionar das ${slot.ini} às ${slot.fim}`
                    }
                    className={clsx(
                      "px-2.5 py-2 rounded-lg border text-xs font-mono font-bold flex items-center justify-between gap-1.5 transition-all",
                      validacaoDia.bloqueado
                        ? "bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed opacity-50"
                        : ocupado
                        ? "bg-red-950/30 border-red-500/30 text-red-400/60 cursor-not-allowed line-through"
                        : almocoBloqueado
                        ? "bg-amber-950/25 border-amber-500/30 text-amber-300/60 cursor-not-allowed line-through"
                        : seqCheck.bloqueado
                        ? "bg-slate-900/40 border-slate-800 text-slate-500 cursor-not-allowed opacity-55"
                        : menosDe2h
                        ? "bg-slate-900/40 border-slate-800 text-slate-500 cursor-not-allowed opacity-60"
                        : selecionado
                        ? "bg-brand-500/20 border-brand-500 text-brand-300 shadow-sm cursor-pointer"
                        : "bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
                    )}
                  >
                    <span>{slot.ini} – {slot.fim}</span>
                    {ocupado ? (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-sans font-bold uppercase text-red-400 no-underline">
                        <Lock className="w-2.5 h-2.5" /> Ocupado
                      </span>
                    ) : almoco ? (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-sans font-bold uppercase text-amber-400 no-underline">
                        <Lock className="w-2.5 h-2.5" /> Almoço
                      </span>
                    ) : seqCheck.bloqueado ? (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-sans font-bold uppercase text-indigo-300/80 no-underline" title={seqCheck.motivo}>
                        <Lock className="w-2.5 h-2.5" /> Ordem
                      </span>
                    ) : menosDe2h ? (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-sans font-bold text-amber-400/90 no-underline" title="Mínimo 2 horas de antecedência">
                        <Clock className="w-2.5 h-2.5" /> &lt; 2h
                      </span>
                    ) : selecionado ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-brand-400 shrink-0" />
                    ) : null}
                  </button>
                )
              })}
            </div>

            {/* Lista de períodos já ocupados no dia para orientação caso escolha horário manual */}
            {ocupadosNoDia.length > 0 && !validacaoDia.bloqueado && (
              <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px] text-slate-400">
                <span className="font-bold text-slate-300 block mb-1">
                  Horários já preenchidos no calendário de {analista.nome} neste dia:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ocupadosNoDia.map(ev => {
                    const iniStr = ev.dia_inteiro
                      ? 'Dia inteiro'
                      : `${new Date(ev.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} às ${new Date(ev.fim).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                    return (
                      <span
                        key={ev.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 font-mono text-[10px]"
                      >
                        <Lock className="w-2.5 h-2.5" />
                        {iniStr}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            {horarioSelecionadoConflita && !validacaoDia.bloqueado && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>
                  Este horário conflita com um compromisso existente no calendário de {analista.nome}. Escolha outro horário.
                </span>
              </div>
            )}

            {horarioSelecionadoConflitaAlmoco && almocoAnalista && !validacaoDia.bloqueado && !horarioForaExpediente && (
              <div className={clsx(
                'p-2.5 rounded-lg border text-xs font-semibold flex items-start gap-2',
                ehCliente
                  ? 'bg-red-500/15 border-red-500/40 text-red-200'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
              )}>
                <AlertCircle className={clsx('w-4 h-4 shrink-0 mt-0.5', ehCliente ? 'text-red-400' : 'text-amber-400')} />
                <span>
                  {ehCliente
                    ? <>Horário indisponível: coincide com o horário de almoço do analista <strong>{analista.nome}</strong> (<strong>{almocoAnalista.inicioHM} às {almocoAnalista.fimHM}</strong>). Escolha outro horário.</>
                    : <>Atenção: este horário coincide com o almoço cadastrado para o analista <strong>{analista.nome}</strong> (<strong>{almocoAnalista.inicioHM} às {almocoAnalista.fimHM}</strong>).</>}
                </span>
              </div>
            )}

            {conflitoSequenciaAtual.bloqueado && !validacaoDia.bloqueado && !horarioForaExpediente && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 text-xs font-semibold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{conflitoSequenciaAtual.motivo}</span>
              </div>
            )}

            {horarioMenosDeDuasHoras && !validacaoDia.bloqueado && !horarioForaExpediente && (
              <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Por regra de atendimento, clientes devem agendar com no mínimo <strong>2 horas de antecedência</strong> em relação ao horário atual.
                </span>
              </div>
            )}
          </div>

          {/* Motivo do Replanejamento */}
          {isReplanejamento && (
            <div>
              <label className="block text-xs font-bold text-amber-300 uppercase tracking-wider mb-1.5">
                Motivo do Replanejamento <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={motivo}
                onChange={e => setMotivo(e.target.value)}
                placeholder="Ex: Imprevisto na operação / Aguardando documentação / Reagendado pela equipe..."
                required
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Esta alteração ficará registrada no Histórico da Implantação com a data anterior e a nova data.
              </p>
            </div>
          )}

          {/* Rodapé */}
          <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={salvando}
              className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={bloqueioEnvio}
              className={clsx(
                "px-4 py-2 rounded-lg text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
                isReplanejamento
                  ? "bg-amber-600 hover:bg-amber-500"
                  : "bg-brand-600 hover:bg-brand-500"
              )}
            >
              {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarIcon className="w-3.5 h-3.5" />}
              <span>{salvando ? 'Salvando...' : isReplanejamento ? 'Confirmar Replanejamento' : 'Confirmar Agendamento'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
