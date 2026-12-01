import { useState, useEffect, useMemo } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  FileSpreadsheet,
  Search,
  Users2,
  Utensils,
  Building2,
  Home,
  Clock,
  CheckCircle2,
  Edit3,
  RotateCcw,
  X,
  Briefcase
} from 'lucide-react'
import clsx from 'clsx'
import * as XLSX from 'xlsx'
import {
  api,
  type UsuarioSistema,
  type SolicitacaoFerias,
  type SolicitacaoDayOff,
  type FaltaAtestado,
  type EscalaHomeOffice,
  type EscalaFimAno,
  type ConfigEscalaFimAno,
  type RegistroPonto
} from '../lib/api'
import { getFeriadosNacionais } from '../lib/feriados'

interface ControleMensalVrViewProps {
  usuarios: UsuarioSistema[]
  todasFerias: SolicitacaoFerias[]
  todosDayOff: SolicitacaoDayOff[]
  todasFaltas: FaltaAtestado[]
  todasEscalas: EscalaHomeOffice[]
  todasEscalasFimAno?: EscalaFimAno[]
  configEscalaFimAno?: ConfigEscalaFimAno
  valorVrPadraoInicial?: number
  onAtualizarDataAdmissao?: (usuarioId: string, dataAdmissao: string | null) => Promise<void>
}

type StatusDia =
  | 'PRESENCIAL_PONTO'
  | 'PRESENCIAL_PREVISTO'
  | 'HOME_OFFICE'
  | 'RECESSO_HO'
  | 'RECESSO_FOLGA'
  | 'FERIAS'
  | 'DAY_OFF'
  | 'FALTA'
  | 'SEM_PONTO'
  | 'ANTES_ADMISSAO'
  | 'FERIADO'
  | 'FIM_DE_SEMANA'

interface DetalheDia {
  data: string // YYYY-MM-DD
  dia: number
  diaSemanaLabel: string
  status: StatusDia
  recebeVr: boolean
  trabalhou: boolean
  label: string
  horarioPonto?: string
  isHomeOfficeEscala: boolean
}

interface ResumoFuncionarioMes {
  usuario: UsuarioSistema
  isCnpj: boolean
  batePonto: boolean
  modalidade: string
  diasUteisMes: number
  diasTrabalhadosAuto: number
  diasPontoReal: number
  diasHomeOffice: number
  diasRecessoHo: number
  diasRecessoFolga: number
  turmaFimAno?: 'natal' | 'ano_novo' | null
  diasFerias: number
  diasDayOff: number
  diasFaltas: number
  diasVrAuto: number
  diasVrFinal: number
  valorVrDiarioFinal: number
  totalVr: number
  temAjusteManual: boolean
  obsAjuste?: string
  detalhesDias: DetalheDia[]
}

interface AjusteManualVr {
  diasVr?: number
  valorDiario?: number
  obs?: string
}

const MESES_NOMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]
const DIAS_SEMANA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const DIA_SEMANA_KEY: (keyof EscalaHomeOffice | null)[] = [
  null, 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'
]

