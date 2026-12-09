import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { BaseMantran } from '../data/mockBases'
import { ClientesTable } from '../components/ClientesTable'
import { NovoClienteModal } from '../components/NovoClienteModal'
import { EditarClienteModal } from '../components/EditarClienteModal'
import { UsuariosModal } from '../components/UsuariosModal'
import { ModulosModal } from '../components/ModulosModal'
import { NovaBaseModal } from '../components/NovaBaseModal'
import { CnpjsBaseModal } from '../components/CnpjsBaseModal'
import { Plus, Search, Database, ShoppingBag, Briefcase, Layers, Package, Globe } from 'lucide-react'
import { api, type BaseCnpj } from '../lib/api'
import { isReadOnlyUser } from '../lib/auth'
import clsx from 'clsx'

export function Clientes() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [clientes, setClientes] = useState<BaseMantran[]>([])
  const [mantranWebIds, setMantranWebIds] = useState<Set<string>>(new Set())
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isNovaBaseOpen, setIsNovaBaseOpen] = useState(false)
  const [loading, setLoading] = useState(true)

  const [isUsuariosOpen, setIsUsuariosOpen] = useState(false)
  const [isModulosOpen, setIsModulosOpen] = useState(false)
  const [isCnpjsOpen, setIsCnpjsOpen] = useState(false)
  const [cnpjsBaseNome, setCnpjsBaseNome] = useState('')
  const [cnpjsEmpresaNome, setCnpjsEmpresaNome] = useState('')
  const [baseCnpjsList, setBaseCnpjsList] = useState<BaseCnpj[]>([])
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [clienteToEdit, setClienteToEdit] = useState<BaseMantran | null>(null)
  
  const [selectedClienteId, setSelectedClienteId] = useState<string | null>(null)
  const [selectedClienteNome, setSelectedClienteNome] = useState('')
  const [selectedClienteTipo, setSelectedClienteTipo] = useState('')
  const [selectedBaseId, setSelectedBaseId] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  const [tipoFilter, setTipoFilter] = useState<string>(() => {
    const param = searchParams.get('tipo')?.toUpperCase()
    return param === 'SHOPEE' || param === 'NORMAL' || param === 'COMMERSYS' || param === 'LEO' || param === 'MANTRANWEB' ? param : 'TODOS'
  })

  useEffect(() => {
    const param = searchParams.get('tipo')?.toUpperCase()
    if (param === 'SHOPEE' || param === 'NORMAL' || param === 'COMMERSYS' || param === 'LEO' || param === 'MANTRANWEB') {
      setTipoFilter(param)
    } else if (!param) {
      setTipoFilter('TODOS')
    }
  }, [searchParams])

  // Atualiza a lista de IDs no MantranWeb quando o modal de módulos alterar algo
  useEffect(() => {
    const handler = () => {
      api.getClientesMantranWebIds().then(setMantranWebIds).catch(() => {})
    }
    window.addEventListener('mantran:modulos-updated', handler)
    return () => window.removeEventListener('mantran:modulos-updated', handler)
  }, [])

  const handleSetFilter = (tipo: string) => {
    setTipoFilter(tipo)
    if (tipo === 'TODOS') {
      setSearchParams({})
    } else {
      setSearchParams({ tipo })
    }
  }

  const availableBases = clientes.filter(c => !c.empresa)

  const cnpjsCountByBase = baseCnpjsList.reduce<Record<string, number>>((acc, item) => {
    acc[item.nome_base] = (acc[item.nome_base] || 0) + 1
    return acc
  }, {})

  const cnpjsByBase = baseCnpjsList.reduce<Record<string, BaseCnpj[]>>((acc, item) => {
    if (!acc[item.nome_base]) acc[item.nome_base] = []
    acc[item.nome_base].push(item)
    return acc
  }, {})

  const filteredClientes = clientes.filter(c => {
    const q = searchQuery.trim().toLowerCase()
    const soNumeroEPontuacao = !!q && /^[\d.\-\/\s]+$/.test(q)
    const qDigits = soNumeroEPontuacao ? q.replace(/\D/g, '') : ''
    const cnpjsDaBase = cnpjsByBase[c.id] || []
    const matchesCnpjOuAgency = soNumeroEPontuacao && cnpjsDaBase.some(item => {
      const matchCnpj = qDigits.length >= 6 && item.cnpj.includes(qDigits)
      const agencies = (item.agency_id || '')
        .split(/[,;|]+/)
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
      const matchAgency = !!qDigits && agencies.some(ag =>
        qDigits.length <= 2 ? ag === qDigits : ag === qDigits || ag.startsWith(qDigits)
      )
      return matchCnpj || matchAgency
    })
    const matchesSearch = !q ||
      c.id.toLowerCase().includes(q) ||
      (c.empresa && c.empresa.toLowerCase().includes(q)) ||
      matchesCnpjOuAgency
    
    const matchesTipo = tipoFilter === 'TODOS' || 
      (tipoFilter === 'MANTRANWEB' ? (c.clienteDbId ? mantranWebIds.has(c.clienteDbId) : false) : (
        c.tipo === tipoFilter || (tipoFilter === 'LEO' && (c.tipo === 'LEO' || c.tipo === 'LEO_MADEIRAS'))
      ))

    return matchesSearch && matchesTipo
  })

  const handleEditCliente = (cliente: BaseMantran) => {
    setClienteToEdit(cliente)
    setIsEditModalOpen(true)
  }

  const handleSaveEdit = async (clienteDbId: string, data: { 
    empresa: string
    tipo: string
    senha: string
    possui_aditivo?: boolean
    arquivo_aditivo_nome?: string | null
    arquivo_aditivo_base64?: string | null
    arquivo_aditivo_tamanho?: number | null
  }) => {
    try {
      await api.updateCliente(clienteDbId, { 
        nome_empresa: data.empresa, 
        tipo: data.tipo,
        possui_aditivo: data.possui_aditivo,
        arquivo_aditivo_nome: data.arquivo_aditivo_nome,
        arquivo_aditivo_base64: data.arquivo_aditivo_base64,
        arquivo_aditivo_tamanho: data.arquivo_aditivo_tamanho
      })
      if (data.senha) {
        // Try to update existing user passwords
        const users = await api.getUsuariosByCliente(clienteDbId)
        if (users && users.length > 0) {
          await api.updateUsuariosByCliente(clienteDbId, { senha: data.senha })
        } else {
          // If no user exists, create one
          const login = data.empresa.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 10) || 'admin'
          await api.insertUsuario({ cliente_id: clienteDbId, login, senha: data.senha })
        }
      }
      await fetchBases()
    } catch (err) {
      console.error('Erro ao editar:', err)
      alert('Erro ao salvar alterações do cliente.')
    }
  }

  const handleDeleteCliente = async (clienteDbId: string, baseNome: string, empresa: string) => {
    if (!confirm(`Tem certeza que deseja DESATIVAR a empresa ${empresa}?\n\nOs dados completos serão migrados para a tabela de Clientes Desativados para histórico e a base ${baseNome} será liberada.\n\nOs usuários da base e os acessos ao portal desta empresa (login da empresa e contatos com acesso) serão EXCLUÍDOS. Os contatos continuam cadastrados, como inativos.`)) return
    
    try {
      await api.desativarCliente(clienteDbId, baseNome, empresa)
      await fetchBases()
    } catch (err) {
      console.error('Erro ao excluir/desativar:', err)
      alert('Erro ao desativar cliente.')
    }
  }

  const handleOpenUsuarios = (id: string, nome: string, baseId: string) => {
    setSelectedClienteId(id)
    setSelectedClienteNome(nome)
    setSelectedBaseId(baseId)
    setIsUsuariosOpen(true)
  }

  const handleOpenModulos = (id: string, nome: string, tipo?: string) => {
    setSelectedClienteId(id)
    setSelectedClienteNome(nome)
    setSelectedClienteTipo(tipo || '')
    setIsModulosOpen(true)
  }

  const handleOpenCnpjs = (baseNome: string, empresaNome: string) => {
    setCnpjsBaseNome(baseNome)
    setCnpjsEmpresaNome(empresaNome)
    setIsCnpjsOpen(true)
  }

  const reloadBaseCnpjs = () => {
    api.getAllBaseCnpjs().then(setBaseCnpjsList).catch(() => {})
  }

  const handleVisualizarAditivo = async (cliente: BaseMantran) => {
    try {
      // 1. Anexo salvo no cliente — busca o conteúdo (base64) SOB DEMANDA (não vem na listagem)
      if (cliente.clienteDbId && cliente.arquivo_aditivo_nome) {
        const aditivo = await api.getAditivoByClienteId(cliente.clienteDbId)
        if (aditivo?.base64) {
          const link = document.createElement('a')
          link.href = aditivo.base64
          link.download = aditivo.nome || `Aditivo_${cliente.empresa}.pdf`
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
          return
        }
      }

      // 2. Search for implantacao checkpoint with aditivo
      const implantacoes = await api.getImplantacoes()
      const imp = implantacoes.find((i: any) => 
        (i.cliente_id && i.cliente_id === cliente.clienteDbId) ||
        (i.nome_empresa && cliente.empresa && i.nome_empresa.trim().toLowerCase() === cliente.empresa.trim().toLowerCase())
      )

      if (imp) {
        const cp = await api.getImplantacaoCheckpoint(imp.id)
        if (cp?.dados?.cst_config?.arquivo_aditivo_base64) {
          const link = document.createElement('a')
          link.href = cp.dados.cst_config.arquivo_aditivo_base64
          link.download = cp.dados.cst_config.arquivo_aditivo_nome || `Aditivo_${cliente.empresa}.pdf`
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
          return
        }
      }

      // Fallback to template
      const link = document.createElement('a')
      link.href = '/AditivoMantran.pdf'
      link.download = `AditivoMantran_${cliente.empresa || 'Modelo'}.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (err) {
      console.error('Erro ao visualizar aditivo:', err)
      window.open('/AditivoMantran.pdf', '_blank')
    }
  }

  const handleSaveLote = async (quantidade: number, baseInicial: number) => {
    try {
      const basesToInsert = []
      for (let i = 0; i < quantidade; i++) {
        const num = baseInicial + i
        basesToInsert.push({ nome_base: `dbMantran${String(num).padStart(3, '0')}` })
      }
      await api.insertBases(basesToInsert)
      setIsNovaBaseOpen(false)
      fetchBases()
    } catch (err: any) {
      console.error('Erro ao criar lote:', err)
      alert('Erro ao criar bases: ' + err.message)
    }
  }

  const handleSaveManual = async (nomeBase: string) => {
    try {
      await api.insertBases([{ nome_base: nomeBase }])
      setIsNovaBaseOpen(false)
      fetchBases()
    } catch (err: any) {
      console.error('Erro ao criar base:', err)
      alert('Erro ao criar base: ' + err.message)
    }
  }

  const allBasesStrings = clientes.map(c => c.id)

  useEffect(() => {
    checkAndSeedBases().then(() => fetchBases())
  }, [])

  const checkAndSeedBases = async () => {
    try {
      const count = await api.getBasesCount()
      
      if (count === 0) {
        console.log('Sem bases encontradas. Criando 120 bases iniciais...')
        const basesToInsert = []
        for (let i = 1; i <= 120; i++) {
          const paddedId = String(i).padStart(3, '0')
          basesToInsert.push({ nome_base: `dbMantran${paddedId}` })
        }
        await api.insertBases(basesToInsert)
      }
    } catch (err) {
      console.error('Erro ao popular bases:', err)
    }
  }

  const fetchBases = async () => {
    setLoading(true)
    try {
      const [data, webIds, cnpjsAll] = await Promise.all([
        api.getBasesWithClientes(),
        api.getClientesMantranWebIds().catch(() => new Set<string>()),
        api.getAllBaseCnpjs().catch(() => [] as BaseCnpj[])
      ])
      if (webIds) setMantranWebIds(webIds)
      setBaseCnpjsList(cnpjsAll || [])

      if (data) {
        const mappedData: BaseMantran[] = data.map((b: any) => {
          const cliente = Array.isArray(b.clientes) ? b.clientes[0] : b.clientes

          const mappedBase: BaseMantran = {
            id: b.nome_base,
            clienteDbId: cliente?.id,
            empresa: cliente?.nome_empresa || '',
            tipo: cliente?.tipo || '',
            possui_aditivo: cliente?.possui_aditivo || false,
            arquivo_aditivo_nome: cliente?.arquivo_aditivo_nome || null,
            arquivo_aditivo_base64: cliente?.arquivo_aditivo_base64 || null,
            arquivo_aditivo_tamanho: cliente?.arquivo_aditivo_tamanho || null,
            migradas: b.migrada ? 'OK' : (cliente ? 'NOK' : ''),
            ts: '', servico: '', lic: '', dblogin: '', senha: ''
          }
          
          if (cliente) {
            const mods = cliente.modulos || []
            mappedBase.ts = mods.find((m: any) => m.nome_modulo === 'TS')?.ativo ? 'OK' : 'NOK'
            mappedBase.servico = mods.find((m: any) => m.nome_modulo === 'SERVIÇO')?.ativo ? 'OK' : 'NOK'
            mappedBase.lic = mods.find((m: any) => m.nome_modulo === 'LIC')?.ativo ? 'OK' : 'NOK'
            
            const users = cliente.usuarios_gpo || []
            mappedBase.dblogin = users.length > 0 ? 'OK' : 'NOK'
            mappedBase.senha = users.length > 0 ? users[0].senha : ''
          }
          return mappedBase
        })
        setClientes(mappedData)
      }
    } catch (err: any) {
      console.error('Erro ao buscar dados:', err)
      const detalhe = err?.message || err?.details || err?.hint || err?.code || 'erro desconhecido'
      alert('Erro ao carregar os clientes do banco:\n\n' + detalhe)
    } finally {
      setLoading(false)
    }
  }

  const handleSaveNovoCliente = async (baseId: string, data: Partial<BaseMantran>) => {
    try {
      // 1. Encontrar o ID da base selecionada
      const baseData = await api.getBaseByName(baseId)
        
      if (!baseData) throw new Error('Base não encontrada')

      // 2. Inserir Cliente
      const clienteData = await api.insertCliente({ 
        nome_empresa: data.empresa || '', 
        tipo: data.tipo || 'NORMAL',
        possui_aditivo: data.possui_aditivo || false,
        arquivo_aditivo_nome: data.arquivo_aditivo_nome || null,
        arquivo_aditivo_base64: data.arquivo_aditivo_base64 || null,
        arquivo_aditivo_tamanho: data.arquivo_aditivo_tamanho || null
      })

      // 3. Atualizar a Base com o cliente_id
      await api.updateBase(baseData.id, { cliente_id: clienteData.id, status: 'Em Uso' })

      // 4. Inserir Módulos - Removido pois não estão mais na tela

      // 5. Inserir Usuário GPO
      if (data.senha) {
        await api.insertUsuario({
          cliente_id: clienteData.id,
          login: data.empresa?.toLowerCase().replace(/\s/g, '') || 'admin', // mock login
          senha: data.senha
        })
      }

      // 6. Recarregar a tabela para refletir as mudanças do banco
      await fetchBases()
      
    } catch (err: any) {
      console.error('Erro ao salvar cliente:', err)
      alert('Erro ao salvar cliente: ' + (err.message || 'Desconhecido'))
    }
  }

  return (
    <div className="flex flex-col h-full space-y-6">
      <div className="shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center space-y-4 sm:space-y-0">
        <div>
          <h1 className="text-3xl font-bold text-white">Clientes</h1>
          <p className="text-slate-400 mt-1">Gerenciamento das bases de dados e clientes Mantran</p>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          {/* Tipo filter buttons */}
          <div className="flex bg-slate-900/80 p-1 rounded-xl border border-slate-800 shrink-0">
            <button
              onClick={() => handleSetFilter('TODOS')}
              className={clsx(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
                tipoFilter === 'TODOS'
                  ? "bg-slate-700 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              )}
            >
              Todos
            </button>
            <button
              onClick={() => handleSetFilter('SHOPEE')}
              className={clsx(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                tipoFilter === 'SHOPEE'
                  ? "bg-green-500/20 text-green-400 border border-green-500/30"
                  : "text-slate-400 hover:text-slate-200"
              )}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Shopee
            </button>
            <button
              onClick={() => handleSetFilter('NORMAL')}
              className={clsx(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                tipoFilter === 'NORMAL'
                  ? "bg-blue-500/20 text-blue-400 border border-blue-500/30"
                  : "text-slate-400 hover:text-slate-200"
              )}
            >
              <Briefcase className="w-3.5 h-3.5" />
              Normais
            </button>
            <button
              onClick={() => handleSetFilter('COMMERSYS')}
              className={clsx(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                tipoFilter === 'COMMERSYS'
                  ? "bg-purple-500/20 text-purple-400 border border-purple-500/30"
                  : "text-slate-400 hover:text-slate-200"
              )}
            >
              <Layers className="w-3.5 h-3.5" />
              Commersys
            </button>
            <button
              onClick={() => handleSetFilter('LEO')}
              className={clsx(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                tipoFilter === 'LEO'
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  : "text-slate-400 hover:text-slate-200"
              )}
            >
              <Package className="w-3.5 h-3.5" />
              Leo
            </button>
            <button
              onClick={() => handleSetFilter('MANTRANWEB')}
              className={clsx(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                tipoFilter === 'MANTRANWEB'
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-xs"
                  : "text-slate-400 hover:text-slate-200"
              )}
            >
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
              MantranWeb
              {mantranWebIds.size > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] bg-cyan-500/25 text-cyan-200 font-extrabold border border-cyan-500/30">
                  {mantranWebIds.size}
                </span>
              )}
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              placeholder="Pesquisar base, empresa, CNPJ..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="input-field pl-10 w-full"
            />
          </div>
          {!isReadOnlyUser() && (
            <div className="flex gap-2 w-full sm:w-auto">
              <button 
                onClick={() => setIsNovaBaseOpen(true)}
                className="btn-secondary flex items-center justify-center space-x-2 whitespace-nowrap w-full sm:w-auto"
              >
                <Database className="w-5 h-5" />
                <span>Nova Base</span>
              </button>
              <button 
                onClick={() => setIsModalOpen(true)}
                className="btn-primary flex items-center justify-center space-x-2 shadow-lg shadow-brand-500/20 whitespace-nowrap w-full sm:w-auto"
              >
                <Plus className="w-5 h-5" />
                <span>Novo Cliente</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center p-12 text-slate-400">
          Carregando clientes do Supabase...
        </div>
      ) : (
        <div className="flex-1 overflow-hidden flex flex-col">
          <ClientesTable 
            clientes={filteredClientes} 
            mantranWebIds={mantranWebIds}
            cnpjsCountByBase={cnpjsCountByBase}
            onOpenCnpjs={handleOpenCnpjs}
            onOpenUsuarios={handleOpenUsuarios}
            onOpenModulos={handleOpenModulos}
            onEdit={handleEditCliente}
            onDelete={handleDeleteCliente}
            onVisualizarAditivo={handleVisualizarAditivo}
          />
        </div>
      )}

      <NovoClienteModal 
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        availableBases={availableBases}
        onSave={handleSaveNovoCliente}
      />

      <EditarClienteModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        cliente={clienteToEdit}
        onSave={handleSaveEdit}
      />

      <NovaBaseModal
        isOpen={isNovaBaseOpen}
        onClose={() => setIsNovaBaseOpen(false)}
        basesAtuais={allBasesStrings}
        onSaveLote={handleSaveLote}
        onSaveManual={handleSaveManual}
      />

      <UsuariosModal
        isOpen={isUsuariosOpen}
        onClose={() => setIsUsuariosOpen(false)}
        clienteId={selectedClienteId}
        clienteNome={selectedClienteNome}
        baseId={selectedBaseId}
      />

      <ModulosModal
        isOpen={isModulosOpen}
        onClose={() => setIsModulosOpen(false)}
        clienteId={selectedClienteId}
        clienteNome={selectedClienteNome}
        clienteTipo={selectedClienteTipo}
      />

      <CnpjsBaseModal
        isOpen={isCnpjsOpen}
        onClose={() => setIsCnpjsOpen(false)}
        baseNome={cnpjsBaseNome}
        empresaNome={cnpjsEmpresaNome}
        onChanged={reloadBaseCnpjs}
      />
    </div>
  )
}
