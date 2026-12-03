import { useState, useEffect, useMemo } from 'react'
import clsx from 'clsx'
import { Plus, Search, Building, Link2, Layers } from 'lucide-react'
import { api } from '../lib/api'
import { isReadOnlyUser } from '../lib/auth'
import { LeoMadeirasTable } from '../components/LeoMadeirasTable'
import type { LeoEmpresa } from '../components/LeoMadeirasTable'
import { NovaEmpresaLeoModal } from '../components/NovaEmpresaLeoModal'
import { EditarEmpresaLeoModal } from '../components/EditarEmpresaLeoModal'
import { UsuariosLeoModal } from '../components/UsuariosLeoModal'
import { ModulosLeoModal } from '../components/ModulosLeoModal'
import { VincularEmpresasLeoModal } from '../components/VincularEmpresasLeoModal'

type FiltroVinculo = 'todas' | 'vinculadas' | 'sem_vinculo'

export function LeoMadeiras() {
  const [empresas, setEmpresas] = useState<LeoEmpresa[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [filtroVinculo, setFiltroVinculo] = useState<FiltroVinculo>('todas')
  const [agruparPorDono, setAgruparPorDono] = useState(false)

  const [isNovaEmpresaOpen, setIsNovaEmpresaOpen] = useState(false)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [empresaToEdit, setEmpresaToEdit] = useState<LeoEmpresa | null>(null)

  const [isVincularOpen, setIsVincularOpen] = useState(false)
  const [empresaVincularInicial, setEmpresaVincularInicial] = useState<LeoEmpresa | null>(null)
  const [grupoVincularInicial, setGrupoVincularInicial] = useState<string | null>(null)

  const [selectedEmpresaId, setSelectedEmpresaId] = useState<string | null>(null)
  const [selectedEmpresaNome, setSelectedEmpresaNome] = useState('')
  const [selectedCdEmpresa, setSelectedCdEmpresa] = useState('')
  const [isUsuariosOpen, setIsUsuariosOpen] = useState(false)
  const [isModulosOpen, setIsModulosOpen] = useState(false)

  useEffect(() => {
    fetchEmpresas()
  }, [])

  const fetchEmpresas = async () => {
    setLoading(true)
    try {
      const data = await api.getLeoEmpresasWithDetails()
      if (data) {
        const mappedData: LeoEmpresa[] = data.map((e: any) => {
          const usuarios = e.leo_usuarios?.items || []
          const modulos = e.leo_modulos?.items || []

          return {
            id: e.id,
            cd_empresa: e.cd_empresa,
            nome_empresa: e.nome_empresa,
            tipo: e.tipo || 'LÉO',
            ativo: e.ativo !== false,
            has_usuarios: usuarios.length > 0,
            has_modulos: modulos.filter((m: any) => m.ativo).length > 0,
            senha_padrao: usuarios.length > 0 ? usuarios[0].senha : '',
            grupo_dono: e.grupo_dono ? String(e.grupo_dono).trim() : null,
          }
        })
        setEmpresas(mappedData)
      }
    } catch (err) {
      console.error('Erro ao buscar empresas da Léo:', err)
      alert('Erro ao carregar dados da Léo Madeiras.')
    } finally {
      setLoading(false)
    }
  }

  const handleToggleAtivo = async (empresaId: string, novoAtivo: boolean) => {
    setEmpresas(prev => prev.map(e => e.id === empresaId ? { ...e, ativo: novoAtivo } : e))
    try {
      await api.updateLeoEmpresa(empresaId, { ativo: novoAtivo })
    } catch (err: any) {
      console.error('Erro ao atualizar status ativo:', err)
      fetchEmpresas()
    }
  }

  const handleSaveNovaEmpresa = async (cdEmpresa: string, nomeEmpresa: string, grupoDono: string | null) => {
    try {
      let finalCd = cdEmpresa

      // Auto-generate cd_empresa if empty
      if (!finalCd) {
        let max = 0
        empresas.forEach(e => {
          const num = parseInt(e.cd_empresa, 10)
          if (!isNaN(num) && num > max) max = num
        })
        finalCd = String(max + 1).padStart(3, '0')
      }

      // Check if already exists
      if (empresas.some(e => e.cd_empresa === finalCd)) {
        return alert(`Já existe uma empresa com o código ${finalCd}`)
      }

      const data = await api.insertLeoEmpresa({
        cd_empresa: finalCd,
        nome_empresa: nomeEmpresa,
        grupo_dono: grupoDono,
      })

      // Auto create a default user for this company
      const defaultLogin = nomeEmpresa.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 10) || 'admin'
      await api.insertLeoUsuario({
        leo_empresa_id: data.id,
        login: defaultLogin,
        senha: `012@Mantran`
      })

      setIsNovaEmpresaOpen(false)
      fetchEmpresas()
    } catch (err: any) {
      console.error('Erro ao salvar empresa:', err)
      alert('Erro ao salvar: ' + (err.message || 'Desconhecido'))
    }
  }

  const handleDelete = async (id: string, nome: string) => {
    if (!confirm(`Deseja realmente EXCLUIR a empresa ${nome}?`)) return
    try {
      await api.deleteLeoEmpresa(id)
      fetchEmpresas()
    } catch (err) {
      console.error('Erro ao deletar:', err)
      alert('Erro ao deletar a empresa.')
    }
  }

  const handleEdit = (empresa: LeoEmpresa) => {
    setEmpresaToEdit(empresa)
    setIsEditModalOpen(true)
  }

  const handleSaveEdit = async (id: string, novoNome: string, ativo: boolean, grupoDono: string | null) => {
    try {
      const updates: any = { nome_empresa: novoNome, ativo }
      const original = empresas.find(e => e.id === id)
      if ((original?.grupo_dono || null) !== (grupoDono || null)) {
        updates.grupo_dono = grupoDono
      }
      await api.updateLeoEmpresa(id, updates)
      setIsEditModalOpen(false)
      fetchEmpresas()
    } catch (err: any) {
      console.error('Erro ao editar empresa:', err)
      alert('Erro ao salvar edição: ' + err.message)
    }
  }

  const handleOpenVincular = (empresa?: LeoEmpresa, grupo?: string) => {
    setEmpresaVincularInicial(empresa || null)
    setGrupoVincularInicial(grupo || null)
    setIsVincularOpen(true)
  }

  const handleOpenUsuarios = (id: string, nome: string) => {
    setSelectedEmpresaId(id)
    setSelectedEmpresaNome(nome)

    const emp = empresas.find(e => e.id === id)
    setSelectedCdEmpresa(emp?.cd_empresa || '')

    setIsUsuariosOpen(true)
  }

  const handleOpenModulos = (id: string, nome: string) => {
    setSelectedEmpresaId(id)
    setSelectedEmpresaNome(nome)
    setIsModulosOpen(true)
  }

  // Estatísticas de grupos/vínculos
  const { gruposExistentes, totalVinculadas, totalSemVinculo } = useMemo(() => {
    const setGrupos = new Set<string>()
    let vinc = 0
    for (const e of empresas) {
      if (e.grupo_dono) {
        setGrupos.add(e.grupo_dono)
        vinc++
      }
    }
    return {
      gruposExistentes: Array.from(setGrupos).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      totalVinculadas: vinc,
      totalSemVinculo: empresas.length - vinc,
    }
  }, [empresas])

  const filteredEmpresas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return empresas.filter(e => {
      if (filtroVinculo === 'vinculadas' && !e.grupo_dono) return false
      if (filtroVinculo === 'sem_vinculo' && e.grupo_dono) return false
      if (!q) return true
      return (
        e.cd_empresa.toLowerCase().includes(q) ||
        e.nome_empresa.toLowerCase().includes(q) ||
        (e.grupo_dono || '').toLowerCase().includes(q)
      )
    })
  }, [empresas, searchQuery, filtroVinculo])

  return (
    <div className="flex flex-col h-full space-y-4">
      <div className="shrink-0 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center">
            <Building className="w-8 h-8 mr-3 text-orange-500" />
            Léo Madeiras
          </h1>
          <p className="text-slate-400 mt-1 font-mono text-sm">Base: dbMantranLeo012</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
          <div className="relative flex-1 sm:flex-initial sm:w-64">
            <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Pesquisar CD, Empresa ou Dono..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="input-field pl-10 w-full"
            />
          </div>

          {!isReadOnlyUser() && (
            <>
              <button
                type="button"
                onClick={() => handleOpenVincular()}
                className="px-3.5 py-2 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/40 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                title="Vincular empresas que pertencem ao mesmo dono"
              >
                <Link2 className="w-4 h-4" />
                <span>Vincular Empresas</span>
                {gruposExistentes.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-orange-500/25 text-orange-200 text-[11px] font-mono font-bold">
                    {gruposExistentes.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => setIsNovaEmpresaOpen(true)}
                className="btn-primary flex items-center justify-center space-x-2 shadow-lg shadow-brand-500/20 whitespace-nowrap"
              >
                <Plus className="w-5 h-5" />
                <span>Nova Empresa</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Barra de filtros rápidos de vínculo e agrupamento por dono */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFiltroVinculo('todas')}
            className={clsx(
              'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer',
              filtroVinculo === 'todas'
                ? 'bg-slate-700 text-white border-slate-600'
                : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
            )}
          >
            Todas ({empresas.length})
          </button>
          <button
            type="button"
            onClick={() => setFiltroVinculo('vinculadas')}
            className={clsx(
              'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
              filtroVinculo === 'vinculadas'
                ? 'bg-orange-500/20 text-orange-200 border-orange-500/40'
                : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
            )}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>
              Mesmo Dono ({totalVinculadas}
              {gruposExistentes.length > 0 ? ` • ${gruposExistentes.length} ${gruposExistentes.length === 1 ? 'grupo' : 'grupos'}` : ''})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setFiltroVinculo('sem_vinculo')}
            className={clsx(
              'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer',
              filtroVinculo === 'sem_vinculo'
                ? 'bg-slate-700 text-white border-slate-600'
                : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
            )}
          >
            Sem Vínculo ({totalSemVinculo})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setAgruparPorDono(v => !v)}
          className={clsx(
            'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 cursor-pointer',
            agruparPorDono
              ? 'bg-brand-500/20 text-brand-200 border-brand-500/40'
              : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
          )}
          title="Agrupa visualmente na tabela todas as empresas que pertencem ao mesmo dono"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Agrupar por Dono</span>
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center p-12 text-slate-400">
          Carregando dados da Léo Madeiras...
        </div>
      ) : (
        <div className="flex-1 overflow-hidden flex flex-col">
          <LeoMadeirasTable
            empresas={filteredEmpresas}
            todasEmpresas={empresas}
            agruparPorDono={agruparPorDono}
            onOpenUsuarios={handleOpenUsuarios}
            onOpenModulos={handleOpenModulos}
            onEdit={handleEdit}
            onDelete={handleDelete}
            onToggleAtivo={handleToggleAtivo}
            onVincular={handleOpenVincular}
          />
        </div>
      )}

      <NovaEmpresaLeoModal
        isOpen={isNovaEmpresaOpen}
        onClose={() => setIsNovaEmpresaOpen(false)}
        gruposExistentes={gruposExistentes}
        onSave={handleSaveNovaEmpresa}
      />

      <EditarEmpresaLeoModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        empresa={empresaToEdit}
        gruposExistentes={gruposExistentes}
        onSave={handleSaveEdit}
      />

      <VincularEmpresasLeoModal
        isOpen={isVincularOpen}
        onClose={() => setIsVincularOpen(false)}
        empresas={empresas}
        empresaInicial={empresaVincularInicial}
        grupoInicial={grupoVincularInicial}
        onSaved={fetchEmpresas}
      />

      <UsuariosLeoModal
        isOpen={isUsuariosOpen}
        onClose={() => { setIsUsuariosOpen(false); fetchEmpresas(); }}
        empresaId={selectedEmpresaId}
        empresaNome={selectedEmpresaNome}
        cdEmpresa={selectedCdEmpresa}
      />

      <ModulosLeoModal
        isOpen={isModulosOpen}
        onClose={() => { setIsModulosOpen(false); fetchEmpresas(); }}
        empresaId={selectedEmpresaId}
        empresaNome={selectedEmpresaNome}
      />
    </div>
  )
}
