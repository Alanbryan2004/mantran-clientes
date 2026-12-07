import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Dashboard } from './pages/Dashboard'
import { Comercial } from './pages/Comercial'
import { Clientes } from './pages/Clientes'
import { Bases } from './pages/Bases'
import { ProjetoDetalhes } from './pages/ProjetoDetalhes'
import { LeoMadeiras } from './pages/LeoMadeiras'
import { Usuarios } from './pages/Usuarios'
import { RH } from './pages/RH'
import { Implantacoes } from './pages/Implantacoes'
import { ImplantacaoDetalhes } from './pages/ImplantacaoDetalhes'
import { Tickets } from './pages/Tickets'
import { Calendario } from './pages/Calendario'
import { FAQ } from './pages/FAQ'
import { AcademiaMantran } from './pages/AcademiaMantran'
import { Utilitarios } from './pages/Utilitarios'
import { DefinirSenha } from './pages/DefinirSenha'
import { ConfirmarCadastro } from './pages/ConfirmarCadastro'
import { Cidades } from './pages/Cidades'
import { SeparadorPlanilhas } from './pages/SeparadorPlanilhas'
import { JuntarPlanilhas } from './pages/JuntarPlanilhas'
import { ValidacaoJsonShopee } from './pages/ValidacaoJsonShopee'
import { ProcessamentoShopee } from './pages/ProcessamentoShopee'
import { CampanhaEmail } from './pages/CampanhaEmail'
import { AnalyticsAcessos } from './pages/AnalyticsAcessos'
import { Login } from './pages/Login'
import MinhasTarefas from './pages/dev/MinhasTarefas'
import QATestes from './pages/dev/QATestes'
import DevDashboard from './pages/dev/DevDashboard'
import Pendentes from './pages/dev/Pendentes'
import Finalizadas from './pages/dev/Finalizadas'
import CadastroTelas from './pages/dev/CadastroTelas'
import CronogramaVisualizar from './pages/dev/cronograma/Visualizar'
import CronogramaIncluir from './pages/dev/cronograma/Incluir'
import CronogramaArquitetura from './pages/dev/cronograma/Arquitetura'
import { PainelTv } from './pages/PainelTv'

import { useState, useEffect } from 'react'
import { permissionsApi } from './lib/permissions'
import { getLoggedUser, isClienteUser, isDashboardUser, canAccessTvMode } from './lib/auth'
import { api } from './lib/api'
import { VersionGuard } from './components/VersionGuard'
import { CalendarioToast } from './components/CalendarioToast'
import { useIsMobile } from './lib/useIsMobile'

function RootRoute() {
  const user = getLoggedUser()

  // Se não estiver logado, direciona para o FAQ público
  if (!user) {
    return <Navigate to="/faq" replace />
  }

  // Usuário de TV / Dashboard: vai direto para o Painel TV em rotação automática
  if (isDashboardUser()) {
    return <Navigate to="/tv" replace />
  }

  const isCliente = isClienteUser()
  // Cliente do PORTAL DE TICKETS (logou com o próprio e-mail): vai direto para os chamados
  const isClientePortalTickets = isCliente && !!user?.cliente_email
  const [targetId, setTargetId] = useState<string | null>(user?.implantacao_id || null)
  const [resolving, setResolving] = useState(isCliente && !isClientePortalTickets && !user?.implantacao_id)

  useEffect(() => {
    if (isCliente && !isClientePortalTickets && !user?.implantacao_id) {
      api.getImplantacaoForLoggedCliente(user?.nome || user?.login || '').then(impl => {
        if (impl) {
          if (user) {
            user.implantacao_id = impl.id
            localStorage.setItem('@Mantran:user', JSON.stringify(user))
          }
          setTargetId(impl.id)
        }
        setResolving(false)
      }).catch(() => setResolving(false))
    }
  }, [isCliente, isClientePortalTickets])

  if (isCliente) {
    // Cliente do portal (login por e-mail): vai para a 1ª tela liberada ("Meus Chamados" só se estiver habilitado)
    if (isClientePortalTickets) {
      return <Navigate to={permissionsApi.getFirstAllowedRouteForUser()} replace />
    }
    if (resolving) {
      return <div className="flex items-center justify-center p-12 text-slate-400">Carregando implantação...</div>
    }
    if (targetId) {
      return <Navigate to={`/implantacoes/${targetId}`} replace />
    }
    return <Implantacoes />
  }

  // Se o usuário não tem permissão para o Dashboard (/), redireciona para a primeira rota permitida (ex: Comercial -> /comercial ou /implantacoes)
  if (!permissionsApi.canAccessRoute('/')) {
    const firstAllowed = permissionsApi.getFirstAllowedRouteForUser()
    return <Navigate to={firstAllowed || '/comercial'} replace />
  }

  return <Dashboard />
}

function PainelTvRoute() {
  if (!canAccessTvMode()) {
    return <Navigate to="/" replace />
  }
  return <PainelTv />
}

