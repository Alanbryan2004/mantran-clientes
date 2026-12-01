import { useState, useEffect, useMemo } from 'react'
import { 
  Palmtree, 
  FileText, 
  Calendar, 
  Plus, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  AlertCircle, 
  Upload, 
  Download, 
  Shield, 
  Sparkles, 
  Send, 
  Paperclip, 
  Check, 
  X, 
  Laptop, 
  Users2, 
  Home, 
  Activity, 
  ArrowRight, 
  MapPin, 
  Settings, 
  PhoneCall, 
  DollarSign,
  Edit3,
  Trash2,
  Timer,
  Camera,
  Loader2,
  Gift,
  Cake,
  PartyPopper,
  Mail,
  Building2,
  UserCheck,
  ChevronRight,
  ChevronLeft,
  CalendarDays,
  Search,
  Filter,
  TreePine,
  Utensils
} from 'lucide-react'
import { 
  api, 
  type SolicitacaoFerias, 
  type FaltaAtestado, 
  type EscalaHomeOffice,
  type PlantaoTecnico,
  type UsuarioSistema,
  type RegistroPonto,
  type TipoPonto,
  type JornadaTrabalho,
  type SolicitacaoDayOff,
  type EscalaFimAno,
  type ConfigEscalaFimAno
} from '../lib/api'
import { getLoggedUser, isAdminUser, updateLoggedUserFoto, updateLoggedUserDataNascimento, updateLoggedUserEmails, updateLoggedUserAssinatura } from '../lib/auth'
import { ControlePontoModal } from '../components/ControlePontoModal'
import { HistoricoPontoColaboradorModal } from '../components/HistoricoPontoColaboradorModal'
import { FeriasDatePicker, type FeriasBloqueioPeriodo } from '../components/FeriasDatePicker'
import { ControleMensalVrView } from '../components/ControleMensalVrView'
import { calcularBancoHoras, formatSaldo } from '../lib/bancoHoras'
import clsx from 'clsx'

const NOMES_MESES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]

function formatarMesAnoPt(mesChave: string): string {
  if (!mesChave || mesChave === 'todos') return 'Todos os Meses'
  const partes = mesChave.split('-')
  if (partes.length < 2) return mesChave
  const ano = partes[0]
  const mesNum = parseInt(partes[1], 10)
  const nome = NOMES_MESES_PT[mesNum - 1] || partes[1]
  return `${nome} de ${ano}`
}

function formatarMesAnoCurtoPt(mesChave: string): string {
  if (!mesChave || mesChave === 'todos') return 'Todos'
  const partes = mesChave.split('-')
  if (partes.length < 2) return mesChave
  const ano = partes[0]
  const mesNum = parseInt(partes[1], 10)
  const nome = NOMES_MESES_PT[mesNum - 1] || partes[1]
  return `${nome.substring(0, 3)}/${ano}`
}

