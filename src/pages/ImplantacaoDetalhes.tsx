import { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ShoppingBag, ShoppingCart, Building, Building2, CheckCircle2, Clock, AlertCircle, Trophy, Settings2, History, Plus, Trash2, ChevronDown, ChevronUp, Calendar, UserCheck, UserPlus, User, KeyRound, Unlock, FileText, Eye, Star, Pencil, AlertTriangle, RefreshCw } from 'lucide-react'
import { api, checkCheckpointCompleto } from '../lib/api'
import { isReadOnlyUser, isClienteUser } from '../lib/auth'
import { EditarOperacoesModal } from '../components/EditarOperacoesModal'
import { AlterarAnalistaModal } from '../components/AlterarAnalistaModal'
import { AlterarBaseModal } from '../components/AlterarBaseModal'
import { AcessoClienteModal } from '../components/AcessoClienteModal'
import { ClienteFormularioModal } from '../components/ClienteFormularioModal'
import { VisualizarCheckpointModal } from '../components/VisualizarCheckpointModal'
import { VisualizarHistoricoModal } from '../components/VisualizarHistoricoModal'
import { EnviarFeedbackModal } from '../components/EnviarFeedbackModal'
import { VisualizarFeedbackModal } from '../components/VisualizarFeedbackModal'
import { ModalErro4PL } from '../components/ModalErro4PL'
import { MeliCheckpointModal } from '../components/MeliCheckpointModal'
import { NfseCheckpointModal } from '../components/NfseCheckpointModal'
import { EventoCalendarioModal } from '../components/EventoCalendarioModal'
import { AgendarEtapaModal } from '../components/AgendarEtapaModal'
import { CronogramaImplantacaoModal } from '../components/CronogramaImplantacaoModal'
import clsx from 'clsx'
import { calcularPrazoImplantacao, sortEtapasWithOrder } from '../lib/implantacaoPrazo'

// Uma etapa conta como "concluída" para fins de encerramento quando está OK
// OU em ERRO (erro documentado com justificativa). PENDENTE e EM BRANCO bloqueiam.
const etapaConcluida = (valor: string): boolean => {
  const v = (valor || '').trim().toUpperCase()
  return v === 'OK' || v === 'ERRO'
}

export const normalizeEtapaNome = (nome: string): string => {
  const lower = (nome || '').trim().toLowerCase()
  if (lower === 'kickoff' || lower === 'kick-off' || lower === 'kick off') return 'Kickoff'
  if (lower === 'ativo 4pl' || lower === 'ativo 4pi') return 'Ativo 4PL'
  if (lower === 'treinamento last mile' || lower === 'treinamento de last mile') return 'Treinamento de Last Mile'
  if (lower === 'treinamento first mile' || lower === 'treinamento de first mile') return 'Treinamento de First Mile'
  if (lower === 'treinamento de cadastro' || lower === 'treinamento de cadastros' || lower === 'treinamento cadastro' || lower === 'treinamento cadastros') return 'Treinamento de Cadastros'
  if (lower === 'treinamento line haul' || lower === 'treinamento de line haul') return 'Treinamento de Line Haul'
  if (lower === 'treinamento mobile hub' || lower === 'treinamento de mobile hub') return 'Treinamento de Mobile Hub'
  if (lower === 'treinamento fatura' || lower === 'treinamento de fatura') return 'Treinamento de Fatura'
  if (lower === 'envio da primeira prefatura' || lower === 'envio da primeira pré-fatura') return 'Envio da Primeira Prefatura'
  if (lower === 'envio da primeira fatura/nf') return 'Envio da Primeira Fatura/NF'
  return nome
}

