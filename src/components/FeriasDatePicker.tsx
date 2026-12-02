import { useState, useMemo, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Lock, X } from 'lucide-react'
import clsx from 'clsx'

export interface FeriasBloqueioPeriodo {
  inicio: string // YYYY-MM-DD
  fim: string    // YYYY-MM-DD
  funcionarioNome: string
  status: string
}

interface FeriasDatePickerProps {
  value: string // YYYY-MM-DD
  onChange: (dateStr: string) => void
  bloqueios: FeriasBloqueioPeriodo[]
  rangeInicio?: string // Início da quinzena atual (para destacar os 15 dias)
  rangeFim?: string    // Fim da quinzena atual
  outroRangeInicio?: string // A outra quinzena do mesmo colaborador
  outroRangeFim?: string
  outroRangeLabel?: string  // ex: "1ª Quinzena" ou "2ª Quinzena"
  isInicio?: boolean        // Se true, faz preview de 15 dias no hover
  accent?: 'brand' | 'teal'
  hasError?: boolean
  required?: boolean
  defaultYear?: number
  placeholder?: string
}

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]
const DIAS_SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

function toYmd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatBr(ymd?: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ''
  const [y, m, d] = ymd.split('-')
  return `${d}/${m}/${y}`
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + days)
  return toYmd(dt)
}

