import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { 
  Bell, 
  CheckCheck, 
  Trash2, 
  ExternalLink, 
  Clock, 
  CheckCircle2, 
  Rocket, 
  X, 
  RefreshCw, 
  FileText, 
  Palmtree, 
  PhoneCall,
  Gift,
  CalendarClock,
  Ticket as TicketIcon,
  AlertTriangle,
  RotateCcw,
  UserPlus
} from 'lucide-react'
import { api } from '../lib/api'
import { supabase } from '../lib/supabase'
import { getLoggedUser, isClienteUser, isAdminUser, isSuporteUser, isTecnicoUser, isFuncionarioUser } from '../lib/auth'
import { avaliarLembretesPonto } from '../lib/lembretesPonto'
import { avaliarAniversarios } from '../lib/aniversarios'
import { avaliarLembretesCalendario } from '../lib/lembretesCalendario'
import { dispararAviso, solicitarPermissaoNotificacao } from '../lib/avisoPopup'
import clsx from 'clsx'

export function NotificationsPopover() {
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const [notificacoes, setNotificacoes] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [modalQaDetalhes, setModalQaDetalhes] = useState<any | null>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const isCliente = isClienteUser()
  const currentUser = getLoggedUser()
  const isAdmin = isAdminUser()
  // Técnico = perfil "Tecnico" na tabela usuario (não usa a flag e_tecnico)
  const isTecnico = isTecnicoUser()
  const isFuncionario = isFuncionarioUser()
  const isGestorRh = isAdmin || currentUser?.perfil?.trim().toLowerCase() === 'rh'
  const userKey = currentUser ? (currentUser.id || currentUser.login || 'user') : 'user'

  const STORAGE_KEY_READ = `@Mantran:notificacoes_lidas_${userKey}`
  const STORAGE_KEY_DELETED = `@Mantran:notificacoes_excluidas_${userKey}`

  // Lembretes de ponto (locais, pessoais deste usuário)
  const [lembretesPonto, setLembretesPonto] = useState<any[]>([])
  // Notificações de aniversário (locais: felicitação ao aniversariante + avisos dos colegas)
  const [aniversarios, setAniversarios] = useState<any[]>([])
  // Lembretes de eventos do Calendário (locais, pessoais deste usuário)
  const [lembretesCalendario, setLembretesCalendario] = useState<any[]>([])

  // Obter IDs lidos pelo usuário atual
  const getReadIds = (): Set<string> => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_READ)
      if (stored) return new Set(JSON.parse(stored))
    } catch (_) {}
    return new Set()
  }

  // Obter IDs excluídos pelo usuário atual
  const getDeletedIds = (): Set<string> => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_DELETED)
      if (stored) return new Set(JSON.parse(stored))
    } catch (_) {}
    return new Set()
  }

  const saveReadIds = (set: Set<string>) => {
    try {
      localStorage.setItem(STORAGE_KEY_READ, JSON.stringify(Array.from(set)))
    } catch (_) {}
  }

  const saveDeletedIds = (set: Set<string>) => {
    try {
      localStorage.setItem(STORAGE_KEY_DELETED, JSON.stringify(Array.from(set)))
    } catch (_) {}
  }

  // Sincroniza o status persistido no banco (por usuário) com o cache local.
  // Assim, ao deslogar/logar ou trocar de dispositivo, as marcações de lido/excluído
  // são recuperadas do banco e não "voltam".
  const syncStatusDoBanco = async () => {
    const uid = currentUser?.id
    if (!uid) return
    try {
      const { lidas, excluidas } = await api.getNotificacaoStatus(uid)
      if (lidas.length) {
        const readIds = getReadIds()
        lidas.forEach(id => readIds.add(id))
        saveReadIds(readIds)
      }
      if (excluidas.length) {
        const deletedIds = getDeletedIds()
        excluidas.forEach(id => deletedIds.add(id))
        saveDeletedIds(deletedIds)
      }
    } catch (_) {}
  }

  const fetchNotificacoes = async (showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      // Regra geral: apenas FUNCIONÁRIOS recebem notificações internas.
      // Clientes não recebem notificações internas.
      if (!isFuncionario) {
        setNotificacoes([])
        return
      }

      await syncStatusDoBanco()
      const rawList = await api.getNotificacoes(50)
      const readIds = getReadIds()
      const deletedIds = getDeletedIds()

      // Filtrar apenas as não excluídas por este usuário e permitidas por perfil
      const userList = (rawList || [])
        .filter((n: any) => {
          if (deletedIds.has(n.id)) return false

          // Aviso de novo cliente cadastrado: só quem libera acessos (Administrador e Suporte)
          if (n.tipo === 'novo_cadastro_cliente') return isAdmin || isSuporteUser()

          // 0. Notificações do Módulo de QA (Reprovações e Retornos para Validação)
          const isQa = n.tipo?.startsWith('qa_') || n.dados_extras?.modulo === 'qa'
          if (isQa) {
            // Administradores veem todas as notificações de QA para acompanhamento geral e testes
            if (isAdmin) return true

            const currentNome = (currentUser?.nome || currentUser?.login || '').trim().toLowerCase()
            const currentLogin = (currentUser?.login || '').trim().toLowerCase()
            const currentId = currentUser?.id

            const isReprovado = n.tipo === 'qa_reprovado' || n.dados_extras?.acao === 'reprovacao'
            const isAprovado = n.tipo === 'qa_aprovado' || n.dados_extras?.acao === 'aprovacao'
            const isCorrigido = n.tipo === 'qa_corrigido' || n.dados_extras?.acao === 'correcao_retorno'
            const isTransferido =
              n.tipo === 'qa_transferido' ||
              n.tipo === 'tarefa_atribuida' ||
              n.dados_extras?.acao === 'transferencia' ||
              n.dados_extras?.acao === 'atribuicao'

            if (isReprovado || isAprovado || isTransferido) {
              // Notificação de tela reprovada, aprovada ou transferida: destinada ao técnico responsável pela tela
              const tecId = n.dados_extras?.destinatario_usuario_id || n.dados_extras?.tecnico_id
              const tecNome = (n.dados_extras?.tecnico_nome || '').trim().toLowerCase()

              const matchId = currentId && (currentId === tecId || currentId === n.dados_extras?.tecnico_id)
              const matchNome = tecNome && (
                currentNome.includes(tecNome) ||
                tecNome.includes(currentNome) ||
                currentLogin === tecNome
              )

              return !!(matchId || matchNome)
            }

            if (isCorrigido) {
              // Notificação de tela corrigida: destinada ao usuário QA que apontou o erro
              const qaId = n.dados_extras?.destinatario_usuario_id || n.dados_extras?.qa_id
              const qaNome = (n.dados_extras?.qa_nome || '').trim().toLowerCase()

              const matchId = currentId && (currentId === qaId || currentId === n.dados_extras?.qa_id)
              const matchNome = qaNome && (
                currentNome.includes(qaNome) ||
                qaNome.includes(currentNome) ||
                currentLogin === qaNome
              )

              return !!(matchId || matchNome)
            }

            return false
          }

          // Notificação de convite ou lembrete de calendário: é estritamente pessoal de cada convidado
          // (não deve exibir os convites de outros convidados para o Administrador)
          const isCalendarioItem = n.tipo === 'calendario_convite' || n.tipo === 'calendario_lembrete' || n.dados_extras?.modulo === 'calendario'
          if (isCalendarioItem) {
            const destCal = n.dados_extras?.destinatario_usuario_id
            if (destCal && destCal !== currentUser?.id) {
              return false
            }
          }

          // Notificação direcionada a usuário específico (outros módulos)
          const destinatario = n.dados_extras?.destinatario_usuario_id
          if (destinatario && destinatario !== currentUser?.id && !isAdmin) {
            return false
          }

          // Se for perfil Técnico (não Admin), filtra apenas notificações pertinentes a ele
          if (isTecnico) {
            const isParaMim = destinatario && destinatario === currentUser?.id
            if (!isParaMim) return false
          }

          // 1. Notificações de RH são restritas exclusivamente a Administradores / Gestão RH
          const isRh = n.tipo?.startsWith('rh_') || n.dados_extras?.onlyAdmin || n.dados_extras?.modulo === 'rh'
          if (isRh && !isAdmin && !isGestorRh) {
            return false
          }

          return true
        })
        .map((n: any) => ({
          ...n,
          lida: readIds.has(n.id) // O status de lida é estritamente pessoal deste usuário
        }))

      // Agrupamento/Deduplicação de QA por Tela e Convites de Calendário:
      // A notificação de QA Reprovado/Aprovado deve ser UMA por Tela no painel, mantendo a mais recente
      const telasQaVistas = new Set<string>()
      const telasQaAprovadasVistas = new Set<string>()
      const eventosConviteVistos = new Set<string>()
      const userListDeduplicada = userList.filter((n: any) => {
        // Convite de Calendário: no máximo 1 convite por evento na lista do usuário
        if (n.tipo === 'calendario_convite' || n.dados_extras?.modulo === 'calendario') {
          const evKey = n.dados_extras?.evento_id || n.titulo
          if (evKey) {
            if (eventosConviteVistos.has(evKey)) {
              return false // Descarta repetições anteriores do mesmo convite
            }
            eventosConviteVistos.add(evKey)
          }
        }

        const isQaReprovado = n.tipo === 'qa_reprovado' || n.dados_extras?.acao === 'reprovacao'
        const isQaAprovado = n.tipo === 'qa_aprovado' || n.dados_extras?.acao === 'aprovacao'

        if (isQaReprovado) {
          const telaKey = (n.dados_extras?.tela || n.titulo?.replace('❌ Tela Reprovada no QA: ', '') || '').trim().toLowerCase()
          if (telaKey) {
            if (telasQaVistas.has(telaKey)) {
              return false // Descarta repetições anteriores da mesma tela
            }
            telasQaVistas.add(telaKey)
          }
        }

        if (isQaAprovado) {
          const telaKey = (n.dados_extras?.tela || n.titulo?.replace('🎉 Tela Aprovada no QA: ', '') || '').trim().toLowerCase()
          if (telaKey) {
            if (telasQaAprovadasVistas.has(telaKey)) {
              return false // Descarta repetições anteriores da mesma tela
            }
            telasQaAprovadasVistas.add(telaKey)
          }
        }

        return true
      })

      setNotificacoes(userListDeduplicada)
    } catch (err) {
      console.warn('Erro ao carregar notificações:', err)
    } finally {
      if (showLoading) setLoading(false)
    }
  }

  // Load initial notifications & subscribe to Realtime updates
  useEffect(() => {
    if (isCliente) return

    fetchNotificacoes()

    // 1. Realtime subscription to Supabase table
    const channel = supabase
      .channel('realtime:notificacoes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notificacoes' },
        () => {
          fetchNotificacoes()
        }
      )
      .subscribe()

    // 2. Polling de fallback a cada 20 segundos
    const interval = setInterval(() => {
      fetchNotificacoes()
    }, 20000)

    return () => {
      supabase.removeChannel(channel)
      clearInterval(interval)
    }
  }, [isCliente, userKey])

  // Lembretes de ponto: avalia periodicamente a jornada x registros do dia do usuário logado.
  // São notificações locais/pessoais (não persistem no banco global).
  useEffect(() => {
    if (isCliente || !isFuncionario) return
    const uid = currentUser?.id
    if (!uid) return

    let ativo = true

    const avaliar = async () => {
      try {
        const [registrosDia, jornada, registraPonto] = await Promise.all([
          api.getRegistrosPontoDoDia(uid).catch(() => []),
          api.getJornadaPorUsuario(uid).catch(() => null),
          api.getRegistraPonto(uid).catch(() => true)
        ])
        if (!ativo) return

        // Funcionário que não bate ponto não recebe lembretes de ponto
        if (!registraPonto) {
          setLembretesPonto([])
          return
        }

        const lembretes = avaliarLembretesPonto(uid, registrosDia, jornada)
        const dispensados = getDeletedIds()

        const itens = lembretes
          .filter(l => !dispensados.has(l.id))
          .map(l => ({
            id: l.id,
            titulo: l.titulo,
            mensagem: l.mensagem,
            tipo: 'ponto_lembrete',
            lida: getReadIds().has(l.id),
            created_at: new Date().toISOString(),
            dados_extras: { usuario_id: uid, modulo: 'ponto', local: true }
          }))

        setLembretesPonto(itens)
      } catch (_) {
        // silencioso
      }
    }

    avaliar()
    const interval = setInterval(avaliar, 60000) // a cada 1 min
    return () => {
      ativo = false
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCliente, isFuncionario, userKey])

  // Aniversários: felicita o próprio aniversariante (e oferece marcar Day Off) e
  // avisa os demais funcionários. Segue a regra: só funcionários (exceto Técnico) recebem.
  useEffect(() => {
    if (isCliente || !isFuncionario || isTecnico) return
    const uid = currentUser?.id
    if (!uid) return

    let ativo = true

    const avaliar = async () => {
      try {
        const [usuarios, meusDayOff] = await Promise.all([
          api.getUsuariosSistema().catch(() => []),
          api.getDayOff(uid).catch(() => [])
        ])
        if (!ativo) return

        const anoAtual = new Date().getFullYear()
        const jaMarcou = (meusDayOff || []).some((d: any) => d.ano_vigencia === anoAtual)

        const itens = avaliarAniversarios(
          { id: uid, nome: currentUser?.nome || '', data_nascimento: currentUser?.data_nascimento },
          (usuarios || []).filter((u: any) => u.ativo !== false),
          jaMarcou
        )

        const dispensados = getDeletedIds()
        const readIds = getReadIds()
        const mapeados = itens
          .filter(i => !dispensados.has(i.id))
          .map(i => ({
            id: i.id,
            titulo: i.titulo,
            mensagem: i.mensagem,
            tipo: i.tipo,
            lida: readIds.has(i.id),
            created_at: new Date().toISOString(),
            dados_extras: { modulo: 'aniversario', local: true, aniversariante_id: i.aniversarianteId }
          }))

        setAniversarios(mapeados)
      } catch (_) {
        // silencioso
      }
    }

    avaliar()
    const interval = setInterval(avaliar, 3600000) // revalida a cada 1h (vira o dia)
    return () => {
      ativo = false
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCliente, isFuncionario, isTecnico, userKey])

  // Lembretes de Calendário: avalia periodicamente os eventos futuros do usuário e
  // gera notificações locais quando entra na janela de antecedência configurada.
  useEffect(() => {
    if (isCliente || !isFuncionario) return
    const uid = currentUser?.id
    if (!uid) return

    let ativo = true

    // Pede permissão de notificação do navegador uma vez (para avisos em 2º plano).
    solicitarPermissaoNotificacao()

    const avaliar = async () => {
      try {
        const eventos = await api.getEventosFuturosDoUsuario(uid).catch(() => [])
        if (!ativo) return

        const lembretes = avaliarLembretesCalendario(uid, eventos)
        const dispensados = getDeletedIds()
        const readIds = getReadIds()

        const ativos = lembretes.filter(l => !dispensados.has(l.id))

        const itens = ativos.map(l => ({
          id: l.id,
          titulo: l.titulo,
          mensagem: l.mensagem,
          tipo: 'calendario_lembrete',
          lida: readIds.has(l.id),
          created_at: new Date().toISOString(),
          dados_extras: { modulo: 'calendario', local: true, evento_id: l.eventoId }
        }))

        setLembretesCalendario(itens)

        // Dispara o popup/notificação para cada lembrete NOVO (dedupe por id na sessão).
        // Toast se a aba estiver visível; notificação nativa do SO se estiver em 2º plano.
        ativos.forEach(l => {
          dispararAviso({
            id: l.id,
            titulo: l.titulo,
            mensagem: l.mensagem,
            url: '/calendario'
          })
        })
      } catch (_) {
        // silencioso
      }
    }

    avaliar()
    const interval = setInterval(avaliar, 60000) // a cada 1 min
    return () => {
      ativo = false
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCliente, isFuncionario, userKey])

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      const dentroDoBotao = popoverRef.current?.contains(target)
      const dentroDoPainel = panelRef.current?.contains(target)
      if (!dentroDoBotao && !dentroDoPainel) {
        setIsOpen(false)
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  const handleMarkAsRead = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    const readIds = getReadIds()
    readIds.add(id)
    saveReadIds(readIds)

    setNotificacoes(prev => prev.map(n => n.id === id ? { ...n, lida: true } : n))
    setLembretesPonto(prev => prev.map(n => n.id === id ? { ...n, lida: true } : n))
    setAniversarios(prev => prev.map(n => n.id === id ? { ...n, lida: true } : n))
    setLembretesCalendario(prev => prev.map(n => n.id === id ? { ...n, lida: true } : n))

    // Persiste no banco (por usuário) para não reaparecer após deslogar/atualizar
    if (currentUser?.id) api.markNotificacaoAsLida(id, currentUser.id).catch(() => {})
  }

  const handleMarkAllAsRead = () => {
    const readIds = getReadIds()
    const ids = [...notificacoes, ...lembretesPonto, ...aniversarios, ...lembretesCalendario].map(n => n.id)
    ids.forEach(id => readIds.add(id))
    saveReadIds(readIds)

    setNotificacoes(prev => prev.map(n => ({ ...n, lida: true })))
    setLembretesPonto(prev => prev.map(n => ({ ...n, lida: true })))
    setAniversarios(prev => prev.map(n => ({ ...n, lida: true })))
    setLembretesCalendario(prev => prev.map(n => ({ ...n, lida: true })))

    if (currentUser?.id && ids.length) api.markAllNotificacoesAsLidas(ids, currentUser.id).catch(() => {})
  }

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const deletedIds = getDeletedIds()
    deletedIds.add(id)
    saveDeletedIds(deletedIds)

    setNotificacoes(prev => prev.filter(n => n.id !== id))
    setLembretesPonto(prev => prev.filter(n => n.id !== id))
    setAniversarios(prev => prev.filter(n => n.id !== id))
    setLembretesCalendario(prev => prev.filter(n => n.id !== id))

    if (currentUser?.id) api.deleteNotificacao(id, currentUser.id).catch(() => {})
  }

  const handleClearAll = () => {
    if (window.confirm('Deseja limpar suas notificações deste painel? (Não afetará os outros usuários da equipe)')) {
      const deletedIds = getDeletedIds()
      const ids = [...notificacoes, ...lembretesPonto, ...aniversarios, ...lembretesCalendario].map(n => n.id)
      ids.forEach(id => deletedIds.add(id))
      saveDeletedIds(deletedIds)

      setNotificacoes([])
      setLembretesPonto([])
      setAniversarios([])
      setLembretesCalendario([])

      if (currentUser?.id && ids.length) api.clearAllNotificacoes(ids, currentUser.id).catch(() => {})
    }
  }

  const handleOpenNotificacao = (item: any) => {
    if (!item.lida) {
      handleMarkAsRead(item.id)
    }
    setIsOpen(false)

    if (item.tipo === 'novo_cadastro_cliente') {
      // Novo cliente cadastrado: abre Contatos já filtrado pelos novos cadastros
      navigate('/tickets?view=contatos&novos=1')
      return
    } else if (item.tipo?.startsWith('qa_') || item.dados_extras?.modulo === 'qa') {
      // Notificação de QA: abre o modal com todos os detalhes do apontamento ou correção
      setModalQaDetalhes(item)
      return
    } else if (item.tipo === 'ponto_lembrete') {
      // Lembrete de ponto: abre o modal de Controle de Ponto (montado no Header)
      window.dispatchEvent(new CustomEvent('mantran:abrir-controle-ponto'))
      return
    } else if (item.tipo === 'calendario_lembrete' || item.tipo === 'calendario_convite' || item.dados_extras?.modulo === 'calendario') {
      // Lembrete/convite de evento: leva ao Calendário
      navigate('/calendario')
      return
    } else if (item.tipo === 'aniversario_dayoff') {
      // Aniversariante sem Day Off marcado: leva ao RH e abre o modal de Day Off
      navigate('/rh')
      setTimeout(() => window.dispatchEvent(new CustomEvent('mantran:abrir-dayoff')), 400)
      return
    } else if (item.tipo === 'aniversario_felicitacao' || item.tipo === 'aniversario_aviso') {
      // Apenas felicitação/aviso: leva ao RH (aba de aniversariantes)
      navigate('/rh')
      return
    } else if (item.tipo === 'ticket' || item.tipo?.startsWith('ticket_')) {
      const ticketId = item.dados_extras?.ticket_id
      const ticketNum = item.dados_extras?.ticket_numero || item.titulo?.match(/#(\d+)/)?.[1] || item.mensagem?.match(/#(\d+)/)?.[1]
      if (ticketId) {
        navigate(`/tickets?id=${ticketId}`)
      } else if (ticketNum) {
        navigate(`/tickets?numero=${ticketNum}`)
      } else {
        navigate('/tickets')
      }
      return
    } else if (item.tipo?.startsWith('rh_') || item.dados_extras?.modulo === 'rh') {
      navigate('/rh')
    } else if (item.tipo === 'nova_implantacao' && item.implantacao_id) {
      // Redireciona diretamente para a Implantação recém-criada
      navigate(`/implantacoes/${item.implantacao_id}`)
    } else if (item.implantacao_id) {
      // Redireciona para o Checkpoint preenchido
      navigate(`/implantacoes/${item.implantacao_id}?checkpoint=true`)
    } else {
      navigate('/implantacoes')
    }
  }

  // Destino do botão do modal de QA: abre DIRETO a tela em questão (e o cenário, quando houver),
  // não apenas a página geral. QA & Testes e Minhas Tarefas leem ?tela= e ?cenario= da URL.
  //  - erro apontado (qa_reprovado): o técnico da tela vai direto ao erro em Minhas Tarefas;
  //    quem não é o técnico (ex.: Administrador) vê a mesma tela em QA & Testes;
  //  - correção pronta (qa_corrigido) e aprovação: a tela em QA & Testes (técnico: Minhas Tarefas na aprovação).
  const destinoQa = (n: any): { rota: string; rotulo: string } => {
    const d = n?.dados_extras || {}
    const consulta = (comCenario: boolean) => {
      const p = new URLSearchParams()
      if (d.tela) p.set('tela', String(d.tela))
      if (comCenario && d.cenario_id) p.set('cenario', String(d.cenario_id))
      const s = p.toString()
      return s ? `?${s}` : ''
    }

    if (n?.tipo === 'qa_reprovado') {
      const ehTecnicoDaTela = isTecnico || (!!d.tecnico_id && d.tecnico_id === currentUser?.id)
      return ehTecnicoDaTela
        ? { rota: `/dev/tarefas${consulta(true)}`, rotulo: 'Abrir o erro desta tela' }
        : { rota: `/dev/qa${consulta(true)}`, rotulo: 'Abrir esta tela no QA' }
    }
    if (n?.tipo === 'tarefa_atribuida' || d?.acao === 'atribuicao') {
      return { rota: '/dev/tarefas', rotulo: 'Abrir em Minhas Tarefas' }
    }
    if (n?.tipo === 'qa_transferido') {
      const ehTecnicoDaTela = isTecnico || (!!d.tecnico_id && d.tecnico_id === currentUser?.id)
      return ehTecnicoDaTela
        ? { rota: `/dev/tarefas${consulta(false)}`, rotulo: 'Abrir tela em Minhas Tarefas' }
        : { rota: `/dev/qa${consulta(false)}`, rotulo: 'Abrir esta tela no QA' }
    }
    if (n?.tipo === 'qa_aprovado' && isTecnico) {
      return { rota: '/dev/tarefas', rotulo: 'Ver em Minhas Tarefas' }
    }
    return { rota: `/dev/qa${consulta(false)}`, rotulo: 'Abrir esta tela no QA' }
  }

  const formatRelativeTime = (isoString?: string) => {
    if (!isoString) return ''
    try {
      const date = new Date(isoString)
      const now = new Date()
      const diffMs = now.getTime() - date.getTime()
      const diffSec = Math.floor(diffMs / 1000)
      const diffMin = Math.floor(diffSec / 60)
      const diffHours = Math.floor(diffMin / 60)
      const diffDays = Math.floor(diffHours / 24)

      if (diffSec < 60) return 'Agora mesmo'
      if (diffMin < 60) return `Há ${diffMin} min`
      if (diffHours < 24) return `Há ${diffHours}h`
      if (diffDays === 1) return 'Ontem'
      if (diffDays < 7) return `Há ${diffDays} dias`

      return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    } catch {
      return ''
    }
  }

  // Filtered notifications
  // Combina lembretes de calendário, aniversários e lembretes de ponto (locais, no topo)
  // com as notificações do banco
  const todasNotificacoes = [...lembretesCalendario, ...aniversarios, ...lembretesPonto, ...notificacoes]

  const displayedNotificacoes = todasNotificacoes.filter(n => {
    if (filter === 'unread') return !n.lida
    return true
  })

  // Total de não lidas considerando também os lembretes de ponto
  const totalNaoLidas = todasNotificacoes.filter(n => !n.lida).length

  // Do not render if client user
  if (isCliente) return null

  return (
    <div className="relative" ref={popoverRef}>
      {/* Sininho Button */}
      <button
        type="button"
        onClick={() => {
          // Gesto do usuário: bom momento para garantir a permissão de notificação.
          solicitarPermissaoNotificacao()
          setIsOpen(!isOpen)
          if (!isOpen) fetchNotificacoes()
        }}
        aria-label="Notificações"
        className={clsx(
          "relative p-2.5 rounded-xl transition-all duration-200 cursor-pointer flex items-center justify-center group focus:outline-none",
          isOpen
            ? "bg-brand-500/20 text-brand-400 border border-brand-500/30 shadow-[0_0_15px_rgba(14,165,233,0.25)]"
            : totalNaoLidas > 0
            ? "bg-slate-800/80 hover:bg-slate-800 text-brand-400 border border-slate-700/80 hover:border-brand-500/40"
            : "bg-slate-800/60 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-700/50"
        )}
        title={totalNaoLidas > 0 ? `${totalNaoLidas} nova(s) notificação(ões)` : 'Notificações'}
      >
        <Bell className={clsx(
          "w-5 h-5 transition-transform duration-200 group-hover:scale-110",
          totalNaoLidas > 0 && "animate-[wiggle_1s_ease-in-out_infinite]"
        )} />

        {/* Pulsing Badge for unread count */}
        {totalNaoLidas > 0 && (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center px-1">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
            <span className="relative inline-flex items-center justify-center rounded-full h-5 min-w-5 px-1 bg-gradient-to-r from-red-500 to-rose-600 text-[10px] font-black text-white shadow-md border border-dark-card">
              {totalNaoLidas > 99 ? '99+' : totalNaoLidas}
            </span>
          </span>
        )}
      </button>

      {/* Popover / Dropdown Menu (renderizado via portal para ficar acima do sidebar) */}
      {isOpen && createPortal(
        <div
          ref={panelRef}
          className="fixed top-[70px] right-3 sm:right-6 w-96 sm:w-[450px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-90px)] bg-[#131622]/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl shadow-2xl z-[9999] overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col"
        >
          
          {/* Header */}
          <div className="p-4 border-b border-slate-800/80 bg-slate-900/60 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-brand-500/20 border border-brand-500/30 flex items-center justify-center text-brand-400">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-white tracking-wide">Notificações</h3>
                  {totalNaoLidas > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-red-500/20 text-red-300 border border-red-500/30">
                      {totalNaoLidas} nova{totalNaoLidas > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  {isTecnico || !isFuncionario ? 'Atualizações do Sistema' : 'Atualizações de Implantações e Checkpoints'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => fetchNotificacoes(true)}
                title="Atualizar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RefreshCw className={clsx("w-3.5 h-3.5", loading && "animate-spin text-brand-400")} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Filter Tabs & Quick Actions */}
          <div className="px-4 py-2 border-b border-slate-800/60 bg-slate-900/30 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={clsx(
                  "px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                  filter === 'all'
                    ? "bg-brand-500/20 text-brand-300 border border-brand-500/30"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                )}
              >
                Todas ({notificacoes.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                className={clsx(
                  "px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer",
                  filter === 'unread'
                    ? "bg-brand-500/20 text-brand-300 border border-brand-500/30"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                )}
              >
                Não Lidas ({totalNaoLidas})
              </button>
            </div>

            {totalNaoLidas > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="text-[11px] text-brand-400 hover:text-brand-300 flex items-center gap-1 transition-colors font-medium hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Marcar lidas
              </button>
            )}
          </div>

          {/* List of Notifications */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-800/50 custom-scrollbar">
            {loading && notificacoes.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
                <RefreshCw className="w-6 h-6 animate-spin text-brand-400" />
                <span className="text-xs">Buscando notificações...</span>
              </div>
            ) : displayedNotificacoes.length === 0 ? (
              <div className="py-12 px-6 flex flex-col items-center justify-center text-center text-slate-400 gap-2">
                <div className="w-12 h-12 rounded-full bg-slate-800/50 flex items-center justify-center text-slate-500 mb-1">
                  <Bell className="w-6 h-6 opacity-40" />
                </div>
                <p className="text-sm font-semibold text-slate-300">
                  {filter === 'unread' ? 'Nenhuma notificação não lida' : 'Nenhuma notificação recente'}
                </p>
                <p className="text-xs text-slate-500 max-w-xs">
                  {isTecnico || !isFuncionario
                    ? 'Quando novas atualizações ou avisos forem registrados, você será informado aqui em tempo real.'
                    : 'Quando novas implantações forem criadas ou os clientes preencherem o Checkpoint, você será avisado aqui em tempo real.'}
                </p>
              </div>
            ) : (
              displayedNotificacoes.map((item) => {
                const isTicket = item.tipo === 'ticket' || item.tipo?.startsWith('ticket_')
                const isNovaImplantacao = item.tipo === 'nova_implantacao'
                const isFerias = item.tipo === 'rh_ferias'
                const isFalta = item.tipo === 'rh_falta'
                const isPlantao = item.tipo === 'rh_plantao'
                const isPontoLembrete = item.tipo === 'ponto_lembrete'
                const isAniversario = item.tipo === 'aniversario_dayoff' || item.tipo === 'aniversario_felicitacao' || item.tipo === 'aniversario_aviso'
                const isCalendario = item.tipo === 'calendario_lembrete' || item.tipo === 'calendario_convite' || item.dados_extras?.modulo === 'calendario'
                const isRhNotification = isFerias || isFalta || isPlantao || item.dados_extras?.modulo === 'rh'
                const isQaReprovado = item.tipo === 'qa_reprovado' || item.dados_extras?.acao === 'reprovacao'
                const isQaAprovado = item.tipo === 'qa_aprovado' || item.dados_extras?.acao === 'aprovacao'
                const isQaCorrigido = item.tipo === 'qa_corrigido' || item.dados_extras?.acao === 'correcao_retorno'
                const isConcluido = item.titulo?.includes('Concluído') || item.dados_extras?.isCompleto
                const nomeCliente = item.dados_extras?.nome_empresa || 'Cliente'
                const colaboradorNome = item.dados_extras?.usuario_nome || 'Colaborador'

                // Novo cliente cadastrado pela tela de login
                if (item.tipo === 'novo_cadastro_cliente') {
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleOpenNotificacao(item)}
                      className={clsx(
                        "p-3.5 transition-all duration-150 cursor-pointer group flex items-start gap-3 relative hover:bg-slate-800/60",
                        !item.lida ? "bg-cyan-500/5 border-l-2 border-cyan-400" : "opacity-80 hover:opacity-100"
                      )}
                    >
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border mt-0.5 shadow-sm bg-cyan-500/15 border-cyan-500/30 text-cyan-400 shadow-cyan-500/10">
                        <UserPlus className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-md border bg-cyan-950/40 text-cyan-300 border-cyan-500/30">
                              🏢 {nomeCliente}
                            </span>
                            <span className="text-xs font-bold text-white truncate">{item.titulo}</span>
                          </div>
                          {!item.lida && <span className="w-2 h-2 rounded-full shrink-0 bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />}
                        </div>
                        <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed mb-2">{item.mensagem}</p>
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="flex items-center gap-1 text-slate-500">
                            <Clock className="w-3 h-3" />
                            {formatRelativeTime(item.created_at)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleOpenNotificacao(item) }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold transition-all cursor-pointer bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border-cyan-500/30"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Visualize aqui
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleDelete(item.id, e)}
                              title="Remover das minhas notificações"
                              className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                }

                return (
                  <div
                    key={item.id}
                    onClick={() => handleOpenNotificacao(item)}
                    className={clsx(
                      "p-3.5 transition-all duration-150 cursor-pointer group flex items-start gap-3 relative hover:bg-slate-800/60",
                      !item.lida
                        ? isQaReprovado
                          ? "bg-rose-500/10 border-l-2 border-rose-500"
                          : isQaAprovado
                          ? "bg-emerald-500/10 border-l-2 border-emerald-400"
                          : isQaCorrigido
                          ? "bg-emerald-500/10 border-l-2 border-emerald-400"
                          : isCalendario
                          ? "bg-teal-500/5 border-l-2 border-teal-400"
                          : isAniversario
                          ? "bg-pink-500/5 border-l-2 border-pink-400"
                          : isPontoLembrete
                          ? "bg-indigo-500/5 border-l-2 border-indigo-400"
                          : isFerias
                          ? "bg-amber-500/5 border-l-2 border-amber-400"
                          : isFalta
                          ? "bg-emerald-500/5 border-l-2 border-emerald-400"
                          : isPlantao
                          ? "bg-yellow-500/5 border-l-2 border-yellow-400"
                          : isTicket
                          ? "bg-sky-500/5 border-l-2 border-sky-400"
                          : isNovaImplantacao
                          ? "bg-purple-500/5 border-l-2 border-purple-400"
                          : "bg-brand-500/5 border-l-2 border-brand-400"
                        : "opacity-80 hover:opacity-100"
                    )}
                  >
                    {/* Status Icon */}
                    <div className={clsx(
                      "w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border mt-0.5 shadow-sm",
                      isQaReprovado
                        ? "bg-rose-500/15 border-rose-500/30 text-rose-400 shadow-rose-500/10"
                        : isQaAprovado
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-emerald-500/10"
                        : isQaCorrigido
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-emerald-500/10"
                        : isCalendario
                        ? "bg-teal-500/15 border-teal-500/30 text-teal-400 shadow-teal-500/10"
                        : isAniversario
                        ? "bg-pink-500/15 border-pink-500/30 text-pink-400 shadow-pink-500/10"
                        : isPontoLembrete
                        ? "bg-indigo-500/15 border-indigo-500/30 text-indigo-400 shadow-indigo-500/10"
                        : isFerias
                        ? "bg-amber-500/15 border-amber-500/30 text-amber-400 shadow-amber-500/10"
                        : isFalta
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-emerald-500/10"
                        : isPlantao
                        ? "bg-yellow-500/15 border-yellow-500/30 text-yellow-400 shadow-yellow-500/10"
                        : isTicket
                        ? "bg-sky-500/15 border-sky-500/30 text-sky-400 shadow-sky-500/10"
                        : isNovaImplantacao
                        ? "bg-purple-500/15 border-purple-500/30 text-purple-400 shadow-purple-500/10"
                        : isConcluido
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 shadow-emerald-500/10"
                        : "bg-blue-500/15 border-blue-500/30 text-blue-400 shadow-blue-500/10"
                    )}>
                      {isQaReprovado ? (
                        <AlertTriangle className="w-4 h-4 text-rose-400" />
                      ) : isQaAprovado ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : isQaCorrigido ? (
                        <RotateCcw className="w-4 h-4 text-emerald-400" />
                      ) : isCalendario ? (
                        <CalendarClock className="w-4 h-4" />
                      ) : isAniversario ? (
                        <Gift className="w-4 h-4" />
                      ) : isPontoLembrete ? (
                        <Clock className="w-4 h-4" />
                      ) : isFerias ? (
                        <Palmtree className="w-4 h-4" />
                      ) : isFalta ? (
                        <FileText className="w-4 h-4" />
                      ) : isPlantao ? (
                        <PhoneCall className="w-4 h-4" />
                      ) : isTicket ? (
                        <TicketIcon className="w-4 h-4" />
                      ) : isNovaImplantacao ? (
                        <Rocket className="w-4 h-4" />
                      ) : isConcluido ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>

                    {/* Content */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={clsx(
                            "text-[11px] font-bold px-2 py-0.5 rounded-md border",
                            isQaReprovado
                              ? "bg-rose-950/40 text-rose-300 border-rose-500/30"
                              : isQaAprovado
                              ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30"
                              : isQaCorrigido
                              ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30"
                              : isCalendario
                              ? "bg-teal-950/40 text-teal-300 border-teal-500/30"
                              : isAniversario
                              ? "bg-pink-950/40 text-pink-300 border-pink-500/30"
                              : isPontoLembrete
                              ? "bg-indigo-950/40 text-indigo-300 border-indigo-500/30"
                              : isFerias
                              ? "bg-amber-950/40 text-amber-300 border-amber-500/30"
                              : isFalta
                              ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30"
                              : isPlantao
                              ? "bg-yellow-950/40 text-yellow-300 border-yellow-500/30"
                              : isTicket
                              ? "bg-sky-950/40 text-sky-300 border-sky-500/30"
                              : isNovaImplantacao
                              ? "bg-purple-950/40 text-purple-300 border-purple-500/30"
                              : isConcluido
                              ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30"
                              : "bg-blue-950/40 text-blue-300 border-blue-500/30"
                          )}>
                            {isQaReprovado
                              ? '❌ QA Reprovado'
                              : isQaAprovado
                              ? '🎉 QA Aprovado'
                              : isQaCorrigido
                              ? '🔁 QA Validação'
                              : isCalendario
                              ? '📅 Calendário'
                              : isAniversario
                              ? '🎂 Aniversário'
                              : isPontoLembrete
                              ? '⏰ Ponto'
                              : isRhNotification
                              ? `👤 ${colaboradorNome}`
                              : isTicket
                              ? '🎫 Chamado'
                              : `🏢 ${nomeCliente}`}
                          </span>

                          <span className="text-xs font-bold text-white truncate">
                            {item.titulo}
                          </span>
                        </div>

                        {/* Unread indicator dot */}
                        {!item.lida && (
                          <span className={clsx(
                            "w-2 h-2 rounded-full shrink-0",
                            isQaReprovado
                              ? "bg-rose-500 shadow-[0_0_6px_#f43f5e]"
                              : isQaAprovado
                              ? "bg-emerald-400 shadow-[0_0_6px_#34d399]"
                              : isQaCorrigido
                              ? "bg-emerald-400 shadow-[0_0_6px_#34d399]"
                              : isFerias
                              ? "bg-amber-400 shadow-[0_0_6px_#fbbf24]"
                              : isFalta
                              ? "bg-emerald-400 shadow-[0_0_6px_#34d399]"
                              : isPlantao
                              ? "bg-yellow-400 shadow-[0_0_6px_#facc15]"
                              : isTicket
                              ? "bg-sky-400 shadow-[0_0_6px_#38bdf8]"
                              : "bg-brand-400 shadow-[0_0_6px_#38bdf8]"
                          )} />
                        )}
                      </div>

                      <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed mb-2">
                        {item.mensagem}
                      </p>

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="flex items-center gap-1 text-slate-500">
                          <Clock className="w-3 h-3" />
                          {formatRelativeTime(item.created_at)}
                        </span>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleOpenNotificacao(item)
                            }}
                            className={clsx(
                              "inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold transition-all cursor-pointer",
                              isQaReprovado
                                ? "bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30"
                                : isQaAprovado
                                ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                : isQaCorrigido
                                ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                : isPontoLembrete
                                ? "bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border-indigo-500/30"
                                : isFerias
                                ? "bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30"
                                : isFalta
                                ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                : isPlantao
                                ? "bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-300 border-yellow-500/30"
                                : isCalendario
                                ? "bg-teal-500/10 hover:bg-teal-500/20 text-teal-300 border-teal-500/30"
                                : isTicket
                                ? "bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border-sky-500/30"
                                : isNovaImplantacao
                                ? "bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border-purple-500/30"
                                : "bg-brand-500/10 hover:bg-brand-500/20 text-brand-300 border-brand-500/30"
                            )}
                          >
                            <ExternalLink className="w-3 h-3" />
                            {isQaReprovado
                              ? 'Ver Apontamento'
                              : isQaAprovado
                              ? 'Ver Aprovação'
                              : isQaCorrigido
                              ? 'Validar Tela'
                              : isPontoLembrete
                              ? 'Visualizar Ponto'
                              : isCalendario
                              ? 'Abrir Calendário'
                              : isRhNotification
                              ? 'Abrir RH'
                              : isNovaImplantacao
                              ? 'Abrir Implantação'
                              : isTicket
                              ? 'Visualizar Ticket'
                              : 'Visualizar Formulário'}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleDelete(item.id, e)}
                            title="Remover das minhas notificações"
                            className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Footer */}
          {displayedNotificacoes.length > 0 && (
            <div className="p-3 bg-slate-900/80 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>Total: {todasNotificacoes.length} notificações</span>
              <button
                type="button"
                onClick={handleClearAll}
                className="text-[11px] text-red-400/80 hover:text-red-400 hover:underline transition-colors cursor-pointer"
              >
                Limpar meu histórico
              </button>
            </div>
          )}

        </div>,
        document.body
      )}

      {/* Modal de Detalhes de QA (Tela Reprovada / Correção Disponível) */}
      {modalQaDetalhes && createPortal(
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-[#111420] border border-slate-700/80 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className={clsx(
              "px-5 py-4 border-b flex items-center justify-between",
              modalQaDetalhes.tipo === 'qa_reprovado'
                ? "bg-rose-500/10 border-rose-500/30"
                : modalQaDetalhes.tipo === 'qa_aprovado'
                  ? "bg-emerald-500/10 border-emerald-500/30"
                  : "bg-teal-500/10 border-teal-500/30"
            )}>
              <div className="flex items-center gap-2.5">
                {modalQaDetalhes.tipo === 'qa_reprovado' ? (
                  <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center border border-rose-500/30">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                ) : modalQaDetalhes.tipo === 'qa_aprovado' ? (
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                ) : (
                  <div className="w-8 h-8 rounded-lg bg-teal-500/20 text-teal-400 flex items-center justify-center border border-teal-500/30">
                    <RotateCcw className="w-4 h-4" />
                  </div>
                )}
                <div>
                  <h4 className="text-sm font-bold text-white">
                    {modalQaDetalhes.tipo === 'qa_reprovado'
                      ? 'Tela Reprovada no QA'
                      : modalQaDetalhes.tipo === 'qa_aprovado'
                        ? '🎉 Tela Aprovada no QA (100% OK)'
                        : modalQaDetalhes.tipo === 'qa_transferido'
                          ? '🔄 Tela Transferida de Técnico'
                          : 'Tela Pronta para Nova Validação'}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    {formatRelativeTime(modalQaDetalhes.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalQaDetalhes(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 text-xs text-slate-300">
              <div className="bg-slate-900/60 p-3.5 rounded-xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 font-semibold">Tela:</span>
                  <span className="font-bold text-white text-sm">
                    {modalQaDetalhes.dados_extras?.tela || modalQaDetalhes.titulo}
                  </span>
                </div>
                {modalQaDetalhes.dados_extras?.cenario_titulo && (
                  <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                    <span className="text-slate-400 font-semibold">Cenário:</span>
                    <span className="font-semibold text-slate-200">
                      {modalQaDetalhes.dados_extras.cenario_titulo}
                    </span>
                  </div>
                )}
                {modalQaDetalhes.dados_extras?.total_cenarios && (
                  <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                    <span className="text-slate-400 font-semibold">Status Geral:</span>
                    <span className="font-semibold text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 inline" /> {modalQaDetalhes.dados_extras.total_cenarios} cenários 100% Aprovados
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                  <span className="text-slate-400 font-semibold">
                    {modalQaDetalhes.tipo === 'qa_reprovado'
                      ? 'Reprovado por (QA):'
                      : modalQaDetalhes.tipo === 'qa_aprovado'
                        ? 'Aprovado por (QA):'
                        : modalQaDetalhes.tipo === 'qa_transferido'
                          ? 'Transferido por:'
                          : 'Validador (QA):'}
                  </span>
                  <span className="font-semibold text-amber-300">
                    {modalQaDetalhes.tipo === 'qa_transferido'
                      ? (modalQaDetalhes.dados_extras?.transferido_por || 'Administrador')
                      : (modalQaDetalhes.dados_extras?.qa_nome || 'Equipe de QA')}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-800/80 pt-2">
                  <span className="text-slate-400 font-semibold">Técnico Responsável:</span>
                  <span className="font-semibold text-sky-300">
                    {modalQaDetalhes.dados_extras?.tecnico_nome || 'Técnico'}
                  </span>
                </div>
              </div>

              {/* Mensagem oficial */}
              <div className="p-3 rounded-xl bg-slate-900/40 border border-slate-800/60 text-slate-200">
                <p className="font-medium text-xs leading-relaxed">
                  {modalQaDetalhes.mensagem}
                </p>
              </div>

              {/* Motivo do Erro apontado */}
              {modalQaDetalhes.dados_extras?.motivo_erro && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Detalhes do erro apontado pelo QA:
                  </label>
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 whitespace-pre-wrap leading-relaxed text-xs">
                    {modalQaDetalhes.dados_extras.motivo_erro}
                  </div>
                </div>
              )}

              {/* Nota de Correção do Técnico */}
              {modalQaDetalhes.dados_extras?.nota_correcao && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Descrição da correção realizada pelo Técnico:
                  </label>
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 whitespace-pre-wrap leading-relaxed text-xs">
                    {modalQaDetalhes.dados_extras.nota_correcao}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-slate-900/80 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalQaDetalhes(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  const destino = destinoQa(modalQaDetalhes)
                  setModalQaDetalhes(null)
                  setIsOpen(false)
                  navigate(destino.rota)
                }}
                title={modalQaDetalhes.dados_extras?.tela ? `Tela: ${modalQaDetalhes.dados_extras.tela}` : undefined}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-brand-600 hover:bg-brand-500 text-white transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {destinoQa(modalQaDetalhes).rotulo}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