function ImplantacoesRoute() {
  const isCliente = isClienteUser()
  const user = getLoggedUser()

  if (isCliente && user?.implantacao_id) {
    return <Navigate to={`/implantacoes/${user.implantacao_id}`} replace />
  }

  return <Implantacoes />
}

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [loading, setLoading] = useState(true)
  const isMobile = useIsMobile()

  useEffect(() => {
    const user = localStorage.getItem('@Mantran:user')
    if (user) {
      setIsAuthenticated(true)
      permissionsApi.getPermissions().catch(console.error)
    }
    setLoading(false)
  }, [])

  if (loading) {
    return <div className="min-h-screen bg-[#0f111a] flex items-center justify-center text-white">Carregando...</div>
  }

  // No Celular / Mobile: se não autenticado e não for tela pública (FAQ, Academia, Cidades, Separador ou Juntar Planilhas), vai direto para o Login.
  // Permite que clientes e visitantes acessem o FAQ, Academia, consulta de Cidades, Separador e Juntar Planilhas diretamente no celular.
  const isPublicPath = window.location.pathname.startsWith('/faq') || 
                       window.location.pathname.startsWith('/academia') ||
                       window.location.pathname.startsWith('/definir-senha') ||
                       window.location.pathname.startsWith('/confirmar-cadastro') ||
                       window.location.pathname.startsWith('/cidades') ||
                       window.location.pathname.startsWith('/separador-planilhas') ||
                       window.location.pathname.startsWith('/separador') ||
                       window.location.pathname.startsWith('/juntar-planilhas') ||
                       window.location.pathname.startsWith('/juntar')
  if (!isAuthenticated && isMobile && !isPublicPath) {
    return (
      <>
        <VersionGuard />
        <Login />
      </>
    )
  }

  // No Desktop: carrega o layout com Cidades, FAQ, Separador e Juntar Planilhas disponíveis para consulta pública.
  // Visitantes no Desktop contam com botão de Login no Header e Sidebar que abre o modal.
  return (
    <>
      <VersionGuard />
      <BrowserRouter>
        {isAuthenticated && <CalendarioToast />}
        <Routes>
          {/* Páginas especiais fora do Layout padrão (tela cheia) */}
          <Route path="/definir-senha" element={<DefinirSenha />} />
          <Route path="/confirmar-cadastro" element={<ConfirmarCadastro />} />
          <Route path="/tv" element={<PainelTvRoute />} />
          <Route path="/painel-tv" element={<Navigate to="/tv" replace />} />
          <Route path="/" element={<Layout />}>
            <Route index element={<RootRoute />} />
            <Route path="faq" element={<FAQ />} />
            <Route path="faq/:slug" element={<FAQ />} />
            <Route path="academia" element={<AcademiaMantran />} />
            <Route path="academia/:slug" element={<AcademiaMantran />} />
            <Route path="utilitarios" element={<Utilitarios />} />
            <Route path="cidades" element={<Cidades />} />
            <Route path="separador-planilhas" element={<SeparadorPlanilhas />} />
            <Route path="separador" element={<Navigate to="/separador-planilhas" replace />} />
            <Route path="juntar-planilhas" element={<JuntarPlanilhas />} />
            <Route path="juntar" element={<Navigate to="/juntar-planilhas" replace />} />
            <Route path="validacao-api-shopee" element={<ValidacaoJsonShopee />} />
            <Route path="validacao-json-shopee" element={<Navigate to="/validacao-api-shopee" replace />} />
            <Route path="tickets" element={<Tickets />} />
            <Route path="tickets/:numero" element={<Tickets />} />
            <Route path="campanha-email" element={<CampanhaEmail />} />
            <Route path="calendario" element={<Calendario />} />
            <Route path="comercial" element={<Comercial />} />
            <Route path="clientes" element={<Clientes />} />
            <Route path="implantacoes" element={<ImplantacoesRoute />} />
            <Route path="implantacoes/:id" element={<ImplantacaoDetalhes />} />
            <Route path="bases" element={<Bases />} />
            <Route path="bases/:id" element={<ProjetoDetalhes />} />
            <Route path="processamento-shopee" element={<ProcessamentoShopee />} />
            <Route path="leo-madeiras" element={<LeoMadeiras />} />
            <Route path="usuarios" element={<Usuarios />} />
            <Route path="rh" element={<RH />} />
            <Route path="analytics" element={<AnalyticsAcessos />} />
            <Route path="metricas" element={<Navigate to="/analytics" replace />} />

            {/* Módulos de Desenvolvimento & QA (Mantran Web API Integrado) */}
            <Route path="dev/tarefas" element={<MinhasTarefas />} />
            <Route path="dev/qa" element={<QATestes />} />
            <Route path="dev/dashboard" element={<DevDashboard />} />
            <Route path="dev/pendentes" element={<Pendentes />} />
            <Route path="dev/finalizadas" element={<Finalizadas />} />
            <Route path="dev/cadastro-telas" element={<CadastroTelas />} />
            <Route path="dev/cronograma" element={<Navigate to="/dev/cronograma/visualizar" replace />} />
            <Route path="dev/cronograma/visualizar" element={<CronogramaVisualizar />} />
            <Route path="dev/cronograma/incluir" element={<CronogramaIncluir />} />
            <Route path="dev/cronograma/arquitetura" element={<CronogramaArquitetura />} />

            {/* Aliases diretos para máxima compatibilidade */}
            <Route path="minhas-tarefas" element={<Navigate to="/dev/tarefas" replace />} />
            <Route path="qa-testes" element={<Navigate to="/dev/qa" replace />} />
            <Route path="cronograma" element={<Navigate to="/dev/cronograma/visualizar" replace />} />
            <Route path="cronograma/visualizar" element={<Navigate to="/dev/cronograma/visualizar" replace />} />
            <Route path="cronograma/incluir" element={<Navigate to="/dev/cronograma/incluir" replace />} />
            <Route path="cronograma/arquitetura" element={<Navigate to="/dev/cronograma/arquitetura" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </>
  )
}

export default App