export function ImplantacaoDetalhes() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  
  const [implantacao, setImplantacao] = useState<any>(null)
  const [clienteUser, setClienteUser] = useState<any | null>(null)
  const [etapas, setEtapas] = useState<any[]>([])
  const [historico, setHistorico] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isAnalistaModalOpen, setIsAnalistaModalOpen] = useState(false)
  const [isAcessoModalOpen, setIsAcessoModalOpen] = useState(false)
  const [isAlterarBaseModalOpen, setIsAlterarBaseModalOpen] = useState(false)
  const [checkpointData, setCheckpointData] = useState<any | null>(null)
  const [isFormularioModalOpen, setIsFormularioModalOpen] = useState(false)
  const [isVisualizarCheckpointModalOpen, setIsVisualizarCheckpointModalOpen] = useState(false)
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false)
  const [isVisualizarFeedbackModalOpen, setIsVisualizarFeedbackModalOpen] = useState(false)
  const [isErro4PLModalOpen, setIsErro4PLModalOpen] = useState(false)
  const [selectedErroEtapa, setSelectedErroEtapa] = useState<any | null>(null)
  const [isMeliModalOpen, setIsMeliModalOpen] = useState(false)
  const [isNfseModalOpen, setIsNfseModalOpen] = useState(false)
  // Agendamento de treinamento no calendário (a partir do relógio da etapa)
  const [isEventoModalOpen, setIsEventoModalOpen] = useState(false)
  const [etapaTreinamento, setEtapaTreinamento] = useState<any | null>(null)
  // Modal de Agendamento / Replanejamento de Data por Etapa (Cliente e Suporte)
  const [etapaParaAgendar, setEtapaParaAgendar] = useState<any | null>(null)
  const [isCronogramaModalOpen, setIsCronogramaModalOpen] = useState(false)

  // Historico form state
  const getCurrentDateTimeLocal = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    const hours = String(now.getHours()).padStart(2, '0')
    const minutes = String(now.getMinutes()).padStart(2, '0')
    return `${year}-${month}-${day}T${hours}:${minutes}`
  }

  const [historicoDataHora, setHistoricoDataHora] = useState(getCurrentDateTimeLocal())
  const [historicoTexto, setHistoricoTexto] = useState('')
  const [addingHistorico, setAddingHistorico] = useState(false)
  const [isHistoricoExpanded, setIsHistoricoExpanded] = useState(false)
  const [selectedHistoricoItem, setSelectedHistoricoItem] = useState<any | null>(null)

  const [isEditingDataCriacao, setIsEditingDataCriacao] = useState(false)

  const isoToDateInput = (isoString: string) => {
    if (!isoString) return ''
    try {
      const d = new Date(isoString)
      const year = d.getFullYear()
      const month = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    } catch {
      return ''
    }
  }

  const handleUpdateDataCriacao = async (novaDataStr: string) => {
    if (!novaDataStr || !id) return
    try {
      const [year, month, day] = novaDataStr.split('-').map(Number)
      if (!year || !month || !day) return
      const novaDataIso = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).toISOString()

      setImplantacao((prev: any) => ({ ...prev, created_at: novaDataIso }))
      await api.updateImplantacao(id, { created_at: novaDataIso })
    } catch (err: any) {
      console.error('Erro ao atualizar data de criação:', err)
      alert('Erro ao atualizar data de criação: ' + err.message)
      fetchImplantacao()
    }
  }

  useEffect(() => {
    if (id) {
      fetchImplantacao()
      fetchHistorico()
      fetchCheckpoint()
    }
  }, [id])

  // Auto open Checkpoint modal if directed from notifications (?checkpoint=true)
  useEffect(() => {
    if (searchParams.get('checkpoint') === 'true') {
      setIsVisualizarCheckpointModalOpen(true)
      const nextParams = new URLSearchParams(searchParams)
      nextParams.delete('checkpoint')
      setSearchParams(nextParams, { replace: true })
    }
  }, [searchParams])

  const fetchCheckpoint = async () => {
    try {
      const data = await api.getImplantacaoCheckpoint(id!)
      setCheckpointData(data)
      // Se for perfil Cliente e ainda não concluiu 100% o formulário, abrir automaticamente
      if (isClienteUser() && (!data || !data.concluido)) {
        setIsFormularioModalOpen(true)
      }
    } catch (err) {
      console.error('Erro ao buscar dados do checkpoint:', err)
    }
  }

  const fetchImplantacao = async () => {
    setLoading(true)
    try {
      const data = await api.getImplantacaoById(id!)
      setImplantacao(data)

      let listaEtapas = data.implantacao_etapas || []
      const tipoNorm = String(data.tipo_cliente || '').toUpperCase()
      const isShopee = tipoNorm === 'SHOPEE'
      const temKickoff = listaEtapas.some((e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'kickoff')

      // Toda implantação (Shopee, Normal, Léo Madeiras) tem Card inicial Kickoff para reunião de apresentação e alinhamento
      if (!temKickoff && data.id) {
        try {
          const novas = await api.insertImplantacaoEtapas([{
            implantacao_id: data.id,
            nome_etapa: 'Kickoff',
            valor: 'EM BRANCO',
            ordem: 0
          }])
          if (novas && novas.length > 0) {
            listaEtapas = [novas[0], ...listaEtapas]
          }
        } catch (kErr) {
          console.warn('Aviso ao sincronizar etapa Kickoff:', kErr)
        }
      }

      const sorted = sortEtapasWithOrder(listaEtapas, isShopee)
      setEtapas(sorted)

      // Verificar se já existe acesso criado para o cliente
      if (data?.nome_empresa) {
        try {
          const user = await api.getUsuarioClienteByEmpresa(data.nome_empresa)
          setClienteUser(user)
        } catch (uErr) {
          console.error('Erro ao verificar usuário do cliente:', uErr)
        }
      }
    } catch (err) {
      console.error(err)
      alert('Erro ao carregar a implantação')
      navigate('/implantacoes')
    } finally {
      setLoading(false)
    }
  }

  const fetchHistorico = async () => {
    try {
      const data = await api.getImplantacaoHistorico(id!)
      setHistorico(data)
    } catch (err) {
      console.error('Erro ao carregar histórico:', err)
    }
  }

  // Sincronização automática de Checkpoint preenchido: garante conclusão e cálculo de cronograma
  useEffect(() => {
    if (!id || !checkpointData?.dados || !implantacao || etapas.length === 0) return
    const chkEt = etapas.find(e => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint')
    if (!chkEt) return

    const tipoNorm = String(implantacao.tipo_cliente || '').toUpperCase()
    const isLeo = tipoNorm === 'LEO_MADEIRAS' || tipoNorm === 'LEO MADEIRAS' || implantacao.clientes?.tipo === 'LEO_MADEIRAS' || implantacao.bases?.nome_base === 'dbMantranLeo012'
    const isShopeeCheckpoint = !isLeo && tipoNorm === 'SHOPEE'
    const { isCompleto } = checkCheckpointCompleto(checkpointData.dados, isShopeeCheckpoint)
    if (!isCompleto) return

    const ags = checkpointData.dados?.agendamentos_etapas || {}
    const precisaAtualizarStatus = chkEt.valor !== 'OK' || !checkpointData.concluido
    const precisaSincronizarDatas = !ags[chkEt.id]?.inicio

    if (precisaAtualizarStatus || precisaSincronizarDatas) {
      api.saveImplantacaoCheckpoint(id, checkpointData.dados, undefined, true).then(() => {
        fetchCheckpoint()
        fetchImplantacao()
      }).catch(console.error)
    }
  }, [id, checkpointData?.concluido, etapas])

  const handleAddHistorico = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!historicoTexto.trim() || !id) return

    let usuarioNome: string | null = null
    let usuarioId: string | null = null
    try {
      const stored = localStorage.getItem('@Mantran:user')
      if (stored) {
        const u = JSON.parse(stored)
        usuarioNome = u.nome || u.login
        usuarioId = u.id
      }
    } catch (_) {}

    setAddingHistorico(true)
    try {
      await api.insertImplantacaoHistorico({
        implantacao_id: id,
        data_hora: new Date(historicoDataHora).toISOString(),
        texto: historicoTexto.trim(),
        usuario_id: usuarioId,
        usuario_nome: usuarioNome
      })
      
      setHistoricoTexto('')
      setHistoricoDataHora(getCurrentDateTimeLocal())
      await fetchHistorico()
    } catch (err: any) {
      console.error('Erro ao adicionar histórico:', err)
      alert('Erro ao adicionar histórico: ' + err.message)
    } finally {
      setAddingHistorico(false)
    }
  }

  const handleDeleteHistorico = async (historicoId: string) => {
    if (!confirm('Deseja realmente remover este registro do histórico?')) return
    try {
      await api.deleteImplantacaoHistorico(historicoId)
      await fetchHistorico()
    } catch (err: any) {
      console.error('Erro ao excluir histórico:', err)
    }
  }

  const handleUpdateEtapa = async (etapaId: string, novoValor: string) => {
    // Optimistic update
    setEtapas(prev => prev.map(e => e.id === etapaId ? { ...e, valor: novoValor } : e))

    try {
      await api.updateImplantacaoEtapa(etapaId, novoValor)
      const etapaAlvo = etapas.find(e => e.id === etapaId)
      if (novoValor === 'OK' && (etapaAlvo?.nome_etapa || '').trim().toLowerCase() === 'checkpoint') {
        await fetchCheckpoint()
        await fetchHistorico()
      }
      
      // Auto-complete: concluída quando todas as etapas estão OK ou ERRO (não PENDENTE)
      const updatedEtapas = etapas.map(e => e.id === etapaId ? { ...e, valor: novoValor } : e)
      const allOk = updatedEtapas.every(e => etapaConcluida(e.valor))
      
      if (allOk && implantacao.status !== 'Concluído') {
        await api.updateImplantacaoStatus(id!, 'Concluído')
        setImplantacao((prev: any) => ({ ...prev, status: 'Concluído' }))
      } else if (!allOk && implantacao.status === 'Concluído') {
        await api.updateImplantacaoStatus(id!, 'Em Andamento')
        setImplantacao((prev: any) => ({ ...prev, status: 'Em Andamento' }))
      }
    } catch (err) {
      console.error(err)
      fetchImplantacao()
      alert('Erro ao salvar o status.')
    }
  }

  const handleEtapaSelectChange = (etapa: any, novoValor: string) => {
    if (novoValor === 'ERRO') {
      setSelectedErroEtapa(etapa)
      setIsErro4PLModalOpen(true)
      return
    }
    handleUpdateEtapa(etapa.id, novoValor)
  }

  const calculateProgress = () => {
    if (etapas.length === 0) return 0
    const ok = etapas.filter(e => e.valor === 'OK').length
    return Math.round((ok / etapas.length) * 100)
  }

  const formatDateTimeDisplay = (isoString: string) => {
    try {
      const d = new Date(isoString)
      const date = d.toLocaleDateString('pt-BR')
      const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      return `${date} ${time}`
    } catch (_) {
      return isoString
    }
  }

  const getStatusIcon = (valor: string) => {
    switch (valor) {
      case 'OK': return <CheckCircle2 className="w-4 h-4 text-green-400" />
      case 'PENDENTE': return <Clock className="w-4 h-4 text-amber-400" />
      case 'ERRO': return <AlertTriangle className="w-4 h-4 text-red-400" />
      default: return <AlertCircle className="w-4 h-4 text-slate-500" />
    }
  }

  const getStatusStyle = (valor: string) => {
    switch (valor) {
      case 'OK': return 'bg-green-500/10 text-green-400 border-green-500/30'
      case 'PENDENTE': return 'bg-amber-500/10 text-amber-400 border-amber-500/30'
      case 'ERRO': return 'bg-red-500/15 text-red-400 border-red-500/40 font-bold'
      default: return 'bg-slate-800 text-slate-400 border-slate-700'
    }
  }

  if (loading) return <div className="text-slate-400 p-8 text-center">Carregando implantação...</div>
  if (!implantacao) return <div className="text-slate-400 p-8 text-center">Implantação não encontrada.</div>

  const progress = calculateProgress()
  // Concluída quando o status já é 'Concluído' OU todas as etapas estão
  // concluídas (OK ou ERRO) — alinhado à regra de encerramento.
  const isComplete = implantacao.status === 'Concluído' ||
    (etapas.length > 0 && etapas.every(e => etapaConcluida(e.valor)))
  const tipoNormGeral = String(implantacao.tipo_cliente || '').toUpperCase()
  const isLeoMadeiras = tipoNormGeral === 'LEO_MADEIRAS' || tipoNormGeral === 'LEO MADEIRAS' || implantacao.clientes?.tipo === 'LEO_MADEIRAS' || implantacao.bases?.nome_base === 'dbMantranLeo012'
  const isShopee = !isLeoMadeiras && tipoNormGeral === 'SHOPEE'
  // Selo MELI: implantação possui o card de MELI (novo: 'Treinamento MELI'; legado: 'Mercado Livre')
  const isMeliEtapa = (nome: string) => {
    const n = (nome || '').trim().toLowerCase()
    return n === 'treinamento meli' || n === 'mercado livre'
  }
  const hasMeli = etapas.some(e => isMeliEtapa(e.nome_etapa))
  // Implantação dedicada de NFSE: possui o card 'Treinamento NFSE'.
  // Nela, o Checkpoint é o formulário enxuto de NFSe (não o questionário completo).
  const isImplantacaoNfse = etapas.some(e => (e.nome_etapa || '').trim().toLowerCase() === 'treinamento nfse')
  // Implantação dedicada de MELI: possui o card 'Treinamento MELI' (padrão novo,
  // espelha a NFSe). Nela, o Checkpoint abre o formulário enxuto do MELI.
  const isImplantacaoMeli = etapas.some(e => (e.nome_etapa || '').trim().toLowerCase() === 'treinamento meli')

  const nonFeedbackEtapas = etapas.filter(e => (e.nome_etapa || '').trim().toLowerCase() !== 'feedback')
  const areAllNonFeedbackEtapasOk = nonFeedbackEtapas.length > 0 && nonFeedbackEtapas.every(e => etapaConcluida(e.valor))
  const feedbackEtapa = etapas.find(e => (e.nome_etapa || '').trim().toLowerCase() === 'feedback')
  const isFeedbackOk = feedbackEtapa?.valor === 'OK'

  // Mapa de datas agendadas por etapa (implantacao_checkpoint.dados.agendamentos_etapas)
  const agendamentosEtapas: Record<string, any> = checkpointData?.dados?.agendamentos_etapas || {}

  const somarDiasUteisLocal = (dataBase: Date, diasUteis: number): Date => {
    const d = new Date(dataBase)
    d.setMinutes(0, 0, 0)
    let adicionados = 0
    while (adicionados < diasUteis) {
      d.setDate(d.getDate() + 1)
      const diaSemana = d.getDay()
      if (diaSemana !== 0 && diaSemana !== 6) adicionados++
    }
    return d
  }

  const checkpointEtapa = etapas.find(e => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint')
  const configurarBaseEtapa = etapas.find(e => (e.nome_etapa || '').trim().toLowerCase() === 'configurar base')
  const testesEtapa = etapas.find(e => (e.nome_etapa || '').trim().toLowerCase() === 'testes')

  // Se o Checkpoint já está concluído (OK), formulário preenchido por completo e não tinha data agendada antes, assume a data de conclusão
  const dataCheckpointEfetivaISO = (() => {
    if (checkpointEtapa && agendamentosEtapas[checkpointEtapa.id]?.inicio) {
      return agendamentosEtapas[checkpointEtapa.id].inicio as string
    }
    const isFormPreenchido = checkpointData?.dados && checkCheckpointCompleto(checkpointData.dados, isShopee).isCompleto
    if (checkpointEtapa?.valor === 'OK' || checkpointData?.concluido || isFormPreenchido) {
      return (checkpointData?.updated_at || checkpointData?.created_at || implantacao?.created_at || null) as string | null
    }
    return null
  })()

  // Configurar Base: 1 dia útil após a data informada (ou concluída) no Checkpoint
  const dataConfigurarBaseAutomaticaISO = (() => {
    if (configurarBaseEtapa && agendamentosEtapas[configurarBaseEtapa.id]?.inicio) {
      return agendamentosEtapas[configurarBaseEtapa.id].inicio as string
    }
    if (!dataCheckpointEfetivaISO) return null
    return somarDiasUteisLocal(new Date(dataCheckpointEfetivaISO), 1).toISOString()
  })()

  // Testes: 1 dia útil após a data de Configurar Base
  const dataTestesAutomaticaISO = (() => {
    if (testesEtapa && agendamentosEtapas[testesEtapa.id]?.inicio) {
      return agendamentosEtapas[testesEtapa.id].inicio as string
    }
    if (!dataConfigurarBaseAutomaticaISO) return null
    return somarDiasUteisLocal(new Date(dataConfigurarBaseAutomaticaISO), 1).toISOString()
  })()

  // Etapa imediatamente anterior ao Feedback na ordem dos cards
  const idxFeedback = etapas.findIndex(e => (e.nome_etapa || '').trim().toLowerCase() === 'feedback')
  const etapaAnteriorAoFeedback = idxFeedback > 0 ? etapas[idxFeedback - 1] : null

  // Data definida da etapa imediatamente anterior ao Feedback
  const dataEtapaAnteriorAoFeedbackISO = (() => {
    if (!etapaAnteriorAoFeedback) return null
    if (agendamentosEtapas[etapaAnteriorAoFeedback.id]?.inicio) {
      return agendamentosEtapas[etapaAnteriorAoFeedback.id].inicio as string
    }
    const nomeAntLow = (etapaAnteriorAoFeedback.nome_etapa || '').trim().toLowerCase()
    if (nomeAntLow === 'checkpoint') return dataCheckpointEfetivaISO
    if (nomeAntLow === 'configurar base') return dataConfigurarBaseAutomaticaISO
    if (nomeAntLow === 'testes') return dataTestesAutomaticaISO
    return null
  })()

  // Feedback: 15 dias posterior ao último card preenchido com data anterior ao Feedback.
  // Se o card anterior ao Feedback NÃO possui data definida, NÃO deve ser preenchido o Feedback!
  const dataFeedbackAutomaticaISO = (() => {
    if (feedbackEtapa && agendamentosEtapas[feedbackEtapa.id]?.inicio) {
      return agendamentosEtapas[feedbackEtapa.id].inicio as string
    }
    if (!dataEtapaAnteriorAoFeedbackISO) return null
    const d = new Date(new Date(dataEtapaAnteriorAoFeedbackISO).getTime() + 15 * 24 * 60 * 60 * 1000)
    d.setMinutes(0, 0, 0)
    return d.toISOString()
  })()

  // Data efetiva do Feedback (se houver): utilizada para definir a Data Limite de Implantação
  const dataFeedbackEfetivaISO = (feedbackEtapa && agendamentosEtapas[feedbackEtapa.id]?.inicio)
    || dataFeedbackAutomaticaISO
    || null

  const feedbackHistoricoItem = historico.find(h => 
    (h.texto || '').toUpperCase().includes('[FEEDBACK') || 
    (h.texto || '').toUpperCase().includes('FEEDBACK DO CLIENTE') ||
    (h.usuario_nome || '').toUpperCase().includes('FEEDBACK')
  )

  // Limit items for display when collapsed
  const visibleHistorico = isHistoricoExpanded ? historico : historico.slice(0, 3)
  const hasMoreHistorico = historico.length > 3

  return (
    <div className="space-y-6 w-full max-w-full pb-12">
      
      {/* Top Header Bar */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center space-x-4">
          {!isClienteUser() && (
            <button 
              onClick={() => navigate('/implantacoes')}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition-colors"
              title="Voltar para Implantações"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold text-white">{implantacao.nome_empresa}</h2>
              <span className={`text-[10px] uppercase font-bold px-2.5 py-1 rounded-full border flex items-center gap-1.5 ${
                isShopee 
                  ? 'bg-orange-500/10 text-orange-400 border-orange-500/20' 
                  : implantacao.tipo_cliente === 'LEO_MADEIRAS'
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                  : 'bg-blue-500/10 text-blue-400 border-blue-500/20'
              }`}>
                {isShopee ? (
                  <ShoppingBag className="w-3.5 h-3.5" />
                ) : implantacao.tipo_cliente === 'LEO_MADEIRAS' ? (
                  <Building2 className="w-3.5 h-3.5" />
                ) : (
                  <Building className="w-3.5 h-3.5" />
                )}
                {implantacao.tipo_cliente === 'LEO_MADEIRAS' ? 'LÉO MADEIRAS' : implantacao.tipo_cliente}
              </span>
              {hasMeli && (
                <span className="text-[10px] uppercase font-bold px-2.5 py-1 rounded-full border bg-amber-500/10 text-amber-400 border-amber-500/20 flex items-center gap-1.5">
                  <ShoppingCart className="w-3.5 h-3.5" />
                  MELI
                </span>
              )}
              <span className={`text-[10px] uppercase font-bold px-2.5 py-1 rounded-full border ${
                isComplete 
                  ? 'bg-green-500/10 text-green-400 border-green-500/20' 
                  : 'bg-brand-500/10 text-brand-400 border-brand-500/20'
              }`}>
                {isComplete ? '✓ Concluído' : 'Em Andamento'}
              </span>
            </div>
            {(() => {
              const criadorRegistro = [...historico].reverse().find(h => 
                h.texto?.toLowerCase().includes('implantação criada') || 
                h.texto?.toLowerCase().includes('implantacao criada') ||
                h.texto?.toLowerCase().includes('criada no sistema')
              )
              const criadorNome = criadorRegistro?.usuario_nome || null
              const prazo = calcularPrazoImplantacao(implantacao.created_at, implantacao.status === 'Concluído', dataFeedbackEfetivaISO)

              return (
                <div className="text-xs text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
                  {criadorNome ? (
                    <span>
                      Criado por <strong className="font-semibold text-slate-200">{criadorNome}</strong> em
                    </span>
                  ) : (
                    <span>Criado em</span>
                  )}

                  {isEditingDataCriacao && !isReadOnlyUser() ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="date"
                        defaultValue={isoToDateInput(implantacao.created_at)}
                        autoFocus
                        onChange={async (e) => {
                          const val = e.target.value
                          if (val) {
                            await handleUpdateDataCriacao(val)
                            setIsEditingDataCriacao(false)
                          }
                        }}
                        onBlur={() => setIsEditingDataCriacao(false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape' || e.key === 'Enter') setIsEditingDataCriacao(false)
                        }}
                        className="bg-slate-900 border border-brand-500 text-slate-200 text-xs font-mono rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-brand-400 shadow cursor-pointer"
                      />
                    </div>
                  ) : !isReadOnlyUser() ? (
                    <button
                      type="button"
                      onClick={() => setIsEditingDataCriacao(true)}
                      title="Clique para editar a Data de Criação"
                      className="text-xs font-semibold text-slate-200 hover:text-brand-300 hover:bg-slate-800 px-1.5 py-0.5 rounded transition-all flex items-center gap-1 cursor-pointer border border-transparent hover:border-slate-700 group/date"
                    >
                      <Calendar className="w-3.5 h-3.5 text-slate-400 group-hover/date:text-brand-400 transition-colors" />
                      <span>{prazo.dataCriacaoStr}</span>
                      <Pencil className="w-2.5 h-2.5 text-slate-400 opacity-0 group-hover/date:opacity-100 transition-opacity ml-0.5" />
                    </button>
                  ) : (
                    <span className="font-semibold text-slate-200 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {prazo.dataCriacaoStr}
                    </span>
                  )}

                  {/* Data Limite ao lado da Data de Criação */}
                  <span className="text-slate-600">•</span>
                  <span 
                    className="text-xs px-2 py-0.5 rounded border flex items-center gap-1.5 font-medium transition-colors"
                    style={{
                      backgroundColor: prazo.badgeBg,
                      borderColor: prazo.badgeBorder,
                      color: prazo.badgeText
                    }}
                    title={
                      prazo.origemDataLimite === 'feedback'
                        ? `Data limite definida pela etapa de Feedback: ${prazo.dataLimiteStr}`
                        : `Prazo padrão de 40 dias para encerramento da implantação.\nCriado em: ${prazo.dataCriacaoStr}\nLimite: ${prazo.dataLimiteStr}`
                    }
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>Data Limite: <strong className="font-bold">{prazo.dataLimiteStr}</strong>{prazo.origemDataLimite === 'feedback' ? ' (Feedback)' : ''}</span>
                  </span>

                  {/* Alerta de Prazo Estourado ou Restante */}
                  {prazo.estourou ? (
                    <span className="text-xs font-black px-2 py-0.5 rounded bg-red-500/25 text-red-300 border border-red-500/50 flex items-center gap-1.5 animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.3)]">
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      <span>PRAZO ESTOURADO (+{prazo.diasAtraso} {prazo.diasAtraso === 1 ? 'dia' : 'dias'} de atraso)</span>
                    </span>
                  ) : prazo.status === 'alerta' ? (
                    <span 
                      className="text-xs font-bold px-2 py-0.5 rounded border flex items-center gap-1.5"
                      style={{
                        backgroundColor: prazo.badgeBg,
                        borderColor: prazo.badgeBorder,
                        color: prazo.badgeText
                      }}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>Restam {prazo.diasRestantes} {prazo.diasRestantes === 1 ? 'dia' : 'dias'}{prazo.origemDataLimite === 'padrao_40d' ? ' (limite 40d)' : ''}</span>
                    </span>
                  ) : !isComplete ? (
                    <span className="text-xs text-slate-400 flex items-center gap-1 font-medium">
                      ({prazo.diasRestantes} dias restantes)
                    </span>
                  ) : null}

                  <span className="text-slate-600">•</span>
                  <span>{etapas.length} etapas no processo</span>
                </div>
              )
            })()}
          </div>
        </div>

        {/* Action buttons */}
        {!isReadOnlyUser() && (
          <div className="flex items-center gap-2">
            {/* Botão Dinâmico: Liberar Acesso vs Acesso do Cliente */}
            {clienteUser ? (
              <button
                type="button"
                onClick={() => setIsAcessoModalOpen(true)}
                className="flex items-center gap-2 text-xs font-bold px-3.5 py-2 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition-all shadow-md cursor-pointer"
                title="Visualizar ou alterar credenciais de acesso do cliente"
              >
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>Acesso do Cliente</span>
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAcessoModalOpen(true)}
                className="flex items-center gap-2 text-xs font-bold px-3.5 py-2 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/50 hover:bg-amber-500/30 transition-all shadow-lg shadow-amber-500/10 cursor-pointer animate-pulse hover:animate-none"
                title="Liberar usuário e senha para o cliente acompanhar a implantação"
              >
                <Unlock className="w-4 h-4 text-amber-400" />
                <span>Liberar Acesso</span>
                <span className="text-[10px] bg-amber-400 text-slate-950 font-black px-1.5 py-0.5 rounded uppercase">Pendente</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsEditModalOpen(true)}
              className="btn-secondary flex items-center gap-2 text-xs py-2 shadow-md cursor-pointer"
            >
              <Settings2 className="w-4 h-4 text-brand-400" />
              <span>{isShopee ? 'Alterar Operações' : 'Alterar Módulos'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Banner Informativo de Prazo Estourado ou em Alerta */}
      {(() => {
        const prazo = calcularPrazoImplantacao(implantacao.created_at, implantacao.status === 'Concluído', dataFeedbackEfetivaISO)
        if (prazo.estourou && implantacao.status !== 'Concluído') {
          return (
            <div className="p-4 rounded-xl bg-red-500/15 border border-red-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-200 shadow-[0_0_20px_rgba(239,68,68,0.25)] animate-pulse">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-red-500/25 text-red-300 shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm sm:text-base font-black text-red-300">
                      PRAZO DE IMPLANTAÇÃO ESTOURADO!
                    </h4>
                    <span className="text-[10px] font-mono font-black text-red-100 bg-red-950/80 px-2 py-0.5 rounded border border-red-500/40">
                      +{prazo.diasAtraso} {prazo.diasAtraso === 1 ? 'dia' : 'dias'} de atraso
                    </span>
                  </div>
                  <p className="text-xs text-red-200/90 mt-0.5">
                    {prazo.origemDataLimite === 'feedback' ? (
                      <>
                        Esta implantação possui data limite definida pela etapa de <strong>Feedback</strong> (limite: <strong>{prazo.dataLimiteStr}</strong>) e está com <strong>{prazo.diasAtraso} {prazo.diasAtraso === 1 ? 'dia' : 'dias'} de atraso</strong>.
                      </>
                    ) : (
                      <>
                        Esta implantação foi criada em <strong>{prazo.dataCriacaoStr}</strong> e possuía prazo de encerramento de 40 dias (limite: <strong>{prazo.dataLimiteStr}</strong>). Já se passaram <strong>{prazo.diasCorridos} dias</strong> desde o início do processo.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>
          )
        }
        if (prazo.status === 'alerta' && implantacao.status !== 'Concluído') {
          return (
            <div 
              className="p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-md"
              style={{
                backgroundColor: prazo.badgeBg,
                borderColor: prazo.badgeBorder,
                color: prazo.badgeText
              }}
            >
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg shrink-0" style={{ backgroundColor: `hsla(${prazo.hue}, 90%, 50%, 0.2)` }}>
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">
                    {prazo.origemDataLimite === 'feedback'
                      ? `Atenção à Data Limite de Feedback (${prazo.dataLimiteStr})`
                      : 'Atenção ao Prazo de Encerramento (40 Dias)'}
                  </h4>
                  <p className="opacity-90 mt-0.5">
                    {prazo.origemDataLimite === 'feedback' ? (
                      <>
                        Restam apenas <strong>{prazo.diasRestantes} {prazo.diasRestantes === 1 ? 'dia' : 'dias'}</strong> até a data limite de encerramento pelo Feedback (<strong>{prazo.dataLimiteStr}</strong>).
                      </>
                    ) : (
                      <>
                        Esta implantação já completou <strong>{prazo.diasCorridos} dias</strong> desde a sua criação em <strong>{prazo.dataCriacaoStr}</strong>. Restam apenas <strong>{prazo.diasRestantes} {prazo.diasRestantes === 1 ? 'dia' : 'dias'}</strong> para o encerramento do prazo limite em <strong>{prazo.dataLimiteStr}</strong>.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>
          )
        }
        return null
      })()}


      {/* Full Width Top Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Base Info & Acesso */}
        <div className="bg-dark-card border border-slate-800 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <div className="flex justify-between items-center mb-1">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Base Alocada</span>
            {!isReadOnlyUser() && (
              clienteUser ? (
                <button
                  type="button"
                  onClick={() => setIsAcessoModalOpen(true)}
                  className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full hover:bg-emerald-500/20 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  Acesso Ativo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAcessoModalOpen(true)}
                  className="text-[10px] font-bold text-amber-300 bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 rounded-full hover:bg-amber-500/30 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                  Liberar Acesso
                </button>
              )
            )}
          </div>
          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="text-xl font-black font-mono text-white">
              {implantacao.bases?.nome_base || '—'}
            </p>
            {!isReadOnlyUser() && (
              <button
                type="button"
                onClick={() => setIsAlterarBaseModalOpen(true)}
                title="Alterar / migrar base"
                className="text-[11px] font-semibold text-brand-400 hover:text-brand-300 underline cursor-pointer shrink-0"
              >
                Editar
              </button>
            )}
          </div>
          <span className="text-xs text-slate-500 truncate">
            {clienteUser ? `Login: ${clienteUser.login}` : 'Base do sistema'}
          </span>
        </div>

        {/* Analista Responsável */}
        <div className="bg-dark-card border border-slate-800 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <div className="flex justify-between items-center mb-1">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-brand-400" />
              Analista Responsável
            </span>
            {!isReadOnlyUser() && (
              <button 
                onClick={() => setIsAnalistaModalOpen(true)}
                className="text-xs text-brand-400 hover:text-brand-300 font-semibold underline cursor-pointer"
              >
                {implantacao.analista_responsavel ? 'Alterar' : '+ Atribuir'}
              </button>
            )}
          </div>
          {implantacao.analista_responsavel ? (
            <div className="mt-1">
              <p className="text-lg font-bold text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-green-400"></span>
                {implantacao.analista_responsavel}
              </p>
              <span className="text-xs font-medium text-brand-400/80 bg-brand-500/10 px-2 py-0.5 rounded border border-brand-500/20 inline-block mt-1">
                Equipe Suporte
              </span>
            </div>
          ) : (
            <div className="mt-1">
              <p className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                Sem Analista informado
              </p>
              {!isReadOnlyUser() && (
                <button
                  onClick={() => setIsAnalistaModalOpen(true)}
                  className="mt-1.5 text-xs font-medium text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-2 py-1 rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3 h-3" /> Definir Analista
                </button>
              )}
            </div>
          )}
        </div>

        {/* Operations or Modules */}
        <div className="bg-dark-card border border-slate-800 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              {isShopee ? 'Operações Shopee' : 'Módulos Selecionados'}
            </span>
            {!isReadOnlyUser() && (
              <button 
                onClick={() => setIsEditModalOpen(true)}
                className="text-xs text-brand-400 hover:text-brand-300 font-semibold underline cursor-pointer"
              >
                Editar
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {isShopee ? (
              implantacao.operacoes_shopee?.length > 0 ? (
                implantacao.operacoes_shopee.map((op: string) => (
                  <span key={op} className="text-xs font-bold px-2.5 py-1 bg-orange-500/10 text-orange-400 rounded-lg border border-orange-500/20">
                    {op}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500 italic">Nenhuma operação configurada</span>
              )
            ) : (
              implantacao.modulos_normal?.length > 0 ? (
                implantacao.modulos_normal.map((mod: string) => (
                  <span key={mod} className="text-xs font-bold px-2.5 py-1 bg-blue-500/10 text-blue-400 rounded-lg border border-blue-500/20">
                    {mod}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500 italic">Nenhum módulo configurado</span>
              )
            )}
          </div>
        </div>

        {/* Progress Bar Card */}
        <div className="bg-dark-card border border-slate-800 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <div className="flex justify-between items-end mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Progresso Geral</span>
            <span className={`text-2xl font-black ${
              progress <= 33 ? 'text-red-400' : progress <= 66 ? 'text-amber-400' : 'text-green-400'
            }`}>{progress}%</span>
          </div>
          <div className="w-full bg-slate-800 rounded-full h-3 overflow-hidden">
            <div 
              className={`h-full rounded-full transition-all duration-500 ${
                progress <= 33 ? 'bg-red-500' : progress <= 66 ? 'bg-amber-400' : 'bg-green-500'
              }`}
              style={{ width: `${progress}%` }}
            ></div>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            {etapas.filter(e => e.valor === 'OK').length} de {etapas.length} etapas concluídas
          </p>
        </div>
      </div>

      {/* Completion Banner */}
      {isComplete && (
        <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-5 flex items-center gap-4 shadow-lg">
          <Trophy className="w-10 h-10 text-green-400 shrink-0" />
          <div>
            <h3 className="text-lg font-bold text-green-400">Implantação Concluída! 🎉</h3>
            <p className="text-sm text-green-400/70">Todas as etapas foram finalizadas com sucesso.</p>
          </div>
        </div>
      )}

      {/* Feedback Banner for Client when ready */}
      {isClienteUser() && areAllNonFeedbackEtapasOk && !isFeedbackOk && (
        <div className="bg-gradient-to-r from-amber-500/15 via-brand-500/15 to-emerald-500/15 border border-amber-500/40 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row items-center justify-between gap-5 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 text-2xl shrink-0 shadow-lg">
              ⭐
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                Todas as etapas foram finalizadas! Falta apenas o seu Feedback 🎉
              </h3>
              <p className="text-xs text-slate-300 mt-1">
                Sua avaliação sobre o atendimento, treinamentos e suporte é essencial para encerrarmos o processo com sucesso.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsFeedbackModalOpen(true)}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25 flex items-center gap-2 shrink-0 cursor-pointer transition-all hover:scale-105"
          >
            <Star className="w-4 h-4 fill-slate-950 text-slate-950" />
            <span>Enviar Feedback Agora</span>
          </button>
        </div>
      )}

      {/* 1. Full-Width Interactive Etapas Grid / Table */}
      <div className="bg-dark-card border border-slate-800 rounded-xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-900/50">
          <div>
            <h3 className="text-lg font-bold text-white">Etapas de Implantação</h3>
            <p className="text-xs text-slate-400">Acompanhe, agende datas e atualize o status de cada etapa do processo</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsCronogramaModalOpen(true)}
              title="Visualizar Cronograma completo de datas e copiar para o WhatsApp"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-bold transition-all shadow-sm cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-emerald-400" />
              <span>Cronograma</span>
            </button>
            <span className="text-xs text-slate-500 font-mono font-bold">
              {etapas.filter(e => e.valor === 'OK').length}/{etapas.length} OK
            </span>
          </div>
        </div>

        {/* Grid layout spanning full width (3-4 columns on large screens, 2 on medium, 1 on mobile) */}
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 bg-slate-950/20">
          {etapas.map((etapa, index) => {
            const nomeNormLower = normalizeEtapaNome(etapa.nome_etapa).toLowerCase()
            const is4PLEtapa = nomeNormLower === 'ativo 4pl' || nomeNormLower.includes('4pl') || nomeNormLower.includes('4pi')
            const isConfigurarBaseCard = nomeNormLower === 'configurar base'
            const isTestesCard = nomeNormLower === 'testes'
            const isFeedbackCard = nomeNormLower === 'feedback'
            const isFuncionario = !isClienteUser() && !isReadOnlyUser()
            const isCardAutomaticoOuSemData = is4PLEtapa || isFeedbackCard || ((isConfigurarBaseCard || isTestesCard) && !isFuncionario)
            const canAgendarEtapa = !isReadOnlyUser() || isClienteUser()

            const agendamentoEtapa = agendamentosEtapas[etapa.id] || null
            const qtdReplanejamentos = Array.isArray(agendamentoEtapa?.replanejamentos) ? agendamentoEtapa.replanejamentos.length : 0

            const dataAutomaticaCardISO = isConfigurarBaseCard
              ? dataConfigurarBaseAutomaticaISO
              : isTestesCard
              ? dataTestesAutomaticaISO
              : isFeedbackCard
              ? dataFeedbackAutomaticaISO
              : null

            const regraAutomaticaTexto = isConfigurarBaseCard
              ? '1 dia útil após a data do Checkpoint'
              : isTestesCard
              ? '1 dia útil após a data de Configurar Base'
              : isFeedbackCard
              ? (etapaAnteriorAoFeedback ? `15 dias após a data de ${normalizeEtapaNome(etapaAnteriorAoFeedback.nome_etapa)}` : '15 dias após a data da etapa anterior')
              : ''

            return (
            <div 
              key={etapa.id} 
              className={clsx(
                "flex flex-col justify-between p-4 rounded-xl border transition-all duration-200 shadow-md",
                etapa.valor === 'OK' 
                  ? 'bg-green-500/5 border-green-500/30' 
                  : etapa.valor === 'PENDENTE'
                  ? 'bg-amber-500/5 border-amber-500/30'
                  : etapa.valor === 'ERRO'
                  ? 'bg-red-500/10 border-red-500/40 shadow-red-500/5'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              )}
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5">
                  <span className={clsx(
                    "w-6 h-6 rounded-full font-mono text-xs font-bold flex items-center justify-center shrink-0 border",
                    etapa.valor === 'ERRO'
                      ? "bg-red-950/60 text-red-300 border-red-500/40"
                      : "bg-slate-800 text-slate-400 border-slate-700"
                  )}>
                    {index + 1}
                  </span>
                  <h4 className={clsx(
                    "text-sm font-bold leading-tight",
                    etapa.valor === 'OK' ? 'text-green-300' : etapa.valor === 'ERRO' ? 'text-red-300' : 'text-slate-200'
                  )}>
                    {normalizeEtapaNome(etapa.nome_etapa)}
                  </h4>
                </div>
                <div className="shrink-0 flex items-center gap-1.5">
                  {!isCardAutomaticoOuSemData && canAgendarEtapa && (
                    <button
                      type="button"
                      onClick={() => setEtapaParaAgendar(etapa)}
                      title={agendamentoEtapa?.inicio ? 'Replanejar data/horário desta etapa' : 'Agendar data/horário desta etapa'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-brand-300 hover:bg-slate-700/60 transition-colors cursor-pointer"
                    >
                      <Calendar className="w-4 h-4" />
                    </button>
                  )}
                  {getStatusIcon(etapa.valor)}
                </div>
              </div>

              {/* Descrição contextual de Kickoff */}
              {nomeNormLower === 'kickoff' && (
                <div className="mb-2.5 px-2.5 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/25 text-[11px] text-blue-200">
                  <span className="font-bold text-white block">Reunião de Alinhamento</span>
                  <span className="text-[10px] text-blue-300/80">Primeira reunião de apresentação e cronograma com o Analista.</span>
                </div>
              )}

              {/* Bloco de Agendamento de Data da Etapa */}
              <div className="mb-3">
                {is4PLEtapa ? (
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/50 border border-slate-800/80 text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Sem data (processo interno 4PL)</span>
                  </div>
                ) : (isConfigurarBaseCard || isTestesCard || isFeedbackCard) ? (
                  dataAutomaticaCardISO ? (
                    <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Data Automática:
                        </span>
                        <span className="font-mono font-bold text-white bg-slate-900/80 px-2 py-0.5 rounded border border-emerald-500/30">
                          {new Date(dataAutomaticaCardISO).toLocaleDateString('pt-BR')} • {new Date(dataAutomaticaCardISO).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <span className="block text-[10px] text-emerald-200/80">
                        Calculada automaticamente: {regraAutomaticaTexto}.
                      </span>
                      {((isConfigurarBaseCard || isTestesCard) && isFuncionario && etapa.valor !== 'OK') && (
                        <button
                          type="button"
                          onClick={() => setEtapaParaAgendar(etapa)}
                          className="w-full mt-1.5 py-1 px-2.5 rounded-md bg-slate-900/80 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Calendar className="w-3 h-3" />
                          <span>Alterar / Replanejar Data</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    ((isConfigurarBaseCard || isTestesCard) && isFuncionario) ? (
                      <button
                        type="button"
                        onClick={() => setEtapaParaAgendar(etapa)}
                        className="w-full py-1.5 px-3 rounded-lg bg-brand-500/15 hover:bg-brand-500/25 text-brand-300 border border-brand-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Informar / Agendar Data</span>
                      </button>
                    ) : (
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/50 border border-slate-800/80 text-[11px] text-slate-400 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>Automático: {regraAutomaticaTexto}</span>
                      </div>
                    )
                  )
                ) : agendamentoEtapa?.inicio ? (
                  <div className="p-2.5 rounded-lg bg-brand-500/10 border border-brand-500/30 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-brand-300 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-brand-400 shrink-0" />
                        <span>
                          {new Date(agendamentoEtapa.inicio).toLocaleDateString('pt-BR')} •{' '}
                          {new Date(agendamentoEtapa.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          {agendamentoEtapa.fim ? `–${new Date(agendamentoEtapa.fim).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                        </span>
                      </span>
                      {qtdReplanejamentos > 0 && (
                        <span
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0"
                          title={`Replanejado ${qtdReplanejamentos} vez(es)`}
                        >
                          Replanejado {qtdReplanejamentos}x
                        </span>
                      )}
                    </div>
                    {canAgendarEtapa && etapa.valor !== 'OK' && (
                      <button
                        type="button"
                        onClick={() => setEtapaParaAgendar(etapa)}
                        className="w-full py-1 px-2.5 rounded-md bg-slate-900/80 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Replanejar Data</span>
                      </button>
                    )}
                  </div>
                ) : (nomeNormLower === 'checkpoint' && dataCheckpointEfetivaISO) ? (
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        Data Concluída:
                      </span>
                      <span className="font-mono font-bold text-white bg-slate-900/80 px-2 py-0.5 rounded border border-emerald-500/30">
                        {new Date(dataCheckpointEfetivaISO).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <span className="block text-[10px] text-emerald-200/80">
                      Assumida automaticamente da conclusão do Checkpoint.
                    </span>
                    {canAgendarEtapa && (
                      <button
                        type="button"
                        onClick={() => setEtapaParaAgendar(etapa)}
                        className="w-full mt-1 py-1 px-2.5 rounded-md bg-slate-900/80 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Replanejar Data</span>
                      </button>
                    )}
                  </div>
                ) : (
                  canAgendarEtapa ? (
                    <button
                      type="button"
                      onClick={() => setEtapaParaAgendar(etapa)}
                      className="w-full py-1.5 px-3 rounded-lg bg-brand-500/15 hover:bg-brand-500/25 text-brand-300 border border-brand-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Informar / Agendar Data</span>
                    </button>
                  ) : (
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/50 border border-slate-800/80 text-[11px] text-slate-500">
                      Sem data agendada
                    </div>
                  )
                )}
              </div>

              <div className="pt-3 border-t border-slate-800/60 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Status:</span>
                <select
                  value={etapa.valor}
                  disabled={isReadOnlyUser() || isClienteUser()}
                  onChange={(e) => handleEtapaSelectChange(etapa, e.target.value)}
                  className={clsx(
                    "text-xs font-bold py-1.5 px-3 rounded-lg border transition-all appearance-none text-center min-w-[120px]",
                    (isReadOnlyUser() || isClienteUser()) ? "cursor-default opacity-90" : "cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-500/50",
                    getStatusStyle(etapa.valor)
                  )}
                >
                  <option value="EM BRANCO">EM BRANCO</option>
                  <option value="OK">OK</option>
                  <option value="PENDENTE">PENDENTE</option>
                  {is4PLEtapa && (
                    <option value="ERRO" className="bg-slate-900 text-red-400 font-bold">
                      ERRO
                    </option>
                  )}
                </select>
              </div>

              {is4PLEtapa && etapa.valor === 'ERRO' && !isClienteUser() && (
                <div className="mt-3 pt-2.5 border-t border-red-500/20 flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedErroEtapa(etapa)
                      setIsErro4PLModalOpen(true)
                    }}
                    className="w-full text-[11px] font-bold py-1.5 px-2.5 rounded-lg bg-red-500/15 text-red-300 hover:bg-red-500/25 border border-red-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                    <span>Ver / Editar Justificativa</span>
                  </button>
                </div>
              )}

              {((etapa.nome_etapa || '').trim().toLowerCase() === 'checkpoint') && isImplantacaoNfse && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsNfseModalOpen(true)}
                    className={clsx(
                      "w-full text-xs font-bold py-1.5 px-3 rounded-lg border flex items-center justify-center gap-1.5 transition-colors cursor-pointer",
                      etapa.valor === 'OK'
                        ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border-emerald-500/30"
                        : "bg-brand-500/15 text-brand-300 hover:bg-brand-500/25 border-brand-500/30"
                    )}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{etapa.valor === 'OK' ? 'Ver / Editar Checkpoint NFSe' : 'Preencher Checkpoint NFSe'}</span>
                  </button>
                </div>
              )}

              {((etapa.nome_etapa || '').trim().toLowerCase() === 'checkpoint') && isImplantacaoMeli && !isClienteUser() && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsMeliModalOpen(true)}
                    className={clsx(
                      "w-full text-xs font-bold py-1.5 px-3 rounded-lg border flex items-center justify-center gap-1.5 transition-colors cursor-pointer",
                      etapa.valor === 'OK'
                        ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border-emerald-500/30"
                        : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border-amber-500/30"
                    )}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>{etapa.valor === 'OK' ? 'Ver / Editar Checkpoint MELI' : 'Preencher Checkpoint MELI'}</span>
                  </button>
                </div>
              )}

              {((etapa.nome_etapa || '').trim().toLowerCase() === 'checkpoint') && !isImplantacaoNfse && !isImplantacaoMeli && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex flex-col gap-1.5">
                  {isClienteUser() ? (
                    checkpointData?.concluido ? (
                      <button
                        type="button"
                        onClick={() => setIsVisualizarCheckpointModalOpen(true)}
                        className="w-full text-xs font-bold py-1.5 px-3 rounded-lg bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Ver Formulário Concluído</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsFormularioModalOpen(true)}
                        className="w-full text-xs font-bold py-1.5 px-3 rounded-lg bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer animate-pulse"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{checkpointData ? 'Continuar Preenchimento (Pendente)' : 'Preencher Formulário'}</span>
                      </button>
                    )
                  ) : (
                    checkpointData ? (
                      <button
                        type="button"
                        onClick={() => setIsVisualizarCheckpointModalOpen(true)}
                        className="w-full text-xs font-bold py-1.5 px-3 rounded-lg bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Ver Formulário Preenchido</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsFormularioModalOpen(true)}
                        className="w-full text-xs font-bold py-1.5 px-3 rounded-lg bg-brand-500/15 text-brand-300 hover:bg-brand-500/25 border border-brand-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Preencher Questionário</span>
                      </button>
                    )
                  )}
                </div>
              )}

              {/* Legado: implantação MELI antiga com a etapa única "Mercado Livre"
                  (sem os 4 cards). Nas novas (isImplantacaoMeli), o botão fica no Checkpoint. */}
              {isMeliEtapa(etapa.nome_etapa) && !isImplantacaoMeli && !isClienteUser() && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsMeliModalOpen(true)}
                    className={clsx(
                      "w-full text-xs font-bold py-1.5 px-3 rounded-lg border flex items-center justify-center gap-1.5 transition-colors cursor-pointer",
                      etapa.valor === 'OK'
                        ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border-emerald-500/30"
                        : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border-amber-500/30"
                    )}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>{etapa.valor === 'OK' ? 'Ver / Editar Checkpoint MELI' : 'Preencher Checkpoint MELI'}</span>
                  </button>
                </div>
              )}

              {((etapa.nome_etapa || '').trim().toLowerCase() === 'feedback') && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex flex-col gap-1.5">
                  {isClienteUser() ? (
                    !areAllNonFeedbackEtapasOk ? (
                      <div className="text-[11px] text-slate-500 text-center py-1.5 bg-slate-900/40 rounded-lg border border-slate-800/60 font-medium">
                        🔒 Liberado após as etapas anteriores
                      </div>
                    ) : isFeedbackOk || feedbackHistoricoItem ? (
                      <button
                        type="button"
                        onClick={() => setIsVisualizarFeedbackModalOpen(true)}
                        className="w-full text-xs font-bold py-1.5 px-3 rounded-lg bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 fill-emerald-400 text-emerald-400" />
                        <span>Ver Feedback Enviado</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsFeedbackModalOpen(true)}
                        className="w-full text-xs font-extrabold py-2 px-3 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5 transition-all cursor-pointer animate-pulse"
                      >
                        <Star className="w-3.5 h-3.5 fill-slate-950 text-slate-950" />
                        <span>⭐ Enviar Feedback</span>
                      </button>
                    )
                  ) : (
                    feedbackHistoricoItem || isFeedbackOk ? (
                      <button
                        type="button"
                        onClick={() => setIsVisualizarFeedbackModalOpen(true)}
                        className="w-full text-xs font-bold py-1.5 px-3 rounded-lg bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span>Ver Feedback do Cliente</span>
                      </button>
                    ) : (
                      <div className="text-[11px] text-slate-500 text-center py-1 font-medium">
                        {areAllNonFeedbackEtapasOk ? 'Aguardando cliente' : 'Etapa de encerramento'}
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
            )
          })}
        </div>
      </div>

      {/* 2. CARD DE HISTÓRICO (OCULTO PARA PERFIL CLIENTE) */}
      {!isClienteUser() && (
        <div className="bg-dark-card border border-slate-800 rounded-xl overflow-hidden shadow-xl">
          <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-900/50">
            <div className="flex items-center gap-2.5">
              <History className="w-5 h-5 text-brand-400" />
              <div>
                <h3 className="text-lg font-bold text-white">Histórico da Implantação</h3>
                <p className="text-xs text-slate-400">Registro de eventos, contatos e ocorrências com o cliente</p>
              </div>
            </div>
            <span className="text-xs text-slate-400 font-mono bg-slate-800 px-2.5 py-1 rounded-full border border-slate-700">
              {historico.length} {historico.length === 1 ? 'registro' : 'registros'}
            </span>
          </div>

          <div className="p-5 space-y-5">
            {/* Add History Form */}
            {!isReadOnlyUser() && (
              <form onSubmit={handleAddHistorico} className="bg-slate-900/60 p-4 rounded-xl border border-slate-800 space-y-3">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">Novo Registro no Histórico</h4>
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative shrink-0">
                    <input
                      type="datetime-local"
                      value={historicoDataHora}
                      onChange={e => setHistoricoDataHora(e.target.value)}
                      className="input-field py-2 px-3 text-xs w-full sm:w-48 bg-slate-800 border-slate-700 text-slate-200"
                      required
                    />
                  </div>
                  <input
                    type="text"
                    value={historicoTexto}
                    onChange={e => setHistoricoTexto(e.target.value)}
                    placeholder="Ex: Cliente não atendeu / Reagendou treinamento / Enviou documentos..."
                    className="input-field py-2 px-3 text-xs flex-1 bg-slate-800 border-slate-700 text-slate-200"
                    required
                  />
                  <button
                    type="submit"
                    disabled={addingHistorico || !historicoTexto.trim()}
                    className="btn-primary py-2 px-4 text-xs flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{addingHistorico ? 'Adicionando...' : 'Adicionar'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* History Timeline */}
            {historico.length === 0 ? (
              <div className="text-center py-6 text-slate-500 text-xs italic bg-slate-900/30 rounded-xl border border-slate-800/50">
                Nenhum evento registrado no histórico. Adicione o primeiro registro acima.
              </div>
            ) : (
              <div className="space-y-2">
                {visibleHistorico.map((item) => (
                  <div 
                    key={item.id}
                    onClick={() => setSelectedHistoricoItem(item)}
                    className="flex items-center justify-between p-3.5 bg-slate-900/40 hover:bg-slate-800/70 rounded-xl border border-slate-800/80 hover:border-slate-700 group transition-all gap-3 cursor-pointer shadow-sm"
                    title="Clique para visualizar todas as informações deste registro"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-400 border border-brand-500/20 text-xs font-mono font-bold shrink-0 flex items-center gap-1.5">
                        <Calendar className="w-3 h-3" />
                        {formatDateTimeDisplay(item.data_hora)}
                      </span>
                      <p className="text-xs text-slate-200 font-medium truncate flex-1 group-hover:text-white transition-colors">
                        {item.texto}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {/* Usuário que adicionou o registro */}
                      {item.usuario_nome && (
                        <span 
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border shadow-sm ${
                            (item.usuario_nome || '').toLowerCase().includes('cliente')
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : 'bg-slate-800/90 text-slate-300 border-slate-700/80'
                          }`} 
                          title={`Adicionado por ${item.usuario_nome}`}
                        >
                          <User className="w-3 h-3 text-brand-400" />
                          <span>{item.usuario_nome}</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedHistoricoItem(item)
                        }}
                        className="p-1.5 text-slate-400 hover:text-brand-300 hover:bg-slate-700/60 rounded-lg transition-colors"
                        title="Ver todas as informações"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      {!isReadOnlyUser() && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDeleteHistorico(item.id)
                          }}
                          className="p-1.5 text-slate-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Excluir evento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {/* Show Expand / Collapse button if > 3 items */}
                {hasMoreHistorico && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setIsHistoricoExpanded(!isHistoricoExpanded)}
                      className="text-xs font-bold text-brand-400 hover:text-brand-300 flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900/60 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer"
                    >
                      {isHistoricoExpanded ? (
                        <>
                          <ChevronUp className="w-4 h-4" />
                          <span>Recolher Histórico</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-4 h-4" />
                          <span>Ver mais ({historico.length - 3} registros restantes)</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal for editing operations / modules */}
      <EditarOperacoesModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        implantacao={implantacao}
        onSuccess={fetchImplantacao}
      />

      {/* Modal de Agendamento de Treinamento no Calendário */}
      <EventoCalendarioModal
        isOpen={isEventoModalOpen}
        onClose={() => { setIsEventoModalOpen(false); setEtapaTreinamento(null) }}
        onSaved={() => { setIsEventoModalOpen(false); setEtapaTreinamento(null) }}
        tipoInicial="treinamento"
        tituloInicial={etapaTreinamento ? `${normalizeEtapaNome(etapaTreinamento.nome_etapa)} - ${implantacao.nome_empresa}` : ''}
        descricaoInicial={etapaTreinamento ? `Treinamento referente à implantação de ${implantacao.nome_empresa}.` : ''}
      />

      {/* Modal de Agendamento / Replanejamento de Data por Etapa (Cliente e Suporte) */}
      <AgendarEtapaModal
        isOpen={!!etapaParaAgendar}
        onClose={() => setEtapaParaAgendar(null)}
        onSaved={async () => {
          await fetchCheckpoint()
          await fetchHistorico()
        }}
        implantacao={implantacao}
        etapa={etapaParaAgendar}
        nomeEtapaNormalizado={etapaParaAgendar ? normalizeEtapaNome(etapaParaAgendar.nome_etapa) : ''}
        agendamentoAtual={etapaParaAgendar ? agendamentosEtapas[etapaParaAgendar.id] : null}
        etapasCronograma={etapas.map((e, idx) => {
          const nome = normalizeEtapaNome(e.nome_etapa)
          const lower = nome.trim().toLowerCase()
          const ag = agendamentosEtapas[e.id] || null
          const isFeedback = lower === 'feedback'
          const isAutomatica = !ag?.inicio && (lower === 'configurar base' || lower === 'testes')
          let inicioISO: string | null = ag?.inicio || null
          const fimISO: string | null = ag?.fim || null
          if (!inicioISO) {
            if (lower === 'checkpoint' && dataCheckpointEfetivaISO) {
              inicioISO = dataCheckpointEfetivaISO
            } else if (lower === 'configurar base' && dataConfigurarBaseAutomaticaISO) {
              inicioISO = dataConfigurarBaseAutomaticaISO
            } else if (lower === 'testes' && dataTestesAutomaticaISO) {
              inicioISO = dataTestesAutomaticaISO
            }
          }
          return { id: e.id, nome, ordem: idx, inicioISO, fimISO, isAutomatica, isFeedback }
        })}
      />

      {/* Modal de Visualização do Cronograma e Cópia para WhatsApp */}
      <CronogramaImplantacaoModal
        isOpen={isCronogramaModalOpen}
        onClose={() => setIsCronogramaModalOpen(false)}
        implantacao={implantacao}
        etapas={etapas}
        agendamentosEtapas={agendamentosEtapas}
        dataCheckpointEfetivaISO={dataCheckpointEfetivaISO}
        dataConfigurarBaseAutomaticaISO={dataConfigurarBaseAutomaticaISO}
        dataTestesAutomaticaISO={dataTestesAutomaticaISO}
        dataFeedbackAutomaticaISO={dataFeedbackAutomaticaISO}
        normalizeEtapaNome={normalizeEtapaNome}
      />

      {/* Modal for editing analista responsavel */}
      <AlterarAnalistaModal
        isOpen={isAnalistaModalOpen}
        onClose={() => setIsAnalistaModalOpen(false)}
        implantacaoId={implantacao.id}
        currentAnalistaId={implantacao.analista_responsavel_id}
        currentAnalistaNome={implantacao.analista_responsavel}
        onSuccess={(newId, newName) => {
          setImplantacao((prev: any) => ({
            ...prev,
            analista_responsavel_id: newId,
            analista_responsavel: newName
          }))
          fetchHistorico()
        }}
      />

      {/* Modal de Alteração / Migração de Base */}
      <AlterarBaseModal
        isOpen={isAlterarBaseModalOpen}
        onClose={() => setIsAlterarBaseModalOpen(false)}
        implantacaoId={implantacao.id}
        clienteId={implantacao.cliente_id}
        currentBaseId={implantacao.bases?.id || implantacao.base_id}
        currentBaseNome={implantacao.bases?.nome_base}
        onSuccess={() => {
          fetchImplantacao()
          fetchHistorico()
        }}
      />

      {/* Modal de Acesso do Cliente */}
      <AcessoClienteModal
        isOpen={isAcessoModalOpen}
        onClose={() => setIsAcessoModalOpen(false)}
        implantacao={implantacao}
        onSuccess={fetchImplantacao}
      />

      {/* Modal do Formulário de Checkpoint do Cliente */}
      <ClienteFormularioModal
        isOpen={isFormularioModalOpen}
        onClose={() => setIsFormularioModalOpen(false)}
        implantacao={implantacao}
        onSuccess={() => {
          fetchImplantacao()
          fetchCheckpoint()
          fetchHistorico()
          setIsFormularioModalOpen(false)
        }}
      />

      {/* Modal de Visualização das Respostas do Checkpoint */}
      <VisualizarCheckpointModal
        isOpen={isVisualizarCheckpointModalOpen}
        onClose={() => setIsVisualizarCheckpointModalOpen(false)}
        checkpoint={checkpointData}
        implantacao={implantacao}
        onEdit={() => {
          setIsVisualizarCheckpointModalOpen(false)
          setIsFormularioModalOpen(true)
        }}
      />

      {/* Modal de Detalhes do Registro do Histórico */}
      <VisualizarHistoricoModal
        isOpen={!!selectedHistoricoItem}
        onClose={() => setSelectedHistoricoItem(null)}
        item={selectedHistoricoItem}
        empresaNome={implantacao?.nome_empresa}
      />

      {/* Modal de Envio de Feedback (Cliente) */}
      <EnviarFeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        implantacao={implantacao}
        onSuccess={() => {
          fetchImplantacao()
          fetchHistorico()
        }}
      />

      {/* Modal de Visualização de Feedback */}
      <VisualizarFeedbackModal
        isOpen={isVisualizarFeedbackModalOpen}
        onClose={() => setIsVisualizarFeedbackModalOpen(false)}
        implantacao={implantacao}
        historicoItem={feedbackHistoricoItem}
      />

      {/* Modal de Registro de ERRO no 4PL */}
      {selectedErroEtapa && (
        <ModalErro4PL
          isOpen={isErro4PLModalOpen}
          onClose={() => {
            setIsErro4PLModalOpen(false)
            setSelectedErroEtapa(null)
          }}
          implantacaoId={implantacao.id}
          etapaId={selectedErroEtapa.id}
          etapaNome={normalizeEtapaNome(selectedErroEtapa.nome_etapa)}
          nomeEmpresa={implantacao.nome_empresa}
          baseId={implantacao.base_id || implantacao.bases?.id}
          baseNome={implantacao.bases?.nome_base}
          onSuccess={async () => {
            await fetchImplantacao()
            await fetchHistorico()
          }}
        />
      )}

      {/* Modal de Checkpoint do MELI (Mercado Livre) */}
      <MeliCheckpointModal
        isOpen={isMeliModalOpen}
        onClose={() => setIsMeliModalOpen(false)}
        implantacaoId={implantacao.id}
        nomeEmpresa={implantacao.nome_empresa}
        onSuccess={() => {
          fetchImplantacao()
          fetchHistorico()
        }}
      />

      {/* Modal de Checkpoint ENXUTO da NFSe (implantação dedicada de NFSE) */}
      <NfseCheckpointModal
        isOpen={isNfseModalOpen}
        onClose={() => setIsNfseModalOpen(false)}
        implantacaoId={implantacao.id}
        nomeEmpresa={implantacao.nome_empresa}
        onSuccess={() => {
          fetchImplantacao()
          fetchCheckpoint()
          fetchHistorico()
        }}
      />
    </div>
  )
}