export function RH() {
  const user = getLoggedUser()
  const isAdmin = isAdminUser()
  const isGestorRh = isAdmin || user?.perfil?.trim().toLowerCase() === 'rh'
  const isTecnico = user?.perfil?.trim().toLowerCase() === 'tecnico' || user?.perfil?.trim().toLowerCase() === 'administrador'

  // Abas de navegação:
  // Se for Gestor/Admin: 'dashboard' | 'plantoes_equipe' | 'ferias_equipe' | 'dayoff_equipe' | 'home_office_equipe' | 'faltas_equipe' | 'ponto_equipe' | 'jornada_equipe' | 'equipe_dossie' | 'gestao_aprovacoes'
  // Se for Colaborador: 'minhas_ferias' | 'meu_day_off' | 'meus_plantoes' | 'meu_home_office' | 'minhas_faltas'
  const [tab, setTab] = useState<string>(isGestorRh ? 'dashboard' : 'minhas_ferias')
  const [loading, setLoading] = useState(true)

  // Listas de dados
  const [usuarios, setUsuarios] = useState<UsuarioSistema[]>([])
  const [todasFeriasEquipe, setTodasFeriasEquipe] = useState<SolicitacaoFerias[]>([])
  const [todasDayOffEquipe, setTodasDayOffEquipe] = useState<SolicitacaoDayOff[]>([])
  const [todasFaltasEquipe, setTodasFaltasEquipe] = useState<FaltaAtestado[]>([])
  const [todasEscalasEquipe, setTodasEscalasEquipe] = useState<EscalaHomeOffice[]>([])
  const [todosPlantoesEquipe, setTodosPlantoesEquipe] = useState<PlantaoTecnico[]>([])
  const [todosPontosEquipe, setTodosPontosEquipe] = useState<RegistroPonto[]>([])
  const [todasJornadasEquipe, setTodasJornadasEquipe] = useState<JornadaTrabalho[]>([])

  // Data selecionada na aba de Ponto (padrão: hoje no fuso local)
  const [pontoDataSelecionada, setPontoDataSelecionada] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })

  // Modal de Histórico de Ponto do Colaborador (dividido por mês)
  const [colaboradorHistoricoPonto, setColaboradorHistoricoPonto] = useState<{
    usuarioId: string
    usuarioNome: string
    fotoUrl?: string | null
    cargo?: string | null
  } | null>(null)

  // Filtros & Buscas
  const [anoVigencia, setAnoVigencia] = useState(new Date().getFullYear())
  const [mesFiltroFaltas, setMesFiltroFaltas] = useState<string>('todos')
  const [buscaColaboradorFaltas, setBuscaColaboradorFaltas] = useState<string>('')
  const [mesFiltroMinhasFaltas, setMesFiltroMinhasFaltas] = useState<string>('todos')

  // Modal Solicitar / Editar Férias
  const [isFeriasModalOpen, setIsFeriasModalOpen] = useState(false)
  const [editingFeriasId, setEditingFeriasId] = useState<string | null>(null)
  const [feriasUsuarioId, setFeriasUsuarioId] = useState('')
  const [feriasUsuarioNome, setFeriasUsuarioNome] = useState('')
  const [q1Inicio, setQ1Inicio] = useState('')
  const [q1Fim, setQ1Fim] = useState('')
  const [q2Inicio, setQ2Inicio] = useState('')
  const [q2Fim, setQ2Fim] = useState('')
  const [feriasObs, setFeriasObs] = useState('')
  const [salvandoFerias, setSalvandoFerias] = useState(false)

  // Modal Solicitar / Editar Day Off (Folga de Aniversário)
  const [isDayOffModalOpen, setIsDayOffModalOpen] = useState(false)
  const [editingDayOffId, setEditingDayOffId] = useState<string | null>(null)
  const [dayOffUsuarioId, setDayOffUsuarioId] = useState('')
  const [dayOffUsuarioNome, setDayOffUsuarioNome] = useState('')
  const [dayOffDataNascimento, setDayOffDataNascimento] = useState('')
  const [dayOffDataSolicitada, setDayOffDataSolicitada] = useState('')
  const [dayOffObs, setDayOffObs] = useState('')
  const [salvandoDayOff, setSalvandoDayOff] = useState(false)
  const [salvandoDataNascModal, setSalvandoDataNascModal] = useState(false)

  // Modal Comunicar Falta / Enviar Atestado
  const [isFaltaModalOpen, setIsFaltaModalOpen] = useState(false)
  const [editingFaltaId, setEditingFaltaId] = useState<string | null>(null)
  const [faltaUsuarioId, setFaltaUsuarioId] = useState('')
  const [faltaUsuarioNome, setFaltaUsuarioNome] = useState('')
  const [faltaInicio, setFaltaInicio] = useState('')
  const [faltaFim, setFaltaFim] = useState('')
  const [motivoFalta, setMotivoFalta] = useState('Doença / Atestado Médico')
  const [descricaoFalta, setDescricaoFalta] = useState('')
  const [arquivoNome, setArquivoNome] = useState('')
  const [arquivoUrl, setArquivoUrl] = useState('')
  const [arquivoTipo, setArquivoTipo] = useState('')
  const [salvandoFalta, setSalvandoFalta] = useState(false)

  // Modal / Edição de Home Office
  const [isHomeOfficeModalOpen, setIsHomeOfficeModalOpen] = useState(false)
  const [editingHomeOffice, setEditingHomeOffice] = useState<{
    usuario_id: string
    usuario_nome: string
    modalidade: 'Híbrido' | '100% Presencial' | '100% Remoto'
    segunda: boolean
    terca: boolean
    quarta: boolean
    quinta: boolean
    sexta: boolean
    sabado: boolean
    observacoes: string
  } | null>(null)
  const [salvandoHomeOffice, setSalvandoHomeOffice] = useState(false)

  // Modal Informar / Cadastrar Plantão de Final de Semana
  const [isPlantaoModalOpen, setIsPlantaoModalOpen] = useState(false)
  const [plantaoTecnicoId, setPlantaoTecnicoId] = useState('')
  const [plantaoTecnicoNome, setPlantaoTecnicoNome] = useState('')
  const [plantaoDataInicio, setPlantaoDataInicio] = useState('')
  const [plantaoDataFim, setPlantaoDataFim] = useState('')
  const [plantaoValor, setPlantaoValor] = useState<number | ''>('')
  const [plantaoObs, setPlantaoObs] = useState('')
  const [salvandoPlantao, setSalvandoPlantao] = useState(false)

  // Modal Pagamento / Avaliação de Plantão pelo RH
  const [plantaoPagamentoItem, setPlantaoPagamentoItem] = useState<PlantaoTecnico | null>(null)
  const [pagamentoStatus, setPagamentoStatus] = useState<'Pendente' | 'Aprovado' | 'Pago'>('Pago')
  const [pagamentoValor, setPagamentoValor] = useState<number | ''>('')
  const [pagamentoObs, setPagamentoObs] = useState('')
  const [salvandoPagamentoPlantao, setSalvandoPagamentoPlantao] = useState(false)

  // Modal Avaliação Férias/Day Off/Faltas RH (Admin)
  const [itemAvaliacao, setItemAvaliacao] = useState<{ type: 'ferias' | 'falta' | 'dayoff'; item: any } | null>(null)
  const [statusAvaliacao, setStatusAvaliacao] = useState<string>('Aprovado')
  const [respostaRh, setRespostaRh] = useState('')
  const [salvandoAvaliacao, setSalvandoAvaliacao] = useState(false)

  // Visualizador de Atestado
  const [previewAtestado, setPreviewAtestado] = useState<FaltaAtestado | null>(null)

  // Foto (avatar) do usuário logado
  const [minhaFoto, setMinhaFoto] = useState<string | null>(user?.foto_url || null)
  const [salvandoFoto, setSalvandoFoto] = useState(false)

  // Modal de Controle de Ponto
  const [isPontoModalOpen, setIsPontoModalOpen] = useState(false)

  // Correção de ponto (Admin/RH): ajustar o horário de um marco de um colaborador
  const [correcaoPonto, setCorrecaoPonto] = useState<{
    usuarioId: string
    usuarioNome: string
    tipo: TipoPonto
    data: string
    hora: string
  } | null>(null)
  const [salvandoCorrecaoPonto, setSalvandoCorrecaoPonto] = useState(false)

  // Modal de Funcionários (lista) e resumo de um funcionário
  const [isFuncionariosModalOpen, setIsFuncionariosModalOpen] = useState(false)
  const [funcionarioResumo, setFuncionarioResumo] = useState<UsuarioSistema | null>(null)
  const [isEditandoFuncionario, setIsEditandoFuncionario] = useState(false)
  const [editFuncDataNasc, setEditFuncDataNasc] = useState('')
  const [editFuncDataAdmissao, setEditFuncDataAdmissao] = useState('')
  const [editFuncEmailCorp, setEditFuncEmailCorp] = useState('')
  const [editFuncEmailPessoal, setEditFuncEmailPessoal] = useState('')
  const [editFuncNome, setEditFuncNome] = useState('')
  const [editFuncCargo, setEditFuncCargo] = useState('')
  const [editFuncTelEmp, setEditFuncTelEmp] = useState('')
  const [editFuncTelPart, setEditFuncTelPart] = useState('')
  const [editFuncTipoVinculo, setEditFuncTipoVinculo] = useState<'CLT' | 'CNPJ'>('CLT')
  const [editFuncRegistraPonto, setEditFuncRegistraPonto] = useState(true)
  const [salvandoFuncionarioDados, setSalvandoFuncionarioDados] = useState(false)

  // Modal de Jornada de Trabalho (edição pelo RH)
  const [editingJornada, setEditingJornada] = useState<{
    usuario_id: string
    usuario_nome: string
    segunda: boolean
    terca: boolean
    quarta: boolean
    quinta: boolean
    sexta: boolean
    sabado: boolean
    domingo: boolean
    hora_entrada: string
    hora_saida: string
    almoco_inicio: string
    almoco_fim: string
    observacoes: string
  } | null>(null)
  const [salvandoJornada, setSalvandoJornada] = useState(false)

  // --- ESCALA DE FIM DE ANO (NATAL & ANO NOVO) & CONTROLE DE VR DE DEZEMBRO ---
  const [anoEscalaFimAno, setAnoEscalaFimAno] = useState<number>(new Date().getFullYear())
  const [todasEscalasFimAno, setTodasEscalasFimAno] = useState<EscalaFimAno[]>([])
  const [configEscalaFimAno, setConfigEscalaFimAno] = useState<ConfigEscalaFimAno>(() => api.getConfigEscalaFimAno(new Date().getFullYear()))
  const [carregandoEscalaFimAno, setCarregandoEscalaFimAno] = useState(false)
  const [buscaEscalaFimAno, setBuscaEscalaFimAno] = useState('')
  const [filtroTurmaEscala, setFiltroTurmaEscala] = useState<'todos' | 'natal' | 'ano_novo' | 'sem_escala'>('todos')

  // Modais de Escala Fim de Ano
  const [isEscalaModalOpen, setIsEscalaModalOpen] = useState(false)
  const [editingEscalaId, setEditingEscalaId] = useState<string | null>(null)
  const [escalaUsuarioId, setEscalaUsuarioId] = useState('')
  const [escalaUsuarioNome, setEscalaUsuarioNome] = useState('')
  const [escalaTurma, setEscalaTurma] = useState<'natal' | 'ano_novo'>('natal')
  const [escalaRegime, setEscalaRegime] = useState('Home Office')
  const [escalaDiasTrabalhados, setEscalaDiasTrabalhados] = useState(12)
  const [escalaDiasFolga, setEscalaDiasFolga] = useState(10)
  const [escalaValorVrDiario, setEscalaValorVrDiario] = useState(30)
  const [escalaTotalVr, setEscalaTotalVr] = useState(360)
  const [escalaObs, setEscalaObs] = useState('')
  const [salvandoEscala, setSalvandoEscala] = useState(false)

  // Modal de Configuração de Parâmetros e VR
  const [isConfigEscalaModalOpen, setIsConfigEscalaModalOpen] = useState(false)
  const [configNatalInicio, setConfigNatalInicio] = useState('')
  const [configNatalFim, setConfigNatalFim] = useState('')
  const [configAnoNovoInicio, setConfigAnoNovoInicio] = useState('')
  const [configAnoNovoFim, setConfigAnoNovoFim] = useState('')
  const [configDiasUteisMes, setConfigDiasUteisMes] = useState(22)
  const [configDiasHomeOfficeRecesso, setConfigDiasHomeOfficeRecesso] = useState(5)
  const [configDiasFolgaRecesso, setConfigDiasFolgaRecesso] = useState(5)
  const [configValorVrDiario, setConfigValorVrDiario] = useState(30)
  const [configRecalcularTodos, setConfigRecalcularTodos] = useState(true)
  const [salvandoConfigEscala, setSalvandoConfigEscala] = useState(false)

  const carregarEscalaFimAno = async (ano: number) => {
    setCarregandoEscalaFimAno(true)
    try {
      const cfg = api.getConfigEscalaFimAno(ano)
      setConfigEscalaFimAno(cfg)
      const list = await api.getEscalaFimAno(ano)
      setTodasEscalasFimAno(list)
    } catch (err) {
      console.error('Erro ao carregar escala fim de ano:', err)
    } finally {
      setCarregandoEscalaFimAno(false)
    }
  }

  useEffect(() => {
    carregarEscalaFimAno(anoEscalaFimAno)
  }, [anoEscalaFimAno])

  const handleAbrirModalEscala = (item?: EscalaFimAno, defaultUserId?: string) => {
    const cfg = configEscalaFimAno
    const deducaoRecesso = (cfg.dias_home_office_recesso ?? 5) + (cfg.dias_folga_recesso ?? 5)
    const diasTrabPadrao = Math.max(1, (cfg.dias_uteis_mes || 22) - deducaoRecesso)
    const diasFolgaPadrao = deducaoRecesso
    const valorVrPadrao = cfg.valor_vr_diario_padrao || 30

    if (item) {
      setEditingEscalaId(item.id)
      setEscalaUsuarioId(item.usuario_id)
      setEscalaUsuarioNome(item.usuario_nome)
      setEscalaTurma(item.turma)
      setEscalaRegime(item.regime || 'Home Office')
      setEscalaDiasTrabalhados(item.dias_trabalhados ?? diasTrabPadrao)
      setEscalaDiasFolga(item.dias_folga ?? diasFolgaPadrao)
      setEscalaValorVrDiario(item.valor_vr_diario ?? valorVrPadrao)
      setEscalaTotalVr(item.total_vr ?? ((item.dias_trabalhados ?? diasTrabPadrao) * (item.valor_vr_diario ?? valorVrPadrao)))
      setEscalaObs(item.observacoes || '')
    } else {
      setEditingEscalaId(null)
      const u = defaultUserId ? usuarios.find(usr => usr.id === defaultUserId) : usuarios[0]
      setEscalaUsuarioId(u?.id || '')
      setEscalaUsuarioNome(u?.nome || '')
      setEscalaTurma('natal')
      setEscalaRegime('Home Office')
      setEscalaDiasTrabalhados(diasTrabPadrao)
      setEscalaDiasFolga(diasFolgaPadrao)
      setEscalaValorVrDiario(valorVrPadrao)
      setEscalaTotalVr(diasTrabPadrao * valorVrPadrao)
      setEscalaObs('')
    }
    setIsEscalaModalOpen(true)
  }

  const handleSalvarEscala = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!escalaUsuarioId) {
      alert('Selecione o colaborador.')
      return
    }

    const u = usuarios.find(usr => usr.id === escalaUsuarioId)
    const nome = escalaUsuarioNome || u?.nome || 'Colaborador'
    const totalCalc = Number(escalaDiasTrabalhados) * Number(escalaValorVrDiario)

    setSalvandoEscala(true)
    try {
      const payload: Partial<EscalaFimAno> = {
        id: editingEscalaId || undefined,
        ano: anoEscalaFimAno,
        usuario_id: escalaUsuarioId,
        usuario_nome: nome,
        turma: escalaTurma,
        regime: escalaRegime || 'Home Office',
        dias_trabalhados: Number(escalaDiasTrabalhados),
        dias_folga: Number(escalaDiasFolga),
        valor_vr_diario: Number(escalaValorVrDiario),
        total_vr: totalCalc,
        observacoes: escalaObs.trim() || null,
        atualizado_por: user?.nome || user?.login || 'Admin'
      }

      const salvo = await api.upsertEscalaFimAno(payload)
      setTodasEscalasFimAno(prev => {
        const idx = prev.findIndex(i => i.ano === anoEscalaFimAno && (i.id === salvo.id || i.usuario_id === salvo.usuario_id))
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = salvo
          return next
        }
        return [...prev, salvo].sort((a, b) => a.usuario_nome.localeCompare(b.usuario_nome))
      })
      setIsEscalaModalOpen(false)
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar escala de fim de ano: ' + (err.message || err))
    } finally {
      setSalvandoEscala(false)
    }
  }

  const handleToggleTurmaRapido = async (item: EscalaFimAno) => {
    const novaTurma: 'natal' | 'ano_novo' = item.turma === 'natal' ? 'ano_novo' : 'natal'
    try {
      const atualizado = await api.upsertEscalaFimAno({
        ...item,
        turma: novaTurma,
        atualizado_por: user?.nome || user?.login || 'Admin'
      })
      setTodasEscalasFimAno(prev => prev.map(i => i.id === atualizado.id ? atualizado : i))
    } catch (err: any) {
      alert('Erro ao alternar turma: ' + (err.message || err))
    }
  }

  const handleExcluirEscala = async (item: EscalaFimAno) => {
    if (!confirm(`Remover "${item.usuario_nome}" da escala de fim de ano de ${item.ano}?`)) return
    try {
      await api.deleteEscalaFimAno(item.id, item.ano)
      setTodasEscalasFimAno(prev => prev.filter(i => i.id !== item.id))
    } catch (err: any) {
      alert('Erro ao excluir da escala: ' + (err.message || err))
    }
  }

  const handleAutoDistribuirEquipe = async () => {
    const idsJaEscalados = new Set(todasEscalasFimAno.map(e => e.usuario_id))
    const pendentes = usuarios.filter(u => !idsJaEscalados.has(u.id))
    if (pendentes.length === 0) {
      alert('Todos os colaboradores já estão atribuídos na escala deste ano!')
      return
    }

    if (!confirm(`Existem ${pendentes.length} colaboradores sem turma na escala de ${anoEscalaFimAno}.\nDeseja distribuí-los equilibradamente (50% Natal / 50% Ano Novo)?`)) return

    const cfg = configEscalaFimAno
    const deducaoRecesso = (cfg.dias_home_office_recesso ?? 5) + (cfg.dias_folga_recesso ?? 5)
    const diasTrab = Math.max(1, (cfg.dias_uteis_mes || 22) - deducaoRecesso)
    const diasFolga = deducaoRecesso
    const valorVr = cfg.valor_vr_diario_padrao || 30
    const totalVr = diasTrab * valorVr

    let countNatal = todasEscalasFimAno.filter(e => e.turma === 'natal').length
    let countAnoNovo = todasEscalasFimAno.filter(e => e.turma === 'ano_novo').length

    const novos: Partial<EscalaFimAno>[] = []
    for (const u of pendentes) {
      const turma: 'natal' | 'ano_novo' = countNatal <= countAnoNovo ? 'natal' : 'ano_novo'
      if (turma === 'natal') countNatal++
      else countAnoNovo++

      novos.push({
        ano: anoEscalaFimAno,
        usuario_id: u.id,
        usuario_nome: u.nome,
        turma,
        regime: 'Home Office',
        dias_trabalhados: diasTrab,
        dias_folga: diasFolga,
        valor_vr_diario: valorVr,
        total_vr: totalVr,
        atualizado_por: user?.nome || 'Admin'
      })
    }

    setCarregandoEscalaFimAno(true)
    try {
      await api.salvarEscalaFimAnoLote(novos)
      const list = await api.getEscalaFimAno(anoEscalaFimAno)
      setTodasEscalasFimAno(list)
      alert(`Sucesso! ${novos.length} colaboradores distribuídos na escala com cálculo de VR atualizado.`)
    } catch (err: any) {
      alert('Erro na distribuição automática: ' + (err.message || err))
    } finally {
      setCarregandoEscalaFimAno(false)
    }
  }

  const handleAbrirConfigEscala = () => {
    const cfg = configEscalaFimAno
    setConfigNatalInicio(cfg.data_natal_inicio)
    setConfigNatalFim(cfg.data_natal_fim)
    setConfigAnoNovoInicio(cfg.data_ano_novo_inicio)
    setConfigAnoNovoFim(cfg.data_ano_novo_fim)
    setConfigDiasUteisMes(cfg.dias_uteis_mes)
    setConfigDiasHomeOfficeRecesso(cfg.dias_home_office_recesso ?? 5)
    setConfigDiasFolgaRecesso(cfg.dias_folga_recesso ?? 5)
    setConfigValorVrDiario(cfg.valor_vr_diario_padrao || 30)
    setIsConfigEscalaModalOpen(true)
  }

  const handleSalvarConfigEscala = async (e: React.FormEvent) => {
    e.preventDefault()
    setSalvandoConfigEscala(true)
    try {
      const novaCfg: ConfigEscalaFimAno = {
        ano: anoEscalaFimAno,
        data_natal_inicio: configNatalInicio,
        data_natal_fim: configNatalFim,
        data_ano_novo_inicio: configAnoNovoInicio,
        data_ano_novo_fim: configAnoNovoFim,
        dias_uteis_mes: Number(configDiasUteisMes),
        dias_home_office_recesso: Number(configDiasHomeOfficeRecesso),
        dias_folga_recesso: Number(configDiasFolgaRecesso),
        valor_vr_diario_padrao: Number(configValorVrDiario)
      }
      api.salvarConfigEscalaFimAno(novaCfg)
      setConfigEscalaFimAno(novaCfg)

      if (configRecalcularTodos && todasEscalasFimAno.length > 0) {
        const deducao = Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso)
        const diasTrab = Math.max(1, Number(configDiasUteisMes) - deducao)
        const vVr = Number(configValorVrDiario)
        const totalCalc = diasTrab * vVr

        const atualizados = todasEscalasFimAno.map(item => ({
          ...item,
          dias_trabalhados: diasTrab,
          dias_folga: deducao,
          valor_vr_diario: vVr,
          total_vr: totalCalc,
          atualizado_por: user?.nome || 'Admin'
        }))

        await api.salvarEscalaFimAnoLote(atualizados)
        const reloaded = await api.getEscalaFimAno(anoEscalaFimAno)
        setTodasEscalasFimAno(reloaded)
      }

      setIsConfigEscalaModalOpen(false)
      alert('Configurações de recesso e VR atualizadas com sucesso!')
    } catch (err: any) {
      alert('Erro ao salvar parâmetros: ' + (err.message || err))
    } finally {
      setSalvandoConfigEscala(false)
    }
  }

  const exportarRelatorioVrCsv = () => {
    const separador = ';'
    const cabecalho = [
      'Nome do Colaborador',
      'Perfil/Cargo',
      'Ano',
      'Turma Recesso',
      'Regime de Trabalho',
      'Período Ativo (Trabalho)',
      'Período Descanso (Folga)',
      'Dias Úteis no Mês',
      'Dias Folga Recesso',
      'Dias Úteis Trabalhados',
      'Valor Diário VR (R$)',
      'Total VR a Receber (R$)',
      'Observações'
    ]

    const linhas = todasEscalasFimAno.map(item => {
      const u = usuarios.find(usr => usr.id === item.usuario_id)
      const cargo = u?.perfil || 'Funcionário'
      const turmaLabel = item.turma === 'natal' ? 'Semana do Natal' : 'Semana do Ano Novo'
      const periodoAtivo = item.turma === 'natal' 
        ? `${formatDateDisplay(configEscalaFimAno.data_natal_inicio)} a ${formatDateDisplay(configEscalaFimAno.data_natal_fim)}`
        : `${formatDateDisplay(configEscalaFimAno.data_ano_novo_inicio)} a ${formatDateDisplay(configEscalaFimAno.data_ano_novo_fim)}`
      const periodoFolga = item.turma === 'natal'
        ? `${formatDateDisplay(configEscalaFimAno.data_ano_novo_inicio)} a ${formatDateDisplay(configEscalaFimAno.data_ano_novo_fim)}`
        : `${formatDateDisplay(configEscalaFimAno.data_natal_inicio)} a ${formatDateDisplay(configEscalaFimAno.data_natal_fim)}`

      return [
        `"${item.usuario_nome}"`,
        `"${cargo}"`,
        item.ano,
        `"${turmaLabel}"`,
        `"${item.regime}"`,
        `"${periodoAtivo}"`,
        `"${periodoFolga}"`,
        configEscalaFimAno.dias_uteis_mes,
        item.dias_folga,
        item.dias_trabalhados,
        item.valor_vr_diario.toFixed(2).replace('.', ','),
        item.total_vr.toFixed(2).replace('.', ','),
        `"${item.observacoes || ''}"`
      ].join(separador)
    })

    const csvContent = '\uFEFF' + [cabecalho.join(separador), ...linhas].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `Mantran_Escala_Recesso_VR_Dezembro_${anoEscalaFimAno}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  useEffect(() => {
    fetchData()
  }, [])

  // Pedido externo (via notificação de aniversário) para abrir o modal de Day Off
  const [pedidoAbrirDayOff, setPedidoAbrirDayOff] = useState(false)
  useEffect(() => {
    const abrir = () => setPedidoAbrirDayOff(true)
    window.addEventListener('mantran:abrir-dayoff', abrir)
    return () => window.removeEventListener('mantran:abrir-dayoff', abrir)
  }, [])

  // Quando solicitado e os dados já carregaram, abre o modal de Day Off do usuário logado
  useEffect(() => {
    if (pedidoAbrirDayOff && !loading && usuarios.length > 0) {
      handleAbrirModalDayOff()
      setPedidoAbrirDayOff(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoAbrirDayOff, loading, usuarios])

  const fetchData = async () => {
    setLoading(true)
    try {
      const [allUsers, todasFerias, faltas, escalas, plantoes, pontos, jornadas, dayOffs] = await Promise.all([
        api.getUsuariosSistema().catch(() => []),
        api.getSolicitacoesFerias().catch(() => []),
        api.getFaltasEAtestados().catch(() => []),
        api.getEscalasHomeOffice().catch(() => []),
        api.getPlantoes().catch(() => []),
        api.getRegistrosPonto().catch(() => []),
        api.getJornadas().catch(() => []),
        api.getDayOff().catch(() => [])
      ])

      // Filtra apenas funcionários da Mantran
      const isFuncionarioMantran = (perfil?: string) => {
        if (!perfil) return false
        const p = perfil.trim().toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return p !== 'cliente' && p !== 'parceiro' && p !== 'usuario' && !p.includes('consulta')
      }

      const funcionariosMantran = allUsers.filter(u => isFuncionarioMantran(u.perfil) && u.ativo !== false)
      const funcionariosIds = new Set(funcionariosMantran.map(f => f.id))
      const funcionariosNomes = new Set(funcionariosMantran.map(f => f.nome.toLowerCase()))

      const isRecordDeFuncionario = (item: { usuario_id?: string; usuario_nome?: string; tecnico_id?: string; tecnico_nome?: string }) => {
        const uid = item.usuario_id || item.tecnico_id
        const unome = (item.usuario_nome || item.tecnico_nome || '').toLowerCase()
        if (uid && funcionariosIds.has(uid)) return true
        if (unome && funcionariosNomes.has(unome)) return true
        return false
      }

      // Sincroniza foto e data de nascimento do usuário atual se encontrada no banco
      const currentUserInDb = allUsers.find(u => 
        (user?.id && u.id === user.id) || 
        (user?.login && u.login?.toLowerCase() === user.login.toLowerCase()) ||
        (user?.nome && u.nome?.toLowerCase() === user.nome.toLowerCase())
      )
      if (currentUserInDb?.foto_url) {
        setMinhaFoto(currentUserInDb.foto_url)
        updateLoggedUserFoto(currentUserInDb.foto_url)
      }
      if (currentUserInDb?.data_nascimento) {
        updateLoggedUserDataNascimento(currentUserInDb.data_nascimento)
      }

      setUsuarios(funcionariosMantran)
      setTodasFeriasEquipe((todasFerias || []).filter(isRecordDeFuncionario))
      const dayOffsEquipe = (dayOffs || []).filter(isRecordDeFuncionario)
      setTodasDayOffEquipe(dayOffsEquipe)

      // Notifica a equipe NO DIA do Day Off: para cada Day Off aprovado com data = hoje,
      // cria (uma única vez) uma notificação global. A função é idempotente (dedupe por dayoff_id).
      const hojeStrLocal = new Date().toISOString().split('T')[0]
      dayOffsEquipe
        .filter(d => d.status === 'Aprovado' && d.data_solicitada === hojeStrLocal)
        .forEach(d => {
          api.criarNotificacaoDayOffDoDia({
            id: d.id,
            usuario_id: d.usuario_id,
            usuario_nome: d.usuario_nome,
            data_solicitada: d.data_solicitada
          }).catch(() => {})
        })

      setTodasFaltasEquipe((faltas || []).filter(isRecordDeFuncionario))
      setTodasEscalasEquipe((escalas || []).filter(isRecordDeFuncionario))
      setTodosPlantoesEquipe(plantoes || [])
      setTodosPontosEquipe((pontos || []).filter(isRecordDeFuncionario))
      setTodasJornadasEquipe((jornadas || []).filter(isRecordDeFuncionario))
    } catch (err) {
      console.error('Erro ao carregar dados do portal de RH:', err)
    } finally {
      setLoading(false)
    }
  }

  // Helper de cálculo do Day Off (Janela de 30 dias dentro do prazo do mês de aniversário)
  const getCalculoDayOff = (dataNascStr?: string | null, anoVig: number = new Date().getFullYear()) => {
    if (!dataNascStr) return null
    const partes = dataNascStr.split('-')
    if (partes.length < 3) return null

    const mesNasc = parseInt(partes[1], 10) // 1 a 12
    const diaNasc = parseInt(partes[2], 10) // 1 a 31
    if (isNaN(mesNasc) || isNaN(diaNasc) || mesNasc < 1 || mesNasc > 12) return null

    const anoStr = String(anoVig)
    const mesStr = String(mesNasc).padStart(2, '0')
    const diaStr = String(diaNasc).padStart(2, '0')
    const dataAniversarioAno = `${anoStr}-${mesStr}-${diaStr}`

    // Início da janela: 1º dia do mês de aniversário
    const janelaInicio = `${anoStr}-${mesStr}-01`

    // Fim da janela: 30 dias a contar do aniversário (ou final do mês estendido)
    const dtAniv = new Date(`${anoStr}-${mesStr}-${diaStr}T00:00:00`)
    const dtJanelaFim = new Date(dtAniv.getTime() + 30 * 24 * 60 * 60 * 1000)
    const janelaFim = dtJanelaFim.toISOString().split('T')[0]

    const nomesMeses = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ]
    const mesNome = nomesMeses[mesNasc - 1]

    return {
      dataNascimentoOriginal: dataNascStr,
      diaNasc,
      mesNasc,
      mesNome,
      dataAniversarioAno,
      janelaInicio,
      janelaFim,
      anoVigencia: anoVig
    }
  }

  // Filtragem dos dados do próprio usuário logado
  const meuUsuarioDb = useMemo(() => {
    return usuarios.find(u => 
      u.id === user?.id || 
      (user?.login && u.login?.toLowerCase() === user.login.toLowerCase()) ||
      (user?.nome && u.nome?.toLowerCase() === user.nome.toLowerCase())
    )
  }, [usuarios, user])

  const minhaDataNascimento = meuUsuarioDb?.data_nascimento || user?.data_nascimento || null

  const meusDayOff = useMemo(() => {
    return todasDayOffEquipe.filter(d =>
      d.usuario_id === user?.id ||
      (user?.nome && d.usuario_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
  }, [todasDayOffEquipe, user])

  const meuDayOffAnoAtual = useMemo(() => {
    return meusDayOff.find(d => d.ano_vigencia === anoVigencia)
  }, [meusDayOff, anoVigencia])

  const meuCalculoDayOff = useMemo(() => {
    return getCalculoDayOff(minhaDataNascimento, anoVigencia)
  }, [minhaDataNascimento, anoVigencia])

  // Lista de aniversariantes da equipe
  const aniversariantesEquipe = useMemo(() => {
    const mesAtual = new Date().getMonth() + 1
    return usuarios
      .filter(u => u.data_nascimento)
      .map(u => {
        const calc = getCalculoDayOff(u.data_nascimento, new Date().getFullYear())
        const dayOff = todasDayOffEquipe.find(d => 
          (d.usuario_id === u.id || d.usuario_nome.toLowerCase() === u.nome.toLowerCase()) && 
          d.ano_vigencia === new Date().getFullYear()
        )
        return {
          usuario: u,
          calc,
          dayOff,
          isMesAtual: calc?.mesNasc === mesAtual
        }
      })
      .filter(item => item.calc !== null)
      .sort((a, b) => {
        if (a.calc!.mesNasc !== b.calc!.mesNasc) return a.calc!.mesNasc - b.calc!.mesNasc
        return a.calc!.diaNasc - b.calc!.diaNasc
      })
  }, [usuarios, todasDayOffEquipe])

  const minhasFerias = useMemo(() => {
    return todasFeriasEquipe.filter(f => 
      f.usuario_id === user?.id || 
      (user?.nome && f.usuario_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
  }, [todasFeriasEquipe, user])

  // Ordenação de férias cronológica por data de início
  const feriasEquipeOrdenadas = useMemo(() => {
    return [...todasFeriasEquipe].sort((a, b) => {
      const dataA = a.quinzena_1_inicio || a.quinzena_2_inicio || ''
      const dataB = b.quinzena_1_inicio || b.quinzena_2_inicio || ''
      return dataA.localeCompare(dataB)
    })
  }, [todasFeriasEquipe])

  const minhasFeriasOrdenadas = useMemo(() => {
    return [...minhasFerias].sort((a, b) => {
      const dataA = a.quinzena_1_inicio || a.quinzena_2_inicio || ''
      const dataB = b.quinzena_1_inicio || b.quinzena_2_inicio || ''
      return dataA.localeCompare(dataB)
    })
  }, [minhasFerias])

  const minhasFaltas = useMemo(() => {
    return todasFaltasEquipe.filter(f => 
      f.usuario_id === user?.id || 
      (user?.nome && f.usuario_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
  }, [todasFaltasEquipe, user])

  // ================= CONTROLE DE MESES E FILTROS DE FALTAS & ATESTADOS =================
  const mesesDisponiveisFaltas = useMemo(() => {
    const mapa = new Map<string, { count: number; diasTotal: number }>()
    todasFaltasEquipe.forEach(f => {
      const chave = f.data_falta_inicio ? f.data_falta_inicio.substring(0, 7) : ''
      if (chave && chave.length === 7) {
        const atual = mapa.get(chave) || { count: 0, diasTotal: 0 }
        atual.count += 1
        atual.diasTotal += (f.dias_afastamento || 1)
        mapa.set(chave, atual)
      }
    })
    return Array.from(mapa.entries())
      .map(([mesChave, info]) => ({
        mesChave,
        count: info.count,
        diasTotal: info.diasTotal,
        label: formatarMesAnoPt(mesChave),
        labelCurto: formatarMesAnoCurtoPt(mesChave)
      }))
      .sort((a, b) => b.mesChave.localeCompare(a.mesChave))
  }, [todasFaltasEquipe])

  const irParaMesAnteriorFaltas = () => {
    let ano: number
    let mes: number
    if (mesFiltroFaltas === 'todos') {
      const ref = mesesDisponiveisFaltas[0]?.mesChave || new Date().toISOString().substring(0, 7)
      const [a, m] = ref.split('-').map(Number)
      ano = a
      mes = m - 1
    } else {
      const [a, m] = mesFiltroFaltas.split('-').map(Number)
      ano = a
      mes = m - 1
    }
    if (mes < 1) {
      mes = 12
      ano -= 1
    }
    setMesFiltroFaltas(`${ano}-${String(mes).padStart(2, '0')}`)
  }

  const irParaProximoMesFaltas = () => {
    let ano: number
    let mes: number
    if (mesFiltroFaltas === 'todos') {
      const ref = mesesDisponiveisFaltas[0]?.mesChave || new Date().toISOString().substring(0, 7)
      const [a, m] = ref.split('-').map(Number)
      ano = a
      mes = m + 1
    } else {
      const [a, m] = mesFiltroFaltas.split('-').map(Number)
      ano = a
      mes = m + 1
    }
    if (mes > 12) {
      mes = 1
      ano += 1
    }
    setMesFiltroFaltas(`${ano}-${String(mes).padStart(2, '0')}`)
  }

  const irParaMesAtualFaltas = () => {
    const d = new Date()
    setMesFiltroFaltas(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  const faltasFiltradasEquipe = useMemo(() => {
    return todasFaltasEquipe.filter(item => {
      // 1. Filtro de Mês
      if (mesFiltroFaltas !== 'todos') {
        const inicioMes = item.data_falta_inicio ? item.data_falta_inicio.substring(0, 7) : ''
        const fimMes = item.data_falta_fim ? item.data_falta_fim.substring(0, 7) : inicioMes
        const pertenceAoMes = (inicioMes === mesFiltroFaltas) || (fimMes === mesFiltroFaltas)
        if (!pertenceAoMes) return false
      }

      // 2. Busca textual
      if (buscaColaboradorFaltas.trim()) {
        const termo = buscaColaboradorFaltas.toLowerCase().trim()
        const matchNome = item.usuario_nome?.toLowerCase().includes(termo)
        const matchMotivo = item.motivo?.toLowerCase().includes(termo)
        const matchDesc = item.descricao?.toLowerCase().includes(termo)
        if (!matchNome && !matchMotivo && !matchDesc) return false
      }

      return true
    })
  }, [todasFaltasEquipe, mesFiltroFaltas, buscaColaboradorFaltas])

  const resumoFaltasPeriodo = useMemo(() => {
    const total = faltasFiltradasEquipe.length
    const dias = faltasFiltradasEquipe.reduce((acc, f) => acc + (f.dias_afastamento || 1), 0)
    const pendentes = faltasFiltradasEquipe.filter(f => f.status === 'Pendente' || f.status === 'Em Análise').length
    const abonados = faltasFiltradasEquipe.filter(f => f.status === 'Abonado / Aprovado').length
    const recusados = faltasFiltradasEquipe.filter(f => f.status === 'Recusado').length
    return { total, dias, pendentes, abonados, recusados }
  }, [faltasFiltradasEquipe])

  const faltasEquipeAgrupadasPorMes = useMemo(() => {
    const mapa = new Map<string, FaltaAtestado[]>()
    faltasFiltradasEquipe.forEach(f => {
      const chave = f.data_falta_inicio ? f.data_falta_inicio.substring(0, 7) : 'sem_data'
      if (!mapa.has(chave)) mapa.set(chave, [])
      mapa.get(chave)!.push(f)
    })

    return Array.from(mapa.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([mesChave, itens]) => ({
        mesChave,
        label: mesChave === 'sem_data' ? 'Sem data definida' : formatarMesAnoPt(mesChave),
        itens,
        diasTotal: itens.reduce((acc, cur) => acc + (cur.dias_afastamento || 1), 0)
      }))
  }, [faltasFiltradasEquipe])

  // Minhas Faltas: Filtro por Mês
  const mesesDisponiveisMinhasFaltas = useMemo(() => {
    const mapa = new Map<string, { count: number; diasTotal: number }>()
    minhasFaltas.forEach(f => {
      const chave = f.data_falta_inicio ? f.data_falta_inicio.substring(0, 7) : ''
      if (chave && chave.length === 7) {
        const atual = mapa.get(chave) || { count: 0, diasTotal: 0 }
        atual.count += 1
        atual.diasTotal += (f.dias_afastamento || 1)
        mapa.set(chave, atual)
      }
    })
    return Array.from(mapa.entries())
      .map(([mesChave, info]) => ({
        mesChave,
        count: info.count,
        diasTotal: info.diasTotal,
        label: formatarMesAnoPt(mesChave),
        labelCurto: formatarMesAnoCurtoPt(mesChave)
      }))
      .sort((a, b) => b.mesChave.localeCompare(a.mesChave))
  }, [minhasFaltas])

  const minhasFaltasFiltradas = useMemo(() => {
    if (mesFiltroMinhasFaltas === 'todos') return minhasFaltas
    return minhasFaltas.filter(item => {
      const inicioMes = item.data_falta_inicio ? item.data_falta_inicio.substring(0, 7) : ''
      const fimMes = item.data_falta_fim ? item.data_falta_fim.substring(0, 7) : inicioMes
      return (inicioMes === mesFiltroMinhasFaltas) || (fimMes === mesFiltroMinhasFaltas)
    })
  }, [minhasFaltas, mesFiltroMinhasFaltas])

  const meuHomeOffice = useMemo(() => {
    return todasEscalasEquipe.find(h => 
      h.usuario_id === user?.id || 
      (user?.nome && h.usuario_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
  }, [todasEscalasEquipe, user])

  const minhaJornada = useMemo(() => {
    return todasJornadasEquipe.find(j =>
      j.usuario_id === user?.id ||
      (user?.nome && j.usuario_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
  }, [todasJornadasEquipe, user])

  // Banco de horas acumulado do próprio colaborador
  const meuBancoHoras = useMemo(() => {
    const meusPontos = todosPontosEquipe.filter(p =>
      p.usuario_id === user?.id ||
      (user?.nome && p.usuario_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
    return calcularBancoHoras(meusPontos, minhaJornada || null)
  }, [todosPontosEquipe, minhaJornada, user])

  const meusPlantoes = useMemo(() => {
    return todosPlantoesEquipe.filter(p => 
      p.tecnico_id === user?.id || 
      (user?.nome && p.tecnico_nome?.toLowerCase() === user?.nome?.toLowerCase())
    )
  }, [todosPlantoesEquipe, user])

  // Apenas colaboradores com perfil de Técnico para o Plantão
  const usuariosTecnicos = useMemo(() => {
    return usuarios.filter(u => {
      const p = (u.perfil || '').trim().toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      return p === 'tecnico' || p === 'tecnica'
    })
  }, [usuarios])

  // Data atual
  const hoje = new Date()
  const hojeStr = hoje.toISOString().split('T')[0]
  const diaSemanaHojeIndex = hoje.getDay()

  const getDiaSemanaProp = (index: number): 'segunda' | 'terca' | 'quarta' | 'quinta' | 'sexta' | 'sabado' | null => {
    switch (index) {
      case 1: return 'segunda'
      case 2: return 'terca'
      case 3: return 'quarta'
      case 4: return 'quinta'
      case 5: return 'sexta'
      case 6: return 'sabado'
      default: return null
    }
  }

  const diaAtualProp = getDiaSemanaProp(diaSemanaHojeIndex)

  // Próximo plantão de fim de semana
  const proximoPlantao = useMemo(() => {
    // Procura o plantão que está ativo hoje ou no próximo sábado/domingo
    const ativos = todosPlantoesEquipe.filter(p => p.data_fim >= hojeStr)
    ativos.sort((a, b) => a.data_inicio.localeCompare(b.data_inicio))
    return ativos[0] || null
  }, [todosPlantoesEquipe, hojeStr])

  // Indicadores Executivos para Gestão/Admin
  const kpis = useMemo(() => {
    const emFeriasHoje = todasFeriasEquipe.filter(f => {
      if (f.status === 'Reprovado') return false
      const q1Ativa = f.quinzena_1_inicio && f.quinzena_1_fim && (hojeStr >= f.quinzena_1_inicio && hojeStr <= f.quinzena_1_fim)
      const q2Ativa = f.quinzena_2_inicio && f.quinzena_2_fim && (hojeStr >= f.quinzena_2_inicio && hojeStr <= f.quinzena_2_fim)
      return q1Ativa || q2Ativa
    })

    const emDayOffHoje = todasDayOffEquipe.filter(d => {
      if (d.status !== 'Aprovado') return false
      return d.data_solicitada === hojeStr
    })

    const emAtestadoHoje = todasFaltasEquipe.filter(fa => {
      if (fa.status === 'Recusado') return false
      const dataFim = fa.data_falta_fim || fa.data_falta_inicio
      return hojeStr >= fa.data_falta_inicio && hojeStr <= dataFim
    })

    const emHomeOfficeHoje = todasEscalasEquipe.filter(ho => {
      if (ho.modalidade === '100% Remoto') return true
      if (ho.modalidade === '100% Presencial') return false
      if (diaAtualProp && ho[diaAtualProp]) return true
      return false
    })

    const plantoesPendentesPagamento = todosPlantoesEquipe.filter(p => p.status_pagamento === 'Pendente')
    const totalValorPendente = plantoesPendentesPagamento.reduce((acc, p) => acc + (Number(p.valor_plantao) || 0), 0)

    const feriasPendentes = todasFeriasEquipe.filter(f => f.status === 'Pendente')
    const dayOffPendentes = todasDayOffEquipe.filter(d => d.status === 'Pendente')
    const faltasPendentes = todasFaltasEquipe.filter(f => f.status === 'Pendente' || f.status === 'Em Análise')

    // Próxima férias a começar (data de início futura mais próxima)
    const candidatasFerias: { nome: string; inicio: string }[] = []
    todasFeriasEquipe.forEach(f => {
      if (f.status === 'Reprovado') return
      if (f.quinzena_1_inicio && f.quinzena_1_inicio > hojeStr) {
        candidatasFerias.push({ nome: f.usuario_nome, inicio: f.quinzena_1_inicio })
      }
      if (f.quinzena_2_inicio && f.quinzena_2_inicio > hojeStr) {
        candidatasFerias.push({ nome: f.usuario_nome, inicio: f.quinzena_2_inicio })
      }
    })
    candidatasFerias.sort((a, b) => a.inicio.localeCompare(b.inicio))
    const proximaFeria = candidatasFerias[0] || null

    return {
      totalColaboradores: usuarios.length || 8,
      emFeriasHoje,
      emDayOffHoje,
      emAtestadoHoje,
      emHomeOfficeHoje,
      proximoPlantao,
      proximaFeria,
      plantoesPendentesPagamento,
      totalValorPendente,
      feriasPendentes,
      dayOffPendentes,
      faltasPendentes
    }
  }, [todasFeriasEquipe, todasDayOffEquipe, todasFaltasEquipe, todasEscalasEquipe, todosPlantoesEquipe, usuarios, hojeStr, diaAtualProp, proximoPlantao])

  // Verificação estrita de conflito de férias entre colaboradores
  const checkConflitoPeriodo = (inicio: string, fim: string, quinzenaNum: 1 | 2, currentUserId?: string, currentUserName?: string) => {
    if (!inicio || !fim) return null

    const targetId = currentUserId || user?.id
    const targetNome = (currentUserName || user?.nome || '').toLowerCase()

    for (const f of todasFeriasEquipe) {
      if (f.status === 'Reprovado') continue
      if (editingFeriasId && f.id === editingFeriasId) continue
      if (f.usuario_id === targetId || (targetNome && f.usuario_nome?.toLowerCase() === targetNome)) continue

      if (f.quinzena_1_inicio && f.quinzena_1_fim) {
        if (inicio <= f.quinzena_1_fim && fim >= f.quinzena_1_inicio) {
          return {
            conflito: true,
            quinzena: quinzenaNum,
            funcionarioNome: f.usuario_nome,
            periodoInicio: f.quinzena_1_inicio,
            periodoFim: f.quinzena_1_fim,
            status: f.status
          }
        }
      }

      if (f.quinzena_2_inicio && f.quinzena_2_fim) {
        if (inicio <= f.quinzena_2_fim && fim >= f.quinzena_2_inicio) {
          return {
            conflito: true,
            quinzena: quinzenaNum,
            funcionarioNome: f.usuario_nome,
            periodoInicio: f.quinzena_2_inicio,
            periodoFim: f.quinzena_2_fim,
            status: f.status
          }
        }
      }
    }

    return null
  }

  const handleQ1InicioChange = (dataStr: string) => {
    setQ1Inicio(dataStr)
    if (dataStr) {
      const d = new Date(dataStr + 'T00:00:00')
      d.setDate(d.getDate() + 14)
      setQ1Fim(d.toISOString().split('T')[0])
    } else {
      setQ1Fim('')
    }
  }

  const handleQ2InicioChange = (dataStr: string) => {
    setQ2Inicio(dataStr)
    if (dataStr) {
      const d = new Date(dataStr + 'T00:00:00')
      d.setDate(d.getDate() + 14)
      setQ2Fim(d.toISOString().split('T')[0])
    } else {
      setQ2Fim('')
    }
  }

  const handleFaltaInicioChange = (dataStr: string) => {
    setFaltaInicio(dataStr)
    if (!faltaFim || faltaFim < dataStr) {
      setFaltaFim(dataStr)
    }
  }

  // Preenchimento de data do plantão (auto-calcula domingo quando seleciona sábado)
  const handlePlantaoDataInicioChange = (dataStr: string) => {
    setPlantaoDataInicio(dataStr)
    if (dataStr) {
      const d = new Date(dataStr + 'T00:00:00')
      // Se for sábado, dia seguinte é domingo
      d.setDate(d.getDate() + 1)
      setPlantaoDataFim(d.toISOString().split('T')[0])
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 8 * 1024 * 1024) {
      alert('O arquivo selecionado é muito grande. Tamanho máximo: 8MB.')
      return
    }

    setArquivoNome(file.name)
    setArquivoTipo(file.type)

    const reader = new FileReader()
    reader.onload = (uploadEvent) => {
      const result = uploadEvent.target?.result as string
      setArquivoUrl(result)
    }
    reader.readAsDataURL(file)
  }

  const handleAbrirModalFerias = (colaboradorPre?: { id: string; nome: string }, feriasExistente?: SolicitacaoFerias) => {
    if (feriasExistente) {
      setEditingFeriasId(feriasExistente.id)
      setFeriasUsuarioId(feriasExistente.usuario_id)
      setFeriasUsuarioNome(feriasExistente.usuario_nome)
      setAnoVigencia(feriasExistente.ano_vigencia || new Date().getFullYear())
      setQ1Inicio(feriasExistente.quinzena_1_inicio || '')
      setQ1Fim(feriasExistente.quinzena_1_fim || '')
      setQ2Inicio(feriasExistente.quinzena_2_inicio || '')
      setQ2Fim(feriasExistente.quinzena_2_fim || '')
      setFeriasObs(feriasExistente.observacoes || '')
    } else {
      setEditingFeriasId(null)
      setFeriasUsuarioId(colaboradorPre?.id || user?.id || (usuarios[0]?.id || ''))
      setFeriasUsuarioNome(colaboradorPre?.nome || user?.nome || user?.login || (usuarios[0]?.nome || 'Colaborador'))
      setQ1Inicio('')
      setQ1Fim('')
      setQ2Inicio('')
      setQ2Fim('')
      setFeriasObs('')
    }
    setIsFeriasModalOpen(true)
  }

  const handleSalvarFerias = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!q1Inicio || !q1Fim) {
      alert('Por favor, selecione as datas da 1ª Quinzena.')
      return
    }

    const targetUserId = feriasUsuarioId || user?.id || 'temp'
    const targetUserNome = feriasUsuarioNome || user?.nome || user?.login || 'Colaborador'

    const conflitoQ1 = checkConflitoPeriodo(q1Inicio, q1Fim, 1, targetUserId, targetUserNome)
    if (conflitoQ1) {
      alert(`⚠️ Bloqueio de Férias: O funcionário "${conflitoQ1.funcionarioNome}" já possui férias agendadas neste período (${formatDateDisplay(conflitoQ1.periodoInicio)} até ${formatDateDisplay(conflitoQ1.periodoFim)}).\n\nNão é permitido que dois funcionários retirem férias simultâneas.`)
      return
    }

    if (q2Inicio && q2Fim) {
      const conflitoQ2 = checkConflitoPeriodo(q2Inicio, q2Fim, 2, targetUserId, targetUserNome)
      if (conflitoQ2) {
        alert(`⚠️ Bloqueio de Férias na 2ª Quinzena: O funcionário "${conflitoQ2.funcionarioNome}" já possui férias agendadas neste período (${formatDateDisplay(conflitoQ2.periodoInicio)} até ${formatDateDisplay(conflitoQ2.periodoFim)}).`)
        return
      }

      if (q1Inicio <= q2Fim && q1Fim >= q2Inicio) {
        alert('A 2ª Quinzena não pode sobrepor a 1ª Quinzena.')
        return
      }
    }

    setSalvandoFerias(true)
    try {
      if (editingFeriasId) {
        await api.updateSolicitacaoFerias(editingFeriasId, {
          usuario_id: targetUserId,
          usuario_nome: targetUserNome,
          ano_vigencia: anoVigencia,
          quinzena_1_inicio: q1Inicio,
          quinzena_1_fim: q1Fim,
          quinzena_1_dias: 15,
          quinzena_2_inicio: q2Inicio || null,
          quinzena_2_fim: q2Fim || null,
          quinzena_2_dias: q2Inicio ? 15 : null,
          observacoes: feriasObs.trim() || null
        })
        alert('Datas de férias atualizadas com sucesso!')
      } else {
        await api.insertSolicitacaoFerias({
          usuario_id: targetUserId,
          usuario_nome: targetUserNome,
          ano_vigencia: anoVigencia,
          quinzena_1_inicio: q1Inicio,
          quinzena_1_fim: q1Fim,
          quinzena_1_dias: 15,
          quinzena_2_inicio: q2Inicio || null,
          quinzena_2_fim: q2Fim || null,
          quinzena_2_dias: q2Inicio ? 15 : null,
          observacoes: feriasObs.trim() || null
        })

        // Disparar Notificação para os Administradores / RH
        await api.createNotificacao({
          titulo: `🌴 Solicitação de Férias: ${targetUserNome}`,
          mensagem: `${targetUserNome} solicitou período de férias para o exercício ${anoVigencia} (1ª Quinzena: ${formatDateDisplay(q1Inicio)} a ${formatDateDisplay(q1Fim)}${q2Inicio ? `, 2ª Quinzena: ${formatDateDisplay(q2Inicio)} a ${formatDateDisplay(q2Fim)}` : ''}).`,
          tipo: 'rh_ferias',
          dados_extras: {
            onlyAdmin: true,
            usuario_id: targetUserId,
            usuario_nome: targetUserNome,
            modulo: 'rh'
          }
        }).catch(err => console.warn('Erro ao disparar notificação de férias:', err))

        alert('Solicitação de férias registrada com sucesso!')
      }

      setIsFeriasModalOpen(false)
      setEditingFeriasId(null)
      setQ1Inicio('')
      setQ1Fim('')
      setQ2Inicio('')
      setQ2Fim('')
      setFeriasObs('')
      await fetchData()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar férias: ' + err.message)
    } finally {
      setSalvandoFerias(false)
    }
  }

  const handleExcluirFerias = async (id: string, nomeColaborador: string) => {
    if (!window.confirm(`Deseja realmente remover o registro de férias de "${nomeColaborador}"?`)) {
      return
    }
    try {
      await api.deleteSolicitacaoFerias(id)
      await fetchData()
      alert('Registro de férias removido com sucesso!')
    } catch (err: any) {
      alert('Erro ao excluir férias: ' + err.message)
    }
  }

  // ===== Handlers de Day Off (Folga de Aniversário) =====
  const handleAbrirModalDayOff = (colaboradorPre?: { id: string; nome: string; data_nascimento?: string | null }, dayOffExistente?: SolicitacaoDayOff) => {
    if (dayOffExistente) {
      setEditingDayOffId(dayOffExistente.id)
      setDayOffUsuarioId(dayOffExistente.usuario_id)
      setDayOffUsuarioNome(dayOffExistente.usuario_nome)
      setAnoVigencia(dayOffExistente.ano_vigencia || new Date().getFullYear())
      setDayOffDataNascimento(dayOffExistente.data_nascimento || '')
      setDayOffDataSolicitada(dayOffExistente.data_solicitada || '')
      setDayOffObs(dayOffExistente.observacoes || '')
    } else {
      const targetId = colaboradorPre?.id || user?.id || (usuarios[0]?.id || '')
      const targetNome = colaboradorPre?.nome || user?.nome || user?.login || (usuarios[0]?.nome || 'Colaborador')
      const targetUser = usuarios.find(u => u.id === targetId || u.nome.toLowerCase() === targetNome.toLowerCase())
      const dataNasc = colaboradorPre?.data_nascimento || targetUser?.data_nascimento || (targetId === user?.id ? (minhaDataNascimento || '') : '') || ''

      setEditingDayOffId(null)
      setDayOffUsuarioId(targetId)
      setDayOffUsuarioNome(targetNome)
      setDayOffDataNascimento(dataNasc)
      setDayOffDataSolicitada('')
      setDayOffObs('')
    }
    setIsDayOffModalOpen(true)
  }

  const handleSalvarDataNascimentoUsuario = async (userId: string, dataNasc: string) => {
    if (!dataNasc) {
      alert('Por favor, informe a Data de Nascimento.')
      return
    }
    setSalvandoDataNascModal(true)
    try {
      await api.updateUsuarioSistema(userId, { data_nascimento: dataNasc })
      if (userId === user?.id) {
        updateLoggedUserDataNascimento(dataNasc)
      }
      setDayOffDataNascimento(dataNasc)
      await fetchData()
      alert('Data de nascimento salva com sucesso! Agora você já pode selecionar o dia do seu Day Off.')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar data de nascimento: ' + err.message)
    } finally {
      setSalvandoDataNascModal(false)
    }
  }

  const handleSalvarDayOff = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dayOffDataNascimento) {
      alert('Por favor, informe e salve a sua Data de Nascimento primeiro.')
      return
    }
    if (!dayOffDataSolicitada) {
      alert('Por favor, selecione a data em que deseja usufruir do seu Day Off.')
      return
    }

    const calc = getCalculoDayOff(dayOffDataNascimento, anoVigencia)
    if (!calc) {
      alert('Data de nascimento inválida.')
      return
    }

    // Alerta caso a data esteja fora da janela de 30 dias do aniversário
    if (dayOffDataSolicitada < calc.janelaInicio || dayOffDataSolicitada > calc.janelaFim) {
      const resp = window.confirm(
        `Atenção: A data solicitada (${formatDateDisplay(dayOffDataSolicitada)}) está fora da janela recomendada de 30 dias do seu aniversário (${formatDateDisplay(calc.janelaInicio)} a ${formatDateDisplay(calc.janelaFim)}).\n\nDeseja enviar a solicitação mesmo assim para avaliação excepcional do RH?`
      )
      if (!resp) return
    }

    setSalvandoDayOff(true)
    try {
      const targetUserId = dayOffUsuarioId || user?.id || 'temp'
      const targetUserNome = dayOffUsuarioNome || user?.nome || user?.login || 'Colaborador'

      if (editingDayOffId) {
        await api.updateDayOff(editingDayOffId, {
          data_nascimento: dayOffDataNascimento,
          data_solicitada: dayOffDataSolicitada,
          ano_vigencia: anoVigencia,
          observacoes: dayOffObs.trim() || null
        })
        alert('Solicitação de Day Off atualizada com sucesso!')
      } else {
        await api.insertDayOff({
          usuario_id: targetUserId,
          usuario_nome: targetUserNome,
          ano_vigencia: anoVigencia,
          data_nascimento: dayOffDataNascimento,
          data_solicitada: dayOffDataSolicitada,
          status: 'Pendente',
          observacoes: dayOffObs.trim() || null
        })

        // Disparar Notificação para os Administradores / RH
        await api.createNotificacao({
          titulo: `🎂 Solicitação de Day Off: ${targetUserNome}`,
          mensagem: `${targetUserNome} solicitou Day Off (folga de aniversário) para o dia ${formatDateDisplay(dayOffDataSolicitada)} (Aniversário: ${formatDateDisplay(calc.dataAniversarioAno)}).`,
          tipo: 'rh_ferias',
          dados_extras: {
            onlyAdmin: true,
            usuario_id: targetUserId,
            usuario_nome: targetUserNome,
            modulo: 'rh'
          }
        }).catch(err => console.warn('Erro ao disparar notificação de Day Off:', err))

        alert('Solicitação de Day Off enviada com sucesso ao RH!')
      }

      setIsDayOffModalOpen(false)
      setEditingDayOffId(null)
      setDayOffDataSolicitada('')
      setDayOffObs('')
      await fetchData()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar Day Off: ' + err.message)
    } finally {
      setSalvandoDayOff(false)
    }
  }

  const handleExcluirDayOff = async (id: string, nomeColaborador: string) => {
    if (!window.confirm(`Deseja realmente remover/cancelar a solicitação de Day Off de "${nomeColaborador}"?`)) {
      return
    }
    try {
      await api.deleteDayOff(id)
      await fetchData()
      alert('Solicitação de Day Off removida com sucesso!')
    } catch (err: any) {
      alert('Erro ao excluir Day Off: ' + err.message)
    }
  }

  const handleAbrirModalFalta = (colaboradorPre?: { id: string; nome: string }) => {
    setEditingFaltaId(null)
    setFaltaUsuarioId(colaboradorPre?.id || user?.id || (usuarios[0]?.id || ''))
    setFaltaUsuarioNome(colaboradorPre?.nome || user?.nome || user?.login || (usuarios[0]?.nome || 'Colaborador'))
    setFaltaInicio('')
    setFaltaFim('')
    setMotivoFalta('Doença / Atestado Médico')
    setDescricaoFalta('')
    setArquivoNome('')
    setArquivoUrl('')
    setArquivoTipo('')
    setIsFaltaModalOpen(true)
  }

  const handleAbrirEdicaoFalta = (item: FaltaAtestado) => {
    setEditingFaltaId(item.id)
    setFaltaUsuarioId(item.usuario_id)
    setFaltaUsuarioNome(item.usuario_nome)
    setFaltaInicio(item.data_falta_inicio || '')
    setFaltaFim(item.data_falta_fim || item.data_falta_inicio || '')
    setMotivoFalta(item.motivo || 'Doença / Atestado Médico')
    setDescricaoFalta(item.descricao || '')
    setArquivoNome(item.arquivo_atestado_nome || '')
    setArquivoUrl(item.arquivo_atestado_url || '')
    setArquivoTipo(item.arquivo_atestado_tipo || '')
    setIsFaltaModalOpen(true)
  }

  const handleSalvarFalta = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!faltaInicio) {
      alert('Por favor, informe a data da falta.')
      return
    }

    const dtInicio = new Date(faltaInicio + 'T00:00:00')
    const dtFim = new Date((faltaFim || faltaInicio) + 'T00:00:00')
    const diffTime = Math.abs(dtFim.getTime() - dtInicio.getTime())
    const dias = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1

    setSalvandoFalta(true)
    try {
      if (editingFaltaId) {
        // Edição de falta existente (ex: correção de datas)
        await api.updateFaltaAtestado(editingFaltaId, {
          data_falta_inicio: faltaInicio,
          data_falta_fim: faltaFim || faltaInicio,
          dias_afastamento: dias,
          motivo: motivoFalta,
          descricao: descricaoFalta.trim() || null,
          possui_atestado: !!arquivoUrl,
          arquivo_atestado_nome: arquivoNome || null,
          arquivo_atestado_url: arquivoUrl || null,
          arquivo_atestado_tipo: arquivoTipo || null
        })

        setIsFaltaModalOpen(false)
        setEditingFaltaId(null)
        await fetchData()
        alert('Falta / Atestado atualizado com sucesso!')
        return
      }

      await api.insertFaltaAtestado({
        usuario_id: faltaUsuarioId || user?.id || 'temp',
        usuario_nome: faltaUsuarioNome || user?.nome || user?.login || 'Colaborador',
        data_falta_inicio: faltaInicio,
        data_falta_fim: faltaFim || faltaInicio,
        dias_afastamento: dias,
        motivo: motivoFalta,
        descricao: descricaoFalta.trim() || null,
        possui_atestado: !!arquivoUrl,
        arquivo_atestado_nome: arquivoNome || null,
        arquivo_atestado_url: arquivoUrl || null,
        arquivo_atestado_tipo: arquivoTipo || null
      })

      // Disparar Notificação para os Administradores / RH
      const targetUserNome = faltaUsuarioNome || user?.nome || user?.login || 'Colaborador'
      await api.createNotificacao({
        titulo: `🩺 Comunicado de Falta / Atestado: ${targetUserNome}`,
        mensagem: `${targetUserNome} comunicou ausência por "${motivoFalta}" de ${formatDateDisplay(faltaInicio)}${faltaFim && faltaFim !== faltaInicio ? ` a ${formatDateDisplay(faltaFim)}` : ''} (${dias} dia${dias > 1 ? 's' : ''})${arquivoUrl ? ' com comprovante/atestado em anexo' : ''}.`,
        tipo: 'rh_falta',
        dados_extras: {
          onlyAdmin: true,
          usuario_id: faltaUsuarioId,
          usuario_nome: targetUserNome,
          modulo: 'rh'
        }
      }).catch(err => console.warn('Erro ao disparar notificação de falta:', err))

      setIsFaltaModalOpen(false)
      setFaltaInicio('')
      setFaltaFim('')
      setDescricaoFalta('')
      setArquivoNome('')
      setArquivoUrl('')
      setArquivoTipo('')
      await fetchData()
      alert('Falta / Atestado comunicado com sucesso ao RH!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao enviar comunicado: ' + err.message)
    } finally {
      setSalvandoFalta(false)
    }
  }

  const handleAbrirEdicaoHomeOffice = (colaborador?: { id: string; nome: string }) => {
    const targetId = colaborador?.id || user?.id || 'temp'
    const targetNome = colaborador?.nome || user?.nome || user?.login || 'Colaborador'
    const escalaExistente = todasEscalasEquipe.find(h => h.usuario_id === targetId || h.usuario_nome.toLowerCase() === targetNome.toLowerCase())

    if (escalaExistente) {
      setEditingHomeOffice({
        usuario_id: targetId,
        usuario_nome: escalaExistente.usuario_nome,
        modalidade: escalaExistente.modalidade,
        segunda: escalaExistente.segunda,
        terca: escalaExistente.terca,
        quarta: escalaExistente.quarta,
        quinta: escalaExistente.quinta,
        sexta: escalaExistente.sexta,
        sabado: escalaExistente.sabado,
        observacoes: escalaExistente.observacoes || ''
      })
    } else {
      setEditingHomeOffice({
        usuario_id: targetId,
        usuario_nome: targetNome,
        modalidade: 'Híbrido',
        segunda: false,
        terca: false,
        quarta: false,
        quinta: false,
        sexta: false,
        sabado: false,
        observacoes: ''
      })
    }
    setIsHomeOfficeModalOpen(true)
  }

  const handleSalvarHomeOffice = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingHomeOffice) return

    setSalvandoHomeOffice(true)
    try {
      await api.upsertEscalaHomeOffice(editingHomeOffice)
      setIsHomeOfficeModalOpen(false)
      setEditingHomeOffice(null)
      await fetchData()
      alert('Escala de Home Office atualizada com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar escala: ' + err.message)
    } finally {
      setSalvandoHomeOffice(false)
    }
  }

  const handleAbrirModalPlantao = (tecnicoPre?: { id: string; nome: string }) => {
    const isUserTecnico = (user?.perfil || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === 'tecnico'
    const defaultTecnico = tecnicoPre?.id 
      ? tecnicoPre 
      : (isUserTecnico ? user : (usuariosTecnicos[0] || null))

    setPlantaoTecnicoId(defaultTecnico?.id || '')
    setPlantaoTecnicoNome(defaultTecnico?.nome || (defaultTecnico as any)?.login || '')
    setPlantaoDataInicio('')
    setPlantaoDataFim('')
    setPlantaoValor('')
    setPlantaoObs('')
    setIsPlantaoModalOpen(true)
  }

  const handleSalvarPlantao = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!plantaoDataInicio || !plantaoDataFim) {
      alert('Por favor, informe a data de início e fim do plantão de final de semana.')
      return
    }

    setSalvandoPlantao(true)
    try {
      const tecnicoNomeFinal = plantaoTecnicoNome || user?.nome || 'Técnico'
      await api.insertPlantao({
        tecnico_id: plantaoTecnicoId || user?.id || 'temp',
        tecnico_nome: tecnicoNomeFinal,
        data_inicio: plantaoDataInicio,
        data_fim: plantaoDataFim,
        status_pagamento: 'Pendente',
        valor_plantao: plantaoValor !== '' ? Number(plantaoValor) : null,
        observacoes: plantaoObs.trim() || null,
        registrado_por: user?.nome || user?.login || 'Colaborador'
      })

      // Disparar Notificação para os Administradores / RH
      await api.createNotificacao({
        titulo: `📞 Plantão de Final de Semana: ${tecnicoNomeFinal}`,
        mensagem: `${tecnicoNomeFinal} registrou plantão no final de semana (${formatDateDisplay(plantaoDataInicio)} a ${formatDateDisplay(plantaoDataFim)}). Aguardando lançamento/pagamento do RH.`,
        tipo: 'rh_plantao',
        dados_extras: {
          onlyAdmin: true,
          usuario_id: plantaoTecnicoId,
          usuario_nome: tecnicoNomeFinal,
          modulo: 'rh'
        }
      }).catch(err => console.warn('Erro ao disparar notificação de plantão:', err))

      setIsPlantaoModalOpen(false)
      setPlantaoDataInicio('')
      setPlantaoDataFim('')
      setPlantaoObs('')
      await fetchData()
      alert('Plantão de Final de Semana registrado com sucesso! O RH foi notificado para inclusão na folha de pagamento.')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao registrar plantão: ' + err.message)
    } finally {
      setSalvandoPlantao(false)
    }
  }

  const handleSalvarPagamentoPlantao = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!plantaoPagamentoItem) return

    setSalvandoPagamentoPlantao(true)
    try {
      await api.updateStatusPagamentoPlantao(
        plantaoPagamentoItem.id,
        pagamentoStatus,
        pagamentoValor !== '' ? Number(pagamentoValor) : null,
        pagamentoObs.trim() || undefined
      )

      setPlantaoPagamentoItem(null)
      await fetchData()
      alert('Status de pagamento do plantão atualizado com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao atualizar pagamento: ' + err.message)
    } finally {
      setSalvandoPagamentoPlantao(false)
    }
  }

  const handleSalvarAvaliacao = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!itemAvaliacao) return

    setSalvandoAvaliacao(true)
    try {
      const aprovador = user?.nome || user?.login || 'Gestor RH'

      if (itemAvaliacao.type === 'dayoff') {
        await api.updateStatusDayOff(
          itemAvaliacao.item.id,
          statusAvaliacao as any,
          respostaRh.trim(),
          aprovador
        )
        // Notifica APENAS o funcionário dono do Day Off sobre o resultado da avaliação
        const aprovado = statusAvaliacao === 'Aprovado'
        await api.createNotificacao({
          titulo: aprovado
            ? `✅ Seu Day Off foi aprovado`
            : `❌ Seu Day Off foi reprovado`,
          mensagem: aprovado
            ? `Seu Day Off (folga de aniversário) para ${formatDateDisplay(itemAvaliacao.item.data_solicitada)} foi aprovado.`
            : `Seu Day Off para ${formatDateDisplay(itemAvaliacao.item.data_solicitada)} foi reprovado.${respostaRh.trim() ? ' Motivo: ' + respostaRh.trim() : ''}`,
          tipo: 'dayoff',
          dados_extras: {
            destinatario_usuario_id: itemAvaliacao.item.usuario_id,
            usuario_id: itemAvaliacao.item.usuario_id,
            usuario_nome: itemAvaliacao.item.usuario_nome,
            data_solicitada: itemAvaliacao.item.data_solicitada,
            modulo: 'dayoff'
          }
        }).catch(err => console.warn('Erro ao notificar funcionário do Day Off:', err))
      } else if (itemAvaliacao.type === 'ferias') {
        await api.updateStatusFerias(
          itemAvaliacao.item.id,
          statusAvaliacao as any,
          respostaRh.trim(),
          aprovador
        )
      } else {
        await api.updateStatusFalta(
          itemAvaliacao.item.id,
          statusAvaliacao as any,
          respostaRh.trim(),
          aprovador
        )
      }

      setItemAvaliacao(null)
      setRespostaRh('')
      await fetchData()
      alert('Avaliação de RH confirmada com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar avaliação: ' + err.message)
    } finally {
      setSalvandoAvaliacao(false)
    }
  }

  // ===== Foto / Avatar do usuário =====
  const handleUploadFoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // permite reenviar o mesmo arquivo
    if (!file) return

    if (!file.type.startsWith('image/')) {
      alert('Selecione um arquivo de imagem (JPG, PNG, etc).')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      alert('A imagem é muito grande. Tamanho máximo: 2MB.')
      return
    }

    const reader = new FileReader()
    reader.onload = async (ev) => {
      const dataUrl = ev.target?.result as string
      setSalvandoFoto(true)
      try {
        if (user?.id) {
          await api.updateFotoUsuario(user.id, dataUrl)
          updateLoggedUserFoto(dataUrl)
        }
        setMinhaFoto(dataUrl)
      } catch (err: any) {
        console.error('Erro ao salvar foto:', err)
        alert('Não foi possível salvar a foto. Tente novamente.')
      } finally {
        setSalvandoFoto(false)
      }
    }
    reader.readAsDataURL(file)
  }

  // ===== Jornada de Trabalho (Gestão RH) =====
  const handleAbrirEdicaoJornada = (colaborador: { id: string; nome: string }) => {
    const existente = todasJornadasEquipe.find(j => j.usuario_id === colaborador.id)
    if (existente) {
      setEditingJornada({
        usuario_id: colaborador.id,
        usuario_nome: colaborador.nome,
        segunda: existente.segunda,
        terca: existente.terca,
        quarta: existente.quarta,
        quinta: existente.quinta,
        sexta: existente.sexta,
        sabado: existente.sabado,
        domingo: existente.domingo,
        hora_entrada: (existente.hora_entrada || '08:00').slice(0, 5),
        hora_saida: (existente.hora_saida || '17:00').slice(0, 5),
        almoco_inicio: (existente.almoco_inicio || '12:00').slice(0, 5),
        almoco_fim: (existente.almoco_fim || '13:00').slice(0, 5),
        observacoes: existente.observacoes || ''
      })
    } else {
      setEditingJornada({
        usuario_id: colaborador.id,
        usuario_nome: colaborador.nome,
        segunda: true,
        terca: true,
        quarta: true,
        quinta: true,
        sexta: true,
        sabado: false,
        domingo: false,
        hora_entrada: '08:00',
        hora_saida: '17:00',
        almoco_inicio: '12:00',
        almoco_fim: '13:00',
        observacoes: ''
      })
    }
  }

  const handleSalvarJornada = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingJornada) return

    if (editingJornada.hora_saida <= editingJornada.hora_entrada) {
      alert('O horário de saída deve ser maior que o horário de entrada.')
      return
    }

    setSalvandoJornada(true)
    try {
      await api.upsertJornada({
        usuario_id: editingJornada.usuario_id,
        usuario_nome: editingJornada.usuario_nome,
        segunda: editingJornada.segunda,
        terca: editingJornada.terca,
        quarta: editingJornada.quarta,
        quinta: editingJornada.quinta,
        sexta: editingJornada.sexta,
        sabado: editingJornada.sabado,
        domingo: editingJornada.domingo,
        hora_entrada: editingJornada.hora_entrada,
        hora_saida: editingJornada.hora_saida,
        almoco_inicio: editingJornada.almoco_inicio || null,
        almoco_fim: editingJornada.almoco_fim || null,
        observacoes: editingJornada.observacoes.trim() || null
      })
      setEditingJornada(null)
      await fetchData()
      alert('Jornada de trabalho salva com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar jornada: ' + err.message)
    } finally {
      setSalvandoJornada(false)
    }
  }

  const handleIniciarEdicaoFuncionario = () => {
    if (!funcionarioResumo) return
    setEditFuncNome(funcionarioResumo.nome || '')
    setEditFuncDataNasc(funcionarioResumo.data_nascimento || '')
    setEditFuncDataAdmissao(funcionarioResumo.data_admissao ? String(funcionarioResumo.data_admissao).slice(0, 10) : '')
    setEditFuncEmailCorp(funcionarioResumo.email_corporativo || '')
    setEditFuncEmailPessoal(funcionarioResumo.email_pessoal || '')
    setEditFuncCargo(funcionarioResumo.cargo || '')
    setEditFuncTelEmp(funcionarioResumo.telefone_empresarial || '')
    setEditFuncTelPart(funcionarioResumo.telefone_particular || '')
    setEditFuncTipoVinculo(funcionarioResumo.tipo_vinculo === 'CNPJ' ? 'CNPJ' : 'CLT')
    // registra_ponto: usa o valor salvo; se ausente, assume o default pelo vínculo
    setEditFuncRegistraPonto(
      funcionarioResumo.registra_ponto !== undefined
        ? !!funcionarioResumo.registra_ponto
        : funcionarioResumo.tipo_vinculo !== 'CNPJ'
    )
    setIsEditandoFuncionario(true)
  }

  const handleSalvarDadosFuncionario = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!funcionarioResumo) return

    setSalvandoFuncionarioDados(true)
    try {
      if (!editFuncNome.trim()) { alert('O nome do funcionário é obrigatório.'); setSalvandoFuncionarioDados(false); return }
      const updated = await api.updateUsuarioSistema(funcionarioResumo.id, {
        nome: editFuncNome.trim(),
        data_nascimento: editFuncDataNasc || null,
        data_admissao: editFuncDataAdmissao || null,
        email_corporativo: editFuncEmailCorp.trim() || null,
        email_pessoal: editFuncEmailPessoal.trim() || null,
        cargo: editFuncCargo.trim() || null,
        telefone_empresarial: editFuncTelEmp.trim() || null,
        telefone_particular: editFuncTelPart.trim() || null,
        tipo_vinculo: editFuncTipoVinculo,
        registra_ponto: editFuncRegistraPonto
      })

      // Se for o próprio usuário logado, atualiza o storage da sessão
      if (user && user.id === funcionarioResumo.id) {
        updateLoggedUserDataNascimento(editFuncDataNasc || null)
        updateLoggedUserEmails(editFuncEmailCorp.trim() || null, editFuncEmailPessoal.trim() || null)
        updateLoggedUserAssinatura(editFuncCargo.trim() || null, editFuncTelEmp.trim() || null, editFuncNome.trim() || null)
      }

      setUsuarios(prev => prev.map(u => u.id === updated.id ? { ...u, ...updated } : u))
      setFuncionarioResumo(prev => prev ? { ...prev, ...updated } : updated)
      setIsEditandoFuncionario(false)
      alert('Dados cadastrais do funcionário atualizados com sucesso!')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar dados do funcionário: ' + err.message)
    } finally {
      setSalvandoFuncionarioDados(false)
    }
  }

  // ===== Controle de Ponto (Gestão RH) =====
  const PONTO_LABELS: Record<TipoPonto, string> = {
    inicio_expediente: 'Entrada',
    pausa_almoco: 'Saída Almoço',
    retorno_almoco: 'Retorno Almoço',
    fim_expediente: 'Saída'
  }

  const formatHoraPonto = (iso?: string | null) => {
    if (!iso) return '--:--'
    try {
      return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    } catch {
      return '--:--'
    }
  }

  const formatDuracaoPonto = (ms: number) => {
    const totalMin = Math.floor(ms / 60000)
    const h = Math.floor(totalMin / 60)
    const m = totalMin % 60
    return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`
  }

  // Registros de ponto do dia selecionado, agrupados por colaborador
  const pontosPorColaborador = useMemo(() => {
    const doDia = todosPontosEquipe.filter(p => p.data === pontoDataSelecionada)

    // Base: todos os funcionários (mesmo sem registro) para dar visibilidade das ausências
    const mapa = new Map<string, {
      usuario_id: string
      usuario_nome: string
      foto_url?: string | null
      registros: Partial<Record<TipoPonto, RegistroPonto>>
    }>()

    // Inicializa com a lista de funcionários conhecidos
    usuarios.forEach(u => {
      mapa.set(u.id, { usuario_id: u.id, usuario_nome: u.nome, foto_url: u.foto_url, registros: {} })
    })

    doDia.forEach(reg => {
      let entry = mapa.get(reg.usuario_id)
      if (!entry) {
        const uInfo = usuarios.find(u => u.id === reg.usuario_id || u.nome.toLowerCase() === reg.usuario_nome.toLowerCase())
        entry = { usuario_id: reg.usuario_id, usuario_nome: reg.usuario_nome, foto_url: uInfo?.foto_url, registros: {} }
        mapa.set(reg.usuario_id, entry)
      }
      entry.registros[reg.tipo] = reg
    })

    const nowMs = Date.now()
    const nowD = new Date()
    const hojeStrLocal = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`
    const ehHoje = pontoDataSelecionada === hojeStrLocal

    return Array.from(mapa.values())
      .map(entry => {
        const r = entry.registros
        const inicio = r.inicio_expediente?.data_hora
        const fim = r.fim_expediente?.data_hora
        const pausa = r.pausa_almoco?.data_hora
        const retorno = r.retorno_almoco?.data_hora

        let trabalhadoMs = 0
        if (inicio) {
          const tInicio = new Date(inicio).getTime()
          const tFim = fim ? new Date(fim).getTime() : (ehHoje ? nowMs : tInicio)
          trabalhadoMs = tFim - tInicio
          if (pausa) {
            const tPausa = new Date(pausa).getTime()
            const tRetorno = retorno ? new Date(retorno).getTime() : (ehHoje ? nowMs : tPausa)
            trabalhadoMs -= Math.max(0, tRetorno - tPausa)
          }
          trabalhadoMs = Math.max(0, trabalhadoMs)
        }

        const temRegistro = !!(inicio || pausa || retorno || fim)
        const emAndamento = !!inicio && !fim

        return {
          ...entry,
          trabalhadoMs,
          temRegistro,
          emAndamento
        }
      })
      // Colaboradores com registro primeiro; depois por nome
      .sort((a, b) => {
        if (a.temRegistro !== b.temRegistro) return a.temRegistro ? -1 : 1
        return a.usuario_nome.localeCompare(b.usuario_nome)
      })
  }, [todosPontosEquipe, pontoDataSelecionada, usuarios])

  // Abre o editor de correção de um marco (Admin/RH)
  const abrirCorrecaoPonto = (usuarioId: string, usuarioNome: string, tipo: TipoPonto, dataHora?: string, dataEspecifica?: string) => {
    let hora = ''
    if (dataHora) {
      // Extrai HH:MM no fuso de Brasília
      hora = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false
      }).format(new Date(dataHora))
    }
    setCorrecaoPonto({ usuarioId, usuarioNome, tipo, data: dataEspecifica || pontoDataSelecionada, hora })
  }

  const salvarCorrecaoPonto = async () => {
    if (!correcaoPonto) return
    setSalvandoCorrecaoPonto(true)
    try {
      await api.corrigirRegistroPonto({
        usuarioId: correcaoPonto.usuarioId,
        usuarioNome: correcaoPonto.usuarioNome,
        tipo: correcaoPonto.tipo,
        data: correcaoPonto.data,
        horaHHMM: correcaoPonto.hora.trim()
      })
      setCorrecaoPonto(null)
      await fetchData()
    } catch (err: any) {
      console.error(err)
      alert('Erro ao corrigir o ponto: ' + (err.message || 'desconhecido'))
    } finally {
      setSalvandoCorrecaoPonto(false)
    }
  }

  const totalPresentesNoDia = useMemo(
    () => pontosPorColaborador.filter(p => p.temRegistro).length,
    [pontosPorColaborador]
  )

  // Banco de horas acumulado por colaborador (usuario_id -> saldo em minutos)
  const bancoHorasPorColaborador = useMemo(() => {
    const mapa = new Map<string, number>()
    usuarios.forEach(u => {
      const jornadaU = todasJornadasEquipe.find(j => j.usuario_id === u.id) || null
      const pontosU = todosPontosEquipe.filter(p => p.usuario_id === u.id)
      const resumo = calcularBancoHoras(pontosU, jornadaU)
      mapa.set(u.id, resumo.saldoAcumuladoMin)
    })
    return mapa
  }, [usuarios, todasJornadasEquipe, todosPontosEquipe])

  const formatDateDisplay = (dateStr?: string | null) => {
    if (!dateStr) return '-'
    try {
      if (dateStr.includes('T')) {
        const d = new Date(dateStr)
        return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('pt-BR')
      }
      const parts = dateStr.split('-')
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`
      }
      return new Date(dateStr).toLocaleDateString('pt-BR')
    } catch {
      return dateStr
    }
  }

  const calcularIdade = (dateStr?: string | null): number | null => {
    if (!dateStr) return null
    try {
      const parts = dateStr.split('-').map(Number)
      if (parts.length < 3) return null
      const [ano, mes, dia] = parts
      const hoje = new Date()
      let idade = hoje.getFullYear() - ano
      const m = (hoje.getMonth() + 1) - mes
      if (m < 0 || (m === 0 && hoje.getDate() < dia)) {
        idade--
      }
      return idade >= 0 ? idade : null
    } catch {
      return null
    }
  }

  const getStatusBadge = (status: string) => {
    if (status === 'Aprovado' || status === 'Abonado / Aprovado' || status === 'Pago') {
      return (
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> {status}
        </span>
      )
    }
    if (status === 'Reprovado' || status === 'Recusado') {
      return (
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-red-500/15 text-red-400 border border-red-500/30 flex items-center gap-1">
          <XCircle className="w-3.5 h-3.5" /> {status}
        </span>
      )
    }
    return (
      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center gap-1">
        <Clock className="w-3.5 h-3.5" /> {status}
      </span>
    )
  }

  // Cards de visão geral da equipe (Plantão, Férias, Home Office, Quadro Mantran).
  // Visível para todos os usuários — são informações úteis para qualquer colaborador.
  const renderDashboardCards = () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

      {/* 1. Plantonista do Fim de Semana */}
      <div className="bg-dark-card border border-slate-800 p-4 sm:p-5 rounded-2xl shadow-lg relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Plantão Fim de Semana</span>
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center">
            <PhoneCall className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-3">
          {proximoPlantao ? (
            <div>
              <p className="text-lg font-black text-white truncate">{proximoPlantao.tecnico_nome}</p>
              <span className="text-[11px] text-amber-400 font-mono">
                {formatDateDisplay(proximoPlantao.data_inicio)} a {formatDateDisplay(proximoPlantao.data_fim)}
              </span>
            </div>
          ) : (
            <div>
              <span className="text-2xl font-black text-slate-500">-</span>
              <p className="text-[11px] text-slate-500">Nenhum plantão agendado</p>
            </div>
          )}
        </div>
        {isGestorRh && (
          <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
            <span>{kpis.plantoesPendentesPagamento.length} a pagar</span>
            <button
              type="button"
              onClick={() => setTab('plantoes_equipe')}
              className="text-amber-400 font-bold hover:underline"
            >
              Ver todos
            </button>
          </div>
        )}
      </div>

      {/* 2. Em Férias Hoje */}
      <div className="bg-dark-card border border-slate-800 p-4 sm:p-5 rounded-2xl shadow-lg relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Em Férias Hoje</span>
          <div className="w-9 h-9 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-400 flex items-center justify-center">
            <Palmtree className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-3xl font-black text-white">{kpis.emFeriasHoje.length}</span>
          <span className="text-xs text-slate-400">colaboradores</span>
        </div>
        {kpis.emFeriasHoje.length > 0 ? (
          <p className="mt-2 text-[11px] text-teal-300/80 truncate">
            {kpis.emFeriasHoje.map(f => f.usuario_nome).join(', ')}
          </p>
        ) : kpis.proximaFeria ? (
          <p className="mt-2 text-[11px] text-teal-300/80 truncate">
            Próximo: <strong className="text-teal-200">{kpis.proximaFeria.nome}</strong> em {formatDateDisplay(kpis.proximaFeria.inicio)}
          </p>
        ) : (
          <p className="mt-2 text-[11px] text-teal-300/80 truncate">
            Nenhuma férias agendada
          </p>
        )}
      </div>

      {/* 3. Home Office Hoje */}
      <div className="bg-dark-card border border-slate-800 p-4 sm:p-5 rounded-2xl shadow-lg relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Home Office Hoje</span>
          <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center">
            <Laptop className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-3xl font-black text-white">{kpis.emHomeOfficeHoje.length}</span>
          <span className="text-xs text-slate-400">remotos</span>
        </div>
        <p className="mt-2 text-[11px] text-cyan-300/80 truncate">
          {kpis.emHomeOfficeHoje.length > 0
            ? kpis.emHomeOfficeHoje.map(h => h.usuario_nome).join(', ')
            : 'Toda equipe em presencial hoje'}
        </p>
      </div>

      {/* 4. Quadro Mantran */}
      <div className="bg-dark-card border border-slate-800 p-4 sm:p-5 rounded-2xl shadow-lg relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Quadro Mantran</span>
          <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center">
            <Users2 className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-3xl font-black text-white">{kpis.totalColaboradores}</span>
          <span className="text-xs text-slate-400">funcionários</span>
        </div>
        <p className="mt-2 text-[11px] text-purple-300/80">
          {isGestorRh
            ? (kpis.feriasPendentes.length + kpis.faltasPendentes.length > 0
                ? `${kpis.feriasPendentes.length + kpis.faltasPendentes.length} pendência(s) de aprovação`
                : 'Tudo em dia com o RH')
            : 'Equipe Mantran'}
        </p>
      </div>

    </div>
  )

  const renderEscalaFimAnoView = () => {
    const cfg = configEscalaFimAno
    const escaladosNatal = todasEscalasFimAno.filter(e => e.turma === 'natal')
    const escaladosAnoNovo = todasEscalasFimAno.filter(e => e.turma === 'ano_novo')
    const idsEscalados = new Set(todasEscalasFimAno.map(e => e.usuario_id))
    const colaboradoresSemEscala = usuarios.filter(u => !idsEscalados.has(u.id))

    const minhaEscala = todasEscalasFimAno.find(e => 
      (user?.id && e.usuario_id === user.id) ||
      (user?.nome && e.usuario_nome?.toLowerCase() === user.nome.toLowerCase()) ||
      (user?.login && e.usuario_nome?.toLowerCase().includes(user.login.toLowerCase()))
    )

    const totalFolhaVr = todasEscalasFimAno.reduce((acc, curr) => acc + (Number(curr.total_vr) || 0), 0)

    const listaFiltrada = todasEscalasFimAno.filter(item => {
      if (filtroTurmaEscala === 'natal' && item.turma !== 'natal') return false
      if (filtroTurmaEscala === 'ano_novo' && item.turma !== 'ano_novo') return false

      if (buscaEscalaFimAno.trim()) {
        const termo = buscaEscalaFimAno.toLowerCase()
        const matchNome = item.usuario_nome.toLowerCase().includes(termo)
        const u = usuarios.find(usr => usr.id === item.usuario_id)
        const matchCargo = (u?.perfil || '').toLowerCase().includes(termo)
        if (!matchNome && !matchCargo) return false
      }
      return true
    })

    return (
      <div className="space-y-6">
        {/* BANNER FESTIVO & EXPLICAÇÃO DA REGRA */}
        <div className="relative overflow-hidden bg-gradient-to-r from-emerald-950/40 via-slate-900 to-rose-950/40 border border-emerald-500/30 rounded-3xl p-5 sm:p-6 shadow-2xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm">
                  <TreePine className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
                      Escala de Fim de Ano & Recesso
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[11px] font-bold">
                      Exercício {anoEscalaFimAno}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Regra Mantran: Divisão da equipe nos últimos 15 dias de Dezembro • Regime 100% Home Office
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
                A equipe se divide em duas frentes em regime de Home Office. <strong>Regra Mantran:</strong> Quem atua de <strong>Home Office não recebe VR</strong>, assim como em dias de folga/descanso. Logo, as duas semanas finais de Dezembro (10 dias úteis de recesso) são deduzidas integralmente do benefício, contemplando <strong>exclusivamente os dias úteis presenciais</strong> regulares (padrão de 12 dias x R$ 30,00 = R$ 360,00).
              </p>
            </div>

            {/* Ações de Topo */}
            <div className="flex items-center flex-wrap gap-2">
              {carregandoEscalaFimAno && (
                <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/10 text-rose-300 border border-rose-500/20 text-[10px] font-bold">
                  <Loader2 className="w-3 h-3 animate-spin text-rose-400" />
                  <span>Atualizando...</span>
                </div>
              )}

              {/* Seletor de Ano */}
              <div className="flex items-center bg-slate-900/80 border border-slate-700/80 rounded-xl p-1">
                {[anoEscalaFimAno - 1, anoEscalaFimAno, anoEscalaFimAno + 1].map(ano => (
                  <button
                    key={ano}
                    type="button"
                    onClick={() => setAnoEscalaFimAno(ano)}
                    className={clsx(
                      "px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      anoEscalaFimAno === ano
                        ? "bg-rose-500 text-white shadow-sm"
                        : "text-slate-400 hover:text-white"
                    )}
                  >
                    {ano}
                  </button>
                ))}
              </div>

              {/* Botão Exportar CSV */}
              <button
                type="button"
                onClick={exportarRelatorioVrCsv}
                className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                title="Exportar planilha de VR para o financeiro"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>Exportar VR (CSV)</span>
              </button>

              {/* Ações de Admin / RH */}
              {isGestorRh && (
                <>
                  <button
                    type="button"
                    onClick={handleAbrirConfigEscala}
                    className="py-2 px-3 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 border border-purple-500/40 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="Configurar datas e valor diário do VR"
                  >
                    <Settings className="w-3.5 h-3.5 text-purple-400" />
                    <span>Parâmetros & VR</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleAutoDistribuirEquipe}
                    className="py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                    title="Distribuir 50% / 50% quem ainda não foi escalado"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Auto-Distribuir</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAbrirModalEscala()}
                    className="py-2 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-500/20"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Escalar Colaborador</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* CARD DE DESTAQUE PESSOAL (DO USUÁRIO LOGADO) */}
        {minhaEscala ? (
          <div className={clsx(
            "p-5 rounded-2xl border shadow-xl transition-all relative overflow-hidden",
            minhaEscala.turma === 'natal'
              ? "bg-gradient-to-r from-emerald-950/60 via-slate-900 to-slate-900 border-emerald-500/50"
              : "bg-gradient-to-r from-indigo-950/60 via-slate-900 to-slate-900 border-indigo-500/50"
          )}>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5">
                <div className={clsx(
                  "p-3 rounded-2xl text-2xl border shadow-md shrink-0",
                  minhaEscala.turma === 'natal'
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : "bg-indigo-500/20 border-indigo-500/40 text-indigo-300"
                )}>
                  {minhaEscala.turma === 'natal' ? '🎄' : '🎆'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/10 text-white">
                      Sua Escala de Recesso ({anoEscalaFimAno})
                    </span>
                    <span className={clsx(
                      "px-2.5 py-0.5 rounded-full text-xs font-bold",
                      minhaEscala.turma === 'natal' ? "bg-emerald-500/20 text-emerald-300" : "bg-indigo-500/20 text-indigo-300"
                    )}>
                      {minhaEscala.turma === 'natal' ? 'Turma da Semana do Natal' : 'Turma da Semana do Ano Novo'}
                    </span>
                  </div>

                  <p className="text-sm font-black text-white mt-1">
                    {minhaEscala.turma === 'natal' ? (
                      <>Você trabalhará em <strong>Home Office</strong> na Semana do Natal e descansará na Semana do Ano Novo.</>
                    ) : (
                      <>Você descansará na Semana do Natal e trabalhará em <strong>Home Office</strong> na Semana do Ano Novo.</>
                    )}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <Home className="w-3.5 h-3.5 text-cyan-400" />
                      Home Office: <strong className="text-white">
                        {minhaEscala.turma === 'natal' 
                          ? `${formatDateDisplay(cfg.data_natal_inicio)} a ${formatDateDisplay(cfg.data_natal_fim)}`
                          : `${formatDateDisplay(cfg.data_ano_novo_inicio)} a ${formatDateDisplay(cfg.data_ano_novo_fim)}`}
                      </strong>
                    </span>
                    <span className="text-slate-600">•</span>
                    <span className="flex items-center gap-1.5">
                      <Palmtree className="w-3.5 h-3.5 text-amber-400" />
                      Folga/Recesso: <strong className="text-white">
                        {minhaEscala.turma === 'natal'
                          ? `${formatDateDisplay(cfg.data_ano_novo_inicio)} a ${formatDateDisplay(cfg.data_ano_novo_fim)}`
                          : `${formatDateDisplay(cfg.data_natal_inicio)} a ${formatDateDisplay(cfg.data_natal_fim)}`}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Box Demonstrativo do VR do Usuário */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 sm:px-5 flex items-center justify-between sm:justify-end gap-5 shrink-0">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                    Seu VR de Dezembro
                  </span>
                  <span className="text-xs text-slate-300">
                    <strong className="text-emerald-400 font-mono">{minhaEscala.dias_trabalhados}</strong> dias presenciais x R$ {minhaEscala.valor_vr_diario.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-amber-300/80 block mt-0.5">
                    (Sem VR no recesso: 5d Home Office + 5d Folga)
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-xl sm:text-2xl font-black text-emerald-400 font-mono block">
                    R$ {minhaEscala.total_vr.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-slate-400">Total a receber</span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="text-xs text-slate-300">
              <strong className="text-white">Escala em definição:</strong> Você ainda não foi alocado em uma das turmas do recesso de fim de ano de {anoEscalaFimAno}. O RH divulgará a divisão em breve.
            </div>
          </div>
        )}

        {/* CARDS DE RESUMO & KPIS */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-dark-card border border-slate-800 shadow-lg">
            <div className="flex items-center justify-between text-slate-400 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider">Total Escalados</span>
              <Users2 className="w-4 h-4 text-blue-400" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-black text-white">{todasEscalasFimAno.length}</span>
              <span className="text-xs text-slate-400">/ {usuarios.length} equipe</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-dark-card border border-emerald-500/20 shadow-lg">
            <div className="flex items-center justify-between text-emerald-400 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider">🎄 Semana Natal</span>
              <TreePine className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-black text-white">{escaladosNatal.length}</span>
              <span className="text-xs text-emerald-300">Home Office</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-dark-card border border-indigo-500/20 shadow-lg">
            <div className="flex items-center justify-between text-indigo-400 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider">🎆 Semana Ano Novo</span>
              <PartyPopper className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-black text-white">{escaladosAnoNovo.length}</span>
              <span className="text-xs text-indigo-300">Home Office</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-dark-card border border-slate-800 shadow-lg">
            <div className="flex items-center justify-between text-slate-400 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider">VR Diário</span>
              <Utensils className="w-4 h-4 text-amber-400" />
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-xs text-slate-400">R$</span>
              <span className="text-2xl sm:text-3xl font-black text-white">{cfg.valor_vr_diario_padrao.toFixed(2)}</span>
              <span className="text-[10px] text-slate-400">/dia</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-dark-card border border-rose-500/20 shadow-lg col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between text-rose-400 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider">Folha Total VR</span>
              <DollarSign className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-xs text-slate-400">R$</span>
              <span className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono">{totalFolhaVr.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {/* VISUALIZAÇÃO PARALELA DAS 2 TURMAS (CARDS LADO A LADO) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {/* PAINEL 1: SEMANA DO NATAL */}
          <div className="bg-dark-card border border-emerald-500/30 rounded-3xl p-4 sm:p-5 shadow-xl flex flex-col space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="text-2xl">🎄</span>
                <div>
                  <h3 className="text-sm font-black text-white flex items-center gap-2">
                    Turma da Semana do Natal
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-xs">
                      {escaladosNatal.length}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Trabalho Home Office: <strong className="text-emerald-300">{formatDateDisplay(cfg.data_natal_inicio)} a {formatDateDisplay(cfg.data_natal_fim)}</strong>
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                🌴 Folga no Ano Novo
              </span>
            </div>

            <div className="space-y-2 flex-1 max-h-[420px] overflow-y-auto pr-1">
              {escaladosNatal.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  Nenhum colaborador atribuído à Semana do Natal ainda.
                </div>
              ) : (
                escaladosNatal.map(item => {
                  const u = usuarios.find(usr => usr.id === item.usuario_id)
                  const isEu = (user?.id && item.usuario_id === user.id) || (user?.nome && item.usuario_nome?.toLowerCase() === user.nome.toLowerCase())

                  return (
                    <div
                      key={item.id}
                      className={clsx(
                        "p-3 rounded-2xl border transition-all flex items-center justify-between gap-3",
                        isEu ? "bg-emerald-500/10 border-emerald-500/40" : "bg-slate-900/60 border-slate-800 hover:border-slate-700"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {u?.foto_url ? (
                          <img src={u.foto_url} alt={item.usuario_nome} className="w-9 h-9 rounded-xl object-cover border border-slate-700 shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0">
                            {item.usuario_nome.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate block">
                              {item.usuario_nome}
                            </span>
                            {isEu && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/30 text-emerald-200 text-[9px] font-bold">
                                Você
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 block truncate">
                            {u?.perfil || 'Equipe Mantran'} • {item.dias_trabalhados}d úteis (R$ {item.total_vr.toFixed(2)})
                          </span>
                        </div>
                      </div>

                      {isGestorRh && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleTurmaRapido(item)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1"
                            title="Mover para Semana do Ano Novo"
                          >
                            <span>Ano Novo</span>
                            <ArrowRight className="w-3 h-3 text-indigo-400" />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* PAINEL 2: SEMANA DO ANO NOVO */}
          <div className="bg-dark-card border border-indigo-500/30 rounded-3xl p-4 sm:p-5 shadow-xl flex flex-col space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="text-2xl">🎆</span>
                <div>
                  <h3 className="text-sm font-black text-white flex items-center gap-2">
                    Turma da Semana do Ano Novo
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-mono text-xs">
                      {escaladosAnoNovo.length}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Trabalho Home Office: <strong className="text-indigo-300">{formatDateDisplay(cfg.data_ano_novo_inicio)} a {formatDateDisplay(cfg.data_ano_novo_fim)}</strong>
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                🌴 Folga no Natal
              </span>
            </div>

            <div className="space-y-2 flex-1 max-h-[420px] overflow-y-auto pr-1">
              {escaladosAnoNovo.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  Nenhum colaborador atribuído à Semana do Ano Novo ainda.
                </div>
              ) : (
                escaladosAnoNovo.map(item => {
                  const u = usuarios.find(usr => usr.id === item.usuario_id)
                  const isEu = (user?.id && item.usuario_id === user.id) || (user?.nome && item.usuario_nome?.toLowerCase() === user.nome.toLowerCase())

                  return (
                    <div
                      key={item.id}
                      className={clsx(
                        "p-3 rounded-2xl border transition-all flex items-center justify-between gap-3",
                        isEu ? "bg-indigo-500/10 border-indigo-500/40" : "bg-slate-900/60 border-slate-800 hover:border-slate-700"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {u?.foto_url ? (
                          <img src={u.foto_url} alt={item.usuario_nome} className="w-9 h-9 rounded-xl object-cover border border-slate-700 shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 flex items-center justify-center font-bold text-xs shrink-0">
                            {item.usuario_nome.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate block">
                              {item.usuario_nome}
                            </span>
                            {isEu && (
                              <span className="px-1.5 py-0.2 rounded bg-indigo-500/30 text-indigo-200 text-[9px] font-bold">
                                Você
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 block truncate">
                            {u?.perfil || 'Equipe Mantran'} • {item.dias_trabalhados}d úteis (R$ {item.total_vr.toFixed(2)})
                          </span>
                        </div>
                      </div>

                      {isGestorRh && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleTurmaRapido(item)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1"
                            title="Mover para Semana do Natal"
                          >
                            <ChevronLeft className="w-3 h-3 text-emerald-400" />
                            <span>Natal</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {/* ALERTA DE COLABORADORES PENDENTES DE ESCALA */}
        {colaboradoresSemEscala.length > 0 && (
          <div className="p-4 rounded-2xl bg-slate-900/80 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <span className="text-xs font-bold text-white block">
                  {colaboradoresSemEscala.length} colaborador(es) ainda sem escala definida para {anoEscalaFimAno}
                </span>
                <span className="text-[11px] text-slate-400">
                  {colaboradoresSemEscala.map(c => c.nome).slice(0, 5).join(', ')}{colaboradoresSemEscala.length > 5 ? '...' : ''}
                </span>
              </div>
            </div>
            {isGestorRh && (
              <button
                type="button"
                onClick={handleAutoDistribuirEquipe}
                className="py-1.5 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition-all cursor-pointer shrink-0"
              >
                Distribuir Automaticamente (50/50)
              </button>
            )}
          </div>
        )}

        {/* TABELA CONSOLIDADA DE CONFERÊNCIA DE VR E ESCALA */}
        <div className="bg-dark-card border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <span>Demonstrativo Consolidado de VR • Dezembro/{anoEscalaFimAno}</span>
                <span className="text-xs font-mono text-slate-400 font-normal">({listaFiltrada.length} registros)</span>
              </h3>
              <p className="text-xs text-slate-400">
                Acompanhamento detalhado de dias trabalhados e valor de VR por colaborador.
              </p>
            </div>

            {/* Filtros e Busca */}
            <div className="flex items-center flex-wrap gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={buscaEscalaFimAno}
                  onChange={e => setBuscaEscalaFimAno(e.target.value)}
                  placeholder="Buscar colaborador..."
                  className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs w-44 sm:w-56 focus:border-rose-500"
                />
              </div>

              <select
                value={filtroTurmaEscala}
                onChange={e => setFiltroTurmaEscala(e.target.value as any)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-rose-500"
              >
                <option value="todos">Todas as Turmas ({todasEscalasFimAno.length})</option>
                <option value="natal">🎄 Semana do Natal ({escaladosNatal.length})</option>
                <option value="ano_novo">🎆 Semana do Ano Novo ({escaladosAnoNovo.length})</option>
              </select>
            </div>
          </div>

          {/* Tabela Responsiva */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-3">Colaborador</th>
                  <th className="py-3 px-3">Turma Recesso</th>
                  <th className="py-3 px-3">Regime Ativo</th>
                  <th className="py-3 px-3 text-center">Dias Presenciais (VR)</th>
                  <th className="py-3 px-3 text-center">Dedução Recesso (HO + Folga)</th>
                  <th className="py-3 px-3 text-right">VR Diário</th>
                  <th className="py-3 px-3 text-right">Total VR Dezembro</th>
                  <th className="py-3 px-3">Observações</th>
                  {isGestorRh && <th className="py-3 px-3 text-center">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {listaFiltrada.length === 0 ? (
                  <tr>
                    <td colSpan={isGestorRh ? 9 : 8} className="py-10 text-center text-slate-500">
                      Nenhum colaborador encontrado com os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  listaFiltrada.map(item => {
                    const u = usuarios.find(usr => usr.id === item.usuario_id)
                    const isEu = (user?.id && item.usuario_id === user.id) || (user?.nome && item.usuario_nome?.toLowerCase() === user.nome.toLowerCase())

                    return (
                      <tr
                        key={item.id}
                        className={clsx(
                          "hover:bg-slate-800/40 transition-colors",
                          isEu && "bg-brand-500/5 font-semibold"
                        )}
                      >
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            {u?.foto_url ? (
                              <img src={u.foto_url} alt={item.usuario_nome} className="w-7 h-7 rounded-lg object-cover border border-slate-700" />
                            ) : (
                              <div className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center font-bold text-[10px]">
                                {item.usuario_nome.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <span className="text-white font-bold block">{item.usuario_nome}</span>
                              <span className="text-[10px] text-slate-400 block">{u?.perfil || 'Equipe Mantran'}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          {item.turma === 'natal' ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold inline-flex items-center gap-1">
                              <span>🎄</span> Semana Natal
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[11px] font-bold inline-flex items-center gap-1">
                              <span>🎆</span> Semana Ano Novo
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] font-bold">
                            🏠 {item.regime || 'Home Office'}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-center">
                          <span className="font-mono font-bold text-white bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                            {item.dias_trabalhados} dias
                          </span>
                        </td>

                        <td className="py-3 px-3 text-center text-slate-400 font-mono">
                          {item.dias_folga} dias
                        </td>

                        <td className="py-3 px-3 text-right font-mono text-slate-300">
                          R$ {Number(item.valor_vr_diario).toFixed(2)}
                        </td>

                        <td className="py-3 px-3 text-right">
                          <span className="font-mono font-black text-emerald-400 text-sm">
                            R$ {Number(item.total_vr).toFixed(2)}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-slate-400 max-w-[200px] truncate" title={item.observacoes || ''}>
                          {item.observacoes || '—'}
                        </td>

                        {isGestorRh && (
                          <td className="py-3 px-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleToggleTurmaRapido(item)}
                                className="p-1 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                title="Alternar Turma (Natal ⇄ Ano Novo)"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAbrirModalEscala(item)}
                                className="p-1 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                title="Editar escala e valores de VR"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExcluirEscala(item)}
                                className="p-1 rounded-lg hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                                title="Remover da escala"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    )
                  })
                )}
              </tbody>
              {listaFiltrada.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-700 bg-slate-900/60 font-bold text-white">
                    <td className="py-3 px-3" colSpan={3}>
                      Total Consolidado ({listaFiltrada.length} colaboradores)
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-emerald-400">
                      {listaFiltrada.reduce((acc, c) => acc + (Number(c.dias_trabalhados) || 0), 0)} dias
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-slate-400">
                      {listaFiltrada.reduce((acc, c) => acc + (Number(c.dias_folga) || 0), 0)} dias
                    </td>
                    <td className="py-3 px-3 text-right text-slate-400">
                      Méd. R$ {(listaFiltrada.reduce((acc, c) => acc + (Number(c.valor_vr_diario) || 0), 0) / (listaFiltrada.length || 1)).toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-emerald-400 text-sm">
                      R$ {listaFiltrada.reduce((acc, c) => acc + (Number(c.total_vr) || 0), 0).toFixed(2)}
                    </td>
                    {isGestorRh && <td></td>}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto w-full min-w-0 space-y-4 sm:space-y-6">
      
      {/* ================= TOP HEADER BANNER ================= */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900/90 to-brand-950/50 border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-full bg-gradient-to-l from-brand-500/5 to-transparent pointer-events-none" />

        <div className="space-y-1.5 z-10 min-w-0">
          <div className="flex items-center gap-3">
            {/* Avatar com upload de foto (mesmo cabeçalho para todos os perfis) */}
            <label
              title="Alterar minha foto"
              className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden shrink-0 cursor-pointer group border border-brand-500/30 shadow-lg shadow-brand-500/10"
            >
              {minhaFoto ? (
                <img src={minhaFoto} alt={user?.nome || 'Foto'} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-brand-500/20 to-teal-500/20 text-brand-300 flex items-center justify-center text-xl sm:text-2xl font-black uppercase">
                  {(user?.nome || user?.login || 'U').charAt(0)}
                </div>
              )}
              {/* Overlay de edição */}
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                {salvandoFoto ? (
                  <Loader2 className="w-5 h-5 text-white animate-spin" />
                ) : (
                  <Camera className="w-5 h-5 text-white" />
                )}
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={handleUploadFoto}
                disabled={salvandoFoto}
                className="hidden"
              />
            </label>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-black text-white tracking-tight leading-tight truncate">
                {user?.nome || user?.login || 'Colaborador'}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-400">
                {user?.perfil || 'Colaborador'}
              </p>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 z-10">
          <button
            type="button"
            onClick={() => handleAbrirModalFerias()}
            className="btn-primary py-2 px-2.5 sm:py-2.5 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-bold shadow-lg shadow-brand-500/20 cursor-pointer"
          >
            <Palmtree className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Solicitar Férias</span>
          </button>

          <button
            type="button"
            onClick={() => handleAbrirModalDayOff()}
            className="py-2 px-2.5 sm:py-2.5 sm:px-4 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 hover:text-pink-200 border border-pink-500/40 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer shadow-md"
          >
            <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-pink-400 shrink-0" />
            <span>Solicitar Day Off</span>
          </button>

          {/* Botão de Plantão para Técnicos e RH */}
          {(isTecnico || isGestorRh) && (
            <button
              type="button"
              onClick={() => handleAbrirModalPlantao()}
              className="py-2 px-2.5 sm:py-2.5 sm:px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 hover:text-amber-200 border border-amber-500/40 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer shadow-md"
            >
              <PhoneCall className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" />
              <span>Informar Plantão</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleAbrirEdicaoHomeOffice()}
            className="py-2 px-2.5 sm:py-2.5 sm:px-4 rounded-xl bg-cyan-950/40 hover:bg-cyan-900/50 text-cyan-300 hover:text-cyan-200 border border-cyan-500/30 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer shadow-md"
          >
            <Home className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-400 shrink-0" />
            <span>{isGestorRh ? 'Escala Home Office' : 'Meu Home Office'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleAbrirModalFalta()}
            className="py-2 px-2.5 sm:py-2.5 sm:px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer shadow-md"
          >
            <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />
            <span>Atestado / Falta</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPontoModalOpen(true)}
            className="py-2 px-2.5 sm:py-2.5 sm:px-4 rounded-xl bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 hover:text-emerald-200 border border-emerald-500/30 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer shadow-md"
          >
            <Timer className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />
            <span>Controle de Ponto</span>
          </button>

          {/* Botão Funcionários (abre lista com resumo por colaborador) */}
          {isGestorRh && (
            <button
              type="button"
              onClick={() => setIsFuncionariosModalOpen(true)}
              className="py-2 px-2.5 sm:py-2.5 sm:px-4 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 hover:text-purple-200 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 shadow-sm transition-all cursor-pointer"
            >
              <Users2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-400 shrink-0" />
              <span>Funcionários</span>
            </button>
          )}
        </div>
      </div>

      {/* ================= NAVIGATION TABS ================= */}
      {isGestorRh ? (
        /* --- ABAS PARA GESTOR / ADMIN --- */
        <div className="flex items-center gap-1.5 border-b border-slate-800 pb-3 overflow-x-auto sm:flex-wrap [&>button]:shrink-0 [&>button]:whitespace-nowrap [&>button]:px-2 [&>button]:py-1.5 [&>button]:text-[11px] sm:[&>button]:px-3.5 sm:[&>button]:py-2 sm:[&>button]:text-xs">
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'dashboard'
                ? "bg-brand-500/15 text-brand-300 border border-brand-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Activity className="w-4 h-4 text-brand-400" />
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('plantoes_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'plantoes_equipe'
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <PhoneCall className="w-4 h-4 text-amber-400" />
            <span>Plantões</span>
            {todosPlantoesEquipe.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-mono">
                {todosPlantoesEquipe.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('ferias_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'ferias_equipe'
                ? "bg-brand-500/15 text-brand-300 border border-brand-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Palmtree className="w-4 h-4 text-amber-400" />
            <span>Férias</span>
            {todasFeriasEquipe.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-brand-500/20 text-brand-300 font-mono">
                {todasFeriasEquipe.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('dayoff_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'dayoff_equipe'
                ? "bg-pink-500/20 text-pink-300 border border-pink-500/40 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Gift className="w-4 h-4 text-pink-400" />
            <span>Day Off</span>
            {todasDayOffEquipe.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-pink-500/20 text-pink-300 font-mono">
                {todasDayOffEquipe.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('home_office_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'home_office_equipe'
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Home className="w-4 h-4 text-cyan-400" />
            <span>Escala</span>
            {todasEscalasEquipe.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300 font-mono">
                {todasEscalasEquipe.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('faltas_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'faltas_equipe'
                ? "bg-brand-500/15 text-brand-300 border border-brand-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <FileText className="w-4 h-4 text-emerald-400" />
            <span>Faltas</span>
            {todasFaltasEquipe.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-mono">
                {todasFaltasEquipe.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('ponto_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'ponto_equipe'
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Timer className="w-4 h-4 text-emerald-400" />
            <span>Ponto</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('controle_mensal_vr')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'controle_mensal_vr'
                ? "bg-teal-500/15 text-teal-300 border border-teal-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Utensils className="w-4 h-4 text-teal-400" />
            <span>Dias & VR</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('jornada_equipe')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'jornada_equipe'
                ? "bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Clock className="w-4 h-4 text-indigo-400" />
            <span>Jornada</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('equipe_dossie')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'equipe_dossie'
                ? "bg-brand-500/15 text-brand-300 border border-brand-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Users2 className="w-4 h-4 text-blue-400" />
            <span>Dossiê</span>
            {usuarios.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-blue-500/20 text-blue-300 font-mono">
                {usuarios.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('escala_fim_ano')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'escala_fim_ano'
                ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <TreePine className="w-4 h-4 text-emerald-400" />
            <span>Fim de Ano & VR</span>
            {todasEscalasFimAno.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-300 font-mono">
                {todasEscalasFimAno.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('gestao_aprovacoes')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer sm:ml-auto",
              tab === 'gestao_aprovacoes'
                ? "bg-purple-500/20 text-purple-300 border border-purple-500/40 shadow-sm"
                : "text-purple-400/80 hover:text-purple-300 hover:bg-purple-950/30 border border-purple-500/20"
            )}
          >
            <Shield className="w-4 h-4 text-purple-400" />
            <span>Aprovações</span>
            {kpis.feriasPendentes.length + kpis.faltasPendentes.length + kpis.dayOffPendentes.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-purple-500/30 text-purple-200 font-mono font-bold">
                {kpis.feriasPendentes.length + kpis.faltasPendentes.length + kpis.dayOffPendentes.length}
              </span>
            )}
          </button>
        </div>
      ) : (
        /* --- ABAS PARA COLABORADOR COMUM (NÃO-ADMIN) --- */
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3 overflow-x-auto sm:flex-wrap [&>button]:shrink-0 [&>button]:whitespace-nowrap [&>button]:px-2 [&>button]:py-1.5 [&>button]:text-[11px] sm:[&>button]:px-3.5 sm:[&>button]:py-2 sm:[&>button]:text-xs">
          <button
            type="button"
            onClick={() => setTab('minhas_ferias')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'minhas_ferias'
                ? "bg-brand-500/15 text-brand-300 border border-brand-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Palmtree className="w-4 h-4 text-amber-400" />
            <span>Férias</span>
            {minhasFerias.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-brand-500/20 text-brand-300 font-mono">
                {minhasFerias.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('meu_day_off')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'meu_day_off'
                ? "bg-pink-500/20 text-pink-300 border border-pink-500/40 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Gift className="w-4 h-4 text-pink-400" />
            <span>Day Off</span>
            {meuDayOffAnoAtual && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-pink-500/20 text-pink-300 font-mono">
                {meuDayOffAnoAtual.status === 'Aprovado' ? '✓' : meuDayOffAnoAtual.status === 'Pendente' ? '⏳' : '!'}
              </span>
            )}
          </button>

          {/* Aba Meus Plantões (Para Técnicos ou quem tem plantões) */}
          {(isTecnico || meusPlantoes.length > 0) && (
            <button
              type="button"
              onClick={() => setTab('meus_plantoes')}
              className={clsx(
                "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                tab === 'meus_plantoes'
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
              )}
            >
              <PhoneCall className="w-4 h-4 text-amber-400" />
              <span>Plantões</span>
              {meusPlantoes.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-mono">
                  {meusPlantoes.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setTab('meu_home_office')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'meu_home_office'
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <Home className="w-4 h-4 text-cyan-400" />
            <span>Escala</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('minhas_faltas')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'minhas_faltas'
                ? "bg-brand-500/15 text-brand-300 border border-brand-500/30 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <FileText className="w-4 h-4 text-emerald-400" />
            <span>Faltas</span>
            {minhasFaltas.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-mono">
                {minhasFaltas.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('escala_fim_ano')}
            className={clsx(
              "px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
              tab === 'escala_fim_ano'
                ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent"
            )}
          >
            <TreePine className="w-4 h-4 text-emerald-400" />
            <span>Escala Fim de Ano</span>
            {todasEscalasFimAno.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-300 font-mono">
                {todasEscalasFimAno.length}
              </span>
            )}
          </button>
        </div>
      )}

      {/* ================= MAIN CONTENT ================= */}
      {loading ? (
        <div className="py-24 text-center text-slate-400 text-sm animate-pulse">
          Carregando informações de RH...
        </div>
      ) : !isGestorRh ? (
        /* ================= VISTA DO COLABORADOR (NÃO-ADMIN) ================= */
        <div className="space-y-6">

          {/* Visão geral da equipe — útil para todos (plantão, férias, home office, quadro) */}
          {renderDashboardCards()}
          
          {tab === 'minhas_ferias' && (
            <div className="space-y-5">
              <div className="p-3 sm:p-4 rounded-2xl bg-brand-500/5 border border-brand-500/20 flex items-start gap-2.5 sm:gap-3">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-brand-400 shrink-0 mt-0.5" />
                <div className="text-[11px] sm:text-xs text-slate-300 space-y-1">
                  <p className="font-bold text-white">Regra de Férias Mantran (2 Quinzenas):</p>
                  <p className="text-slate-400">
                    Você tem direito a <strong>2 quinzenas separadas (15 dias cada)</strong>. 
                    Nenhum colaborador pode tirar férias no mesmo período que outro colega. 
                    Clique em <strong>"Solicitar Férias"</strong> acima para agendar seu período.
                  </p>
                </div>
              </div>

              {minhasFerias.length === 0 ? (
                <div className="bg-dark-card border border-slate-800 rounded-3xl p-6 sm:p-12 text-center text-slate-400 space-y-3">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-slate-800/60 border border-slate-700/60 mx-auto flex items-center justify-center text-slate-500">
                    <Palmtree className="w-6 h-6 sm:w-7 sm:h-7 opacity-60" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white">Nenhuma solicitação de férias cadastrada</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Planeje suas 2 quinzenas de descanso clicando no botão "Solicitar Férias" no topo.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {minhasFeriasOrdenadas.map((f) => (
                    <div 
                      key={f.id} 
                      className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-4 hover:border-slate-700 transition-all"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                          Vigência: <strong className="text-white">{f.ano_vigencia}</strong>
                        </span>
                        {getStatusBadge(f.status)}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-brand-400">1ª Quinzena</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-500/10 text-brand-300 font-semibold">
                              {f.quinzena_1_dias} dias
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-white">
                            {formatDateDisplay(f.quinzena_1_inicio)} até {formatDateDisplay(f.quinzena_1_fim)}
                          </p>
                        </div>

                        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-teal-400">2ª Quinzena</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-300 font-semibold">
                              {f.quinzena_2_inicio ? `${f.quinzena_2_dias || 15} dias` : 'A definir'}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-white">
                            {f.quinzena_2_inicio ? (
                              `${formatDateDisplay(f.quinzena_2_inicio)} até ${formatDateDisplay(f.quinzena_2_fim)}`
                            ) : (
                              <span className="text-slate-500 italic">Pendente de agendamento</span>
                            )}
                          </p>
                        </div>
                      </div>

                      {f.observacoes && (
                        <p className="text-xs text-slate-300 bg-slate-900/40 p-2.5 rounded-xl border border-slate-800/50">
                          <strong className="text-slate-400 block text-[11px]">Minhas Observações:</strong>
                          {f.observacoes}
                        </p>
                      )}

                      {f.resposta_rh && (
                        <p className="text-xs text-amber-200 bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/20">
                          <strong className="text-amber-400 block text-[11px]">Retorno do RH:</strong>
                          {f.resposta_rh}
                        </p>
                      )}

                      <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Solicitado em {formatDateDisplay(f.created_at)}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleAbrirModalFerias(undefined, f)}
                            title="Editar / Corrigir Datas"
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-brand-400" />
                            Editar
                          </button>
                          {f.aprovado_por && (
                            <span>Avaliado por: <strong className="text-slate-300">{f.aprovado_por}</strong></span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB: MEU DAY OFF (COLABORADOR) */}
          {tab === 'meu_day_off' && (
            <div className="space-y-5">
              {/* Banner Informativo / Regra do Day Off */}
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-pink-950/40 via-purple-950/30 to-slate-900 border border-pink-500/30 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-pink-500/20 border border-pink-500/40 flex items-center justify-center text-pink-400 shrink-0 shadow-lg shadow-pink-500/10">
                    <Cake className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>Day Off de Aniversário</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 font-extrabold uppercase border border-pink-500/30">
                        Benefício Mantran
                      </span>
                    </h3>
                    <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                      Você tem direito a <strong>1 dia de folga comemorativa</strong> no mês do seu aniversário (utilizável em até <strong>30 dias</strong> dentro do período de aniversário). O agendamento é sujeito à aprovação prévia do RH.
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAbrirModalDayOff()}
                    className="w-full sm:w-auto py-2.5 px-4 rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-600 hover:to-purple-700 text-white font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-pink-500/25"
                  >
                    <PartyPopper className="w-4 h-4" />
                    <span>{meuDayOffAnoAtual ? 'Alterar / Novo Pedido' : 'Solicitar Meu Day Off'}</span>
                  </button>
                </div>
              </div>

              {/* Se o usuário ainda não cadastrou a Data de Nascimento */}
              {!minhaDataNascimento ? (
                <div className="bg-dark-card border-2 border-dashed border-pink-500/40 rounded-3xl p-6 sm:p-10 text-center space-y-4 shadow-xl">
                  <div className="w-14 h-14 rounded-2xl bg-pink-500/15 border border-pink-500/30 mx-auto flex items-center justify-center text-pink-400">
                    <Gift className="w-7 h-7 animate-bounce" />
                  </div>
                  <div className="max-w-md mx-auto space-y-2">
                    <h4 className="text-base font-bold text-white">Informe sua Data de Nascimento</h4>
                    <p className="text-xs text-slate-400">
                      Para calcular a janela de 30 dias liberada para o seu Day Off, precisamos que você confirme a sua data de nascimento.
                    </p>
                  </div>

                  <div className="max-w-xs mx-auto flex flex-col sm:flex-row gap-2.5 pt-2">
                    <input
                      type="date"
                      value={dayOffDataNascimento}
                      onChange={e => setDayOffDataNascimento(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:border-pink-500 flex-1"
                    />
                    <button
                      type="button"
                      disabled={salvandoDataNascModal || !dayOffDataNascimento}
                      onClick={() => handleSalvarDataNascimentoUsuario(user?.id || '', dayOffDataNascimento)}
                      className="py-2.5 px-4 rounded-xl bg-pink-500 hover:bg-pink-600 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>{salvandoDataNascModal ? 'Salvando...' : 'Salvar'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Detalhes do Day Off do Colaborador com Data de Nascimento cadastrada */
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Card: Meu Período de Aniversário & Janela de Validade */}
                  <div className="p-5 rounded-3xl bg-dark-card border border-slate-800 shadow-xl space-y-4 md:col-span-1">
                    <div className="flex items-center gap-2.5 text-pink-400 text-xs font-bold uppercase tracking-wider">
                      <Cake className="w-4 h-4" />
                      <span>Meus Dados de Aniversário</span>
                    </div>

                    <div className="space-y-3">
                      <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-1">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Data de Nascimento</span>
                        <p className="text-base font-black text-white flex items-center justify-between">
                          <span>{formatDateDisplay(minhaDataNascimento)}</span>
                          <span className="text-xs px-2 py-0.5 rounded-md bg-pink-500/15 text-pink-300 font-bold">
                            {meuCalculoDayOff?.mesNome}
                          </span>
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-1">
                        <span className="text-[11px] font-bold text-pink-400 uppercase tracking-wider">Janela de 30 Dias ({anoVigencia})</span>
                        <p className="text-xs font-bold text-slate-200">
                          {formatDateDisplay(meuCalculoDayOff?.janelaInicio)} até {formatDateDisplay(meuCalculoDayOff?.janelaFim)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Prazo máximo para usufruir da folga no exercício {anoVigencia}.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAbrirModalDayOff()}
                        className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-pink-400" />
                        <span>Atualizar Data de Nascimento</span>
                      </button>
                    </div>
                  </div>

                  {/* Card: Status do Day Off no Ano Vigente */}
                  <div className="p-5 rounded-3xl bg-dark-card border border-slate-800 shadow-xl space-y-4 md:col-span-2 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                          Vigência: <strong className="text-white font-mono">{anoVigencia}</strong>
                        </span>
                        {meuDayOffAnoAtual ? getStatusBadge(meuDayOffAnoAtual.status) : (
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30">
                            Disponível para Solicitar
                          </span>
                        )}
                      </div>

                      <div className="mt-4">
                        {meuDayOffAnoAtual ? (
                          <div className="space-y-4">
                            <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-2">
                              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Data Escolhida para o Day Off</span>
                              <p className="text-xl sm:text-2xl font-black text-pink-300 font-mono flex items-center gap-2">
                                <Calendar className="w-5 h-5 text-pink-400" />
                                {formatDateDisplay(meuDayOffAnoAtual.data_solicitada)}
                              </p>
                            </div>

                            {meuDayOffAnoAtual.observacoes && (
                              <p className="text-xs text-slate-300 bg-slate-900/50 p-3 rounded-xl border border-slate-800">
                                <strong className="text-slate-400 block text-[11px]">Minhas Observações:</strong>
                                {meuDayOffAnoAtual.observacoes}
                              </p>
                            )}

                            {meuDayOffAnoAtual.resposta_rh && (
                              <p className="text-xs text-amber-200 bg-amber-500/10 p-3 rounded-xl border border-amber-500/20">
                                <strong className="text-amber-400 block text-[11px]">Retorno da Gestão de RH:</strong>
                                {meuDayOffAnoAtual.resposta_rh}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="text-center py-8 space-y-3">
                            <div className="w-12 h-12 rounded-2xl bg-pink-500/10 text-pink-400 mx-auto flex items-center justify-center">
                              <PartyPopper className="w-6 h-6" />
                            </div>
                            <h4 className="text-sm font-bold text-white">Você ainda não solicitou seu Day Off de {anoVigencia}</h4>
                            <p className="text-xs text-slate-400 max-w-sm mx-auto">
                              Aproveite seu benefício e escolha o dia ideal dentro da janela de aniversário para descansar e comemorar.
                            </p>
                            <button
                              type="button"
                              onClick={() => handleAbrirModalDayOff()}
                              className="btn-primary py-2 px-5 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                            >
                              <Gift className="w-4 h-4" />
                              <span>Escolher Data da Folga</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {meuDayOffAnoAtual && (
                      <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Solicitado em {formatDateDisplay(meuDayOffAnoAtual.created_at)}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleAbrirModalDayOff(undefined, meuDayOffAnoAtual)}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-pink-400" />
                            Editar
                          </button>
                          {meuDayOffAnoAtual.aprovado_por && (
                            <span>Avaliado por: <strong className="text-slate-300">{meuDayOffAnoAtual.aprovado_por}</strong></span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: MEUS PLANTÕES (TÉCNICOS) */}
          {tab === 'meus_plantoes' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-dark-card border border-slate-800 p-4 rounded-2xl">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <PhoneCall className="w-4 h-4 text-amber-400" />
                    Meus Plantões de Final de Semana
                  </h3>
                  <p className="text-xs text-slate-400">
                    Histórico dos finais de semana em que você esteve de plantão de suporte e status de pagamento.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleAbrirModalPlantao()}
                  className="btn-primary py-2 px-3.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Informar Plantão</span>
                </button>
              </div>

              {meusPlantoes.length === 0 ? (
                <div className="bg-dark-card border border-slate-800 rounded-3xl p-6 sm:p-12 text-center text-slate-400 space-y-3">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 mx-auto flex items-center justify-center text-amber-400">
                    <PhoneCall className="w-6 h-6 sm:w-7 sm:h-7" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white">Nenhum plantão registrado ainda</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Esteve de plantão no final de semana? Clique em "Informar Plantão" acima para registrar as datas e garantir o pagamento pelo RH.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {meusPlantoes.map((item) => (
                    <div 
                      key={item.id}
                      className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3 hover:border-slate-700 transition-all"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <Calendar className="w-4 h-4 text-amber-400" />
                          Final de Semana
                        </span>
                        {getStatusBadge(item.status_pagamento)}
                      </div>

                      <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 space-y-1">
                        <span className="text-slate-400 text-[11px] block">Período de Plantão:</span>
                        <p className="text-sm font-bold text-white font-mono">
                          {formatDateDisplay(item.data_inicio)} a {formatDateDisplay(item.data_fim)}
                        </p>
                      </div>

                      {item.valor_plantao !== null && item.valor_plantao !== undefined && (
                        <div className="flex items-center justify-between text-xs bg-emerald-500/10 p-2.5 rounded-xl border border-emerald-500/20">
                          <span className="text-emerald-400 font-bold">Valor do Plantão:</span>
                          <span className="text-emerald-300 font-bold font-mono">
                            R$ {Number(item.valor_plantao).toFixed(2).replace('.', ',')}
                          </span>
                        </div>
                      )}

                      {item.observacoes && (
                        <p className="text-xs text-slate-300 bg-slate-900/40 p-2.5 rounded-lg border border-slate-800/40">
                          <strong className="text-slate-400 block text-[10px] mb-0.5">Observações:</strong>
                          {item.observacoes}
                        </p>
                      )}

                      <div className="pt-2 border-t border-slate-800/60 text-[11px] text-slate-500">
                        Registrado em {formatDateDisplay(item.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'meu_home_office' && (
            <div className="space-y-5">
            {/* Card: Minha Jornada de Trabalho (somente leitura) */}
            <div className="bg-dark-card border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Minha Jornada de Trabalho</h3>
                  <p className="text-xs text-slate-400">Horário definido pelo RH.</p>
                </div>
              </div>

              {minhaJornada ? (
                <div className="space-y-3">
                  {/* Dias */}
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      { key: 'segunda', label: 'Seg' },
                      { key: 'terca', label: 'Ter' },
                      { key: 'quarta', label: 'Qua' },
                      { key: 'quinta', label: 'Qui' },
                      { key: 'sexta', label: 'Sex' },
                      { key: 'sabado', label: 'Sáb' },
                      { key: 'domingo', label: 'Dom' },
                    ] as { key: keyof JornadaTrabalho; label: string }[]).map(d => (
                      <span
                        key={d.key}
                        className={clsx(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold border',
                          minhaJornada[d.key]
                            ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                            : 'bg-slate-900 text-slate-600 border-slate-800'
                        )}
                      >
                        {d.label}
                      </span>
                    ))}
                  </div>
                  {/* Horários */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Expediente</span>
                      <p className="text-lg font-bold text-white tabular-nums mt-0.5">
                        {(minhaJornada.hora_entrada || '').slice(0, 5)} às {(minhaJornada.hora_saida || '').slice(0, 5)}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Almoço</span>
                      <p className="text-lg font-bold text-white tabular-nums mt-0.5">
                        {minhaJornada.almoco_inicio
                          ? `${(minhaJornada.almoco_inicio || '').slice(0, 5)} às ${(minhaJornada.almoco_fim || '').slice(0, 5)}`
                          : 'Sem intervalo'}
                      </p>
                    </div>
                  </div>
                  {minhaJornada.observacoes && (
                    <p className="text-xs text-slate-400 italic">"{minhaJornada.observacoes}"</p>
                  )}

                  {/* Banco de horas acumulado */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-indigo-400" />
                      Banco de Horas
                    </span>
                    <span className={clsx(
                      'text-lg font-black tabular-nums',
                      meuBancoHoras.saldoAcumuladoMin > 0 ? 'text-emerald-400'
                      : meuBancoHoras.saldoAcumuladoMin < 0 ? 'text-rose-400'
                      : 'text-slate-300'
                    )}>
                      {meuBancoHoras.diasComputados > 0 ? formatSaldo(meuBancoHoras.saldoAcumuladoMin) : '0h00'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic py-2">
                  Sua jornada de trabalho ainda não foi definida pelo RH.
                </p>
              )}
            </div>

            {/* Card: Home Office */}
            <div className="bg-dark-card border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Laptop className="w-5 h-5 text-cyan-400" />
                    Minha Escala de Trabalho Semanal
                  </h3>
                  <p className="text-xs text-slate-400">
                    Veja sua escala atual e clique no botão para alterar seus dias de Home Office.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleAbrirEdicaoHomeOffice()}
                  className="py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-slate-950 font-black text-xs flex items-center gap-2 transition-all cursor-pointer shadow-md"
                >
                  <Settings className="w-4 h-4" />
                  <span>Ajustar Meus Dias</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Regime Atual</span>
                  <p className="text-lg font-bold text-white">
                    {meuHomeOffice?.modalidade || 'Híbrido / Presencial'}
                  </p>
                  {meuHomeOffice?.observacoes && (
                    <p className="text-xs text-slate-400 italic">"{meuHomeOffice.observacoes}"</p>
                  )}
                </div>

                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-2">
                  <span className="text-xs font-bold text-cyan-400 uppercase tracking-wider">Dias em Home Office</span>
                  {(() => {
                    const isRemotoTotal = meuHomeOffice?.modalidade === '100% Remoto'
                    const diasSemana = [
                      { key: 'segunda', label: 'Segunda' },
                      { key: 'terca', label: 'Terça' },
                      { key: 'quarta', label: 'Quarta' },
                      { key: 'quinta', label: 'Quinta' },
                      { key: 'sexta', label: 'Sexta' },
                      { key: 'sabado', label: 'Sábado' },
                    ]
                    // Se for 100% Remoto, todos os dias úteis são home office
                    const diasHomeOffice = isRemotoTotal
                      ? diasSemana
                      : diasSemana.filter(d => (meuHomeOffice as any)?.[d.key])

                    if (diasHomeOffice.length === 0) {
                      return (
                        <p className="text-xs text-slate-400 pt-1">
                          🏢 Você não possui dias de Home Office. Atuação 100% presencial.
                        </p>
                      )
                    }

                    return (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {diasHomeOffice.map(d => (
                          <span
                            key={d.key}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                          >
                            🏠 {d.label}
                          </span>
                        ))}
                      </div>
                    )
                  })()}
                </div>
              </div>
            </div>
            </div>
          )}

          {tab === 'minhas_faltas' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between bg-dark-card border border-slate-800 p-4 rounded-2xl">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-emerald-400" />
                    Meus Comunicados de Falta e Atestados
                  </h3>
                  <p className="text-xs text-slate-400">Histórico de ausências justificadas enviadas ao RH.</p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsFaltaModalOpen(true)}
                  className="btn-primary py-2 px-3.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Novo Atestado / Falta</span>
                </button>
              </div>

              {minhasFaltas.length === 0 ? (
                <div className="bg-dark-card border border-slate-800 rounded-3xl p-6 sm:p-12 text-center text-slate-400 space-y-3">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-slate-800/60 border border-slate-700/60 mx-auto flex items-center justify-center text-slate-500">
                    <FileText className="w-6 h-6 sm:w-7 sm:h-7 opacity-60" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white">Nenhum atestado ou falta registrada</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Precisa justificar um dia de ausência médica? Clique em "Novo Atestado / Falta" acima.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Se houver mais de um mês com faltas registradas, exibe seletor de mês */}
                  {mesesDisponiveisMinhasFaltas.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-clean">
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
                        <Filter className="w-3 h-3" /> Filtrar Mês:
                      </span>
                      <button
                        type="button"
                        onClick={() => setMesFiltroMinhasFaltas('todos')}
                        className={clsx(
                          "px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer border",
                          mesFiltroMinhasFaltas === 'todos'
                            ? "bg-brand-500/20 text-brand-300 border-brand-500/40 shadow-sm"
                            : "bg-slate-900/80 text-slate-400 hover:text-slate-200 border-slate-800"
                        )}
                      >
                        Todos ({minhasFaltas.length})
                      </button>
                      {mesesDisponiveisMinhasFaltas.map(m => (
                        <button
                          key={m.mesChave}
                          type="button"
                          onClick={() => setMesFiltroMinhasFaltas(m.mesChave)}
                          className={clsx(
                            "px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer border flex items-center gap-1.5",
                            mesFiltroMinhasFaltas === m.mesChave
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-sm"
                              : "bg-slate-900/80 text-slate-400 hover:text-slate-200 border-slate-800"
                          )}
                        >
                          <span>{m.labelCurto}</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-slate-800 text-slate-400">
                            {m.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {minhasFaltasFiltradas.length === 0 ? (
                    <div className="bg-dark-card border border-slate-800 rounded-3xl p-6 sm:p-8 text-center text-slate-400 space-y-2">
                      <p className="text-sm font-semibold text-white">Nenhum atestado no mês selecionado.</p>
                      <button
                        type="button"
                        onClick={() => setMesFiltroMinhasFaltas('todos')}
                        className="text-xs text-brand-400 underline cursor-pointer"
                      >
                        Ver todos os meses
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {minhasFaltasFiltradas.map((item) => (
                        <div 
                          key={item.id}
                          className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3.5 hover:border-slate-700 transition-all flex flex-col justify-between"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-white">{item.motivo}</span>
                              {getStatusBadge(item.status)}
                            </div>

                            <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                              <div>
                                <span className="text-slate-400 block text-[11px]">Período:</span>
                                <span className="font-semibold text-white">
                                  {formatDateDisplay(item.data_falta_inicio)}
                                  {item.data_falta_fim && item.data_falta_fim !== item.data_falta_inicio && (
                                    ` até ${formatDateDisplay(item.data_falta_fim)}`
                                  )}
                                </span>
                              </div>
                              <span className="text-[10px] px-2 py-0.5 rounded bg-brand-500/10 text-brand-300 font-bold border border-brand-500/20">
                                {item.dias_afastamento}d
                              </span>
                            </div>

                            {item.descricao && (
                              <p className="text-xs text-slate-300 bg-slate-900/40 p-2.5 rounded-lg border border-slate-800/40">
                                {item.descricao}
                              </p>
                            )}
                          </div>

                          <div className="space-y-2 pt-2 border-t border-slate-800/60">
                            {item.arquivo_atestado_url ? (
                              <button
                                type="button"
                                onClick={() => setPreviewAtestado(item)}
                                className="w-full py-2 px-3 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                                <span className="truncate max-w-[200px]">Ver Comprovante Anexado</span>
                              </button>
                            ) : (
                              <div className="text-center py-1.5 text-[11px] text-slate-500 italic">
                                Sem documento anexado
                              </div>
                            )}

                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                              <span>{formatDateDisplay(item.created_at)}</span>
                              {item.aprovado_por && (
                                <span>RH: <strong className="text-slate-300">{item.aprovado_por}</strong></span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB: ESCALA DE FIM DE ANO (COLABORADOR) */}
          {tab === 'escala_fim_ano' && renderEscalaFimAnoView()}

        </div>
      ) : (
        /* ================= VISTA DA GESTÃO DE RH / ADMIN ================= */
        <div className="space-y-6">

          {/* TAB: DASHBOARD */}
          {tab === 'dashboard' && (
            <div className="space-y-6">
              
              {/* KPI CARDS */}
              {renderDashboardCards()}

              {/* PRESENÇA HOJE */}
              <div className="bg-dark-card border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-4">
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2 leading-tight">
                      <MapPin className="w-4 h-4 sm:w-5 sm:h-5 text-brand-400 shrink-0" />
                      <span>Presença & Alocação da Equipe Hoje ({new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })})</span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      Visão em tempo real de quem está no escritório presencial, em home office, férias ou atestado.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setTab('home_office_equipe')}
                    className="text-xs font-bold text-brand-400 hover:text-brand-300 flex items-center gap-1 cursor-pointer"
                  >
                    <span>Ver Escala Semanal</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {usuarios.map(u => {
                    const fAtiva = todasFeriasEquipe.find(f => {
                      if (f.status === 'Reprovado') return false
                      const matchUser = f.usuario_id === u.id || f.usuario_nome.toLowerCase() === u.nome.toLowerCase()
                      if (!matchUser) return false
                      const q1 = f.quinzena_1_inicio && f.quinzena_1_fim && (hojeStr >= f.quinzena_1_inicio && hojeStr <= f.quinzena_1_fim)
                      const q2 = f.quinzena_2_inicio && f.quinzena_2_fim && (hojeStr >= f.quinzena_2_inicio && hojeStr <= f.quinzena_2_fim)
                      return q1 || q2
                    })

                    const faAtiva = todasFaltasEquipe.find(fa => {
                      if (fa.status === 'Recusado') return false
                      const matchUser = fa.usuario_id === u.id || fa.usuario_nome.toLowerCase() === u.nome.toLowerCase()
                      if (!matchUser) return false
                      const fim = fa.data_falta_fim || fa.data_falta_inicio
                      return hojeStr >= fa.data_falta_inicio && hojeStr <= fim
                    })

                    const hoEscala = todasEscalasEquipe.find(h => h.usuario_id === u.id || h.usuario_nome.toLowerCase() === u.nome.toLowerCase())
                    const isHomeOfficeHoje = hoEscala?.modalidade === '100% Remoto' || (diaAtualProp && hoEscala?.[diaAtualProp])

                    let statusText = '🏢 Escritório Presencial'
                    let statusBg = 'bg-slate-900 border-slate-800 text-slate-300'
                    let badgeClass = 'bg-slate-800 text-slate-300 border-slate-700'

                    if (fAtiva) {
                      statusText = '🌴 Em Férias'
                      statusBg = 'bg-amber-950/20 border-amber-500/30 text-amber-200'
                      badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    } else if (faAtiva) {
                      statusText = '🩺 Atestado Médico'
                      statusBg = 'bg-red-950/20 border-red-500/30 text-red-200'
                      badgeClass = 'bg-red-500/15 text-red-300 border-red-500/30'
                    } else if (isHomeOfficeHoje) {
                      statusText = '🏠 Home Office Hoje'
                      statusBg = 'bg-cyan-950/20 border-cyan-500/30 text-cyan-200'
                      badgeClass = 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                    }

                    return (
                      <div 
                        key={u.id}
                        className={clsx("p-3.5 rounded-2xl border transition-all flex items-center justify-between", statusBg)}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-slate-800/80 border border-slate-700 font-bold flex items-center justify-center text-xs text-white uppercase shrink-0 overflow-hidden">
                            {u.foto_url ? (
                              <img src={u.foto_url} alt={u.nome} className="w-full h-full object-cover" />
                            ) : (
                              u.nome.charAt(0)
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate max-w-[150px]">{u.nome}</p>
                            <p className="text-[10px] text-slate-400 capitalize">{u.perfil}</p>
                          </div>
                        </div>

                        <span className={clsx("text-[10px] font-bold px-2 py-0.5 rounded-lg border", badgeClass)}>
                          {statusText}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB: PLANTÕES DE FIM DE SEMANA (GESTAO RH) */}
          {tab === 'plantoes_equipe' && (
            <div className="space-y-5">
              
              <div className="bg-dark-card border border-slate-800 p-5 rounded-3xl shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <PhoneCall className="w-5 h-5 text-amber-400" />
                    Gestão de Plantões de Final de Semana (Técnicos)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Controle dos plantões informados pelos técnicos, aprovação e registro para pagamento.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleAbrirModalPlantao()}
                    className="py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs flex items-center gap-2 transition-all cursor-pointer shadow-lg shadow-amber-500/20"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Cadastrar Plantão</span>
                  </button>
                </div>
              </div>

              {/* Cards de Resumo de Pagamentos */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-1">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total de Plantões</span>
                  <p className="text-2xl font-black text-white">{todosPlantoesEquipe.length}</p>
                  <p className="text-[11px] text-slate-400">registrados no histórico</p>
                </div>

                <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/30 space-y-1">
                  <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">Pendentes de Pagamento</span>
                  <p className="text-2xl font-black text-amber-300">
                    {kpis.plantoesPendentesPagamento.length} plantões
                  </p>
                  <p className="text-[11px] text-amber-400/80">
                    Aguardando lançamento/pagamento pelo RH
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-emerald-950/20 border border-emerald-500/30 space-y-1">
                  <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Plantões Pagos</span>
                  <p className="text-2xl font-black text-emerald-300">
                    {todosPlantoesEquipe.filter(p => p.status_pagamento === 'Pago').length} plantões
                  </p>
                  <p className="text-[11px] text-emerald-400/80">
                    Quitados na folha de pagamento
                  </p>
                </div>
              </div>

              {/* Tabela de Plantões */}
              <div className="bg-dark-card border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="p-4">Técnico Plantonista</th>
                        <th className="p-4">Período (Fim de Semana)</th>
                        <th className="p-4">Valor (R$)</th>
                        <th className="p-4">Status Pagamento</th>
                        <th className="p-4">Observações</th>
                        <th className="p-4 text-right">Ações do RH</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {todosPlantoesEquipe.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-slate-500">
                            Nenhum plantão de final de semana registrado no momento.
                          </td>
                        </tr>
                      ) : (
                        todosPlantoesEquipe.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-850/50 transition-colors">
                            <td className="p-4 font-bold text-white">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-500/30 text-amber-300 font-bold flex items-center justify-center text-xs">
                                  {p.tecnico_nome.charAt(0)}
                                </div>
                                <span>{p.tecnico_nome}</span>
                              </div>
                            </td>

                            <td className="p-4 font-mono font-bold text-white">
                              {formatDateDisplay(p.data_inicio)} a {formatDateDisplay(p.data_fim)}
                            </td>

                            <td className="p-4 font-mono font-bold text-emerald-400">
                              {p.valor_plantao !== null && p.valor_plantao !== undefined 
                                ? `R$ ${Number(p.valor_plantao).toFixed(2).replace('.', ',')}` 
                                : <span className="text-slate-500 font-normal">A definir</span>}
                            </td>

                            <td className="p-4">
                              {getStatusBadge(p.status_pagamento)}
                            </td>

                            <td className="p-4 text-slate-400 max-w-xs truncate">
                              {p.observacoes || '-'}
                            </td>

                            <td className="p-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setPlantaoPagamentoItem(p)
                                  setPagamentoStatus(p.status_pagamento || 'Pago')
                                  setPagamentoValor(p.valor_plantao !== null && p.valor_plantao !== undefined ? p.valor_plantao : '')
                                  setPagamentoObs(p.observacoes || '')
                                }}
                                className="px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold transition-all cursor-pointer"
                              >
                                {p.status_pagamento === 'Pago' ? 'Editar' : 'Pagar / Avaliar'}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          )}

          {/* TAB: FÉRIAS EQUIPE */}
          {tab === 'ferias_equipe' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-dark-card border border-slate-800 p-4 rounded-2xl">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Palmtree className="w-4 h-4 text-amber-400" />
                    Solicitações de Férias de Todos os Colaboradores ({todasFeriasEquipe.length})
                  </h3>
                  <p className="text-xs text-slate-400">Avalie e aprove períodos de descanso das 2 quinzenas.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {feriasEquipeOrdenadas.map((f) => (
                  <div 
                    key={f.id} 
                    className="bg-dark-card border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4 hover:border-slate-700 transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-brand-500/20 border border-brand-500/30 text-brand-300 font-bold flex items-center justify-center text-xs">
                          {f.usuario_nome.charAt(0)}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-white">{f.usuario_nome}</p>
                          <span className="text-[10px] text-slate-400">Exercício: {f.ano_vigencia}</span>
                        </div>
                      </div>
                      {getStatusBadge(f.status)}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                        <span className="text-xs font-bold text-brand-400 block">1ª Quinzena</span>
                        <p className="text-xs font-semibold text-white">
                          {formatDateDisplay(f.quinzena_1_inicio)} a {formatDateDisplay(f.quinzena_1_fim)}
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800/80 space-y-1">
                        <span className="text-xs font-bold text-teal-400 block">2ª Quinzena</span>
                        <p className="text-xs font-semibold text-white">
                          {f.quinzena_2_inicio ? `${formatDateDisplay(f.quinzena_2_inicio)} a ${formatDateDisplay(f.quinzena_2_fim)}` : 'A definir'}
                        </p>
                      </div>
                    </div>

                    {f.observacoes && (
                      <p className="text-xs text-slate-300 bg-slate-900/40 p-2.5 rounded-xl border border-slate-800/50">
                        <strong className="text-slate-400 block text-[11px]">Obs do Colaborador:</strong>
                        {f.observacoes}
                      </p>
                    )}

                    {f.resposta_rh && (
                      <p className="text-xs text-amber-200 bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/20">
                        <strong className="text-amber-400 block text-[11px]">Parecer do RH:</strong>
                        {f.resposta_rh}
                      </p>
                    )}

                    <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500">
                      <span>{formatDateDisplay(f.created_at)}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAbrirModalFerias(undefined, f)}
                          title="Editar / Corrigir Datas"
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-brand-400" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setItemAvaliacao({ type: 'ferias', item: f })
                            setStatusAvaliacao(f.status || 'Aprovado')
                            setRespostaRh(f.resposta_rh || '')
                          }}
                          className="px-3 py-1.5 rounded-lg bg-brand-500/10 hover:bg-brand-500/20 text-brand-300 border border-brand-500/30 text-xs font-bold transition-all cursor-pointer"
                        >
                          Avaliar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExcluirFerias(f.id, f.usuario_nome)}
                          title="Excluir Registro de Férias"
                          className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 text-xs transition-all cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: DAY OFF EQUIPE (GESTOR / ADMIN) */}
          {tab === 'dayoff_equipe' && (
            <div className="space-y-5">
              {/* Header do Day Off da Equipe */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-dark-card border border-slate-800 p-4 sm:p-5 rounded-3xl">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <Gift className="w-5 h-5 text-pink-400" />
                    Gestão de Day Off & Aniversariantes ({todasDayOffEquipe.length})
                  </h3>
                  <p className="text-xs text-slate-400">
                    Acompanhe os aniversariantes, janela de 30 dias liberada e aprove os pedidos de folga comemorativa.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleAbrirModalDayOff()}
                    className="py-2.5 px-4 rounded-xl bg-pink-500 hover:bg-pink-600 text-slate-950 font-black text-xs flex items-center gap-2 transition-all cursor-pointer shadow-lg shadow-pink-500/20"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Cadastrar Day Off</span>
                  </button>
                </div>
              </div>

              {/* Painel: Aniversariantes do Mês e Próximos */}
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/60 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-pink-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Cake className="w-4 h-4" /> Aniversariantes da Equipe
                  </span>
                  <span className="text-[11px] text-slate-400 font-medium">
                    {aniversariantesEquipe.length} colaboradores com aniversário cadastrado
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {aniversariantesEquipe.length === 0 ? (
                    <div className="col-span-full py-4 text-center text-slate-500 text-xs italic">
                      Nenhum colaborador com data de nascimento cadastrada ainda. Ao abrir o Day Off ou editar o colaborador, informe a data.
                    </div>
                  ) : (
                    aniversariantesEquipe.map(item => (
                      <div
                        key={item.usuario.id}
                        className={clsx(
                          "p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-2.5",
                          item.isMesAtual
                            ? "bg-pink-950/20 border-pink-500/40 shadow-sm shadow-pink-500/10"
                            : "bg-slate-900/80 border-slate-800"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-pink-500/20 text-pink-300 font-bold flex items-center justify-center text-xs shrink-0">
                            {item.usuario.nome.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                              <span>{item.usuario.nome}</span>
                              {item.isMesAtual && <span title="Aniversariante deste mês!">🎂</span>}
                            </p>
                            <span className="text-[10px] text-slate-400 block font-mono">
                              {item.calc?.diaNasc}/{item.calc?.mesNasc} ({item.calc?.mesNome})
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {item.dayOff ? (
                            getStatusBadge(item.dayOff.status)
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleAbrirModalDayOff(item.usuario)}
                              className="text-[10px] px-2 py-1 rounded-lg bg-pink-500/10 hover:bg-pink-500/20 text-pink-300 border border-pink-500/30 font-bold transition-all cursor-pointer"
                            >
                              Lançar
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Tabela de Solicitações de Day Off */}
              <div className="bg-dark-card border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="p-4">Colaborador</th>
                        <th className="p-4">Nascimento / Aniversário</th>
                        <th className="p-4">Data Solicitada (Folga)</th>
                        <th className="p-4">Janela Permitida (30 Dias)</th>
                        <th className="p-4">Status</th>
                        <th className="p-4">Observações</th>
                        <th className="p-4 text-right">Ações do RH</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {todasDayOffEquipe.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-slate-500">
                            Nenhuma solicitação de Day Off registrada até o momento.
                          </td>
                        </tr>
                      ) : (
                        todasDayOffEquipe.map(d => {
                          const calc = getCalculoDayOff(d.data_nascimento, d.ano_vigencia)
                          return (
                            <tr key={d.id} className="hover:bg-slate-850/50 transition-colors">
                              <td className="p-4 font-bold text-white">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-full bg-pink-500/20 border border-pink-500/30 text-pink-300 font-bold flex items-center justify-center text-xs">
                                    {d.usuario_nome.charAt(0)}
                                  </div>
                                  <div>
                                    <span>{d.usuario_nome}</span>
                                    <span className="text-[10px] text-slate-500 block">Exercício: {d.ano_vigencia}</span>
                                  </div>
                                </div>
                              </td>

                              <td className="p-4 text-slate-300">
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-semibold">{formatDateDisplay(d.data_nascimento)}</span>
                                    {calcularIdade(d.data_nascimento) !== null && (
                                      <span className="px-1.5 py-0.2 text-[10px] rounded bg-pink-500/15 text-pink-300 border border-pink-500/30 font-bold">
                                        {calcularIdade(d.data_nascimento)}a
                                      </span>
                                    )}
                                  </div>
                                  {calc && (
                                    <span className="text-[10px] text-pink-400 block">
                                      {calc.mesNome}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="p-4 font-mono font-bold text-pink-300 text-sm">
                                {formatDateDisplay(d.data_solicitada)}
                              </td>

                              <td className="p-4 text-slate-400 text-[11px] font-mono">
                                {calc ? `${formatDateDisplay(calc.janelaInicio)} a ${formatDateDisplay(calc.janelaFim)}` : '-'}
                              </td>

                              <td className="p-4">
                                {getStatusBadge(d.status)}
                              </td>

                              <td className="p-4 text-slate-400 max-w-xs truncate">
                                {d.observacoes || d.resposta_rh || '-'}
                              </td>

                              <td className="p-4 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleAbrirModalDayOff(undefined, d)}
                                    title="Editar Dados"
                                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs transition-all cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-pink-400" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setItemAvaliacao({ type: 'dayoff', item: d })
                                      setStatusAvaliacao(d.status || 'Aprovado')
                                      setRespostaRh(d.resposta_rh || '')
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 border border-pink-500/30 text-xs font-bold transition-all cursor-pointer"
                                  >
                                    Avaliar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleExcluirDayOff(d.id, d.usuario_nome)}
                                    title="Excluir Solicitação"
                                    className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 text-xs transition-all cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: ESCALA HOME OFFICE EQUIPE */}
          {tab === 'home_office_equipe' && (
            <div className="space-y-4">
              <div className="bg-dark-card border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="p-4">Colaborador</th>
                        <th className="p-4">Modalidade</th>
                        <th className="p-4 text-center">Seg</th>
                        <th className="p-4 text-center">Ter</th>
                        <th className="p-4 text-center">Qua</th>
                        <th className="p-4 text-center">Qui</th>
                        <th className="p-4 text-center">Sex</th>
                        <th className="p-4 text-center font-black text-red-500">Hoje</th>
                        <th className="p-4 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {todasEscalasEquipe.map((item) => {
                        const isHojeRemoto = item.modalidade === '100% Remoto' || (diaAtualProp && item[diaAtualProp])
                        return (
                          <tr key={item.id} className="hover:bg-slate-850/50 transition-colors">
                            <td className="p-4 font-bold text-white">{item.usuario_nome}</td>
                            <td className="p-4">
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                {item.modalidade}
                              </span>
                            </td>
                            {['segunda', 'terca', 'quarta', 'quinta', 'sexta'].map((diaKey) => {
                              const isRemoto = item.modalidade === '100% Remoto' || (item as any)[diaKey]
                              return (
                                <td key={diaKey} className="p-4 text-center">
                                  {isRemoto ? '🏠' : '🏢'}
                                </td>
                              )
                            })}
                            <td className="p-4 text-center font-bold text-[11px]">
                              {isHojeRemoto ? <span className="text-cyan-400">🏠 Remoto</span> : <span className="text-slate-400">🏢 Presencial</span>}
                            </td>
                            <td className="p-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleAbrirEdicaoHomeOffice({ id: item.usuario_id, nome: item.usuario_nome })}
                                className="px-3 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-bold transition-all cursor-pointer"
                              >
                                Editar
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: FALTAS & ATESTADOS EQUIPE */}
          {tab === 'faltas_equipe' && (
            <div className="space-y-5">
              {/* Cabeçalho principal com Seletor e Navegação por Mês */}
              <div className="bg-dark-card border border-slate-800 p-3.5 sm:p-4 rounded-2xl shadow-lg space-y-3">
                
                {/* Linha superior: Título e Botão Nova Falta */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-slate-800/70">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-sm shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <span>Faltas e Atestados da Equipe</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-mono">
                          {todasFaltasEquipe.length}
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        {mesFiltroFaltas === 'todos' 
                          ? `Visualizando histórico completo (${todasFaltasEquipe.length} ocorrências)` 
                          : `Visualizando ausências em ${formatarMesAnoPt(mesFiltroFaltas)} (${faltasFiltradasEquipe.length} registro(s))`
                        }
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingFaltaId(null)
                      setFaltaUsuarioId('')
                      setFaltaUsuarioNome('')
                      setFaltaInicio('')
                      setFaltaFim('')
                      setMotivoFalta('Doença / Atestado Médico')
                      setDescricaoFalta('')
                      setArquivoUrl('')
                      setArquivoNome('')
                      setIsFaltaModalOpen(true)
                    }}
                    className="btn-primary py-1.5 px-3 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-md self-end sm:self-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Lançar Falta / Atestado</span>
                  </button>
                </div>

                {/* Linha de Navegação de Mês, Pílulas e Busca */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-0.5">
                  
                  {/* Seletor & Setas de Mês e Pílulas */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Botão Mês Anterior */}
                    <button
                      type="button"
                      onClick={irParaMesAnteriorFaltas}
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Mês Anterior"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {/* Mostrador do Mês com seletor nativo embutido */}
                    <div className="relative flex items-center">
                      <div className="px-3 py-1.5 rounded-lg bg-slate-900/90 border border-emerald-500/30 flex items-center gap-2 text-xs font-bold text-white shadow-inner">
                        <CalendarDays className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="min-w-[110px] text-center font-bold">
                          {mesFiltroFaltas === 'todos' ? 'Todos os Meses' : formatarMesAnoPt(mesFiltroFaltas)}
                        </span>
                      </div>
                      <input
                        type="month"
                        value={mesFiltroFaltas === 'todos' ? '' : mesFiltroFaltas}
                        onChange={(e) => {
                          if (e.target.value) {
                            setMesFiltroFaltas(e.target.value)
                          }
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                        title="Clique para escolher qualquer mês e ano"
                      />
                    </div>

                    {/* Botão Próximo Mês */}
                    <button
                      type="button"
                      onClick={irParaProximoMesFaltas}
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Próximo Mês"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>

                    {/* Atalho Mês Atual */}
                    <button
                      type="button"
                      onClick={irParaMesAtualFaltas}
                      className={clsx(
                        "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border",
                        mesFiltroFaltas === new Date().toISOString().substring(0, 7)
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                          : "bg-slate-900 text-slate-400 hover:text-slate-200 border-slate-800"
                      )}
                      title="Ir para o mês atual"
                    >
                      Mês Atual
                    </button>

                    {/* Divisor vertical */}
                    <span className="h-5 w-px bg-slate-800 mx-1 hidden sm:block" />

                    {/* Atalho Ver Todos */}
                    <button
                      type="button"
                      onClick={() => setMesFiltroFaltas('todos')}
                      className={clsx(
                        "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer border",
                        mesFiltroFaltas === 'todos'
                          ? "bg-brand-500/20 text-brand-300 border-brand-500/40 shadow-sm"
                          : "bg-slate-900/80 text-slate-400 hover:text-slate-200 border-slate-800 hover:border-slate-700"
                      )}
                      title="Exibir todos os meses agrupados"
                    >
                      Todos ({todasFaltasEquipe.length})
                    </button>

                    {/* Pílulas rápidas dos Meses com Ocorrências */}
                    {mesesDisponiveisFaltas.map(m => {
                      const ativo = mesFiltroFaltas === m.mesChave
                      return (
                        <button
                          key={m.mesChave}
                          type="button"
                          onClick={() => setMesFiltroFaltas(m.mesChave)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer border flex items-center gap-1.5",
                            ativo
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-sm"
                              : "bg-slate-900/80 text-slate-400 hover:text-slate-200 border-slate-800 hover:border-slate-700"
                          )}
                        >
                          <span>{m.labelCurto}</span>
                          <span className={clsx(
                            "text-[10px] px-1.5 py-0.2 rounded-full font-mono",
                            ativo ? "bg-emerald-500/30 text-emerald-200" : "bg-slate-800 text-slate-400"
                          )}>
                            {m.count}
                          </span>
                        </button>
                      )
                    })}

                    {/* Se o mês atualmente selecionado não está na lista de meses com dados, exibe pílula com (0) */}
                    {mesFiltroFaltas !== 'todos' && !mesesDisponiveisFaltas.some(m => m.mesChave === mesFiltroFaltas) && (
                      <button
                        type="button"
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold shrink-0 border bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-sm flex items-center gap-1.5"
                      >
                        <span>{formatarMesAnoCurtoPt(mesFiltroFaltas)}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-emerald-500/30 text-emerald-200">
                          0
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Campo de Busca de Colaborador */}
                  <div className="relative w-full md:w-64 shrink-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={buscaColaboradorFaltas}
                      onChange={(e) => setBuscaColaboradorFaltas(e.target.value)}
                      placeholder="Buscar colaborador ou motivo..."
                      className="w-full pl-9 pr-8 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                    {buscaColaboradorFaltas && (
                      <button
                        type="button"
                        onClick={() => setBuscaColaboradorFaltas('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Indicadores / Resumo do Período */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-dark-card border border-slate-800 rounded-2xl p-3.5 shadow-sm">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-bold">
                    Ocorrências
                  </span>
                  <div className="text-lg font-black text-white mt-0.5 tabular-nums">
                    {resumoFaltasPeriodo.total}
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {mesFiltroFaltas === 'todos' ? 'no histórico geral' : `em ${formatarMesAnoCurtoPt(mesFiltroFaltas)}`}
                  </span>
                </div>

                <div className="bg-dark-card border border-slate-800 rounded-2xl p-3.5 shadow-sm">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-bold">
                    Dias de Afastamento
                  </span>
                  <div className="text-lg font-black text-brand-400 mt-0.5 tabular-nums">
                    {resumoFaltasPeriodo.dias}d
                  </div>
                  <span className="text-[10px] text-slate-400">total acumulado</span>
                </div>

                <div className="bg-dark-card border border-slate-800 rounded-2xl p-3.5 shadow-sm">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-bold">
                    Pendentes de Avaliação
                  </span>
                  <div className={clsx(
                    "text-lg font-black mt-0.5 tabular-nums",
                    resumoFaltasPeriodo.pendentes > 0 ? "text-amber-400" : "text-slate-400"
                  )}>
                    {resumoFaltasPeriodo.pendentes}
                  </div>
                  <span className="text-[10px] text-slate-400">aguardando RH</span>
                </div>

                <div className="bg-dark-card border border-slate-800 rounded-2xl p-3.5 shadow-sm">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-bold">
                    Abonados / Justificados
                  </span>
                  <div className="text-lg font-black text-emerald-400 mt-0.5 tabular-nums">
                    {resumoFaltasPeriodo.abonados}
                  </div>
                  <span className="text-[10px] text-slate-400">validados pelo RH</span>
                </div>
              </div>

              {/* LISTAGEM DE CARDS */}
              {mesFiltroFaltas !== 'todos' ? (
                /* VISÃO DE UM MÊS ESPECÍFICO */
                faltasFiltradasEquipe.length === 0 ? (
                  <div className="bg-dark-card border border-slate-800 rounded-3xl p-8 sm:p-12 text-center text-slate-400 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-slate-800/60 border border-slate-700/60 mx-auto flex items-center justify-center text-slate-500">
                      <CalendarDays className="w-7 h-7 opacity-60" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-white">
                        Nenhum atestado ou falta em {formatarMesAnoPt(mesFiltroFaltas)}
                      </h3>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Não encontramos registros de ausência para a equipe no mês selecionado.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setMesFiltroFaltas('todos')}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-slate-700 transition-colors cursor-pointer"
                      >
                        Ver todos os meses
                      </button>
                      {mesesDisponiveisFaltas.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setMesFiltroFaltas(mesesDisponiveisFaltas[0].mesChave)}
                          className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold border border-emerald-500/40 transition-colors cursor-pointer"
                        >
                          Ir para {mesesDisponiveisFaltas[0].label} ({mesesDisponiveisFaltas[0].count})
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {faltasFiltradasEquipe.map((item) => (
                      <div 
                        key={item.id}
                        className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3.5 hover:border-slate-700 transition-all flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white">👤 {item.usuario_nome}</span>
                            {getStatusBadge(item.status)}
                          </div>

                          <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                            <div>
                              <span className="text-slate-400 block text-[11px]">{item.motivo}</span>
                              <span className="font-semibold text-white">
                                {formatDateDisplay(item.data_falta_inicio)}
                                {item.data_falta_fim && item.data_falta_fim !== item.data_falta_inicio && (
                                  ` a ${formatDateDisplay(item.data_falta_fim)}`
                                )}
                              </span>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-brand-500/10 text-brand-300 font-bold border border-brand-500/20">
                              {item.dias_afastamento}d
                            </span>
                          </div>

                          {item.descricao && (
                            <p className="text-xs text-slate-300 bg-slate-900/40 p-2.5 rounded-lg border border-slate-800/40 line-clamp-2">
                              {item.descricao}
                            </p>
                          )}

                          {item.observacoes_rh && (
                            <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 p-2 rounded-lg">
                              <strong className="block text-[10px] uppercase tracking-wider text-amber-400 font-bold">Obs. RH:</strong>
                              <span>{item.observacoes_rh}</span>
                            </div>
                          )}
                        </div>

                        <div className="space-y-2 pt-2 border-t border-slate-800/60">
                          {item.arquivo_atestado_url && (
                            <button
                              type="button"
                              onClick={() => setPreviewAtestado(item)}
                              className="w-full py-2 px-3 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                              <span>Ver Atestado Anexado</span>
                            </button>
                          )}

                          <div className="flex items-center justify-between text-[10px] text-slate-500">
                            <span>{formatDateDisplay(item.created_at)}</span>
                            <div className="flex items-center gap-3">
                              {isGestorRh && (
                                <button
                                  type="button"
                                  onClick={() => handleAbrirEdicaoFalta(item)}
                                  className="text-xs font-bold text-slate-300 hover:text-white underline cursor-pointer flex items-center gap-1"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-brand-400" />
                                  Corrigir
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setItemAvaliacao({ type: 'falta', item })
                                  setStatusAvaliacao(item.status || 'Abonado / Aprovado')
                                  setRespostaRh(item.observacoes_rh || '')
                                }}
                                className="text-xs font-bold text-brand-400 hover:text-brand-300 underline cursor-pointer"
                              >
                                Avaliar
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                /* VISÃO DE TODOS OS MESES AGRUPADOS POR MÊS */
                faltasEquipeAgrupadasPorMes.length === 0 ? (
                  <div className="bg-dark-card border border-slate-800 rounded-3xl p-8 sm:p-12 text-center text-slate-400 space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-slate-800/60 border border-slate-700/60 mx-auto flex items-center justify-center text-slate-500">
                      <FileText className="w-7 h-7 opacity-60" />
                    </div>
                    <h3 className="text-base font-bold text-white">Nenhum registro encontrado</h3>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Tente alterar os termos da busca ou os filtros de status selecionados.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {faltasEquipeAgrupadasPorMes.map(grupo => (
                      <div key={grupo.mesChave} className="space-y-3">
                        <div className="flex items-center justify-between bg-slate-900/60 border border-slate-800 px-4 py-2.5 rounded-2xl">
                          <div className="flex items-center gap-2.5">
                            <CalendarDays className="w-4 h-4 text-emerald-400" />
                            <h4 className="text-xs sm:text-sm font-bold text-white">
                              {grupo.label}
                            </h4>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono border border-slate-700">
                              {grupo.itens.length} {grupo.itens.length === 1 ? 'ocorrência' : 'ocorrências'} • {grupo.diasTotal}d
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setMesFiltroFaltas(grupo.mesChave)}
                            className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <span>Focar neste mês</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {grupo.itens.map((item) => (
                            <div 
                              key={item.id}
                              className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3.5 hover:border-slate-700 transition-all flex flex-col justify-between"
                            >
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-white">👤 {item.usuario_nome}</span>
                                  {getStatusBadge(item.status)}
                                </div>

                                <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                                  <div>
                                    <span className="text-slate-400 block text-[11px]">{item.motivo}</span>
                                    <span className="font-semibold text-white">
                                      {formatDateDisplay(item.data_falta_inicio)}
                                      {item.data_falta_fim && item.data_falta_fim !== item.data_falta_inicio && (
                                        ` a ${formatDateDisplay(item.data_falta_fim)}`
                                      )}
                                    </span>
                                  </div>
                                  <span className="text-[10px] px-2 py-0.5 rounded bg-brand-500/10 text-brand-300 font-bold border border-brand-500/20">
                                    {item.dias_afastamento}d
                                  </span>
                                </div>

                                {item.descricao && (
                                  <p className="text-xs text-slate-300 bg-slate-900/40 p-2.5 rounded-lg border border-slate-800/40 line-clamp-2">
                                    {item.descricao}
                                  </p>
                                )}

                                {item.observacoes_rh && (
                                  <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 p-2 rounded-lg">
                                    <strong className="block text-[10px] uppercase tracking-wider text-amber-400 font-bold">Obs. RH:</strong>
                                    <span>{item.observacoes_rh}</span>
                                  </div>
                                )}
                              </div>

                              <div className="space-y-2 pt-2 border-t border-slate-800/60">
                                {item.arquivo_atestado_url && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewAtestado(item)}
                                    className="w-full py-2 px-3 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Paperclip className="w-3.5 h-3.5" />
                                    <span>Ver Atestado Anexado</span>
                                  </button>
                                )}

                                <div className="flex items-center justify-between text-[10px] text-slate-500">
                                  <span>{formatDateDisplay(item.created_at)}</span>
                                  <div className="flex items-center gap-3">
                                    {isGestorRh && (
                                      <button
                                        type="button"
                                        onClick={() => handleAbrirEdicaoFalta(item)}
                                        className="text-xs font-bold text-slate-300 hover:text-white underline cursor-pointer flex items-center gap-1"
                                      >
                                        <Edit3 className="w-3.5 h-3.5 text-brand-400" />
                                        Corrigir
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setItemAvaliacao({ type: 'falta', item })
                                        setStatusAvaliacao(item.status || 'Abonado / Aprovado')
                                        setRespostaRh(item.observacoes_rh || '')
                                      }}
                                      className="text-xs font-bold text-brand-400 hover:text-brand-300 underline cursor-pointer"
                                    >
                                      Avaliar
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          )}

          {/* TAB: CONTROLE DE PONTO EQUIPE */}
          {tab === 'ponto_equipe' && (
            <div className="space-y-5">
              {/* Cabeçalho com seletor de data */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-dark-card border border-slate-800 p-4 rounded-2xl">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                    <Timer className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Registros de Ponto</h3>
                    <p className="text-xs text-slate-400">
                      {totalPresentesNoDia} colaborador(es) com registro em {formatDateDisplay(pontoDataSelecionada)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Data</label>
                  <input
                    type="date"
                    value={pontoDataSelecionada}
                    max={(() => {
                      const d = new Date()
                      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
                    })()}
                    onChange={e => setPontoDataSelecionada(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-medium focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Grid de colaboradores */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {pontosPorColaborador.map(col => (
                  <div
                    key={col.usuario_id}
                    className={clsx(
                      'bg-dark-card border rounded-2xl p-5 shadow-lg space-y-3.5 transition-all',
                      col.temRegistro ? 'border-slate-800 hover:border-slate-700' : 'border-slate-800/50 opacity-60'
                    )}
                  >
                    {/* Cabeçalho do card (clique para abrir histórico mensal) */}
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          const u = usuarios.find(x => x.id === col.usuario_id)
                          setColaboradorHistoricoPonto({
                            usuarioId: col.usuario_id,
                            usuarioNome: col.usuario_nome,
                            fotoUrl: col.foto_url,
                            cargo: u?.cargo || null
                          })
                        }}
                        className="flex items-center gap-2.5 text-left cursor-pointer group/colab transition-all select-none min-w-0"
                        title="Clique para ver todos os pontos deste colaborador divididos por mês"
                      >
                        <div className="w-9 h-9 rounded-xl bg-slate-800 font-bold flex items-center justify-center text-xs text-white uppercase overflow-hidden shrink-0 group-hover/colab:ring-2 group-hover/colab:ring-emerald-500/50 transition-all">
                          {col.foto_url ? (
                            <img src={col.foto_url} alt={col.usuario_nome} className="w-full h-full object-cover" />
                          ) : (
                            col.usuario_nome.charAt(0)
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-white group-hover/colab:text-emerald-400 flex items-center gap-1 transition-colors truncate">
                            {col.usuario_nome}
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover/colab:text-emerald-400 group-hover/colab:translate-x-0.5 transition-all shrink-0" />
                          </span>
                          <span className="text-[10px] text-slate-400 flex items-center gap-1 group-hover/colab:text-emerald-400/80 transition-colors">
                            <CalendarDays className="w-2.5 h-2.5 text-slate-500" />
                            Ver histórico mensal
                          </span>
                        </div>
                      </button>

                      {col.temRegistro ? (
                        col.emAndamento ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1 shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Em andamento
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/40 text-slate-300 font-bold border border-slate-600/40 shrink-0">
                            Encerrado
                          </span>
                        )
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800/60 text-slate-500 font-bold border border-slate-700/40 shrink-0">
                          Sem registro
                        </span>
                      )}
                    </div>

                    {/* Marcos do dia */}
                    <div className="grid grid-cols-2 gap-2">
                      {(['inicio_expediente', 'pausa_almoco', 'retorno_almoco', 'fim_expediente'] as TipoPonto[]).map(tipo => {
                        const reg = col.registros[tipo]
                        const podeCorrigir = isGestorRh
                        return (
                          <div
                            key={tipo}
                            onClick={podeCorrigir ? () => abrirCorrecaoPonto(col.usuario_id, col.usuario_nome, tipo, reg?.data_hora) : undefined}
                            title={podeCorrigir ? 'Clique para corrigir o horário' : undefined}
                            className={clsx(
                              'p-2.5 rounded-lg border text-center relative group/marco',
                              reg ? 'bg-slate-900/80 border-slate-800' : 'bg-transparent border-slate-800/50',
                              podeCorrigir && 'cursor-pointer hover:border-brand-500/50 hover:bg-slate-800/60 transition-colors'
                            )}
                          >
                            <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">
                              {PONTO_LABELS[tipo]}
                            </p>
                            <p className={clsx('text-sm font-bold tabular-nums mt-0.5', reg ? 'text-white' : 'text-slate-600')}>
                              {formatHoraPonto(reg?.data_hora)}
                            </p>
                            {podeCorrigir && (
                              <Edit3 className="w-3 h-3 text-brand-400 absolute top-1.5 right-1.5 opacity-0 group-hover/marco:opacity-100 transition-opacity" />
                            )}
                          </div>
                        )
                      })}
                    </div>

                    {/* Total trabalhado */}
                    {col.temRegistro && (
                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/60 text-xs">
                        <span className="text-slate-400 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          Horas trabalhadas
                        </span>
                        <span className="font-bold text-emerald-400 tabular-nums">
                          {col.registros.inicio_expediente ? formatDuracaoPonto(col.trabalhadoMs) : '--'}
                          {col.emAndamento && <span className="text-[10px] text-slate-500 ml-1">(parcial)</span>}
                        </span>
                      </div>
                    )}

                    {/* Banco de horas acumulado */}
                    {(() => {
                      const saldo = bancoHorasPorColaborador.get(col.usuario_id) ?? 0
                      return (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400 flex items-center gap-1.5">
                            <Timer className="w-3.5 h-3.5" />
                            Banco de horas
                          </span>
                          <span className={clsx(
                            'font-bold tabular-nums',
                            saldo > 0 ? 'text-emerald-400' : saldo < 0 ? 'text-rose-400' : 'text-slate-400'
                          )}>
                            {formatSaldo(saldo)}
                          </span>
                        </div>
                      )
                    })()}

                    {/* Botão para ver histórico mensal do colaborador */}
                    <button
                      type="button"
                      onClick={() => {
                        const u = usuarios.find(x => x.id === col.usuario_id)
                        setColaboradorHistoricoPonto({
                          usuarioId: col.usuario_id,
                          usuarioNome: col.usuario_nome,
                          fotoUrl: col.foto_url,
                          cargo: u?.cargo || null
                        })
                      }}
                      className="w-full pt-2.5 border-t border-slate-800/60 text-[11px] font-bold text-slate-400 hover:text-emerald-400 flex items-center justify-center gap-1.5 transition-colors cursor-pointer group/btn"
                      title="Ver todos os pontos deste funcionário divididos por mês"
                    >
                      <CalendarDays className="w-3.5 h-3.5 text-emerald-500 group-hover/btn:scale-110 transition-transform" />
                      <span>Ver pontos dividido por mês</span>
                      <ChevronRight className="w-3 h-3 text-slate-500 group-hover/btn:translate-x-0.5 transition-transform" />
                    </button>
                  </div>
                ))}
              </div>

              {pontosPorColaborador.length === 0 && (
                <div className="text-center py-12 text-slate-500 text-sm">
                  Nenhum colaborador encontrado.
                </div>
              )}
            </div>
          )}

          {/* TAB: CONTROLE MENSAL DE DIAS TRABALHADOS & VR (CLT + CNPJ) */}
          {tab === 'controle_mensal_vr' && (
            <ControleMensalVrView
              usuarios={usuarios}
              todasFerias={todasFeriasEquipe}
              todosDayOff={todasDayOffEquipe}
              todasFaltas={todasFaltasEquipe}
              todasEscalas={todasEscalasEquipe}
              todasEscalasFimAno={todasEscalasFimAno}
              configEscalaFimAno={configEscalaFimAno}
              valorVrPadraoInicial={configEscalaFimAno?.valor_vr_diario_padrao || 30}
              onAtualizarDataAdmissao={async (usuarioId, dataAdmissao) => {
                const updated = await api.updateUsuarioSistema(usuarioId, { data_admissao: dataAdmissao })
                setUsuarios(prev => prev.map(u => u.id === usuarioId ? { ...u, ...updated, data_admissao: dataAdmissao } : u))
                setFuncionarioResumo(prev => prev && prev.id === usuarioId ? { ...prev, ...updated, data_admissao: dataAdmissao } : prev)
              }}
            />
          )}

          {/* TAB: JORNADA DE TRABALHO EQUIPE */}
          {tab === 'jornada_equipe' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 bg-dark-card border border-slate-800 p-4 rounded-2xl">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Jornada de Trabalho</h3>
                  <p className="text-xs text-slate-400">Defina o horário e os dias de trabalho de cada colaborador.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {usuarios.map(u => {
                  const j = todasJornadasEquipe.find(x => x.usuario_id === u.id)
                  const diasLabels: { key: keyof JornadaTrabalho; label: string }[] = [
                    { key: 'segunda', label: 'Seg' },
                    { key: 'terca', label: 'Ter' },
                    { key: 'quarta', label: 'Qua' },
                    { key: 'quinta', label: 'Qui' },
                    { key: 'sexta', label: 'Sex' },
                    { key: 'sabado', label: 'Sáb' },
                    { key: 'domingo', label: 'Dom' },
                  ]
                  return (
                    <div key={u.id} className="bg-dark-card border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-slate-800 font-bold flex items-center justify-center text-xs text-white uppercase shrink-0">
                            {u.nome.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{u.nome}</p>
                            <span className="text-[10px] text-slate-400 capitalize">{u.perfil}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAbrirEdicaoJornada({ id: u.id, nome: u.nome })}
                          title="Editar jornada"
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                          <span>{j ? 'Editar' : 'Definir'}</span>
                        </button>
                      </div>

                      {j ? (
                        <>
                          {/* Dias da semana */}
                          <div className="flex flex-wrap gap-1.5">
                            {diasLabels.map(d => (
                              <span
                                key={d.key}
                                className={clsx(
                                  'px-2 py-1 rounded-lg text-[10px] font-bold border',
                                  j[d.key]
                                    ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                                    : 'bg-slate-900 text-slate-600 border-slate-800'
                                )}
                              >
                                {d.label}
                              </span>
                            ))}
                          </div>

                          {/* Horários */}
                          <div className="grid grid-cols-2 gap-2">
                            <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800">
                              <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Expediente</p>
                              <p className="text-sm font-bold text-white tabular-nums mt-0.5">
                                {(j.hora_entrada || '').slice(0, 5)} às {(j.hora_saida || '').slice(0, 5)}
                              </p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800">
                              <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Almoço</p>
                              <p className="text-sm font-bold text-white tabular-nums mt-0.5">
                                {j.almoco_inicio
                                  ? `${(j.almoco_inicio || '').slice(0, 5)} às ${(j.almoco_fim || '').slice(0, 5)}`
                                  : 'Sem intervalo'}
                              </p>
                            </div>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500 italic py-2">
                          Jornada ainda não definida. Clique em "Definir" para cadastrar.
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* TAB: DOSSIÊ EQUIPE */}
          {tab === 'equipe_dossie' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {usuarios.map(u => {
                const fUsuario = todasFeriasEquipe.filter(f => f.usuario_id === u.id || f.usuario_nome.toLowerCase() === u.nome.toLowerCase())
                const hoUsuario = todasEscalasEquipe.find(h => h.usuario_id === u.id || h.usuario_nome.toLowerCase() === u.nome.toLowerCase())
                const plantoesUsuario = todosPlantoesEquipe.filter(p => p.tecnico_id === u.id || p.tecnico_nome.toLowerCase() === u.nome.toLowerCase())
                // Day Off APROVADO para hoje?
                const estaDayOffHoje = todasDayOffEquipe.some(d =>
                  d.status === 'Aprovado' &&
                  d.data_solicitada === hojeStr &&
                  (d.usuario_id === u.id || d.usuario_nome.toLowerCase() === u.nome.toLowerCase())
                )

                return (
                  <div key={u.id} className={clsx(
                    'bg-dark-card border rounded-2xl p-5 shadow-lg space-y-3',
                    estaDayOffHoje ? 'border-pink-500/50 ring-1 ring-pink-500/30' : 'border-slate-800'
                  )}>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-800 font-bold flex items-center justify-center text-xs text-white">
                        {u.nome.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white">{u.nome}</p>
                        <span className="text-[10px] text-slate-400 capitalize">{u.perfil}</span>
                      </div>
                      {estaDayOffHoje && (
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 border border-pink-500/40 text-[10px] font-bold">
                          <Gift className="w-3 h-3" /> Day Off hoje
                        </span>
                      )}
                    </div>

                    <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-xs space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Regime:</span>
                        <span className="font-bold text-cyan-400">{hoUsuario?.modalidade || 'Presencial'}</span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Férias no Ano:</span>
                        <span className="font-bold text-teal-400">{fUsuario.length} período(s)</span>
                      </div>
                      {plantoesUsuario.length > 0 && (
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-400">Plantões Realizados:</span>
                          <span className="font-bold text-amber-400">{plantoesUsuario.length} fins de semana</span>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* TAB: APROVAÇÕES RH */}
          {tab === 'gestao_aprovacoes' && (
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Fila de Pendências de RH ({kpis.feriasPendentes.length + kpis.faltasPendentes.length + kpis.dayOffPendentes.length})
              </h3>
              
              <div className="space-y-3">
                {/* Day Off Pendentes */}
                {kpis.dayOffPendentes.map(d => (
                  <div key={d.id} className="p-4 bg-dark-card border border-pink-500/30 rounded-2xl flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Gift className="w-3.5 h-3.5 text-pink-400" />
                        🎂 Day Off (Aniversário): {d.usuario_nome} ({d.ano_vigencia})
                      </span>
                      <span className="text-xs text-slate-400 block mt-0.5">
                        Folga Solicitada: <strong className="text-pink-300 font-mono">{formatDateDisplay(d.data_solicitada)}</strong> | Nascimento: {formatDateDisplay(d.data_nascimento)} {calcularIdade(d.data_nascimento) !== null ? `(${calcularIdade(d.data_nascimento)} anos)` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setItemAvaliacao({ type: 'dayoff', item: d })
                        setStatusAvaliacao('Aprovado')
                        setRespostaRh('')
                      }}
                      className="py-1.5 px-3 rounded-xl bg-pink-500/20 hover:bg-pink-500/30 text-pink-300 border border-pink-500/40 text-xs font-bold transition-all cursor-pointer shadow-sm"
                    >
                      Avaliar
                    </button>
                  </div>
                ))}

                {kpis.feriasPendentes.map(f => (
                  <div key={f.id} className="p-4 bg-dark-card border border-amber-500/30 rounded-2xl flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-white block">🌴 Férias: {f.usuario_nome} ({f.ano_vigencia})</span>
                      <span className="text-xs text-slate-400">
                        1ª Quinzena: {formatDateDisplay(f.quinzena_1_inicio)} a {formatDateDisplay(f.quinzena_1_fim)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setItemAvaliacao({ type: 'ferias', item: f })
                        setStatusAvaliacao('Aprovado')
                        setRespostaRh('')
                      }}
                      className="btn-primary py-1.5 px-3 text-xs font-bold"
                    >
                      Avaliar
                    </button>
                  </div>
                ))}

                {kpis.faltasPendentes.map(item => (
                  <div key={item.id} className="p-4 bg-dark-card border border-emerald-500/30 rounded-2xl flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-white block">📄 Atestado: {item.usuario_nome} ({item.motivo})</span>
                      <span className="text-xs text-slate-400">
                        Período: {formatDateDisplay(item.data_falta_inicio)} ({item.dias_afastamento} dias)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setItemAvaliacao({ type: 'falta', item })
                        setStatusAvaliacao('Abonado / Aprovado')
                        setRespostaRh('')
                      }}
                      className="btn-primary py-1.5 px-3 text-xs font-bold"
                    >
                      Avaliar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: ESCALA DE FIM DE ANO (GESTOR / ADMIN) */}
          {tab === 'escala_fim_ano' && renderEscalaFimAnoView()}

        </div>
      )}

      {/* ================= MODAL INFORMAR / CADASTRAR PLANTÃO ================= */}
      {isPlantaoModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Plantão de Final de Semana</h2>
                  <p className="text-xs text-slate-400">Registro de escala e adicional de plantão</p>
                </div>
              </div>
              <button 
                onClick={() => setIsPlantaoModalOpen(false)} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarPlantao} className="p-6 space-y-4">
              {/* Seleção do Técnico (se Gestor/Admin) ou fixo no usuário */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Técnico Plantonista
                </label>
                {isGestorRh ? (
                  <select
                    value={plantaoTecnicoId}
                    onChange={e => {
                      const selId = e.target.value
                      setPlantaoTecnicoId(selId)
                      const found = usuariosTecnicos.find(u => u.id === selId)
                      if (found) setPlantaoTecnicoNome(found.nome)
                    }}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-amber-500"
                  >
                    <option value="">Selecione o técnico...</option>
                    {usuariosTecnicos.map(u => (
                      <option key={u.id} value={u.id}>{u.nome}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled
                    value={user?.nome || user?.login || 'Técnico'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-xs font-bold"
                  />
                )}
              </div>

              {/* Datas do Final de Semana */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Data Início (Sábado)
                  </label>
                  <input
                    type="date"
                    value={plantaoDataInicio}
                    onChange={e => handlePlantaoDataInicioChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-medium focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Data Fim (Domingo)
                  </label>
                  <input
                    type="date"
                    value={plantaoDataFim}
                    onChange={e => setPlantaoDataFim(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-medium focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Valor do Plantão (opcional / RH) */}
              {isGestorRh && (
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Valor a Pagar pelo Plantão (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Ex: 250,00"
                    value={plantaoValor}
                    onChange={e => setPlantaoValor(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-mono font-bold focus:border-amber-500"
                  />
                </div>
              )}

              {/* Observações */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Observações / Ocorrências no Plantão
                </label>
                <textarea
                  value={plantaoObs}
                  onChange={e => setPlantaoObs(e.target.value)}
                  placeholder="Ex: Plantão tranquilo, 3 chamados de clientes atendidos..."
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-amber-500"
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsPlantaoModalOpen(false)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoPlantao}
                  className="py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-amber-500/20"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoPlantao ? 'Salvando...' : 'Confirmar Plantão'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL GERENCIAR PAGAMENTO DE PLANTÃO (RH) ================= */}
      {plantaoPagamentoItem && isGestorRh && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-2.5">
                <DollarSign className="w-5 h-5 text-emerald-400" />
                <div>
                  <h2 className="text-base font-bold text-white">Pagamento de Plantão</h2>
                  <p className="text-xs text-slate-400">{plantaoPagamentoItem.tecnico_nome}</p>
                </div>
              </div>
              <button 
                onClick={() => setPlantaoPagamentoItem(null)} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarPagamentoPlantao} className="p-6 space-y-4">
              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 text-xs space-y-1">
                <span className="text-slate-400 block">Fim de Semana:</span>
                <span className="font-mono font-bold text-white">
                  {formatDateDisplay(plantaoPagamentoItem.data_inicio)} a {formatDateDisplay(plantaoPagamentoItem.data_fim)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Status do Pagamento
                </label>
                <select
                  value={pagamentoStatus}
                  onChange={e => setPagamentoStatus(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-emerald-500"
                >
                  <option value="Pago">Pago (Quitado na Folha)</option>
                  <option value="Aprovado">Aprovado (Aguardando Pagamento)</option>
                  <option value="Pendente">Pendente de Avaliação</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Valor Pago pelo Plantão (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0,00"
                  value={pagamentoValor}
                  onChange={e => setPagamentoValor(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-mono font-bold focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Observações do RH / Folha
                </label>
                <textarea
                  value={pagamentoObs}
                  onChange={e => setPagamentoObs(e.target.value)}
                  placeholder="Ex: Pago via PIX / Adicionado no holerite de Setembro..."
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-emerald-500"
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setPlantaoPagamentoItem(null)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoPagamentoPlantao}
                  className="btn-primary flex-1 py-2.5 flex items-center justify-center gap-2 font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoPagamentoPlantao ? 'Salvando...' : 'Confirmar Pagamento'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL SOLICITAR FÉRIAS ================= */}
      {isFeriasModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Palmtree className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {editingFeriasId ? '✏️ Editar / Corrigir Período de Férias' : 'Solicitar Período de Férias'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {editingFeriasId 
                      ? 'Corrija as datas das quinzenas ou observações do colaborador.' 
                      : 'Direito a 2 Quinzenas separadas (15 dias cada)'}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => {
                  setIsFeriasModalOpen(false)
                  setEditingFeriasId(null)
                }} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const targetUserId = feriasUsuarioId || user?.id || 'temp'
              const targetUserNome = feriasUsuarioNome || user?.nome || user?.login || 'Colaborador'
              const targetNomeLower = targetUserNome.toLowerCase()
              const conflitoQ1 = checkConflitoPeriodo(q1Inicio, q1Fim, 1, targetUserId, targetUserNome)
              const conflitoQ2 = q2Inicio && q2Fim ? checkConflitoPeriodo(q2Inicio, q2Fim, 2, targetUserId, targetUserNome) : null
              const temConflito = !!conflitoQ1 || !!conflitoQ2
              const conflitoAtivo = conflitoQ1 || conflitoQ2

              // Monta a lista de períodos já ocupados por outros colaboradores para destacar no calendário
              const bloqueiosOutrosColaboradores: FeriasBloqueioPeriodo[] = []
              for (const f of todasFeriasEquipe) {
                if (f.status === 'Reprovado') continue
                if (editingFeriasId && f.id === editingFeriasId) continue
                if (f.usuario_id === targetUserId || (targetNomeLower && f.usuario_nome?.toLowerCase() === targetNomeLower)) continue
                if (f.quinzena_1_inicio && f.quinzena_1_fim) {
                  bloqueiosOutrosColaboradores.push({
                    inicio: f.quinzena_1_inicio,
                    fim: f.quinzena_1_fim,
                    funcionarioNome: f.usuario_nome,
                    status: f.status
                  })
                }
                if (f.quinzena_2_inicio && f.quinzena_2_fim) {
                  bloqueiosOutrosColaboradores.push({
                    inicio: f.quinzena_2_inicio,
                    fim: f.quinzena_2_fim,
                    funcionarioNome: f.usuario_nome,
                    status: f.status
                  })
                }
              }

              return (
                <form onSubmit={handleSalvarFerias} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                  {temConflito && conflitoAtivo && (
                    <div className="p-4 rounded-2xl bg-red-500/15 border-2 border-red-500/40 flex items-start gap-3 animate-in fade-in zoom-in-95 duration-150">
                      <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                      <div className="text-xs text-red-200 space-y-1">
                        <p className="font-bold text-red-300 text-sm flex items-center gap-1.5">
                          <span>⛔ Período Bloqueado para Férias</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-red-900/60 text-red-300 border border-red-700">
                            {conflitoAtivo.quinzena}ª Quinzena
                          </span>
                        </p>
                        <p>
                          O colaborador <strong className="text-white underline">{conflitoAtivo.funcionarioNome}</strong> já estará em período de férias de <strong className="text-white font-mono">{formatDateDisplay(conflitoAtivo.periodoInicio)}</strong> até <strong className="text-white font-mono">{formatDateDisplay(conflitoAtivo.periodoFim)}</strong>.
                        </p>
                        <p className="text-[11px] text-red-300/90 font-medium">
                          Não é permitido retirar férias simultaneamente com outro colega. Por favor escolha um intervalo livre.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Seleção do Colaborador (se Gestor/Admin) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                      Colaborador
                    </label>
                    {isGestorRh ? (
                      <select
                        value={feriasUsuarioId}
                        onChange={e => {
                          const selId = e.target.value
                          setFeriasUsuarioId(selId)
                          const found = usuarios.find(u => u.id === selId)
                          if (found) setFeriasUsuarioNome(found.nome)
                        }}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-brand-500"
                      >
                        {usuarios.map(u => (
                          <option key={u.id} value={u.id}>{u.nome} ({u.perfil})</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        disabled
                        value={user?.nome || user?.login || 'Colaborador'}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-xs font-bold"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                      Ano de Exercício / Vigência
                    </label>
                    <input
                      type="number"
                      min={2024}
                      max={2030}
                      value={anoVigencia}
                      onChange={e => setAnoVigencia(Number(e.target.value))}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-sm font-semibold focus:border-brand-500"
                    />
                  </div>

                  {/* 1ª Quinzena */}
                  <div className={clsx(
                    "p-4 rounded-xl bg-slate-900/60 border transition-all space-y-3",
                    conflitoQ1 ? "border-red-500/60 bg-red-950/20" : "border-brand-500/30"
                  )}>
                    <div className="flex items-center justify-between">
                      <span className={clsx(
                        "text-xs font-bold uppercase tracking-wider flex items-center gap-1.5",
                        conflitoQ1 ? "text-red-400" : "text-brand-400"
                      )}>
                        <Calendar className="w-4 h-4" /> 1ª Quinzena (15 dias corridos)
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-brand-500/10 text-brand-300 font-bold">15 Dias</span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">Data Início</label>
                        <FeriasDatePicker
                          value={q1Inicio}
                          onChange={handleQ1InicioChange}
                          bloqueios={bloqueiosOutrosColaboradores}
                          rangeInicio={q1Inicio}
                          rangeFim={q1Fim}
                          outroRangeInicio={q2Inicio}
                          outroRangeFim={q2Fim}
                          outroRangeLabel="2ª Quinzena"
                          isInicio
                          accent="brand"
                          hasError={!!conflitoQ1}
                          required
                          defaultYear={anoVigencia}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">Data Fim (15º dia)</label>
                        <FeriasDatePicker
                          value={q1Fim}
                          onChange={setQ1Fim}
                          bloqueios={bloqueiosOutrosColaboradores}
                          rangeInicio={q1Inicio}
                          rangeFim={q1Fim}
                          outroRangeInicio={q2Inicio}
                          outroRangeFim={q2Fim}
                          outroRangeLabel="2ª Quinzena"
                          accent="brand"
                          hasError={!!conflitoQ1}
                          required
                          defaultYear={anoVigencia}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 2ª Quinzena (Opcional) */}
                  <div className={clsx(
                    "p-4 rounded-xl bg-slate-900/60 border transition-all space-y-3",
                    conflitoQ2 ? "border-red-500/60 bg-red-950/20" : "border-teal-500/30"
                  )}>
                    <div className="flex items-center justify-between">
                      <span className={clsx(
                        "text-xs font-bold uppercase tracking-wider flex items-center gap-1.5",
                        conflitoQ2 ? "text-red-400" : "text-teal-400"
                      )}>
                        <Calendar className="w-4 h-4" /> 2ª Quinzena (Opcional)
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-teal-500/10 text-teal-300 font-bold">15 Dias</span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">Data Início</label>
                        <FeriasDatePicker
                          value={q2Inicio}
                          onChange={handleQ2InicioChange}
                          bloqueios={bloqueiosOutrosColaboradores}
                          rangeInicio={q2Inicio}
                          rangeFim={q2Fim}
                          outroRangeInicio={q1Inicio}
                          outroRangeFim={q1Fim}
                          outroRangeLabel="1ª Quinzena"
                          isInicio
                          accent="teal"
                          hasError={!!conflitoQ2}
                          defaultYear={anoVigencia}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">Data Fim (15º dia)</label>
                        <FeriasDatePicker
                          value={q2Fim}
                          onChange={setQ2Fim}
                          bloqueios={bloqueiosOutrosColaboradores}
                          rangeInicio={q2Inicio}
                          rangeFim={q2Fim}
                          outroRangeInicio={q1Inicio}
                          outroRangeFim={q1Fim}
                          outroRangeLabel="1ª Quinzena"
                          accent="teal"
                          hasError={!!conflitoQ2}
                          defaultYear={anoVigencia}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                      Observações / Justificativa
                    </label>
                    <textarea
                      value={feriasObs}
                      onChange={e => setFeriasObs(e.target.value)}
                      placeholder="Ex: Alinhado previamente com a equipe..."
                      rows={2}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-brand-500"
                    />
                  </div>

                  <div className="pt-2 flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsFeriasModalOpen(false)
                        setEditingFeriasId(null)
                      }}
                      className="btn-secondary flex-1 py-2.5"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={salvandoFerias || temConflito}
                      className={clsx(
                        "flex-1 py-2.5 flex items-center justify-center gap-2 font-bold cursor-pointer transition-all",
                        temConflito
                          ? "bg-red-500/20 text-red-300 border border-red-500/30 opacity-70 cursor-not-allowed"
                          : "btn-primary"
                      )}
                    >
                      {editingFeriasId ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                      <span>
                        {salvandoFerias 
                          ? (editingFeriasId ? 'Salvando...' : 'Enviando...') 
                          : temConflito 
                          ? 'Período Bloqueado' 
                          : (editingFeriasId ? 'Salvar Alterações' : 'Enviar Solicitação')}
                      </span>
                    </button>
                  </div>
                </form>
              )
            })()}
          </div>
        </div>
      )}

      {/* ================= MODAL SOLICITAR / EDITAR DAY OFF ================= */}
      {isDayOffModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-pink-500/15 border border-pink-500/30 flex items-center justify-center text-pink-400">
                  <Gift className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {editingDayOffId ? '✏️ Editar Day Off' : '🎉 Solicitar Day Off (Folga de Aniversário)'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Direito a 1 dia de folga no prazo de 30 dias do seu aniversário
                  </p>
                </div>
              </div>
              <button 
                onClick={() => {
                  setIsDayOffModalOpen(false)
                  setEditingDayOffId(null)
                }} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const targetUserId = dayOffUsuarioId || user?.id || 'temp'
              const calc = getCalculoDayOff(dayOffDataNascimento, anoVigencia)
              const foraDaJanela = calc && dayOffDataSolicitada && (dayOffDataSolicitada < calc.janelaInicio || dayOffDataSolicitada > calc.janelaFim)
              // Data de nascimento já salva no perfil do colaborador alvo
              const dataNascSalva = (usuarios.find(u => u.id === targetUserId)?.data_nascimento) || (targetUserId === user?.id ? minhaDataNascimento : null) || ''
              // Só mostra "Salvar no Perfil" se ainda não há data salva ou se o valor foi alterado
              const precisaSalvarDataNasc = !!dayOffDataNascimento && dayOffDataNascimento !== dataNascSalva

              return (
                <form onSubmit={handleSalvarDayOff} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                  {/* Seleção do Colaborador (se Gestor/Admin) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                      Colaborador
                    </label>
                    {isGestorRh ? (
                      <select
                        value={dayOffUsuarioId}
                        onChange={e => {
                          const selId = e.target.value
                          setDayOffUsuarioId(selId)
                          const found = usuarios.find(u => u.id === selId)
                          if (found) {
                            setDayOffUsuarioNome(found.nome)
                            setDayOffDataNascimento(found.data_nascimento || '')
                          }
                        }}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-pink-500"
                      >
                        {usuarios.map(u => (
                          <option key={u.id} value={u.id}>{u.nome} ({u.perfil})</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        disabled
                        value={user?.nome || user?.login || 'Colaborador'}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-xs font-bold"
                      />
                    )}
                  </div>

                  {/* ETAPA 1: Se ainda não tiver Data de Nascimento cadastrada ou quiser alterar */}
                  <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-2">
                    <label className="block text-xs font-bold text-pink-400 uppercase tracking-wider flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Cake className="w-3.5 h-3.5" /> Data de Nascimento
                      </span>
                      {calc && (
                        <div className="flex items-center gap-1.5">
                          {calcularIdade(dayOffDataNascimento) !== null && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-pink-500/15 text-pink-300 border border-pink-500/30 font-bold">
                              {calcularIdade(dayOffDataNascimento)} anos
                            </span>
                          )}
                          <span className="text-[10px] px-2 py-0.5 rounded bg-pink-500/20 text-pink-300 font-bold">
                            Mês: {calc.mesNome}
                          </span>
                        </div>
                      )}
                    </label>

                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={dayOffDataNascimento}
                        onChange={e => setDayOffDataNascimento(e.target.value)}
                        required
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs font-medium focus:border-pink-500"
                      />
                      {precisaSalvarDataNasc ? (
                        <button
                          type="button"
                          disabled={salvandoDataNascModal || !dayOffDataNascimento}
                          onClick={() => handleSalvarDataNascimentoUsuario(targetUserId, dayOffDataNascimento)}
                          className="py-2 px-3 rounded-xl bg-pink-500 hover:bg-pink-600 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1 transition-all cursor-pointer shrink-0"
                          title="Salvar no perfil do colaborador"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{salvandoDataNascModal ? '...' : 'Salvar no Perfil'}</span>
                        </button>
                      ) : (
                        <span className="py-2 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold text-xs flex items-center gap-1 shrink-0" title="Data de nascimento já salva no perfil">
                          <Check className="w-3.5 h-3.5" />
                          <span>Salva</span>
                        </span>
                      )}
                    </div>

                    {!calc && (
                      <p className="text-[11px] text-amber-400 flex items-center gap-1 pt-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Informe e salve a data de nascimento para desbloquear a seleção de data do Day Off.
                      </p>
                    )}
                  </div>

                  {/* ETAPA 2: Painel de Janela e Seleção da Data do Day Off */}
                  {calc && (
                    <div className="space-y-4">
                      {/* Box informativo da janela permitida */}
                      <div className="p-3.5 rounded-2xl bg-pink-950/20 border border-pink-500/30 text-xs text-pink-200 space-y-1">
                        <div className="flex items-center justify-between font-bold text-pink-300">
                          <span className="flex items-center gap-1.5">
                            <Calendar className="w-4 h-4" /> Janela Liberada para Folga:
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-pink-500/30 text-white font-mono">
                            30 Dias
                          </span>
                        </div>
                        <p className="font-mono text-white text-xs pt-0.5">
                          <strong>{formatDateDisplay(calc.janelaInicio)}</strong> até <strong>{formatDateDisplay(calc.janelaFim)}</strong>
                        </p>
                        <p className="text-[11px] text-pink-300/80">
                          Você pode escolher qualquer dia útil dentro desta janela de comemoração de aniversário no ano de {anoVigencia}.
                        </p>
                      </div>

                      {/* Seleção do Ano e da Data Desejada */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                            Ano de Exercício
                          </label>
                          <input
                            type="number"
                            min={2024}
                            max={2030}
                            value={anoVigencia}
                            onChange={e => setAnoVigencia(Number(e.target.value))}
                            required
                            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:border-pink-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                            Data Desejada para Folga
                          </label>
                          <input
                            type="date"
                            value={dayOffDataSolicitada}
                            min={calc.janelaInicio}
                            max={calc.janelaFim}
                            onChange={e => setDayOffDataSolicitada(e.target.value)}
                            required
                            className={clsx(
                              "w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border text-white text-xs font-bold focus:outline-none",
                              foraDaJanela ? "border-amber-500 text-amber-300 focus:border-amber-400" : "border-slate-700 focus:border-pink-500"
                            )}
                          />
                        </div>
                      </div>

                      {foraDaJanela && (
                        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-bold text-amber-300">Aviso sobre o Prazo</p>
                            <p className="text-[11px] text-amber-200/90">
                              A data selecionada não está dentro da janela de 30 dias do mês de aniversário ({formatDateDisplay(calc.janelaInicio)} a {formatDateDisplay(calc.janelaFim)}). O pedido passará por aprovação especial do RH.
                            </p>
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                          Observações (Opcional)
                        </label>
                        <textarea
                          value={dayOffObs}
                          onChange={e => setDayOffObs(e.target.value)}
                          placeholder="Ex: Gostaria de folgar na sexta-feira seguinte ao meu aniversário..."
                          rows={2}
                          className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-pink-500"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsDayOffModalOpen(false)
                        setEditingDayOffId(null)
                      }}
                      className="btn-secondary flex-1 py-2.5"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={salvandoDayOff || !calc}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-600 hover:to-purple-700 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-pink-500/20"
                    >
                      {editingDayOffId ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                      <span>
                        {salvandoDayOff 
                          ? (editingDayOffId ? 'Salvando...' : 'Enviando...') 
                          : (editingDayOffId ? 'Salvar Alterações' : 'Enviar Solicitação')}
                      </span>
                    </button>
                  </div>
                </form>
              )
            })()}
          </div>
        </div>
      )}

      {/* ================= MODAL EDITAR ESCALA HOME OFFICE ================= */}
      {isHomeOfficeModalOpen && editingHomeOffice && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Laptop className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Escala de Home Office</h2>
                  <p className="text-xs text-slate-400">{editingHomeOffice.usuario_nome}</p>
                </div>
              </div>
              <button 
                onClick={() => setIsHomeOfficeModalOpen(false)} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarHomeOffice} className="p-6 space-y-4">
              {/* Seleção do Colaborador (se Gestor/Admin) */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Colaborador
                </label>
                {isGestorRh ? (
                  <select
                    value={editingHomeOffice.usuario_id}
                    onChange={e => {
                      const selId = e.target.value
                      const targetUser = usuarios.find(u => u.id === selId)
                      if (targetUser) {
                        handleAbrirEdicaoHomeOffice(targetUser)
                      }
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-cyan-500"
                  >
                    {usuarios.map(u => (
                      <option key={u.id} value={u.id}>{u.nome} ({u.perfil})</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled
                    value={editingHomeOffice.usuario_nome}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-xs font-bold"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Regime / Modalidade de Trabalho
                </label>
                <select
                  value={editingHomeOffice.modalidade}
                  onChange={e => setEditingHomeOffice({ ...editingHomeOffice, modalidade: e.target.value as any })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-cyan-500"
                >
                  <option value="Híbrido">Híbrido (Dias Específicos)</option>
                  <option value="100% Remoto">100% Remoto (Home Office Integral)</option>
                  <option value="100% Presencial">100% Presencial (Escritório Mantran)</option>
                </select>
              </div>

              {editingHomeOffice.modalidade === 'Híbrido' && (
                <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
                  <label className="block text-xs font-bold text-cyan-400 uppercase tracking-wider">
                    Dias da Semana em Home Office
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                    {[
                      { key: 'segunda', label: 'Segunda-feira' },
                      { key: 'terca', label: 'Terça-feira' },
                      { key: 'quarta', label: 'Quarta-feira' },
                      { key: 'quinta', label: 'Quinta-feira' },
                      { key: 'sexta', label: 'Sexta-feira' },
                      { key: 'sabado', label: 'Sábado' },
                    ].map(dia => (
                      <label 
                        key={dia.key} 
                        className={clsx(
                          "p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all select-none text-xs font-semibold",
                          (editingHomeOffice as any)[dia.key]
                            ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300 shadow-sm"
                            : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={!!(editingHomeOffice as any)[dia.key]}
                          onChange={e => setEditingHomeOffice({ ...editingHomeOffice, [dia.key]: e.target.checked })}
                          className="w-4 h-4 rounded text-cyan-500 focus:ring-0 focus:outline-none"
                        />
                        <span>{dia.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Observações / Detalhes de Alocação
                </label>
                <textarea
                  value={editingHomeOffice.observacoes}
                  onChange={e => setEditingHomeOffice({ ...editingHomeOffice, observacoes: e.target.value })}
                  placeholder="Ex: Escala de plantão ou flexibilidade acordada..."
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-cyan-500"
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsHomeOfficeModalOpen(false)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoHomeOffice}
                  className="py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-slate-950 font-black text-xs flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-cyan-500/20"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoHomeOffice ? 'Salvando...' : 'Salvar Escala'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL COMUNICAR FALTA / ATESTADO ================= */}
      {isFaltaModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">{editingFaltaId ? 'Corrigir Falta / Atestado' : 'Comunicar Falta / Enviar Atestado'}</h2>
                  <p className="text-xs text-slate-400">{editingFaltaId ? 'Ajuste as datas e informações do registro' : 'Envio de justificativa e comprovante médico'}</p>
                </div>
              </div>
              <button 
                onClick={() => { setIsFaltaModalOpen(false); setEditingFaltaId(null) }} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarFalta} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Seleção do Colaborador (se Gestor/Admin) */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Colaborador
                </label>
                {isGestorRh ? (
                  <select
                    value={faltaUsuarioId}
                    onChange={e => {
                      const selId = e.target.value
                      setFaltaUsuarioId(selId)
                      const found = usuarios.find(u => u.id === selId)
                      if (found) setFaltaUsuarioNome(found.nome)
                    }}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-emerald-500"
                  >
                    {usuarios.map(u => (
                      <option key={u.id} value={u.id}>{u.nome} ({u.perfil})</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled
                    value={user?.nome || user?.login || 'Colaborador'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-xs font-bold"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Motivo da Ausência
                </label>
                <select
                  value={motivoFalta}
                  onChange={e => setMotivoFalta(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-medium focus:border-brand-500"
                >
                  <option value="Doença / Atestado Médico">Doença / Atestado Médico</option>
                  <option value="Consulta Médica / Exame">Consulta Médica / Exame</option>
                  <option value="Acompanhamento Familiar">Acompanhamento Familiar</option>
                  <option value="Motivo Pessoal / Imprevisto">Motivo Pessoal / Imprevisto</option>
                  <option value="Outros">Outros</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Data Início da Falta
                  </label>
                  <input
                    type="date"
                    value={faltaInicio}
                    onChange={e => handleFaltaInicioChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-medium focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Data Fim da Falta
                  </label>
                  <input
                    type="date"
                    value={faltaFim}
                    onChange={e => setFaltaFim(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-medium focus:border-brand-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Anexar Atestado / Comprovante (PDF ou Imagem)
                </label>
                <div className="border-2 border-dashed border-slate-700 hover:border-brand-500/50 rounded-xl p-4 text-center bg-slate-900/40 transition-colors">
                  <input
                    type="file"
                    id="atestado-input"
                    accept="image/*,application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <label htmlFor="atestado-input" className="cursor-pointer flex flex-col items-center gap-2">
                    <Upload className="w-6 h-6 text-brand-400" />
                    {arquivoNome ? (
                      <div className="text-xs">
                        <span className="font-bold text-emerald-400">{arquivoNome}</span>
                        <p className="text-[11px] text-slate-500">Clique para trocar o arquivo</p>
                      </div>
                    ) : (
                      <div className="text-xs">
                        <span className="font-bold text-white">Clique para selecionar o arquivo</span>
                        <p className="text-[11px] text-slate-500">Formatos aceitos: PDF, PNG, JPG (até 8MB)</p>
                      </div>
                    )}
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Detalhes / Justificativa
                </label>
                <textarea
                  value={descricaoFalta}
                  onChange={e => setDescricaoFalta(e.target.value)}
                  placeholder="Informações adicionais para o RH..."
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-brand-500"
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => { setIsFaltaModalOpen(false); setEditingFaltaId(null) }}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoFalta}
                  className="btn-primary flex-1 py-2.5 flex items-center justify-center gap-2 font-bold cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{salvandoFalta ? 'Salvando...' : editingFaltaId ? 'Salvar Correção' : 'Registrar Falta'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL AVALIAÇÃO RH (ADMIN) ================= */}
      {itemAvaliacao && isGestorRh && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-2.5">
                <Shield className="w-5 h-5 text-purple-400" />
                <div>
                  <h2 className="text-base font-bold text-white">Avaliar Solicitação (RH)</h2>
                  <p className="text-xs text-slate-400">{itemAvaliacao.item.usuario_nome}</p>
                </div>
              </div>
              <button 
                onClick={() => setItemAvaliacao(null)} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarAvaliacao} className="p-6 space-y-4">
              {itemAvaliacao.type === 'ferias' && (
                <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Período Selecionado:</span>
                    <strong className="text-white">
                      1ª Q: {formatDateDisplay(itemAvaliacao.item.quinzena_1_inicio)} a {formatDateDisplay(itemAvaliacao.item.quinzena_1_fim)}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const itemToEdit = itemAvaliacao.item
                      setItemAvaliacao(null)
                      handleAbrirModalFerias(undefined, itemToEdit)
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-brand-500/15 text-brand-300 hover:bg-brand-500/25 border border-brand-500/30 text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Corrigir Datas
                  </button>
                </div>
              )}

              {itemAvaliacao.type === 'dayoff' && (
                <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Data Solicitada (Day Off):</span>
                    <strong className="text-pink-400 text-sm">
                      🎂 {formatDateDisplay(itemAvaliacao.item.data_solicitada)}
                    </strong>
                    {itemAvaliacao.item.data_nascimento && (
                      <span className="text-[11px] text-slate-400 block mt-0.5">
                        Nascimento: {formatDateDisplay(itemAvaliacao.item.data_nascimento)} {calcularIdade(itemAvaliacao.item.data_nascimento) !== null ? `(${calcularIdade(itemAvaliacao.item.data_nascimento)} anos)` : ''}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const itemToEdit = itemAvaliacao.item
                      setItemAvaliacao(null)
                      handleAbrirModalDayOff(undefined, itemToEdit)
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-pink-500/15 text-pink-300 hover:bg-pink-500/25 border border-pink-500/30 text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Alterar Data
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Decisão do RH
                </label>
                <select
                  value={statusAvaliacao}
                  onChange={e => setStatusAvaliacao(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-brand-500"
                >
                  {itemAvaliacao.type === 'ferias' || itemAvaliacao.type === 'dayoff' ? (
                    <>
                      <option value="Aprovado">Aprovado</option>
                      <option value="Pendente">Pendente</option>
                      <option value="Reprovado">Reprovado</option>
                    </>
                  ) : (
                    <>
                      <option value="Abonado / Aprovado">Abonado / Aprovado</option>
                      <option value="Em Análise">Em Análise</option>
                      <option value="Pendente">Pendente</option>
                      <option value="Recusado">Recusado</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Retorno / Observação para o Colaborador
                </label>
                <textarea
                  value={respostaRh}
                  onChange={e => setRespostaRh(e.target.value)}
                  placeholder="Ex: Férias aprovadas. Bom descanso! / Atestado validado com sucesso."
                  rows={3}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-brand-500"
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setItemAvaliacao(null)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoAvaliacao}
                  className="btn-primary flex-1 py-2.5 flex items-center justify-center gap-2 font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoAvaliacao ? 'Salvando...' : 'Confirmar Avaliação'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL VISUALIZADOR DE ATESTADO ================= */}
      {previewAtestado && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            
            <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-bold text-white truncate max-w-sm">
                  {previewAtestado.arquivo_atestado_nome || 'Atestado Médico'}
                </span>
              </div>
              <button 
                onClick={() => setPreviewAtestado(null)} 
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex items-center justify-center bg-slate-950 min-h-[300px]">
              {previewAtestado.arquivo_atestado_url ? (
                previewAtestado.arquivo_atestado_url.startsWith('data:image') || previewAtestado.arquivo_atestado_tipo?.startsWith('image') ? (
                  <img 
                    src={previewAtestado.arquivo_atestado_url} 
                    alt="Atestado" 
                    className="max-h-[60vh] max-w-full rounded-lg object-contain"
                  />
                ) : (
                  <iframe 
                    src={previewAtestado.arquivo_atestado_url} 
                    title="PDF Atestado"
                    className="w-full h-[60vh] rounded-lg border border-slate-800"
                  />
                )
              ) : (
                <p className="text-sm text-slate-500">Visualização não disponível</p>
              )}
            </div>

            <div className="p-3 bg-slate-900 border-t border-slate-800 flex justify-between items-center">
              <span className="text-xs text-slate-400">
                Colaborador: <strong>{previewAtestado.usuario_nome}</strong>
              </span>
              {previewAtestado.arquivo_atestado_url && (
                <a
                  href={previewAtestado.arquivo_atestado_url}
                  download={previewAtestado.arquivo_atestado_nome || 'Atestado.pdf'}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar Arquivo</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL CONTROLE DE PONTO ================= */}
      <ControlePontoModal
        isOpen={isPontoModalOpen}
        onClose={() => setIsPontoModalOpen(false)}
      />

      {/* ================= MODAL HISTÓRICO DE PONTO DIVIDIDO POR MÊS ================= */}
      {colaboradorHistoricoPonto && (
        <HistoricoPontoColaboradorModal
          isOpen={!!colaboradorHistoricoPonto}
          onClose={() => setColaboradorHistoricoPonto(null)}
          colaborador={colaboradorHistoricoPonto}
          jornada={todasJornadasEquipe.find(j => j.usuario_id === colaboradorHistoricoPonto.usuarioId) || null}
          todasFaltas={todasFaltasEquipe}
          todosDayOffs={todasDayOffEquipe}
          todasFerias={todasFeriasEquipe}
          isGestorRh={isGestorRh}
          pontosEquipeCache={todosPontosEquipe}
          onCorrigirPonto={(uid, unome, tipo, dataHora, data) => abrirCorrecaoPonto(uid, unome, tipo, dataHora, data)}
        />
      )}

      {/* ================= MODAL CORREÇÃO DE PONTO (Admin/RH) ================= */}
      {correcaoPonto && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onClick={() => setCorrecaoPonto(null)}>
          <div className="bg-dark-card border border-slate-800 rounded-2xl shadow-2xl w-full max-w-sm animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60 rounded-t-2xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-500/15 border border-brand-500/30 flex items-center justify-center text-brand-400">
                  <Timer className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-white">Corrigir Ponto</h2>
                  <p className="text-xs text-slate-400">{correcaoPonto.usuarioNome} · {PONTO_LABELS[correcaoPonto.tipo]}</p>
                </div>
              </div>
              <button type="button" onClick={() => setCorrecaoPonto(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Data</span>
                <span className="font-bold text-white">{formatDateDisplay(correcaoPonto.data)}</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">Horário ({PONTO_LABELS[correcaoPonto.tipo]})</label>
                <input
                  type="time"
                  value={correcaoPonto.hora}
                  onChange={e => setCorrecaoPonto(prev => prev ? { ...prev, hora: e.target.value } : prev)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-semibold focus:border-brand-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">Deixe em branco e salve para remover este marco.</p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCorrecaoPonto(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-bold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={salvarCorrecaoPonto}
                  disabled={salvandoCorrecaoPonto}
                  className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {salvandoCorrecaoPonto ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL LISTA DE FUNCIONÁRIOS ================= */}
      {isFuncionariosModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-lg flex flex-col animate-in fade-in zoom-in-95 duration-200 max-h-[90vh]">
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60 rounded-t-2xl sm:rounded-t-3xl shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
                  <Users2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Funcionários</h2>
                  <p className="text-xs text-slate-400">{usuarios.length} colaboradores • clique para ver o resumo</p>
                </div>
              </div>
              <button
                onClick={() => setIsFuncionariosModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-2 overflow-y-auto">
              {[...usuarios].sort((a, b) => a.nome.localeCompare(b.nome)).map(u => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setFuncionarioResumo(u)}
                  className="w-full flex items-center gap-3 p-3 rounded-xl bg-slate-900/60 hover:bg-slate-800/80 border border-slate-800 hover:border-slate-700 transition-all text-left cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-slate-700">
                    {u.foto_url ? (
                      <img src={u.foto_url} alt={u.nome} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-slate-800 text-slate-300 flex items-center justify-center text-sm font-bold uppercase">
                        {u.nome.charAt(0)}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate">{u.nome}</p>
                    <span className="text-[11px] text-slate-400 capitalize">{u.perfil}</span>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL RESUMO DO FUNCIONÁRIO ================= */}
      {funcionarioResumo && (() => {
        const u = funcionarioResumo
        const jornadaU = todasJornadasEquipe.find(j => j.usuario_id === u.id)
        const feriasU = todasFeriasEquipe.filter(f => f.usuario_id === u.id || f.usuario_nome.toLowerCase() === u.nome.toLowerCase())
        const faltasU = todasFaltasEquipe.filter(f => f.usuario_id === u.id || f.usuario_nome.toLowerCase() === u.nome.toLowerCase())
        const hoU = todasEscalasEquipe.find(h => h.usuario_id === u.id || h.usuario_nome.toLowerCase() === u.nome.toLowerCase())
        const plantoesU = todosPlantoesEquipe.filter(p => p.tecnico_id === u.id || p.tecnico_nome.toLowerCase() === u.nome.toLowerCase())
        const saldoBanco = bancoHorasPorColaborador.get(u.id) ?? 0

        return (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
            <div className="bg-dark-card border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-xl sm:max-w-2xl flex flex-col animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] overflow-hidden">
              
              {/* Seção Superior: Foto em Destaque (Esquerda) + Perfil & Contatos (Direita) */}
              <div className="p-5 sm:p-6 border-b border-slate-800 bg-gradient-to-b from-slate-900/90 via-slate-900/60 to-slate-950/90 relative overflow-hidden shrink-0">
                {/* Glow decorativo de fundo */}
                <div className="absolute -top-12 -left-12 w-48 h-48 bg-rose-500/15 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute -top-12 -right-12 w-48 h-48 bg-purple-500/15 rounded-full blur-3xl pointer-events-none" />

                <div className="flex flex-col sm:flex-row gap-5 items-start relative z-10">
                  {/* Foto Grande em Destaque (Esquerda) */}
                  <div className="relative shrink-0 mx-auto sm:mx-0">
                    <div className="w-36 h-44 sm:w-44 sm:h-52 rounded-3xl overflow-hidden border-2 border-rose-500/40 ring-4 ring-rose-500/20 shadow-2xl shadow-rose-950/40 bg-slate-950 flex items-center justify-center group transition-transform hover:scale-[1.02]">
                      {u.foto_url ? (
                        <img src={u.foto_url} alt={u.nome} className="w-full h-full object-cover object-top" />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-rose-900/60 via-purple-900/60 to-slate-950 text-rose-200 flex flex-col items-center justify-center text-4xl font-black uppercase shadow-inner">
                          <span>{u.nome.charAt(0)}</span>
                          <span className="text-[10px] tracking-widest text-slate-400 font-semibold mt-1">SEM FOTO</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Lado Direito: Nome + Perfil + Botões + Dados Cadastrais */}
                  <div className="flex-1 min-w-0 w-full flex flex-col gap-3">
                    {/* Linha de Nome e Ações */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight truncate">{u.nome}</h2>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="px-2.5 py-0.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-bold capitalize">
                            {u.perfil}
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            @{u.login}
                          </span>
                        </div>
                      </div>

                      {/* Botão Editar & Fechar */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isEditandoFuncionario && (
                          <button
                            type="button"
                            onClick={handleIniciarEdicaoFuncionario}
                            className="px-3 py-1.5 rounded-xl bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 border border-purple-500/40 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                            title="Editar e-mails e data de nascimento"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                        )}
                        <button
                          onClick={() => { setFuncionarioResumo(null); setIsEditandoFuncionario(false) }}
                          className="text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-slate-800 transition-colors"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    {/* Card: Dados Cadastrais & Contatos */}
                    <div className="p-3.5 rounded-2xl bg-slate-900/85 border border-slate-800 space-y-2.5 shadow-sm">
                      <p className="text-[10px] uppercase tracking-wider text-purple-400 font-bold flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-purple-400" />
                        Dados Cadastrais & Contatos
                      </p>

                      {isEditandoFuncionario ? (
                        <form onSubmit={handleSalvarDadosFuncionario} className="space-y-2.5 pt-1">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-300 mb-0.5">Nome completo</label>
                            <input
                              type="text"
                              placeholder="Ex: Alan Robert da Silva"
                              value={editFuncNome}
                              onChange={e => setEditFuncNome(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs font-semibold focus:border-purple-500"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-300 mb-0.5 flex items-center gap-1">
                                <Cake className="w-3 h-3 text-pink-400" />
                                Data de Nascimento
                              </label>
                              <input
                                type="date"
                                value={editFuncDataNasc}
                                onChange={e => setEditFuncDataNasc(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs font-bold focus:border-purple-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-300 mb-0.5 flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-sky-400" />
                                Início na Mantran
                              </label>
                              <input
                                type="date"
                                value={editFuncDataAdmissao}
                                onChange={e => setEditFuncDataAdmissao(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs font-bold focus:border-sky-500"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-300 mb-0.5 flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-cyan-400" />
                              E-mail Empresa
                            </label>
                            <input
                              type="email"
                              placeholder="ex: nome@mantran.com.br"
                              value={editFuncEmailCorp}
                              onChange={e => setEditFuncEmailCorp(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:border-cyan-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-300 mb-0.5 flex items-center gap-1">
                              <Mail className="w-3 h-3 text-amber-400" />
                              E-mail Particular
                            </label>
                            <input
                              type="email"
                              placeholder="ex: particular@gmail.com"
                              value={editFuncEmailPessoal}
                              onChange={e => setEditFuncEmailPessoal(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:border-amber-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-300 mb-0.5">Cargo / Função (assinatura)</label>
                            <input
                              type="text"
                              placeholder="ex: Gerente Técnico"
                              value={editFuncCargo}
                              onChange={e => setEditFuncCargo(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:border-purple-500"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-300 mb-0.5">Telefone Empresarial</label>
                              <input
                                type="text"
                                placeholder="(19) 99999-9999"
                                value={editFuncTelEmp}
                                onChange={e => setEditFuncTelEmp(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:border-emerald-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-300 mb-0.5">Telefone Particular</label>
                              <input
                                type="text"
                                placeholder="(19) 98888-8888"
                                value={editFuncTelPart}
                                onChange={e => setEditFuncTelPart(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:border-emerald-500"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-300 mb-1">Vínculo contratual</label>
                            <div className="flex items-center gap-2">
                              <label className={clsx(
                                "flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors",
                                editFuncTipoVinculo === 'CLT'
                                  ? "bg-emerald-500/15 border-emerald-500/60 text-emerald-200"
                                  : "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-600"
                              )}>
                                <input
                                  type="radio"
                                  name="tipo_vinculo"
                                  value="CLT"
                                  checked={editFuncTipoVinculo === 'CLT'}
                                  onChange={() => { setEditFuncTipoVinculo('CLT'); setEditFuncRegistraPonto(true) }}
                                  className="accent-emerald-500"
                                />
                                <span className="text-xs font-bold">CLT</span>
                                <span className="text-[9px] text-slate-400">registra ponto</span>
                              </label>
                              <label className={clsx(
                                "flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors",
                                editFuncTipoVinculo === 'CNPJ'
                                  ? "bg-amber-500/15 border-amber-500/60 text-amber-200"
                                  : "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-600"
                              )}>
                                <input
                                  type="radio"
                                  name="tipo_vinculo"
                                  value="CNPJ"
                                  checked={editFuncTipoVinculo === 'CNPJ'}
                                  onChange={() => { setEditFuncTipoVinculo('CNPJ'); setEditFuncRegistraPonto(false) }}
                                  className="accent-amber-500"
                                />
                                <span className="text-xs font-bold">CNPJ</span>
                                <span className="text-[9px] text-slate-400">não registra ponto</span>
                              </label>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-300 mb-1">Registro de ponto</label>
                            <button
                              type="button"
                              onClick={() => setEditFuncRegistraPonto(v => !v)}
                              className={clsx(
                                "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer",
                                editFuncRegistraPonto
                                  ? "bg-emerald-500/15 border-emerald-500/60"
                                  : "bg-slate-950 border-slate-700 hover:border-slate-600"
                              )}
                            >
                              <span className="flex items-center gap-1.5">
                                <Clock className={clsx("w-3.5 h-3.5 shrink-0", editFuncRegistraPonto ? "text-emerald-400" : "text-slate-500")} />
                                <span className={clsx("text-xs font-bold", editFuncRegistraPonto ? "text-emerald-200" : "text-slate-300")}>
                                  {editFuncRegistraPonto ? 'Bate ponto' : 'Não bate ponto'}
                                </span>
                              </span>
                              <span className={clsx(
                                "relative inline-flex h-4 w-7 items-center rounded-full transition-colors shrink-0",
                                editFuncRegistraPonto ? "bg-emerald-500" : "bg-slate-600"
                              )}>
                                <span className={clsx(
                                  "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                                  editFuncRegistraPonto ? "translate-x-3.5" : "translate-x-0.5"
                                )} />
                              </span>
                            </button>
                            {editFuncTipoVinculo === 'CNPJ' && editFuncRegistraPonto && (
                              <p className="text-[9px] text-amber-400/90 mt-1">
                                Atenção: funcionário CNPJ marcado para bater ponto (exceção).
                              </p>
                            )}
                          </div>

                          <div className="pt-1 flex gap-2">
                            <button
                              type="button"
                              onClick={() => setIsEditandoFuncionario(false)}
                              className="btn-secondary flex-1 py-1 text-xs"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={salvandoFuncionarioDados}
                              className="btn-primary flex-1 py-1 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>{salvandoFuncionarioDados ? 'Salvando...' : 'Salvar'}</span>
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between py-0.5 border-b border-slate-800/60">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <Cake className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                              Data de Nascimento
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className={clsx("font-bold text-xs", u.data_nascimento ? "text-pink-400" : "text-slate-500 italic")}>
                                {u.data_nascimento ? formatDateDisplay(u.data_nascimento) : 'Não informada'}
                              </span>
                              {u.data_nascimento && calcularIdade(u.data_nascimento) !== null && (
                                <span className="px-2 py-0.5 rounded-md bg-pink-500/15 text-pink-300 border border-pink-500/30 text-[10px] font-bold">
                                  {calcularIdade(u.data_nascimento)} anos
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between py-0.5 border-b border-slate-800/60">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <Building2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              E-mail Empresa
                            </span>
                            <span className={clsx("font-medium truncate max-w-[180px] text-[11px]", u.email_corporativo ? "text-cyan-300 font-mono" : "text-slate-500 italic")} title={u.email_corporativo || ''}>
                              {u.email_corporativo ? (
                                <a href={`mailto:${u.email_corporativo}`} className="hover:underline">
                                  {u.email_corporativo}
                                </a>
                              ) : 'Não informado'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between py-0.5">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <Mail className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              E-mail Particular
                            </span>
                            <span className={clsx("font-medium truncate max-w-[180px] text-[11px]", u.email_pessoal ? "text-amber-300 font-mono" : "text-slate-500 italic")} title={u.email_pessoal || ''}>
                              {u.email_pessoal ? (
                                <a href={`mailto:${u.email_pessoal}`} className="hover:underline">
                                  {u.email_pessoal}
                                </a>
                              ) : 'Não informado'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between py-0.5 border-t border-slate-800/60 pt-1.5">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <Users2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                              Cargo / Função
                            </span>
                            <span className={clsx("font-semibold text-[11px] truncate max-w-[180px]", u.cargo ? "text-purple-300" : "text-slate-500 italic")} title={u.cargo || ''}>
                              {u.cargo || 'Não informado'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between py-0.5">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <FileText className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              Vínculo
                            </span>
                            {(u.tipo_vinculo === 'CNPJ') ? (
                              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold" title="Funcionário PJ — não registra ponto">
                                CNPJ · sem ponto
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold" title="Funcionário CLT — registra ponto">
                                CLT
                              </span>
                            )}
                          </div>

                          {(() => {
                            const bate = u.registra_ponto !== undefined ? !!u.registra_ponto : u.tipo_vinculo !== 'CNPJ'
                            return (
                              <div className="flex items-center justify-between py-0.5">
                                <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                                  <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                                  Registra ponto
                                </span>
                                {bate ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                                    Bate ponto
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-700/40 text-slate-300 border border-slate-600/50 text-[10px] font-bold">
                                    Não bate ponto
                                  </span>
                                )}
                              </div>
                            )
                          })()}

                          <div className="flex items-center justify-between py-0.5">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <PhoneCall className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              Tel. Empresarial
                            </span>
                            <span className={clsx("font-medium text-[11px]", u.telefone_empresarial ? "text-emerald-300" : "text-slate-500 italic")}>
                              {u.telefone_empresarial || 'Não informado'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between py-0.5">
                            <span className="text-slate-400 flex items-center gap-1.5 text-[11px]">
                              <PhoneCall className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              Tel. Particular
                            </span>
                            <span className={clsx("font-medium text-[11px]", u.telefone_particular ? "text-slate-200" : "text-slate-500 italic")}>
                              {u.telefone_particular || 'Não informado'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Seção Inferior: Indicadores e Jornada */}
              <div className="p-5 sm:p-6 space-y-3.5 overflow-y-auto">
                {/* Jornada */}
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold mb-1">Jornada</p>
                  {jornadaU ? (
                    <p className="text-sm sm:text-base font-bold text-white tabular-nums">
                      {(jornadaU.hora_entrada || '').slice(0, 5)} às {(jornadaU.hora_saida || '').slice(0, 5)}
                      {jornadaU.almoco_inicio && (
                        <span className="text-xs text-slate-400 font-normal"> • almoço {(jornadaU.almoco_inicio || '').slice(0, 5)}–{(jornadaU.almoco_fim || '').slice(0, 5)}</span>
                      )}
                    </p>
                  ) : (
                    <p className="text-sm text-slate-500 italic">Não definida</p>
                  )}
                </div>

                {/* Grid de indicadores */}
                <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
                  <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Banco de Horas</p>
                    <p className={clsx(
                      'text-xl font-black tabular-nums mt-1',
                      saldoBanco > 0 ? 'text-emerald-400' : saldoBanco < 0 ? 'text-rose-400' : 'text-slate-300'
                    )}>
                      {formatSaldo(saldoBanco)}
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Regime</p>
                    <p className="text-base font-bold text-cyan-400 mt-1">{hoU?.modalidade || 'Presencial'}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Férias no Ano</p>
                    <p className="text-base font-bold text-teal-400 mt-1">{feriasU.length} período(s)</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Faltas / Atestados</p>
                    <p className="text-base font-bold text-amber-400 mt-1">{faltasU.length} registro(s)</p>
                  </div>
                </div>

                {plantoesU.length > 0 && (
                  <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-between">
                    <span className="text-xs text-slate-400">Plantões realizados</span>
                    <span className="text-sm font-bold text-amber-400">{plantoesU.length} fim(ns) de semana</span>
                  </div>
                )}
              </div>

              {/* Botão Fechar no rodapé */}
              <div className="p-4 sm:p-5 border-t border-slate-800 bg-slate-900/40 shrink-0">
                <button
                  type="button"
                  onClick={() => { setFuncionarioResumo(null); setIsEditandoFuncionario(false) }}
                  className="btn-secondary w-full py-2.5 font-bold"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ================= MODAL JORNADA DE TRABALHO ================= */}
      {editingJornada && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-lg flex flex-col animate-in fade-in zoom-in-95 duration-200 max-h-[90vh]">

            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60 rounded-t-2xl sm:rounded-t-3xl shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Jornada de Trabalho</h2>
                  <p className="text-xs text-slate-400 truncate max-w-[240px]">{editingJornada.usuario_nome}</p>
                </div>
              </div>
              <button
                onClick={() => setEditingJornada(null)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarJornada} className="p-6 space-y-5 overflow-y-auto">
              {/* Dias da semana */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Dias de Trabalho
                </label>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                  {([
                    { key: 'segunda', label: 'Seg' },
                    { key: 'terca', label: 'Ter' },
                    { key: 'quarta', label: 'Qua' },
                    { key: 'quinta', label: 'Qui' },
                    { key: 'sexta', label: 'Sex' },
                    { key: 'sabado', label: 'Sáb' },
                    { key: 'domingo', label: 'Dom' },
                  ] as { key: keyof typeof editingJornada; label: string }[]).map(d => {
                    const ativo = editingJornada[d.key] as boolean
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setEditingJornada({ ...editingJornada, [d.key]: !ativo })}
                        className={clsx(
                          'py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer',
                          ativo
                            ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                            : 'bg-slate-900 text-slate-500 border-slate-800 hover:border-slate-700'
                        )}
                      >
                        {d.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Horário de expediente */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Entrada
                  </label>
                  <input
                    type="time"
                    value={editingJornada.hora_entrada}
                    onChange={e => setEditingJornada({ ...editingJornada, hora_entrada: e.target.value })}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-bold focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Saída
                  </label>
                  <input
                    type="time"
                    value={editingJornada.hora_saida}
                    onChange={e => setEditingJornada({ ...editingJornada, hora_saida: e.target.value })}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-bold focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Horário de almoço */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Almoço - Início
                  </label>
                  <input
                    type="time"
                    value={editingJornada.almoco_inicio}
                    onChange={e => setEditingJornada({ ...editingJornada, almoco_inicio: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-bold focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Almoço - Fim
                  </label>
                  <input
                    type="time"
                    value={editingJornada.almoco_fim}
                    onChange={e => setEditingJornada({ ...editingJornada, almoco_fim: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-bold focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Observações */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Observações
                </label>
                <textarea
                  value={editingJornada.observacoes}
                  onChange={e => setEditingJornada({ ...editingJornada, observacoes: e.target.value })}
                  placeholder="Ex: Escala especial, banco de horas, etc."
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-white text-xs focus:border-indigo-500"
                />
              </div>

              <div className="pt-1 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingJornada(null)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoJornada}
                  className="py-2.5 px-4 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-black text-xs flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-indigo-500/20"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoJornada ? 'Salvando...' : 'Salvar Jornada'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL ESCALAR COLABORADOR NO RECESSO ================= */}
      {isEscalaModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <TreePine className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {editingEscalaId ? 'Editar Escala de Recesso' : 'Escalar Colaborador no Recesso'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Exercício {anoEscalaFimAno} • Divisão Natal vs Ano Novo
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEscalaModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarEscala} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Seleção do Colaborador */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Colaborador
                </label>
                {editingEscalaId ? (
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700 text-white font-bold text-sm">
                    {escalaUsuarioNome}
                  </div>
                ) : (
                  <select
                    value={escalaUsuarioId}
                    onChange={e => {
                      setEscalaUsuarioId(e.target.value)
                      const u = usuarios.find(usr => usr.id === e.target.value)
                      if (u) setEscalaUsuarioNome(u.nome)
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-bold focus:border-emerald-500"
                    required
                  >
                    <option value="">Selecione um funcionário...</option>
                    {usuarios.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.nome} ({u.perfil})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Escolha da Turma (Radio Cards Visuais) */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Turma de Recesso (Últimos 15 dias de Dezembro)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setEscalaTurma('natal')}
                    className={clsx(
                      "p-3 rounded-2xl border text-left transition-all cursor-pointer",
                      escalaTurma === 'natal'
                        ? "bg-emerald-500/20 border-emerald-500 text-white shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500"
                        : "bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700"
                    )}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-emerald-400 flex items-center gap-1.5">
                        <span>🎄</span> Semana do Natal
                      </span>
                      {escalaTurma === 'natal' && <Check className="w-4 h-4 text-emerald-400" />}
                    </div>
                    <p className="text-[11px] text-slate-300">
                      Trabalha <strong>Home Office</strong> no Natal.
                    </p>
                    <span className="text-[10px] text-amber-400/90 block mt-1">
                      🌴 Descansa no Ano Novo
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEscalaTurma('ano_novo')}
                    className={clsx(
                      "p-3 rounded-2xl border text-left transition-all cursor-pointer",
                      escalaTurma === 'ano_novo'
                        ? "bg-indigo-500/20 border-indigo-500 text-white shadow-md shadow-indigo-500/10 ring-1 ring-indigo-500"
                        : "bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700"
                    )}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-indigo-400 flex items-center gap-1.5">
                        <span>🎆</span> Semana do Ano Novo
                      </span>
                      {escalaTurma === 'ano_novo' && <Check className="w-4 h-4 text-indigo-400" />}
                    </div>
                    <p className="text-[11px] text-slate-300">
                      Trabalha <strong>Home Office</strong> no Ano Novo.
                    </p>
                    <span className="text-[10px] text-amber-400/90 block mt-1">
                      🌴 Descansa no Natal
                    </span>
                  </button>
                </div>
              </div>

              {/* Regime */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Regime na Semana Ativa
                </label>
                <input
                  type="text"
                  value={escalaRegime}
                  onChange={e => setEscalaRegime(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-bold focus:border-emerald-500"
                  placeholder="Home Office"
                />
              </div>

              {/* Dias Trabalhados e Dias de Folga */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Dias Presenciais (VR)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={escalaDiasTrabalhados}
                    onChange={e => {
                      const val = Number(e.target.value) || 0
                      setEscalaDiasTrabalhados(val)
                      setEscalaTotalVr(val * Number(escalaValorVrDiario))
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-mono font-bold focus:border-emerald-500"
                    required
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">Dias presenciais com VR</span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                    Dedução Recesso (Sem VR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    value={escalaDiasFolga}
                    onChange={e => setEscalaDiasFolga(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm font-mono font-bold focus:border-emerald-500"
                    required
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">Home Office (5d) + Folga (5d)</span>
                </div>
              </div>

              {/* Valor Diário do VR e Total Apurado */}
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-900/80 border border-emerald-500/20">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Valor Diário do VR (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={escalaValorVrDiario}
                    onChange={e => {
                      const val = Number(e.target.value) || 0
                      setEscalaValorVrDiario(val)
                      setEscalaTotalVr(Number(escalaDiasTrabalhados) * val)
                    }}
                    className="w-full px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-sm font-mono font-bold focus:border-emerald-500"
                    required
                  />
                </div>

                <div className="flex flex-col justify-center text-right">
                  <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                    Total VR Dezembro
                  </span>
                  <span className="text-xl font-black text-emerald-400 font-mono">
                    R$ {escalaTotalVr.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Observações */}
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Observações (Opcional)
                </label>
                <textarea
                  value={escalaObs}
                  onChange={e => setEscalaObs(e.target.value)}
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs focus:border-emerald-500"
                  placeholder="Ex: Troca combinada, plantão, etc."
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsEscalaModalOpen(false)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoEscala}
                  className="py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-emerald-500/20"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoEscala ? 'Salvando...' : 'Salvar Escala'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL DE CONFIGURAÇÃO DE PARÂMETROS E VR ================= */}
      {isConfigEscalaModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-dark-card border border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    Parâmetros de Recesso & VR
                  </h2>
                  <p className="text-xs text-slate-400">
                    Exercício {anoEscalaFimAno} • Regras e Cálculo Geral do VR
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsConfigEscalaModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarConfigEscala} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Datas Semana Natal */}
              <div>
                <label className="block text-xs font-bold text-emerald-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <span>🎄</span> Datas da Semana do Natal (Trabalho HO / Folga Turma 2)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Início:</span>
                    <input
                      type="date"
                      value={configNatalInicio}
                      onChange={e => setConfigNatalInicio(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-emerald-500"
                      required
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Fim:</span>
                    <input
                      type="date"
                      value={configNatalFim}
                      onChange={e => setConfigNatalFim(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-emerald-500"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Datas Semana Ano Novo */}
              <div>
                <label className="block text-xs font-bold text-indigo-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <span>🎆</span> Datas da Semana do Ano Novo (Trabalho HO / Folga Turma 1)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Início:</span>
                    <input
                      type="date"
                      value={configAnoNovoInicio}
                      onChange={e => setConfigAnoNovoInicio(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-indigo-500"
                      required
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Fim:</span>
                    <input
                      type="date"
                      value={configAnoNovoFim}
                      onChange={e => setConfigAnoNovoFim(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-indigo-500"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Parâmetros de Dias e VR */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Dias Úteis Mês
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={configDiasUteisMes}
                    onChange={e => setConfigDiasUteisMes(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-mono font-bold focus:border-purple-500"
                    required
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Total Dezembro</span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    HO Recesso (Sem VR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="15"
                    value={configDiasHomeOfficeRecesso}
                    onChange={e => setConfigDiasHomeOfficeRecesso(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-mono font-bold focus:border-purple-500"
                    required
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Semana Home Office</span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Folga (Sem VR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="15"
                    value={configDiasFolgaRecesso}
                    onChange={e => setConfigDiasFolgaRecesso(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-mono font-bold focus:border-purple-500"
                    required
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Semana de descanso</span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    VR Diário (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={configValorVrDiario}
                    onChange={e => setConfigValorVrDiario(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-mono font-bold focus:border-purple-500"
                    required
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Padrão Mantran</span>
                </div>
              </div>

              {/* Demonstrativo do Cálculo */}
              <div className="p-4 rounded-2xl bg-purple-500/10 border border-purple-500/30 text-xs text-purple-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5 text-purple-300">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    Resumo do Cálculo Padrão do VR:
                  </span>
                  <span className="font-mono font-black text-sm text-emerald-400">
                    R$ {(Math.max(1, Number(configDiasUteisMes) - (Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso))) * Number(configValorVrDiario)).toFixed(2)}
                  </span>
                </div>

                <div className="text-[11px] text-purple-300/90 space-y-1">
                  <p>
                    • Dedução do Recesso: <strong>{Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso)} dias sem VR</strong> ({configDiasHomeOfficeRecesso}d Home Office + {configDiasFolgaRecesso}d Folga).
                  </p>
                  <p>
                    • Dias Presenciais com VR: <strong>{Math.max(1, Number(configDiasUteisMes) - (Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso)))} dias úteis</strong> ({configDiasUteisMes} úteis no mês - {Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso)} recesso).
                  </p>
                  <p>
                    • VR por Colaborador: <strong>R$ {(Math.max(1, Number(configDiasUteisMes) - (Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso))) * Number(configValorVrDiario)).toFixed(2)}</strong> ({Math.max(1, Number(configDiasUteisMes) - (Number(configDiasHomeOfficeRecesso) + Number(configDiasFolgaRecesso)))} dias x R$ {Number(configValorVrDiario).toFixed(2)}).
                  </p>
                </div>

                <div className="pt-1 border-t border-purple-500/20 text-[10px] text-purple-300/70">
                  ⚠️ <em>Regra Mantran: Colaborador em Home Office <strong>não recebe VR</strong>, assim como em dias de folga/descanso.</em>
                </div>
              </div>

              {/* Checkbox Recalcular Todos */}
              <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-900/60 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={configRecalcularTodos}
                  onChange={e => setConfigRecalcularTodos(e.target.checked)}
                  className="rounded text-purple-500 focus:ring-purple-400 w-4 h-4 bg-slate-800 border-slate-700"
                />
                <span className="text-xs text-slate-300 font-medium">
                  Recalcular e atualizar o VR de todos os colaboradores já cadastrados no ano de {anoEscalaFimAno}
                </span>
              </label>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsConfigEscalaModalOpen(false)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoConfigEscala}
                  className="py-2.5 px-4 rounded-xl bg-purple-500 hover:bg-purple-600 text-white font-black text-xs flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-purple-500/20"
                >
                  <Check className="w-4 h-4" />
                  <span>{salvandoConfigEscala ? 'Salvando...' : 'Salvar Parâmetros'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  )
}