export function FeriasDatePicker({
  value,
  onChange,
  bloqueios,
  rangeInicio,
  rangeFim,
  outroRangeInicio,
  outroRangeFim,
  outroRangeLabel,
  isInicio = false,
  accent = 'brand',
  hasError = false,
  required = false,
  defaultYear,
  placeholder = 'dd/mm/aaaa'
}: FeriasDatePickerProps) {
  const [open, setOpen] = useState(false)
  const [hoverDay, setHoverDay] = useState<string | null>(null)
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const getInitialMonth = () => {
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m] = value.split('-').map(Number)
      return { year: y, month: m - 1 }
    }
    if (rangeInicio && /^\d{4}-\d{2}-\d{2}$/.test(rangeInicio)) {
      const [y, m] = rangeInicio.split('-').map(Number)
      return { year: y, month: m - 1 }
    }
    const now = new Date()
    const targetYear = defaultYear || now.getFullYear()
    return {
      year: targetYear,
      month: targetYear === now.getFullYear() ? now.getMonth() : 0
    }
  }

  const [viewMonth, setViewMonth] = useState(getInitialMonth)

  // Ao abrir, posiciona no mês da data selecionada ou ano de vigência e calcula posição na tela
  useEffect(() => {
    if (!open) return
    setViewMonth(getInitialMonth())
    setHoverDay(null)

    const atualizarPosicao = () => {
      if (!buttonRef.current) return
      const rect = buttonRef.current.getBoundingClientRect()
      const popWidth = 310
      const popHeight = 390
      const margin = 12
      const spaceBelow = window.innerHeight - rect.bottom
      const openAbove = spaceBelow < popHeight && rect.top > popHeight * 0.6
      const top = openAbove
        ? Math.max(margin, rect.top - popHeight - 6)
        : Math.min(window.innerHeight - popHeight - margin, rect.bottom + 6)
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - popWidth - margin))
      setPopoverPos({ top, left })
    }

    atualizarPosicao()
    window.addEventListener('resize', atualizarPosicao)
    window.addEventListener('scroll', atualizarPosicao, true)
    return () => {
      window.removeEventListener('resize', atualizarPosicao)
      window.removeEventListener('scroll', atualizarPosicao, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Fecha ao clicar fora ou apertar Escape
  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      const insideBtn = containerRef.current?.contains(target)
      const insidePop = popoverRef.current?.contains(target)
      if (!insideBtn && !insidePop) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Mapeia cada dia bloqueado no mês visível (e vizinhos) para consulta O(1)
  const encontrarBloqueioDia = (ymd: string): FeriasBloqueioPeriodo | null => {
    for (const b of bloqueios) {
      if (ymd >= b.inicio && ymd <= b.fim) return b
    }
    return null
  }

  // Verifica se iniciar uma quinzena de 15 dias em `ymd` colide com algum bloqueio
  const encontrarConflitoQuinzena = (inicioYmd: string): FeriasBloqueioPeriodo | null => {
    const fimYmd = addDaysYmd(inicioYmd, 14)
    for (const b of bloqueios) {
      if (inicioYmd <= b.fim && fimYmd >= b.inicio) return b
    }
    return null
  }

  // Grade somente com os dias reais do mês visível (com espaços vazios antes do dia 1 para alinhar na semana)
  const gridDias = useMemo(() => {
    const firstDayOfMonth = new Date(viewMonth.year, viewMonth.month, 1)
    const startWeekday = firstDayOfMonth.getDay() // 0 = Domingo
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate()
    const cells: ({ ymd: string; day: number } | null)[] = []
    for (let i = 0; i < startWeekday; i++) {
      cells.push(null)
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(viewMonth.year, viewMonth.month, day)
      cells.push({
        ymd: toYmd(d),
        day
      })
    }
    return cells
  }, [viewMonth])

  const hojeYmd = toYmd(new Date())

  // Preview de 15 dias ao passar o mouse sobre uma data de início livre
  const hoverRangeFim = isInicio && hoverDay ? addDaysYmd(hoverDay, 14) : null
  const hoverBloqueioDireto = hoverDay ? encontrarBloqueioDia(hoverDay) : null
  const hoverConflitoQuinzena = isInicio && hoverDay && !hoverBloqueioDireto
    ? encontrarConflitoQuinzena(hoverDay)
    : null

  // Bloqueios que aparecem no mês atualmente exibido (para mostrar resumo útil mesmo sem hover)
  const bloqueiosNoMes = useMemo(() => {
    const firstYmd = toYmd(new Date(viewMonth.year, viewMonth.month, 1))
    const lastYmd = toYmd(new Date(viewMonth.year, viewMonth.month + 1, 0))
    return bloqueios.filter(b => b.inicio <= lastYmd && b.fim >= firstYmd)
  }, [bloqueios, viewMonth])

  const prevMonth = () => {
    setViewMonth(v => v.month === 0 ? { year: v.year - 1, month: 11 } : { year: v.year, month: v.month - 1 })
  }
  const nextMonth = () => {
    setViewMonth(v => v.month === 11 ? { year: v.year + 1, month: 0 } : { year: v.year, month: v.month + 1 })
  }

  const handleSelectDay = (ymd: string, bloqueado: boolean) => {
    if (bloqueado) return
    onChange(ymd)
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      {/* Input hidden para validação nativa de required no <form> */}
      {required && (
        <input
          type="text"
          value={value}
          onChange={() => {}}
          required
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
        />
      )}

      {/* Botão com aparência de input de data */}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        className={clsx(
          'w-full px-3 py-2 rounded-lg bg-slate-900 border text-xs font-medium flex items-center justify-between gap-2 transition-all cursor-pointer text-left',
          hasError
            ? 'border-red-500 text-red-200 focus:border-red-400'
            : open
              ? accent === 'teal'
                ? 'border-teal-500 ring-2 ring-teal-500/20 text-white'
                : 'border-brand-500 ring-2 ring-brand-500/20 text-white'
              : 'border-slate-700 hover:border-slate-600 text-white'
        )}
      >
        <span className={value ? 'text-white font-semibold' : 'text-slate-400'}>
          {value ? formatBr(value) : placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && !required && (
            <span
              role="button"
              title="Limpar data"
              onClick={e => {
                e.stopPropagation()
                onChange('')
              }}
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <CalendarIcon className={clsx('w-3.5 h-3.5', accent === 'teal' ? 'text-teal-400' : 'text-slate-400')} />
        </span>
      </button>

      {/* Popover do Calendário Customizado (Portal para nunca ser cortado pelo scroll do modal) */}
      {open && popoverPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          style={{ top: popoverPos.top, left: popoverPos.left }}
          className="fixed z-[10050] w-[310px] rounded-2xl bg-slate-950 border border-slate-700 shadow-2xl p-3.5 animate-in fade-in zoom-in-95 duration-150"
          onClick={e => e.stopPropagation()}
        >
          {/* Header: Mês / Ano + Setas */}
          <div className="flex items-center justify-between gap-1 mb-3">
            <button
              type="button"
              onClick={prevMonth}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5">
              <select
                value={viewMonth.month}
                onChange={e => setViewMonth(v => ({ ...v, month: Number(e.target.value) }))}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-white focus:outline-none focus:border-brand-500 cursor-pointer"
              >
                {MESES.map((m, idx) => (
                  <option key={m} value={idx}>{m}</option>
                ))}
              </select>
              <select
                value={viewMonth.year}
                onChange={e => setViewMonth(v => ({ ...v, year: Number(e.target.value) }))}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-white focus:outline-none focus:border-brand-500 cursor-pointer"
              >
                {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={nextMonth}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Próximo mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Dias da semana */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {DIAS_SEMANA.map((d, i) => (
              <div key={i} className="text-center text-[10px] font-bold text-slate-500 py-0.5">
                {d}
              </div>
            ))}
          </div>

          {/* Grade de dias (somente dias do mês selecionado) */}
          <div className="grid grid-cols-7 gap-1">
            {gridDias.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="h-8 w-full" aria-hidden="true" />
              }
              const bloqueio = encontrarBloqueioDia(cell.ymd)
              const isSelectedExact = value === cell.ymd
              const isInSelectedRange = !!(rangeInicio && rangeFim && cell.ymd >= rangeInicio && cell.ymd <= rangeFim)
              const isInOutroRange = !!(outroRangeInicio && outroRangeFim && cell.ymd >= outroRangeInicio && cell.ymd <= outroRangeFim)
              const isInHoverRange = !!(hoverDay && hoverRangeFim && cell.ymd >= hoverDay && cell.ymd <= hoverRangeFim)
              const isToday = cell.ymd === hojeYmd
              const hoverColideAqui = isInHoverRange && !!bloqueio

              let titleText = formatBr(cell.ymd)
              if (bloqueio) {
                titleText = `⛔ Bloqueado — ${bloqueio.funcionarioNome} (${formatBr(bloqueio.inicio)} a ${formatBr(bloqueio.fim)} • ${bloqueio.status})`
              } else if (isInOutroRange && outroRangeLabel) {
                titleText = `${outroRangeLabel} selecionada (${formatBr(outroRangeInicio)} a ${formatBr(outroRangeFim)})`
              }

              return (
                <button
                  key={cell.ymd}
                  type="button"
                  disabled={!!bloqueio}
                  title={titleText}
                  onMouseEnter={() => setHoverDay(cell.ymd)}
                  onMouseLeave={() => setHoverDay(null)}
                  onClick={() => handleSelectDay(cell.ymd, !!bloqueio)}
                  className={clsx(
                    'relative h-8 w-full rounded-lg text-[11px] font-semibold flex items-center justify-center transition-all select-none',
                    bloqueio
                      ? clsx(
                          'bg-red-500/20 border border-red-500/50 text-red-300 cursor-not-allowed line-through decoration-red-400/80',
                          hoverColideAqui && 'ring-2 ring-red-400 bg-red-500/35 text-white'
                        )
                      : isSelectedExact
                        ? accent === 'teal'
                          ? 'bg-teal-500 text-slate-950 font-black shadow-md ring-2 ring-teal-300/60 cursor-pointer'
                          : 'bg-brand-600 text-white font-black shadow-md ring-2 ring-brand-400/60 cursor-pointer'
                        : isInSelectedRange
                          ? accent === 'teal'
                            ? 'bg-teal-500/25 border border-teal-500/40 text-teal-200 cursor-pointer'
                            : 'bg-brand-500/25 border border-brand-500/40 text-brand-200 cursor-pointer'
                          : isInOutroRange
                            ? 'bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 cursor-pointer'
                            : isInHoverRange
                              ? hoverConflitoQuinzena
                                ? 'bg-amber-500/20 border border-amber-500/40 text-amber-200 cursor-pointer'
                                : accent === 'teal'
                                  ? 'bg-teal-500/15 border border-teal-500/30 text-teal-100 cursor-pointer'
                                  : 'bg-brand-500/15 border border-brand-500/30 text-brand-100 cursor-pointer'
                              : 'text-slate-200 hover:bg-slate-800 border border-transparent cursor-pointer',
                    isToday && !isSelectedExact && !bloqueio && 'ring-1 ring-sky-400/70'
                  )}
                >
                  <span>{cell.day}</span>
                  {bloqueio && (
                    <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-red-400" />
                  )}
                </button>
              )
            })}
          </div>

          {/* Info contextual (hover de dia bloqueado / conflito nos 15 dias / bloqueios do mês) */}
          <div className="mt-2.5 pt-2.5 border-t border-slate-800 space-y-2">
            {hoverBloqueioDireto ? (
              <div className="p-2 rounded-lg bg-red-500/15 border border-red-500/35 text-[11px] text-red-200 flex items-start gap-1.5">
                <Lock className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <strong className="text-red-300 block">Dia bloqueado ({formatBr(hoverDay!)})</strong>
                  <span>
                    <strong className="text-white">{hoverBloqueioDireto.funcionarioNome}</strong> ({formatBr(hoverBloqueioDireto.inicio)} a {formatBr(hoverBloqueioDireto.fim)})
                  </span>
                </div>
              </div>
            ) : hoverConflitoQuinzena ? (
              <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-200 leading-snug">
                <strong className="text-amber-300 block">⚠️ Quinzena de 15 dias colide!</strong>
                <span>
                  De {formatBr(hoverDay!)} a {formatBr(hoverRangeFim!)} invade as férias de <strong className="text-white">{hoverConflitoQuinzena.funcionarioNome}</strong> ({formatBr(hoverConflitoQuinzena.inicio)} a {formatBr(hoverConflitoQuinzena.fim)}).
                </span>
              </div>
            ) : bloqueiosNoMes.length > 0 ? (
              <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] text-slate-300 space-y-1 max-h-20 overflow-y-auto">
                <span className="font-bold text-red-300 uppercase tracking-wider flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Bloqueados neste mês:
                </span>
                {bloqueiosNoMes.map((b, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 text-slate-300">
                    <span className="truncate font-semibold text-white">{b.funcionarioNome}</span>
                    <span className="font-mono text-red-300 shrink-0">
                      {formatBr(b.inicio).slice(0, 5)}–{formatBr(b.fim).slice(0, 5)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-emerald-400/90 text-center font-medium">
                ✓ Nenhum período bloqueado em {MESES[viewMonth.month]}/{viewMonth.year}
              </p>
            )}

            {/* Legenda + ações rápidas */}
            <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded bg-red-500/30 border border-red-500/60 inline-block" />
                  Bloqueado
                </span>
                <span className="flex items-center gap-1">
                  <span className={clsx('w-2.5 h-2.5 rounded inline-block', accent === 'teal' ? 'bg-teal-500' : 'bg-brand-600')} />
                  15 dias
                </span>
              </div>
              <div className="flex items-center gap-2">
                {value && (
                  <button
                    type="button"
                    onClick={() => { onChange(''); setOpen(false) }}
                    className="text-slate-400 hover:text-white font-semibold cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date()
                    setViewMonth({ year: now.getFullYear(), month: now.getMonth() })
                  }}
                  className="text-sky-400 hover:text-sky-300 font-bold cursor-pointer"
                >
                  Hoje
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
