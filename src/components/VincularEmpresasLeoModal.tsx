import { useState, useEffect, useMemo } from 'react'
import clsx from 'clsx'
import { X, Link2, Search, Check, Plus, Building2, Unlink, Save, AlertTriangle, Loader2 } from 'lucide-react'
import { api } from '../lib/api'
import type { LeoEmpresa } from './LeoMadeirasTable'

// Paleta determinística de cores para cada Grupo/Dono
export const PALETA_GRUPOS_LEO = [
  { badge: 'bg-violet-500/15 text-violet-300 border-violet-500/35 hover:bg-violet-500/25', dot: 'bg-violet-400', header: 'bg-violet-500/10 border-violet-500/30 text-violet-200' },
  { badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35 hover:bg-cyan-500/25', dot: 'bg-cyan-400', header: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200' },
  { badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25', dot: 'bg-amber-400', header: 'bg-amber-500/10 border-amber-500/30 text-amber-200' },
  { badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25', dot: 'bg-emerald-400', header: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' },
  { badge: 'bg-pink-500/15 text-pink-300 border-pink-500/35 hover:bg-pink-500/25', dot: 'bg-pink-400', header: 'bg-pink-500/10 border-pink-500/30 text-pink-200' },
  { badge: 'bg-sky-500/15 text-sky-300 border-sky-500/35 hover:bg-sky-500/25', dot: 'bg-sky-400', header: 'bg-sky-500/10 border-sky-500/30 text-sky-200' },
  { badge: 'bg-orange-500/15 text-orange-300 border-orange-500/35 hover:bg-orange-500/25', dot: 'bg-orange-400', header: 'bg-orange-500/10 border-orange-500/30 text-orange-200' },
  { badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/25', dot: 'bg-indigo-400', header: 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200' },
]

export function corDoGrupoLeo(nomeGrupo: string) {
  let hash = 0
  const norm = nomeGrupo.trim().toLowerCase()
  for (let i = 0; i < norm.length; i++) {
    hash = ((hash << 5) - hash) + norm.charCodeAt(i)
    hash |= 0
  }
  return PALETA_GRUPOS_LEO[Math.abs(hash) % PALETA_GRUPOS_LEO.length]
}

interface VincularEmpresasLeoModalProps {
  isOpen: boolean
  onClose: () => void
  empresas: LeoEmpresa[]
  empresaInicial?: LeoEmpresa | null
  grupoInicial?: string | null
  onSaved: () => void
}

export function VincularEmpresasLeoModal({
  isOpen,
  onClose,
  empresas,
  empresaInicial,
  grupoInicial,
  onSaved,
}: VincularEmpresasLeoModalProps) {
  const [grupoEditandoOriginal, setGrupoEditandoOriginal] = useState<string | null>(null)
  const [nomeGrupo, setNomeGrupo] = useState('')
  const [selecionadasIds, setSelecionadasIds] = useState<string[]>([])
  const [buscaEmpresa, setBuscaEmpresa] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  // Agrupa todos os donos/grupos existentes
  const gruposExistentes = useMemo(() => {
    const map = new Map<string, LeoEmpresa[]>()
    for (const emp of empresas) {
      const g = (emp.grupo_dono || '').trim()
      if (!g) continue
      const lista = map.get(g) || []
      lista.push(emp)
      map.set(g, lista)
    }
    return Array.from(map.entries())
      .map(([nome, lista]) => ({
        nome,
        empresas: lista.sort((a, b) => a.cd_empresa.localeCompare(b.cd_empresa)),
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  }, [empresas])

  // Inicializa estado quando o modal abre
  useEffect(() => {
    if (!isOpen) return
    setErro('')
    setBuscaEmpresa('')

    const grupoAlvo = (grupoInicial || empresaInicial?.grupo_dono || '').trim()
    if (grupoAlvo) {
      setGrupoEditandoOriginal(grupoAlvo)
      setNomeGrupo(grupoAlvo)
      const idsDoGrupo = empresas
        .filter(e => (e.grupo_dono || '').trim() === grupoAlvo)
        .map(e => e.id)
      setSelecionadasIds(idsDoGrupo)
    } else if (empresaInicial) {
      setGrupoEditandoOriginal(null)
      setNomeGrupo('')
      setSelecionadasIds([empresaInicial.id])
    } else {
      setGrupoEditandoOriginal(null)
      setNomeGrupo('')
      setSelecionadasIds([])
    }
  }, [isOpen, empresaInicial, grupoInicial, empresas])

  const selecionarGrupoExistente = (nome: string, incluirEmpresaInicial = false) => {
    setErro('')
    setGrupoEditandoOriginal(nome)
    setNomeGrupo(nome)
    const ids = empresas
      .filter(e => (e.grupo_dono || '').trim() === nome)
      .map(e => e.id)
    if (incluirEmpresaInicial && empresaInicial && !ids.includes(empresaInicial.id)) {
      ids.push(empresaInicial.id)
    }
    setSelecionadasIds(ids)
  }

  const iniciarNovoGrupo = () => {
    setErro('')
    setGrupoEditandoOriginal(null)
    setNomeGrupo('')
    setSelecionadasIds(empresaInicial && !empresaInicial.grupo_dono ? [empresaInicial.id] : [])
  }

  const toggleEmpresa = (id: string) => {
    setSelecionadasIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  const empresasSelecionadasObj = useMemo(() => {
    const setIds = new Set(selecionadasIds)
    return empresas
      .filter(e => setIds.has(e.id))
      .sort((a, b) => a.cd_empresa.localeCompare(b.cd_empresa))
  }, [empresas, selecionadasIds])

  const empresasFiltradas = useMemo(() => {
    const q = buscaEmpresa.trim().toLowerCase()
    const base = q
      ? empresas.filter(e =>
          e.cd_empresa.toLowerCase().includes(q) ||
          e.nome_empresa.toLowerCase().includes(q) ||
          (e.grupo_dono || '').toLowerCase().includes(q)
        )
      : empresas
    // Ordena deixando as selecionadas primeiro para facilitar visualização
    const setIds = new Set(selecionadasIds)
    return [...base].sort((a, b) => {
      const aSel = setIds.has(a.id) ? 0 : 1
      const bSel = setIds.has(b.id) ? 0 : 1
      if (aSel !== bSel) return aSel - bSel
      return a.cd_empresa.localeCompare(b.cd_empresa)
    })
  }, [empresas, buscaEmpresa, selecionadasIds])

  // Verifica se alguma empresa selecionada será transferida de outro grupo
  const empresasTransferidas = useMemo(() => {
    return empresasSelecionadasObj.filter(e => {
      const g = (e.grupo_dono || '').trim()
      if (!g) return false
      if (grupoEditandoOriginal && g === grupoEditandoOriginal) return false
      return true
    })
  }, [empresasSelecionadasObj, grupoEditandoOriginal])

  const handleSalvar = async () => {
    setErro('')
    const nomeLimpo = nomeGrupo.trim()
    if (!nomeLimpo) {
      setErro('Informe o nome do Dono ou Grupo para identificar essas empresas (ex.: "João Silva" ou "Grupo Elite").')
      return
    }
    if (selecionadasIds.length === 0) {
      setErro('Selecione pelo menos uma empresa para vincular a este dono.')
      return
    }

    setSalvando(true)
    try {
      // Se estava editando um grupo existente, qualquer empresa que pertencia antes e foi desmarcada precisa ter grupo_dono = null
      const removerIds = grupoEditandoOriginal
        ? empresas
            .filter(e => (e.grupo_dono || '').trim() === grupoEditandoOriginal && !selecionadasIds.includes(e.id))
            .map(e => e.id)
        : []

      await api.vincularGrupoLeoEmpresas({
        nomeGrupo: nomeLimpo,
        empresaIds: selecionadasIds,
        removerIds,
      })

      onSaved()
      onClose()
    } catch (err: any) {
      setErro(err?.message || 'Erro ao salvar vínculo de empresas.')
    } finally {
      setSalvando(false)
    }
  }

  const handleDesvincularGrupoInteiro = async () => {
    if (!grupoEditandoOriginal) return
    if (!confirm(`Deseja desvincular todas as empresas do dono/grupo "${grupoEditandoOriginal}"?`)) return

    setSalvando(true)
    setErro('')
    try {
      await api.desvincularGrupoLeoEmpresas(grupoEditandoOriginal)
      onSaved()
      onClose()
    } catch (err: any) {
      setErro(err?.message || 'Erro ao desvincular grupo.')
    } finally {
      setSalvando(false)
    }
  }

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-dark-card border border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-900/60 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-white truncate">
                Vincular Empresas do Mesmo Dono
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Agrupe as empresas da Léo Madeiras que pertencem ao mesmo cliente/proprietário.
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

        {/* Corpo em 2 colunas: Esquerda = Grupos já cadastrados | Direita = Editor */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-0">
          {/* Coluna Esquerda: Grupos / Donos já existentes */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/30 flex flex-col min-h-0 max-h-48 md:max-h-none">
            <div className="p-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Donos / Grupos ({gruposExistentes.length})
              </span>
              <button
                type="button"
                onClick={iniciarNovoGrupo}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-600/20 hover:bg-brand-600/30 text-brand-300 border border-brand-500/30 text-[11px] font-bold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Novo
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 custom-scrollbar">
              {gruposExistentes.length === 0 ? (
                <div className="text-center py-6 px-3">
                  <Building2 className="w-7 h-7 text-slate-600 mx-auto mb-2" />
                  <p className="text-xs text-slate-400 font-medium">Nenhum grupo vinculado ainda</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Digite o nome do dono ao lado e marque as empresas que pertencem a ele.
                  </p>
                </div>
              ) : (
                gruposExistentes.map(g => {
                  const ativo = grupoEditandoOriginal === g.nome
                  const cor = corDoGrupoLeo(g.nome)
                  return (
                    <button
                      key={g.nome}
                      type="button"
                      onClick={() => selecionarGrupoExistente(g.nome, !!empresaInicial && !empresaInicial.grupo_dono)}
                      className={clsx(
                        'w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer',
                        ativo
                          ? 'bg-slate-800/90 border-brand-500/60 ring-1 ring-brand-500/30'
                          : 'bg-slate-900/40 border-slate-800 hover:border-slate-700 hover:bg-slate-800/50'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={clsx('w-2 h-2 rounded-full shrink-0', cor.dot)} />
                          <span className="text-xs font-bold text-white truncate">{g.nome}</span>
                        </span>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                          {g.empresas.length} emp.
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 truncate">
                        {g.empresas.map(e => `${e.cd_empresa} ${e.nome_empresa}`).join(' • ')}
                      </p>
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {/* Coluna Direita: Editor do Dono/Grupo e Seleção de Empresas */}
          <div className="md:col-span-8 flex flex-col min-h-0 overflow-hidden">
            <div className="p-4 space-y-3 border-b border-slate-800 shrink-0">
              {erro && (
                <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{erro}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Nome do Dono / Grupo <span className="text-red-400">*</span>
                  </label>
                  {grupoEditandoOriginal && (
                    <span className="text-[11px] text-brand-400 font-semibold">
                      Editando vínculo existente
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={nomeGrupo}
                  onChange={e => { setNomeGrupo(e.target.value); setErro('') }}
                  placeholder="Ex: João Silva, Grupo Luma, Transportes Família X..."
                  className="input-field w-full"
                  autoFocus
                />
                {empresaInicial && !empresaInicial.grupo_dono && gruposExistentes.length > 0 && !grupoEditandoOriginal && (
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    Dica: para incluir <strong className="text-slate-200">{empresaInicial.cd_empresa} - {empresaInicial.nome_empresa}</strong> em um dono já cadastrado, basta clicar no nome dele na lista ao lado.
                  </p>
                )}
              </div>

              {/* Resumo das empresas selecionadas */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Empresas Vinculadas ({empresasSelecionadasObj.length})
                  </span>
                  {empresasSelecionadasObj.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelecionadasIds([])}
                      className="text-[11px] text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                    >
                      Limpar seleção
                    </button>
                  )}
                </div>
                {empresasSelecionadasObj.length === 0 ? (
                  <div className="text-xs text-slate-500 bg-slate-900/50 border border-dashed border-slate-800 rounded-lg px-3 py-2">
                    Marque abaixo todas as empresas que pertencem a este dono.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto custom-scrollbar">
                    {empresasSelecionadasObj.map(emp => (
                      <span
                        key={emp.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-brand-500/15 border border-brand-500/35 text-brand-200 text-xs font-semibold"
                      >
                        <span className="font-mono text-brand-400">{emp.cd_empresa}</span>
                        <span className="truncate max-w-[170px]">{emp.nome_empresa}</span>
                        <button
                          type="button"
                          onClick={() => toggleEmpresa(emp.id)}
                          className="text-brand-300/70 hover:text-white cursor-pointer"
                          title="Remover do vínculo"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {empresasTransferidas.length > 0 && (
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {empresasTransferidas.length === 1
                      ? `A empresa ${empresasTransferidas[0].cd_empresa} (${empresasTransferidas[0].nome_empresa}) já está vinculada a "${empresasTransferidas[0].grupo_dono}" e será movida para este dono ao salvar.`
                      : `${empresasTransferidas.length} empresas selecionadas pertencem a outro dono e serão transferidas para este grupo ao salvar.`}
                  </span>
                </div>
              )}

              {/* Busca na lista de empresas */}
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={buscaEmpresa}
                  onChange={e => setBuscaEmpresa(e.target.value)}
                  placeholder="Filtrar empresas por CD, nome ou grupo atual..."
                  className="input-field pl-9 w-full py-2 text-xs"
                />
              </div>
            </div>

            {/* Lista clicável de todas as empresas */}
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 custom-scrollbar">
              {empresasFiltradas.map(emp => {
                const marcada = selecionadasIds.includes(emp.id)
                const outroGrupo = emp.grupo_dono && emp.grupo_dono !== grupoEditandoOriginal ? emp.grupo_dono : null
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => toggleEmpresa(emp.id)}
                    className={clsx(
                      'w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer',
                      marcada
                        ? 'bg-brand-500/15 border-brand-500/50 text-white'
                        : 'bg-slate-900/40 border-slate-800/90 text-slate-300 hover:bg-slate-800/60 hover:border-slate-700'
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={clsx(
                        'w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                        marcada
                          ? 'bg-brand-500 border-brand-400 text-white'
                          : 'border-slate-600 bg-slate-900'
                      )}>
                        {marcada && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <span className="font-mono text-xs font-bold text-blue-400 shrink-0">
                        {emp.cd_empresa}
                      </span>
                      <span className="text-xs font-semibold truncate">
                        {emp.nome_empresa}
                      </span>
                      {emp.ativo === false && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30 shrink-0">
                          INATIVA
                        </span>
                      )}
                    </div>

                    {outroGrupo && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 shrink-0 truncate max-w-[140px]">
                        Atual: {outroGrupo}
                      </span>
                    )}
                  </button>
                )
              })}

              {empresasFiltradas.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-500">
                  Nenhuma empresa encontrada para "{buscaEmpresa}".
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            {grupoEditandoOriginal && (
              <button
                type="button"
                disabled={salvando}
                onClick={handleDesvincularGrupoInteiro}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Unlink className="w-3.5 h-3.5" />
                Desvincular grupo inteiro
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={salvando}
              className="btn-secondary text-sm"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSalvar}
              disabled={salvando}
              className="btn-primary flex items-center gap-2 text-sm disabled:opacity-50"
            >
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{salvando ? 'Salvando...' : 'Salvar Vínculo'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