function formatMoeda(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function toYmd(ano: number, mes1: number, dia: number): string {
  return `${ano}-${String(mes1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

function formatHora(iso?: string | null): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}

function formatDateBr(ymd?: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return ''
  const [y, m, d] = ymd.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export function ControleMensalVrView({
  usuarios,
  todasFerias,
  todosDayOff,
  todasFaltas,
  todasEscalas,
  todasEscalasFimAno = [],
  configEscalaFimAno,
  valorVrPadraoInicial = 30,
  onAtualizarDataAdmissao
}: ControleMensalVrViewProps) {
  const hoje = new Date()
  const [ano, setAno] = useState(hoje.getFullYear())
  const [mes, setMes] = useState(hoje.getMonth() + 1) // 1..12

  const [filtroUsuarioId, setFiltroUsuarioId] = useState<string>('TODOS')
  const [filtroVinculo, setFiltroVinculo] = useState<'TODOS' | 'CLT' | 'CNPJ'>('TODOS')
  const [busca, setBusca] = useState('')

  // Parâmetros de cálculo do VR
  const [valorVrDiario, setValorVrDiario] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('@Mantran:rh_vr_mensal_valor')
      if (saved && !isNaN(Number(saved)) && Number(saved) > 0) return Number(saved)
    } catch {}
    return valorVrPadraoInicial || 30
  })

  const [descontarHomeOffice, setDescontarHomeOffice] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('@Mantran:rh_vr_mensal_desc_ho')
      if (saved !== null) return saved === 'true'
    } catch {}
    return true
  })

  const [considerarEscalaFimAno, setConsiderarEscalaFimAno] = useState<boolean>(true)

  // Modo de contagem para CLT:
  // Mês atual/futuro inicia em 'previsao' (para já projetar o mês completo descontando Home Office, Férias e Fim de Ano);
  // Mês passado fechado muda automaticamente para 'ponto' (realizado). O gestor pode alternar a qualquer hora.
  const [modoCalculoClt, setModoCalculoClt] = useState<'ponto' | 'previsao'>('previsao')

  // Escalas de fim de ano do ano selecionado (caso o usuário navegue para outro ano)
  const [escalasFimAnoMes, setEscalasFimAnoMes] = useState<EscalaFimAno[]>(todasEscalasFimAno)

  useEffect(() => {
    setEscalasFimAnoMes(todasEscalasFimAno)
  }, [todasEscalasFimAno])

  useEffect(() => {
    if (mes !== 12 && mes !== 1) return
    const anoRef = mes === 1 ? ano - 1 : ano
    api.getEscalaFimAno(anoRef)
      .then(lista => { if (Array.isArray(lista)) setEscalasFimAnoMes(lista) })
      .catch(() => {})
  }, [ano, mes])

  // Pontos carregados do mês selecionado
  const [pontosMes, setPontosMes] = useState<RegistroPonto[]>([])
  const [carregandoPontos, setCarregandoPontos] = useState(false)

  // Ajustes manuais salvos por competência (YYYY-MM)
  const chaveComp = `${ano}-${String(mes).padStart(2, '0')}`
  const [ajustesManuais, setAjustesManuais] = useState<Record<string, AjusteManualVr>>({})

  // Modal de edição manual de um funcionário no mês (também permite definir Data de Início / Admissão)
  const [editandoFunc, setEditandoFunc] = useState<ResumoFuncionarioMes | null>(null)
  const [editDataAdmissao, setEditDataAdmissao] = useState<string>('')
  const [editDiasVr, setEditDiasVr] = useState<string>('')
  const [editValorDiario, setEditValorDiario] = useState<string>('')
  const [editObs, setEditObs] = useState<string>('')
  const [salvandoAjuste, setSalvandoAjuste] = useState(false)

  // Funcionário selecionado para ver o detalhamento dia a dia
  const [detalheUsuarioId, setDetalheUsuarioId] = useState<string | null>(null)

  // Persiste valor padrão e regra de Home Office
  useEffect(() => {
    try {
      localStorage.setItem('@Mantran:rh_vr_mensal_valor', String(valorVrDiario))
      localStorage.setItem('@Mantran:rh_vr_mensal_desc_ho', String(descontarHomeOffice))
    } catch {}
  }, [valorVrDiario, descontarHomeOffice])

  // Carrega ajustes manuais do mês
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`@Mantran:rh_vr_ajustes_${chaveComp}`)
      setAjustesManuais(raw ? JSON.parse(raw) : {})
    } catch {
      setAjustesManuais({})
    }
  }, [chaveComp])

  // Carrega registros de ponto do mês selecionado
  useEffect(() => {
    let ativo = true
    const carregar = async () => {
      setCarregandoPontos(true)
      try {
        const ultimoDia = new Date(ano, mes, 0).getDate()
        const ini = toYmd(ano, mes, 1)
        const fim = toYmd(ano, mes, ultimoDia)
        const lista = await api.getRegistrosPontoPeriodo(ini, fim)
        if (ativo) setPontosMes(lista || [])
      } catch (err) {
        console.error('Erro ao carregar pontos do mês:', err)
        if (ativo) setPontosMes([])
      } finally {
        if (ativo) setCarregandoPontos(false)
      }
    }
    carregar()
    return () => { ativo = false }
  }, [ano, mes])

  const salvarAjusteManual = (usuarioId: string, ajuste: AjusteManualVr | null) => {
    setAjustesManuais(prev => {
      const next = { ...prev }
      if (!ajuste) delete next[usuarioId]
      else next[usuarioId] = ajuste
      try {
        localStorage.setItem(`@Mantran:rh_vr_ajustes_${chaveComp}`, JSON.stringify(next))
      } catch {}
      return next
    })
  }

  // Mapa de feriados nacionais do ano selecionado
  const feriadosMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of getFeriadosNacionais(ano)) {
      map.set(f.data, f.nome)
    }
    return map
  }, [ano])

  // Todos os dias do mês selecionado
  const diasDoMes = useMemo(() => {
    const totalDias = new Date(ano, mes, 0).getDate()
    const arr: { data: string; dia: number; dow: number; feriadoNome: string | null; isUtil: boolean }[] = []
    for (let d = 1; d <= totalDias; d++) {
      const dt = new Date(ano, mes - 1, d)
      const dow = dt.getDay()
      const data = toYmd(ano, mes, d)
      const feriadoNome = feriadosMap.get(data) || null
      const isUtil = dow !== 0 && dow !== 6 && !feriadoNome
      arr.push({ data, dia: d, dow, feriadoNome, isUtil })
    }
    return arr
  }, [ano, mes, feriadosMap])

  const diasUteisTotalMes = useMemo(() => diasDoMes.filter(d => d.isUtil).length, [diasDoMes])

  // Agrupa pontos do mês por usuario_id -> data -> RegistroPonto[]
  const pontosPorUsuarioDia = useMemo(() => {
    const map = new Map<string, Map<string, RegistroPonto[]>>()
    for (const p of pontosMes) {
      if (!p.usuario_id || !p.data) continue
      if (!map.has(p.usuario_id)) map.set(p.usuario_id, new Map())
      const porDia = map.get(p.usuario_id)!
      if (!porDia.has(p.data)) porDia.set(p.data, [])
      porDia.get(p.data)!.push(p)
    }
    return map
  }, [pontosMes])

  // Escala Home Office por usuário (com match por ID ou nome para 100% de precisão)
  const encontrarEscalaHomeOffice = (u: UsuarioSistema): EscalaHomeOffice | undefined => {
    const porId = todasEscalas.find(e => e.usuario_id && e.usuario_id.toLowerCase() === u.id.toLowerCase())
    if (porId) return porId
    const nomeLower = (u.nome || '').trim().toLowerCase()
    if (!nomeLower) return undefined
    return todasEscalas.find(e => (e.usuario_nome || '').trim().toLowerCase() === nomeLower)
  }

  // Configuração da Escala de Fim de Ano (Natal e Ano Novo) para o ano da competência
  const cfgFimAnoAtiva = useMemo(() => {
    const anoRef = mes === 1 ? ano - 1 : ano
    if (configEscalaFimAno && configEscalaFimAno.ano === anoRef) return configEscalaFimAno
    return api.getConfigEscalaFimAno(anoRef)
  }, [ano, mes, configEscalaFimAno])

  // Calcula o resumo mensal completo para TODOS os funcionários (CLT e CNPJ)
  const resumosTodos = useMemo<ResumoFuncionarioMes[]>(() => {
    const ativos = (usuarios || [])
      .filter(u => u.ativo !== false)
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))

    return ativos.map(u => {
      const isCnpj = u.tipo_vinculo === 'CNPJ'
      const batePonto = u.registra_ponto !== undefined ? !!u.registra_ponto : !isCnpj
      const escala = encontrarEscalaHomeOffice(u)
      const modalidade = escala?.modalidade || '100% Presencial'
      const pontosUsuario = pontosPorUsuarioDia.get(u.id)

      const nomeLower = (u.nome || '').trim().toLowerCase()
      const escalaFimAnoUser = escalasFimAnoMes.find(e =>
        (e.usuario_id && e.usuario_id.toLowerCase() === u.id.toLowerCase()) ||
        (nomeLower && (e.usuario_nome || '').trim().toLowerCase() === nomeLower)
      )
      const turmaFimAno = escalaFimAnoUser?.turma || null

      const feriasUser = todasFerias.filter(f =>
        f.status !== 'Reprovado' &&
        (f.usuario_id === u.id || (nomeLower && f.usuario_nome?.trim().toLowerCase() === nomeLower))
      )
      const dayOffUser = todosDayOff.filter(d =>
        d.status !== 'Reprovado' &&
        (d.usuario_id === u.id || (nomeLower && d.usuario_nome?.trim().toLowerCase() === nomeLower))
      )
      const faltasUser = todasFaltas.filter(f =>
        f.status !== 'Recusado' &&
        (f.usuario_id === u.id || (nomeLower && f.usuario_nome?.trim().toLowerCase() === nomeLower))
      )

      let diasPontoReal = 0
      let diasTrabalhadosAuto = 0
      let diasHomeOffice = 0
      let diasRecessoHo = 0
      let diasRecessoFolga = 0
      let diasFerias = 0
      let diasDayOff = 0
      let diasFaltas = 0
      let diasVrAuto = 0
      const dataAdmissaoNorm = u.data_admissao ? String(u.data_admissao).slice(0, 10) : null

      const detalhesDias: DetalheDia[] = diasDoMes.map(d => {
        // Dias anteriores à Data de Início / Admissão na Mantran nunca contam como trabalhados nem geram VR
        if (dataAdmissaoNorm && d.data < dataAdmissaoNorm) {
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'ANTES_ADMISSAO',
            recebeVr: false,
            trabalhou: false,
            label: 'Antes da admissão',
            isHomeOfficeEscala: false
          }
        }

        const registrosDia = pontosUsuario?.get(d.data) || []
        const tevePonto = registrosDia.length > 0
        let horarioPonto: string | undefined
        if (tevePonto) {
          const primeiro = formatHora(registrosDia[0].data_hora)
          const ultimo = registrosDia.length > 1 ? formatHora(registrosDia[registrosDia.length - 1].data_hora) : ''
          horarioPonto = ultimo && ultimo !== primeiro ? `${primeiro} – ${ultimo}` : primeiro
        }

        const keyDow = DIA_SEMANA_KEY[d.dow]
        const isHomeOfficeEscala = escala
          ? escala.modalidade === '100% Remoto' || !!(keyDow && escala[keyDow])
          : false

        if (d.dow === 0 || d.dow === 6) {
          // Se por exceção um CLT bateu ponto no fim de semana (ex: plantão), contabiliza ponto real
          if (tevePonto) diasPontoReal++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'FIM_DE_SEMANA',
            recebeVr: false,
            trabalhou: tevePonto,
            label: d.dow === 6 ? 'Sábado' : 'Domingo',
            horarioPonto,
            isHomeOfficeEscala: false
          }
        }

        if (d.feriadoNome) {
          if (tevePonto) diasPontoReal++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'FERIADO',
            recebeVr: false,
            trabalhou: tevePonto,
            label: `Feriado: ${d.feriadoNome}`,
            horarioPonto,
            isHomeOfficeEscala: false
          }
        }

        // Checa ausências registradas (Férias, Day Off, Falta/Atestado)
        const emFerias = feriasUser.some(f =>
          (f.quinzena_1_inicio && f.quinzena_1_fim && d.data >= f.quinzena_1_inicio && d.data <= f.quinzena_1_fim) ||
          (f.quinzena_2_inicio && f.quinzena_2_fim && d.data >= f.quinzena_2_inicio && d.data <= f.quinzena_2_fim)
        )
        if (emFerias) {
          diasFerias++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'FERIAS',
            recebeVr: false,
            trabalhou: false,
            label: 'Férias',
            isHomeOfficeEscala
          }
        }

        const emDayOff = dayOffUser.some(o => o.data_solicitada === d.data)
        if (emDayOff) {
          diasDayOff++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'DAY_OFF',
            recebeVr: false,
            trabalhou: false,
            label: 'Day Off',
            isHomeOfficeEscala
          }
        }

        const emFalta = faltasUser.some(f =>
          f.data_falta_inicio && f.data_falta_fim && d.data >= f.data_falta_inicio && d.data <= f.data_falta_fim
        )
        if (emFalta) {
          diasFaltas++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'FALTA',
            recebeVr: false,
            trabalhou: false,
            label: 'Falta / Atestado',
            isHomeOfficeEscala
          }
        }

        // Checa Escala de Fim de Ano (Natal e Ano Novo — 100% Home Office ou Folga, SEM VR)
        if (considerarEscalaFimAno && (mes === 12 || mes === 1) && cfgFimAnoAtiva) {
          const naSemanaNatal = !!(cfgFimAnoAtiva.data_natal_inicio && cfgFimAnoAtiva.data_natal_fim && d.data >= cfgFimAnoAtiva.data_natal_inicio && d.data <= cfgFimAnoAtiva.data_natal_fim)
          const naSemanaAnoNovo = !!(cfgFimAnoAtiva.data_ano_novo_inicio && cfgFimAnoAtiva.data_ano_novo_fim && d.data >= cfgFimAnoAtiva.data_ano_novo_inicio && d.data <= cfgFimAnoAtiva.data_ano_novo_fim)

          if (naSemanaNatal || naSemanaAnoNovo) {
            // Se turma='natal': trabalha em Home Office no Natal e folga no Ano Novo
            // Se turma='ano_novo': folga no Natal e trabalha em Home Office no Ano Novo
            const isSemanaTrabalhadaHo =
              (turmaFimAno === 'natal' && naSemanaNatal) ||
              (turmaFimAno === 'ano_novo' && naSemanaAnoNovo)
            const isSemanaFolga =
              (turmaFimAno === 'natal' && naSemanaAnoNovo) ||
              (turmaFimAno === 'ano_novo' && naSemanaNatal)

            if (isSemanaFolga) {
              diasRecessoFolga++
              return {
                data: d.data,
                dia: d.dia,
                diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
                status: 'RECESSO_FOLGA',
                recebeVr: false,
                trabalhou: false,
                label: naSemanaNatal ? 'Folga Recesso (Natal)' : 'Folga Recesso (Ano Novo)',
                isHomeOfficeEscala: true
              }
            }

            if (isSemanaTrabalhadaHo) {
              if (tevePonto) diasPontoReal++
              // No modo ponto real para CLT, só conta trabalhado se bateu ponto (ou sempre no modo previsão/CNPJ)
              const contaTrab = !batePonto || modoCalculoClt === 'previsao' || tevePonto
              if (contaTrab) {
                diasTrabalhadosAuto++
                diasHomeOffice++
                diasRecessoHo++
              }
              return {
                data: d.data,
                dia: d.dia,
                diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
                status: 'RECESSO_HO',
                recebeVr: false, // Regra Mantran: recesso de fim de ano é 100% Home Office (sem VR)
                trabalhou: contaTrab,
                label: naSemanaNatal ? 'Recesso HO (Natal • Sem VR)' : 'Recesso HO (Ano Novo • Sem VR)',
                horarioPonto,
                isHomeOfficeEscala: true
              }
            }

            // Colaborador ainda sem turma definida no Fim de Ano: aplica recesso sem VR (Natal = HO, Ano Novo = Folga por padrão)
            if (naSemanaNatal) {
              if (tevePonto) diasPontoReal++
              const contaTrab = !batePonto || modoCalculoClt === 'previsao' || tevePonto
              if (contaTrab) {
                diasTrabalhadosAuto++
                diasHomeOffice++
                diasRecessoHo++
              }
              return {
                data: d.data,
                dia: d.dia,
                diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
                status: 'RECESSO_HO',
                recebeVr: false,
                trabalhou: contaTrab,
                label: 'Recesso Fim de Ano (HO • Sem VR)',
                horarioPonto,
                isHomeOfficeEscala: true
              }
            } else {
              diasRecessoFolga++
              return {
                data: d.data,
                dia: d.dia,
                diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
                status: 'RECESSO_FOLGA',
                recebeVr: false,
                trabalhou: false,
                label: 'Recesso Fim de Ano (Folga)',
                isHomeOfficeEscala: true
              }
            }
          }
        }

        // Dia útil normal sem ausência:
        if (batePonto && modoCalculoClt === 'ponto') {
          if (!tevePonto) {
            return {
              data: d.data,
              dia: d.dia,
              diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
              status: 'SEM_PONTO',
              recebeVr: false,
              trabalhou: false,
              label: 'Sem registro de ponto',
              isHomeOfficeEscala
            }
          }
          diasPontoReal++
          diasTrabalhadosAuto++
          if (isHomeOfficeEscala) {
            diasHomeOffice++
            const ganhaVr = !descontarHomeOffice
            if (ganhaVr) diasVrAuto++
            return {
              data: d.data,
              dia: d.dia,
              diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
              status: 'HOME_OFFICE',
              recebeVr: ganhaVr,
              trabalhou: true,
              label: ganhaVr ? 'Home Office (Com VR)' : 'Home Office (Sem VR)',
              horarioPonto,
              isHomeOfficeEscala: true
            }
          }
          diasVrAuto++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'PRESENCIAL_PONTO',
            recebeVr: true,
            trabalhou: true,
            label: 'Presencial (Ponto)',
            horarioPonto,
            isHomeOfficeEscala: false
          }
        }

        // CNPJ (não bate ponto) OU CLT no modo "Previsão do Mês":
        if (tevePonto) diasPontoReal++
        diasTrabalhadosAuto++
        if (isHomeOfficeEscala) {
          diasHomeOffice++
          const ganhaVr = !descontarHomeOffice
          if (ganhaVr) diasVrAuto++
          return {
            data: d.data,
            dia: d.dia,
            diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
            status: 'HOME_OFFICE',
            recebeVr: ganhaVr,
            trabalhou: true,
            label: ganhaVr ? 'Home Office (Com VR)' : 'Home Office (Sem VR)',
            horarioPonto,
            isHomeOfficeEscala: true
          }
        }

        diasVrAuto++
        return {
          data: d.data,
          dia: d.dia,
          diaSemanaLabel: DIAS_SEMANA_CURTO[d.dow],
          status: tevePonto ? 'PRESENCIAL_PONTO' : 'PRESENCIAL_PREVISTO',
          recebeVr: true,
          trabalhou: true,
          label: isCnpj ? 'Presencial (CNPJ)' : (tevePonto ? 'Presencial (Ponto)' : 'Presencial (Previsto)'),
          horarioPonto,
          isHomeOfficeEscala: false
        }
      })

      const ajuste = ajustesManuais[u.id]
      const diasVrFinal = ajuste?.diasVr !== undefined ? ajuste.diasVr : diasVrAuto
      const valorVrDiarioFinal = ajuste?.valorDiario !== undefined ? ajuste.valorDiario : valorVrDiario
      const totalVr = Number((diasVrFinal * valorVrDiarioFinal).toFixed(2))

      return {
        usuario: u,
        isCnpj,
        batePonto,
        modalidade,
        diasUteisMes: diasUteisTotalMes,
        diasTrabalhadosAuto,
        diasPontoReal,
        diasHomeOffice,
        diasRecessoHo,
        diasRecessoFolga,
        turmaFimAno,
        diasFerias,
        diasDayOff,
        diasFaltas,
        diasVrAuto,
        diasVrFinal,
        valorVrDiarioFinal,
        totalVr,
        temAjusteManual: !!(ajuste && (ajuste.diasVr !== undefined || ajuste.valorDiario !== undefined)),
        obsAjuste: ajuste?.obs,
        detalhesDias
      }
    })
  }, [
    usuarios,
    todasEscalas,
    escalasFimAnoMes,
    cfgFimAnoAtiva,
    considerarEscalaFimAno,
    mes,
    pontosPorUsuarioDia,
    todasFerias,
    todosDayOff,
    todasFaltas,
    diasDoMes,
    diasUteisTotalMes,
    modoCalculoClt,
    descontarHomeOffice,
    ajustesManuais,
    valorVrDiario
  ])

  // Lista filtrada
  const resumosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return resumosTodos.filter(r => {
      if (filtroUsuarioId !== 'TODOS' && r.usuario.id !== filtroUsuarioId) return false
      if (filtroVinculo === 'CLT' && r.isCnpj) return false
      if (filtroVinculo === 'CNPJ' && !r.isCnpj) return false
      if (q) {
        const matchNome = (r.usuario.nome || '').toLowerCase().includes(q)
        const matchCargo = (r.usuario.cargo || '').toLowerCase().includes(q)
        const matchPerfil = (r.usuario.perfil || '').toLowerCase().includes(q)
        if (!matchNome && !matchCargo && !matchPerfil) return false
      }
      return true
    })
  }, [resumosTodos, filtroUsuarioId, filtroVinculo, busca])

  // Se filtrou um único funcionário no dropdown, abre automaticamente o detalhe dia a dia dele
  const funcionarioDetalhe = useMemo(() => {
    if (filtroUsuarioId !== 'TODOS') {
      return resumosTodos.find(r => r.usuario.id === filtroUsuarioId) || null
    }
    if (detalheUsuarioId) {
      return resumosTodos.find(r => r.usuario.id === detalheUsuarioId) || null
    }
    return null
  }, [filtroUsuarioId, detalheUsuarioId, resumosTodos])

  // KPIs consolidados dos filtrados
  const totais = useMemo(() => {
    let clt = 0
    let cnpj = 0
    let totalDiasTrab = 0
    let totalDiasVr = 0
    let folhaVr = 0
    for (const r of resumosFiltrados) {
      if (r.isCnpj) cnpj++
      else clt++
      totalDiasTrab += r.diasTrabalhadosAuto
      totalDiasVr += r.diasVrFinal
      folhaVr += r.totalVr
    }
    return { clt, cnpj, totalDiasTrab, totalDiasVr, folhaVr }
  }, [resumosFiltrados])

  const mudarMes = (delta: number) => {
    let novoMes = mes + delta
    let novoAno = ano
    if (novoMes < 1) { novoMes = 12; novoAno-- }
    if (novoMes > 12) { novoMes = 1; novoAno++ }
    setMes(novoMes)
    setAno(novoAno)
    // Mês passado já fechado -> Ponto Real; mês atual ou futuro -> Previsão do Mês
    const ehMesPassado = novoAno < hoje.getFullYear() || (novoAno === hoje.getFullYear() && novoMes < hoje.getMonth() + 1)
    setModoCalculoClt(ehMesPassado ? 'ponto' : 'previsao')
  }

  const exportarExcel = () => {
    const linhas = resumosFiltrados.map(r => ({
      'Funcionário': r.usuario.nome,
      'Cargo': r.usuario.cargo || r.usuario.perfil || '',
      'Vínculo': r.isCnpj ? 'CNPJ (Sem ponto)' : 'CLT',
      'Data Admissão': formatDateBr(r.usuario.data_admissao) || '-',
      'Modalidade': r.modalidade,
      'Dias Úteis Mês': r.diasUteisMes,
      'Dias Trabalhados': r.diasTrabalhadosAuto,
      'Dias c/ Ponto': r.batePonto ? r.diasPontoReal : 'Não bate ponto',
      'Home Office': r.diasHomeOffice,
      'Recesso Fim de Ano (Folga)': r.diasRecessoFolga,
      'Férias': r.diasFerias,
      'Day Off': r.diasDayOff,
      'Faltas/Atestados': r.diasFaltas,
      'Dias VR (Presenciais)': r.diasVrFinal,
      'Valor Diário VR (R$)': r.valorVrDiarioFinal,
      'Total VR a Pagar (R$)': r.totalVr,
      'Ajuste Manual': r.temAjusteManual ? (r.obsAjuste || 'Sim') : 'Automático'
    }))

    linhas.push({
      'Funcionário': 'TOTAL GERAL',
      'Cargo': `${resumosFiltrados.length} funcionário(s)`,
      'Vínculo': `${totais.clt} CLT / ${totais.cnpj} CNPJ`,
      'Data Admissão': '',
      'Modalidade': '',
      'Dias Úteis Mês': diasUteisTotalMes,
      'Dias Trabalhados': totais.totalDiasTrab,
      'Dias c/ Ponto': '',
      'Home Office': resumosFiltrados.reduce((s, r) => s + r.diasHomeOffice, 0),
      'Recesso Fim de Ano (Folga)': resumosFiltrados.reduce((s, r) => s + r.diasRecessoFolga, 0),
      'Férias': resumosFiltrados.reduce((s, r) => s + r.diasFerias, 0),
      'Day Off': resumosFiltrados.reduce((s, r) => s + r.diasDayOff, 0),
      'Faltas/Atestados': resumosFiltrados.reduce((s, r) => s + r.diasFaltas, 0),
      'Dias VR (Presenciais)': totais.totalDiasVr,
      'Valor Diário VR (R$)': valorVrDiario,
      'Total VR a Pagar (R$)': Number(totais.folhaVr.toFixed(2)),
      'Ajuste Manual': ''
    })

    const ws = XLSX.utils.json_to_sheet(linhas)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, `VR_${MESES_NOMES[mes - 1]}_${ano}`)
    XLSX.writeFile(wb, `Controle_Dias_VR_${chaveComp}.xlsx`)
  }

  const abrirEdicaoManual = (r: ResumoFuncionarioMes) => {
    setEditandoFunc(r)
    setEditDataAdmissao(r.usuario.data_admissao ? String(r.usuario.data_admissao).slice(0, 10) : '')
    setEditDiasVr(String(r.diasVrFinal))
    setEditValorDiario(String(r.valorVrDiarioFinal))
    setEditObs(r.obsAjuste || '')
  }

  const confirmarEdicaoManual = async () => {
    if (!editandoFunc) return
    setSalvandoAjuste(true)
    try {
      const admissaoAnterior = editandoFunc.usuario.data_admissao ? String(editandoFunc.usuario.data_admissao).slice(0, 10) : ''
      const admissaoNova = editDataAdmissao.trim()
      const mudouAdmissao = admissaoNova !== admissaoAnterior

      if (mudouAdmissao && onAtualizarDataAdmissao) {
        await onAtualizarDataAdmissao(editandoFunc.usuario.id, admissaoNova || null)
      }

      const dVr = Math.max(0, Number(editDiasVr) || 0)
      const vDiario = Math.max(0, Number(editValorDiario) || 0)
      const alterouManualDias = dVr !== editandoFunc.diasVrFinal || vDiario !== editandoFunc.valorVrDiarioFinal || (editObs.trim() !== (editandoFunc.obsAjuste || ''))

      // Se alterou apenas a data de admissão (sem mexer nos campos manuais), deixa o cálculo automático recalcular
      if (mudouAdmissao && !alterouManualDias) {
        salvarAjusteManual(editandoFunc.usuario.id, null)
      } else if (alterouManualDias || editandoFunc.temAjusteManual) {
        salvarAjusteManual(editandoFunc.usuario.id, {
          diasVr: dVr,
          valorDiario: vDiario,
          obs: editObs.trim() || undefined
        })
      }

      setEditandoFunc(null)
    } catch (err: any) {
      alert('Erro ao salvar ajuste: ' + (err?.message || 'Erro desconhecido'))
    } finally {
      setSalvandoAjuste(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho + Seletor de Mês + Ações */}
      <div className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Utensils className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight flex items-center gap-2 flex-wrap">
                <span>Controle Mensal de Dias Trabalhados & VR</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  CLT + CNPJ
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Consulte os dias trabalhados, ausências e o valor de VR a pagar para cada funcionário no mês.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Navegador de Mês */}
            <div className="flex items-center bg-slate-900 border border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => mudarMes(-1)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                title="Mês anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-xs font-bold text-white min-w-[130px] text-center">
                {MESES_NOMES[mes - 1]} / {ano}
              </span>
              <button
                type="button"
                onClick={() => mudarMes(1)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                title="Próximo mês"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={exportarExcel}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              title="Exportar planilha consolidada de dias trabalhados e VR para o financeiro"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exportar Excel (VR)</span>
            </button>
          </div>
        </div>

        {/* Barra de Filtros e Parâmetros do VR */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-800/80">
          {/* Filtro por Funcionário */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Consultar Funcionário
            </label>
            <select
              value={filtroUsuarioId}
              onChange={e => {
                setFiltroUsuarioId(e.target.value)
                if (e.target.value === 'TODOS') setDetalheUsuarioId(null)
              }}
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-emerald-500"
            >
              <option value="TODOS">Todos os Funcionários ({resumosTodos.length})</option>
              {resumosTodos.map(r => (
                <option key={r.usuario.id} value={r.usuario.id}>
                  {r.usuario.nome} ({r.isCnpj ? 'CNPJ' : 'CLT'})
                </option>
              ))}
            </select>
          </div>

          {/* Vínculo */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Vínculo
            </label>
            <div className="grid grid-cols-3 bg-slate-900 border border-slate-700 rounded-xl p-1 text-xs font-bold">
              {(['TODOS', 'CLT', 'CNPJ'] as const).map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setFiltroVinculo(v)}
                  className={clsx(
                    'py-1 rounded-lg transition-colors cursor-pointer',
                    filtroVinculo === v
                      ? v === 'CNPJ'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  {v === 'TODOS' ? 'Todos' : v}
                </button>
              ))}
            </div>
          </div>

          {/* Base de cálculo CLT */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Base de Dias (CLT)
            </label>
            <select
              value={modoCalculoClt}
              onChange={e => setModoCalculoClt(e.target.value as 'ponto' | 'previsao')}
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-emerald-500"
            >
              <option value="ponto">Ponto Registrado (Real)</option>
              <option value="previsao">Previsão do Mês (Dias Úteis)</option>
            </select>
          </div>

          {/* Valor Diário do VR */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Valor Diário VR (R$)
            </label>
            <div className="relative">
              <DollarSign className="w-3.5 h-3.5 text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="number"
                step="0.50"
                min="0"
                value={valorVrDiario}
                onChange={e => setValorVrDiario(Math.max(0, Number(e.target.value) || 0))}
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-emerald-300 font-mono text-xs font-bold focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Busca rápida */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Pesquisar
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Nome ou cargo..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Toggles de Regras (Home Office + Escala Fim de Ano) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 text-[11px] text-slate-400 flex-wrap">
          <div className="flex items-center gap-4 flex-wrap">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={descontarHomeOffice}
                onChange={e => setDescontarHomeOffice(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
              />
              <span>
                <strong className="text-slate-200">Regra Mantran:</strong> descontar Home Office do VR
              </span>
            </label>

            {(mes === 12 || mes === 1) && (
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={considerarEscalaFimAno}
                  onChange={e => setConsiderarEscalaFimAno(e.target.checked)}
                  className="w-4 h-4 accent-rose-500 rounded cursor-pointer"
                />
                <span className="text-rose-200">
                  <strong>🎄 Escala Fim de Ano:</strong> descontar Natal/Ano Novo (HO + Folga sem VR)
                </span>
              </label>
            )}
          </div>
          <span className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5" />
            CNPJ não bate ponto: calculado por dias úteis menos ausências{descontarHomeOffice ? ', home office' : ''}{(mes === 12 || mes === 1) && considerarEscalaFimAno ? ' e recesso' : ''}.
          </span>
        </div>
      </div>

      {/* Cards de KPIs Consolidados */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-dark-card border border-slate-800 rounded-2xl p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Users2 className="w-3.5 h-3.5 text-blue-400" /> Colaboradores
          </span>
          <p className="text-2xl font-black text-white mt-1">{resumosFiltrados.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            <span className="text-emerald-400 font-bold">{totais.clt} CLT</span> • <span className="text-amber-300 font-bold">{totais.cnpj} CNPJ</span>
          </p>
        </div>

        <div className="bg-dark-card border border-slate-800 rounded-2xl p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-sky-400" /> Dias Úteis no Mês
          </span>
          <p className="text-2xl font-black text-white mt-1">{diasUteisTotalMes}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {MESES_NOMES[mes - 1]}/{ano} (sem sáb/dom/feriados)
          </p>
        </div>

        <div className="bg-dark-card border border-slate-800 rounded-2xl p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-teal-400" /> Total Dias VR
          </span>
          <p className="text-2xl font-black text-teal-300 mt-1">{totais.totalDiasVr}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            de {totais.totalDiasTrab} dias trabalhados ({formatMoeda(valorVrDiario)}/dia)
          </p>
        </div>

        <div className="bg-gradient-to-br from-emerald-500/15 via-dark-card to-dark-card border border-emerald-500/30 rounded-2xl p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 text-emerald-400" /> Total VR a Pagar
          </span>
          <p className="text-2xl font-black text-emerald-400 font-mono mt-1">
            {formatMoeda(totais.folhaVr)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Competência {MESES_NOMES[mes - 1]}/{ano}
          </p>
        </div>
      </div>

      {/* Tabela Consolidada por Funcionário */}
      <div className="bg-dark-card border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>Demonstrativo por Funcionário — {MESES_NOMES[mes - 1]}/{ano}</span>
              {carregandoPontos && (
                <span className="text-[11px] text-emerald-400 animate-pulse font-medium">
                  Carregando registros de ponto...
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-400">
              Clique em qualquer funcionário para abrir o espelho dia a dia do mês.
            </p>
          </div>
          <span className="text-[11px] text-slate-400">
            Exibindo <strong className="text-white">{resumosFiltrados.length}</strong> funcionário(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900/90 border-b border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-3 px-4">Funcionário</th>
                <th className="py-3 px-3 text-center">Vínculo</th>
                <th className="py-3 px-3 text-center">Modalidade</th>
                <th className="py-3 px-3 text-center">Dias Trab.</th>
                <th className="py-3 px-3 text-center">Home Office</th>
                <th className="py-3 px-3 text-center">Ausências</th>
                <th className="py-3 px-3 text-center">Dias VR</th>
                <th className="py-3 px-3 text-right">VR Diário</th>
                <th className="py-3 px-4 text-right">Total VR a Pagar</th>
                <th className="py-3 px-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {resumosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400">
                    Nenhum funcionário encontrado para os filtros aplicados.
                  </td>
                </tr>
              ) : (
                resumosFiltrados.map(r => {
                  const totalAusencias = r.diasFerias + r.diasDayOff + r.diasFaltas + r.diasRecessoFolga
                  const isSelected = funcionarioDetalhe?.usuario.id === r.usuario.id
                  return (
                    <tr
                      key={r.usuario.id}
                      onClick={() => setDetalheUsuarioId(isSelected ? null : r.usuario.id)}
                      className={clsx(
                        'transition-colors cursor-pointer',
                        isSelected ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                      )}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-white uppercase overflow-hidden shrink-0">
                            {r.usuario.foto_url ? (
                              <img src={r.usuario.foto_url} alt={r.usuario.nome} className="w-full h-full object-cover" />
                            ) : (
                              (r.usuario.nome || '?').charAt(0)
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{r.usuario.nome}</p>
                            <p className="text-[10px] text-slate-400 truncate flex items-center gap-1.5 flex-wrap">
                              <span>{r.usuario.cargo || r.usuario.perfil}</span>
                              {r.usuario.data_admissao && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono font-bold">
                                  Início: {formatDateBr(r.usuario.data_admissao)}
                                </span>
                              )}
                              {considerarEscalaFimAno && (mes === 12 || mes === 1) && r.turmaFimAno && (
                                <span
                                  className={clsx(
                                    'text-[9px] px-1.5 py-0.2 rounded border font-bold',
                                    r.turmaFimAno === 'natal'
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                      : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                                  )}
                                  title={
                                    r.turmaFimAno === 'natal'
                                      ? 'Trabalha em Home Office no Natal e folga no Ano Novo'
                                      : 'Folga no Natal e trabalha em Home Office no Ano Novo'
                                  }
                                >
                                  {r.turmaFimAno === 'natal' ? '🎄 HO Natal / Folga Ano Novo' : '🎆 Folga Natal / HO Ano Novo'}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        {r.isCnpj ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold whitespace-nowrap">
                            CNPJ · sem ponto
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                            CLT
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-semibold whitespace-nowrap">
                          {r.modalidade}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span className="font-mono font-bold text-white text-sm">
                          {r.diasTrabalhadosAuto}
                        </span>
                        <span className="block text-[10px] text-slate-500">
                          {r.batePonto
                            ? (modoCalculoClt === 'ponto' ? 'pelo ponto' : `${r.diasPontoReal} ponto`)
                            : 'dias úteis'}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center">
                        {r.diasHomeOffice > 0 ? (
                          <div className="flex flex-col items-center">
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono font-bold text-[11px]"
                              title={
                                r.diasRecessoHo > 0
                                  ? `Home Office semanal: ${r.diasHomeOffice - r.diasRecessoHo}d | Recesso Fim de Ano (HO): ${r.diasRecessoHo}d`
                                  : `Home Office semanal: ${r.diasHomeOffice}d`
                              }
                            >
                              <Home className="w-3 h-3" /> {r.diasHomeOffice}d
                            </span>
                            {r.diasRecessoHo > 0 && (
                              <span className="text-[9px] text-slate-400 mt-0.5 whitespace-nowrap">
                                {r.diasHomeOffice - r.diasRecessoHo > 0
                                  ? `${r.diasHomeOffice - r.diasRecessoHo} sem. + ${r.diasRecessoHo} 🎄`
                                  : `${r.diasRecessoHo} recesso 🎄`}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center">
                        {totalAusencias > 0 ? (
                          <div className="flex items-center justify-center gap-1 flex-wrap">
                            {r.diasRecessoFolga > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-bold" title="Folga Escala Fim de Ano (Natal/Ano Novo)">
                                🎄 {r.diasRecessoFolga}
                              </span>
                            )}
                            {r.diasFerias > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-bold" title="Dias de Férias">
                                🌴 {r.diasFerias}
                              </span>
                            )}
                            {r.diasDayOff > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 text-[10px] font-bold" title="Day Off">
                                🎁 {r.diasDayOff}
                              </span>
                            )}
                            {r.diasFaltas > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px] font-bold" title="Faltas / Atestados">
                                📄 {r.diasFaltas}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">0</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span className={clsx(
                          'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-mono font-black text-xs border',
                          r.temAjusteManual
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                            : 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                        )}>
                          {r.diasVrFinal} d
                        </span>
                        {r.temAjusteManual && (
                          <span className="block text-[9px] text-amber-400 font-bold mt-0.5">Ajustado</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono text-slate-300">
                        {formatMoeda(r.valorVrDiarioFinal)}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <span className="font-mono font-black text-sm text-emerald-400">
                          {formatMoeda(r.totalVr)}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => abrirEdicaoManual(r)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title="Ajustar manualmente dias ou valor de VR deste funcionário neste mês"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Ajustar</span>
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
            {resumosFiltrados.length > 0 && (
              <tfoot className="bg-slate-900/95 border-t-2 border-slate-700 font-bold text-xs">
                <tr>
                  <td colSpan={3} className="py-3.5 px-4 text-white uppercase tracking-wider">
                    Total Consolidado ({resumosFiltrados.length} funcionários)
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-white">{totais.totalDiasTrab}</td>
                  <td className="py-3.5 px-3 text-center font-mono text-cyan-300">
                    {resumosFiltrados.reduce((s, r) => s + r.diasHomeOffice, 0)}d
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-slate-400">
                    {resumosFiltrados.reduce((s, r) => s + r.diasFerias + r.diasDayOff + r.diasFaltas + r.diasRecessoFolga, 0)}d
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-teal-300 text-sm font-black">
                    {totais.totalDiasVr} d
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono text-slate-400">
                    {formatMoeda(valorVrDiario)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-emerald-400 text-base font-black">
                    {formatMoeda(totais.folhaVr)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Painel Detalhado Dia a Dia do Funcionário Selecionado */}
      {funcionarioDetalhe && (
        <div className="bg-dark-card border border-emerald-500/30 rounded-2xl p-5 shadow-xl space-y-4 animate-in fade-in duration-150">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 font-black uppercase overflow-hidden">
                {funcionarioDetalhe.usuario.foto_url ? (
                  <img src={funcionarioDetalhe.usuario.foto_url} alt={funcionarioDetalhe.usuario.nome} className="w-full h-full object-cover" />
                ) : (
                  funcionarioDetalhe.usuario.nome.charAt(0)
                )}
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2 flex-wrap">
                  <span>Espelho Mensal: {funcionarioDetalhe.usuario.nome}</span>
                  <span className={clsx(
                    'text-[10px] px-2 py-0.5 rounded-full font-bold border',
                    funcionarioDetalhe.isCnpj
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  )}>
                    {funcionarioDetalhe.isCnpj ? 'CNPJ · sem ponto' : 'CLT · bate ponto'}
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  {MESES_NOMES[mes - 1]}/{ano} • {funcionarioDetalhe.diasTrabalhadosAuto} dia(s) trabalhado(s) •{' '}
                  <strong className="text-emerald-400">
                    {funcionarioDetalhe.diasVrFinal} dia(s) VR × {formatMoeda(funcionarioDetalhe.valorVrDiarioFinal)} = {formatMoeda(funcionarioDetalhe.totalVr)}
                  </strong>
                </p>
              </div>
            </div>

            {filtroUsuarioId === 'TODOS' && (
              <button
                type="button"
                onClick={() => setDetalheUsuarioId(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer self-end sm:self-auto"
                title="Fechar detalhamento"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Legenda rápida */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-emerald-500/40 border border-emerald-400" /> Presencial (Com VR)</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-cyan-500/30 border border-cyan-400" /> Home Office / Recesso HO</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-pink-500/30 border border-pink-400" /> Folga Recesso Fim de Ano</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-amber-500/30 border border-amber-400" /> Férias</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-purple-500/30 border border-purple-400" /> Day Off</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-rose-500/30 border border-rose-400" /> Falta/Atestado</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-sky-500/30 border border-sky-400" /> Feriado</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-slate-800 border border-slate-700" /> Sem Ponto / Antes Admissão</span>
          </div>

          {/* Grade dia a dia (Segunda a Sexta, iniciando pela coluna de Segunda-feira) */}
          {(() => {
            const diasSegSex = funcionarioDetalhe.detalhesDias.filter(
              d => d.diaSemanaLabel !== 'Sáb' && d.diaSemanaLabel !== 'Dom'
            )
            const primeiroDow = diasSegSex.length > 0
              ? Math.max(1, DIAS_SEMANA_CURTO.indexOf(diasSegSex[0].diaSemanaLabel))
              : 1
            const vaziosInicio = primeiroDow - 1 // 0 para Seg, 1 para Ter, ..., 4 para Sex
            const totalCelulas = vaziosInicio + diasSegSex.length
            const vaziosFim = (5 - (totalCelulas % 5)) % 5

            return (
              <div className="overflow-x-auto">
                <div className="min-w-[580px] space-y-2">
                  {/* Cabeçalho fixo Segunda a Sexta */}
                  <div className="grid grid-cols-5 gap-2">
                    {['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'].map(diaNome => (
                      <div
                        key={diaNome}
                        className="text-center py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-400"
                      >
                        {diaNome}
                      </div>
                    ))}
                  </div>

                  {/* Células alinhadas de Segunda a Sexta */}
                  <div className="grid grid-cols-5 gap-2">
                    {Array.from({ length: vaziosInicio }).map((_, idx) => (
                      <div
                        key={`empty-start-${idx}`}
                        className="p-2.5 rounded-xl border border-dashed border-slate-800/60 bg-slate-950/30 min-h-[76px]"
                      />
                    ))}

                    {diasSegSex.map(d => {
                      const cardCls =
                        d.status === 'PRESENCIAL_PONTO' || d.status === 'PRESENCIAL_PREVISTO'
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                          : d.status === 'HOME_OFFICE' || d.status === 'RECESSO_HO'
                            ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-200'
                            : d.status === 'RECESSO_FOLGA'
                              ? 'bg-pink-500/15 border-pink-500/40 text-pink-200'
                              : d.status === 'FERIAS'
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                                : d.status === 'DAY_OFF'
                                  ? 'bg-purple-500/15 border-purple-500/40 text-purple-200'
                                  : d.status === 'FALTA'
                                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                    : d.status === 'FERIADO'
                                      ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                                      : 'bg-slate-900/60 border-slate-800 text-slate-500'

                      return (
                        <div key={d.data} className={clsx('p-2.5 rounded-xl border text-[11px] space-y-1 min-h-[76px]', cardCls)}>
                          <div className="flex items-center justify-between">
                            <span className="font-black font-mono text-xs text-white">
                              {String(d.dia).padStart(2, '0')}
                            </span>
                            <span className="text-[10px] opacity-80 font-semibold">{d.diaSemanaLabel}</span>
                          </div>
                          <p className="text-[10px] font-bold leading-tight truncate" title={d.label}>
                            {d.label}
                          </p>
                          {d.horarioPonto && (
                            <p className="text-[9px] font-mono opacity-90 flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5 shrink-0" /> {d.horarioPonto}
                            </p>
                          )}
                          {d.recebeVr && (
                            <span className="inline-block text-[9px] font-black px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300">
                              + VR
                            </span>
                          )}
                        </div>
                      )
                    })}

                    {Array.from({ length: vaziosFim }).map((_, idx) => (
                      <div
                        key={`empty-end-${idx}`}
                        className="p-2.5 rounded-xl border border-dashed border-slate-800/60 bg-slate-950/30 min-h-[76px]"
                      />
                    ))}
                  </div>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* Modal de Ajuste Manual do VR de um Funcionário */}
      {editandoFunc && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setEditandoFunc(null)}
        >
          <div
            className="bg-dark-card border border-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-900/60">
              <div>
                <h3 className="text-sm font-bold text-white">Ajustar VR — {editandoFunc.usuario.nome}</h3>
                <p className="text-[11px] text-slate-400">
                  {MESES_NOMES[mes - 1]}/{ano} • Automático: {editandoFunc.diasVrAuto} dias
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditandoFunc(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Data de Início / Admissão na Mantran */}
              <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 space-y-1.5">
                <label className="block text-[11px] font-bold text-sky-300 uppercase tracking-wider">
                  Data de Início na Mantran (Admissão)
                </label>
                <input
                  type="date"
                  value={editDataAdmissao}
                  onChange={e => setEditDataAdmissao(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-xs font-bold focus:outline-none focus:border-sky-500"
                />
                <p className="text-[10px] text-slate-400">
                  Dias anteriores a esta data não serão contabilizados nos dias trabalhados nem no VR.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                    Dias de VR
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="31"
                    value={editDiasVr}
                    onChange={e => setEditDiasVr(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-sm font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                    Valor Diário (R$)
                  </label>
                  <input
                    type="number"
                    step="0.50"
                    min="0"
                    value={editValorDiario}
                    onChange={e => setEditValorDiario(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-emerald-300 font-mono text-sm font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-200">Total VR Calculado</span>
                <span className="text-lg font-black font-mono text-emerald-400">
                  {formatMoeda((Number(editDiasVr) || 0) * (Number(editValorDiario) || 0))}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  value={editObs}
                  onChange={e => setEditObs(e.target.value)}
                  placeholder="Ex: Trabalhou presencial extra no dia 10"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 p-4 border-t border-slate-800 bg-slate-900/40">
              {editandoFunc.temAjusteManual ? (
                <button
                  type="button"
                  onClick={() => {
                    salvarAjusteManual(editandoFunc.usuario.id, null)
                    setEditandoFunc(null)
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Voltar ao Automático</span>
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditandoFunc(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmarEdicaoManual}
                  disabled={salvandoAjuste}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{salvandoAjuste ? 'Salvando...' : 'Salvar Ajuste'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
