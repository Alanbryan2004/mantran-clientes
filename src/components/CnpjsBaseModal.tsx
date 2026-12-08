import { useState, useEffect, useMemo } from 'react'
import { X, Building2, Plus, Trash2, Copy, Check, Save, Search, Loader2, AlertCircle } from 'lucide-react'
import clsx from 'clsx'
import { api, type BaseCnpj } from '../lib/api'
import { formatarCnpj, cnpjValido } from '../lib/cnpj'
import { isReadOnlyUser } from '../lib/auth'

interface CnpjsBaseModalProps {
  isOpen: boolean
  onClose: () => void
  baseNome: string
  empresaNome: string
  onChanged?: () => void
}

export function CnpjsBaseModal({
  isOpen,
  onClose,
  baseNome,
  empresaNome,
  onChanged,
}: CnpjsBaseModalProps) {
  const readOnly = isReadOnlyUser()

  const [itens, setItens] = useState<BaseCnpj[]>([])
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')

  // Novo CNPJ
  const [novoCnpj, setNovoCnpj] = useState('')
  const [novoAgencyId, setNovoAgencyId] = useState('')
  const [novoAtivo, setNovoAtivo] = useState(true)
  const [adicionando, setAdicionando] = useState(false)

  // Edição inline de Agency ID e flag Ativo por registro
  const [agencyDrafts, setAgencyDrafts] = useState<Record<string, string>>({})
  const [salvandoId, setSalvandoId] = useState<string | null>(null)
  const [alternandoAtivoId, setAlternandoAtivoId] = useState<string | null>(null)
  const [salvoId, setSalvoId] = useState<string | null>(null)
  const [copiadoKey, setCopiadoKey] = useState<string | null>(null)

  const carregar = async () => {
    if (!baseNome) return
    setLoading(true)
    setErro('')
    try {
      const lista = await api.getCnpjsByBase(baseNome)
      setItens(lista)
      const drafts: Record<string, string> = {}
      lista.forEach(it => { drafts[it.id] = it.agency_id || '' })
      setAgencyDrafts(drafts)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os CNPJs desta base.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isOpen && baseNome) {
      setBusca('')
      setNovoCnpj('')
      setNovoAgencyId('')
      setNovoAtivo(true)
      setErro('')
      carregar()
    }
  }, [isOpen, baseNome])

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return itens
    const qDigits = q.replace(/\D/g, '')
    return itens.filter(it => {
      const cnpjFmt = formatarCnpj(it.cnpj).toLowerCase()
      const agency = (it.agency_id || '').toLowerCase()
      return (
        cnpjFmt.includes(q) ||
        (qDigits && it.cnpj.includes(qDigits)) ||
        agency.includes(q)
      )
    })
  }, [itens, busca])

  const copiar = (key: string, texto: string) => {
    if (!texto) return
    navigator.clipboard?.writeText(texto).catch(() => {})
    setCopiadoKey(key)
    setTimeout(() => setCopiadoKey(prev => (prev === key ? null : prev)), 1800)
  }

  const handleAdicionar = async (e: React.FormEvent) => {
    e.preventDefault()
    setErro('')
    const digitos = novoCnpj.replace(/\D/g, '')
    if (digitos.length !== 14) {
      setErro('Informe os 14 dígitos do CNPJ.')
      return
    }
    if (!cnpjValido(digitos)) {
      const continuar = window.confirm(
        `O CNPJ ${formatarCnpj(digitos)} está com dígito verificador inválido. Deseja cadastrar mesmo assim?`
      )
      if (!continuar) return
    }

    setAdicionando(true)
    try {
      const criado = await api.insertBaseCnpj({
        nome_base: baseNome,
        cnpj: digitos,
        agency_id: novoAgencyId.trim() || null,
        ativo: novoAtivo,
      })
      setItens(prev =>
        [...prev, criado].sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.cnpj.localeCompare(b.cnpj))
      )
      setAgencyDrafts(prev => ({ ...prev, [criado.id]: criado.agency_id || '' }))
      setNovoCnpj('')
      setNovoAgencyId('')
      setNovoAtivo(true)
      onChanged?.()
    } catch (err: any) {
      setErro(err?.message || 'Erro ao adicionar CNPJ.')
    } finally {
      setAdicionando(false)
    }
  }

  const handleSalvarAgency = async (item: BaseCnpj) => {
    const novoValor = (agencyDrafts[item.id] ?? '').trim()
    const atual = (item.agency_id || '').trim()
    if (novoValor === atual) return

    setErro('')
    setSalvandoId(item.id)
    try {
      const atualizado = await api.updateBaseCnpj(item.id, { agency_id: novoValor || null })
      setItens(prev => prev.map(x => (x.id === item.id ? atualizado : x)))
      setAgencyDrafts(prev => ({ ...prev, [item.id]: atualizado.agency_id || '' }))
      setSalvoId(item.id)
      setTimeout(() => setSalvoId(prev => (prev === item.id ? null : prev)), 2000)
      onChanged?.()
    } catch (err: any) {
      setErro(err?.message || 'Erro ao salvar Agency ID.')
    } finally {
      setSalvandoId(null)
    }
  }

  const handleToggleAtivo = async (item: BaseCnpj) => {
    if (readOnly || alternandoAtivoId === item.id) return
    const proximo = !item.ativo
    setErro('')
    setAlternandoAtivoId(item.id)
    try {
      const atualizado = await api.updateBaseCnpj(item.id, { ativo: proximo })
      setItens(prev => prev.map(x => (x.id === item.id ? atualizado : x)))
      onChanged?.()
    } catch (err: any) {
      setErro(err?.message || 'Erro ao atualizar status Ativo do CNPJ.')
    } finally {
      setAlternandoAtivoId(null)
    }
  }

  const handleExcluir = async (item: BaseCnpj) => {
    if (!window.confirm(`Remover o CNPJ ${formatarCnpj(item.cnpj)} da base ${baseNome}?`)) return
    setErro('')
    try {
      await api.deleteBaseCnpj(item.id)
      setItens(prev => prev.filter(x => x.id !== item.id))
      onChanged?.()
    } catch (err: any) {
      setErro(err?.message || 'Erro ao remover CNPJ.')
    }
  }

  if (!isOpen) return null

  const totalAtivos = itens.filter(i => i.ativo).length
  const totalInativos = itens.length - totalAtivos

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-dark-card border border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-900/60 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-white truncate">
                  CNPJs e Agency ID
                </h2>
                <span className="px-2 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-300 font-mono text-xs font-bold">
                  {baseNome}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-bold">
                  {itens.length} {itens.length === 1 ? 'CNPJ' : 'CNPJs'}
                </span>
                {itens.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                    {totalAtivos} {totalAtivos === 1 ? 'ativo' : 'ativos'}
                  </span>
                )}
                {totalInativos > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 text-[11px] font-semibold">
                    {totalInativos} {totalInativos === 1 ? 'inativo' : 'inativos'}
                  </span>
                )}
              </div>
              {empresaNome && (
                <p className="text-xs text-slate-400 truncate mt-0.5">{empresaNome}</p>
              )}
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
        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {erro && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          {/* Formulário rápido para adicionar novo CNPJ + Agency ID */}
          {!readOnly && (
            <form
              onSubmit={handleAdicionar}
              className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Novo CNPJ
                </label>
                <input
                  type="text"
                  value={novoCnpj}
                  onChange={e => setNovoCnpj(formatarCnpj(e.target.value))}
                  placeholder="00.000.000/0000-00"
                  maxLength={18}
                  className="input-field w-full py-1.5 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Agency ID (Opcional)
                </label>
                <input
                  type="text"
                  value={novoAgencyId}
                  onChange={e => setNovoAgencyId(e.target.value)}
                  placeholder="Ex: 12345"
                  className="input-field w-full py-1.5 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2 flex items-center h-[34px]">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={novoAtivo}
                    onChange={e => setNovoAtivo(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-600 bg-slate-800 accent-emerald-500 cursor-pointer"
                  />
                  <span>Ativo</span>
                </label>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={adicionando}
                  className="btn-primary w-full py-1.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {adicionando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>Adicionar</span>
                </button>
              </div>
            </form>
          )}

          {/* Busca interna quando há vários CNPJs */}
          {itens.length > 5 && (
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Filtrar por CNPJ ou Agency ID..."
                className="input-field pl-9 w-full py-1.5 text-xs"
              />
            </div>
          )}

          {/* Lista de CNPJs */}
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando CNPJs...
            </div>
          ) : filtrados.length === 0 ? (
            <div className="py-10 text-center text-slate-500 text-xs bg-slate-900/40 rounded-xl border border-dashed border-slate-800">
              {itens.length === 0
                ? 'Nenhum CNPJ cadastrado para esta base ainda.'
                : `Nenhum CNPJ encontrado para "${busca}".`}
            </div>
          ) : (
            <div className="border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-xs text-left text-slate-300">
                <thead className="bg-slate-900/90 text-[11px] uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">CNPJ</th>
                    <th className="px-3.5 py-2.5 font-semibold">Agency ID</th>
                    <th className="px-3 py-2.5 font-semibold text-center w-24">Ativo</th>
                    {!readOnly && <th className="px-3 py-2.5 font-semibold text-right w-16">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filtrados.map(item => {
                    const cnpjFmt = formatarCnpj(item.cnpj)
                    const draft = agencyDrafts[item.id] ?? ''
                    const mudou = draft.trim() !== (item.agency_id || '').trim()
                    const salvando = salvandoId === item.id
                    const salvo = salvoId === item.id
                    const alternando = alternandoAtivoId === item.id
                    return (
                      <tr
                        key={item.id}
                        className={clsx(
                          'hover:bg-slate-800/40 transition-colors',
                          !item.ativo && 'opacity-65'
                        )}
                      >
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-100">{cnpjFmt}</span>
                            <button
                              type="button"
                              onClick={() => copiar(`cnpj-${item.id}`, item.cnpj)}
                              title="Copiar CNPJ (somente números)"
                              className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700/70 transition-colors cursor-pointer"
                            >
                              {copiadoKey === `cnpj-${item.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>

                        <td className="px-3.5 py-2">
                          {readOnly ? (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-slate-200">{item.agency_id || '—'}</span>
                              {item.agency_id && (
                                <button
                                  type="button"
                                  onClick={() => copiar(`ag-${item.id}`, item.agency_id || '')}
                                  title="Copiar Agency ID"
                                  className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700/70 transition-colors cursor-pointer"
                                >
                                  {copiadoKey === `ag-${item.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={draft}
                                onChange={e => setAgencyDrafts(prev => ({ ...prev, [item.id]: e.target.value }))}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    handleSalvarAgency(item)
                                  }
                                }}
                                placeholder="Informar Agency ID..."
                                className={clsx(
                                  'input-field py-1 px-2.5 text-xs font-mono w-full max-w-[215px]',
                                  mudou && 'border-amber-500/60 focus:border-amber-400'
                                )}
                              />
                              {mudou && (
                                <button
                                  type="button"
                                  disabled={salvando}
                                  onClick={() => handleSalvarAgency(item)}
                                  title="Salvar Agency ID"
                                  className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  {salvando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                                  Salvar
                                </button>
                              )}
                              {!mudou && salvo && (
                                <span className="text-[11px] font-bold text-emerald-400 inline-flex items-center gap-0.5 shrink-0">
                                  <Check className="w-3.5 h-3.5" /> Salvo
                                </span>
                              )}
                              {!mudou && !salvo && item.agency_id && (
                                <button
                                  type="button"
                                  onClick={() => copiar(`ag-${item.id}`, item.agency_id || '')}
                                  title="Copiar Agency ID"
                                  className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700/70 transition-colors cursor-pointer shrink-0"
                                >
                                  {copiadoKey === `ag-${item.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            disabled={readOnly || alternando}
                            onClick={() => handleToggleAtivo(item)}
                            title={readOnly ? (item.ativo ? 'Ativo' : 'Inativo') : (item.ativo ? 'Clique para desmarcar Ativo' : 'Clique para marcar como Ativo')}
                            className={clsx(
                              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors',
                              item.ativo
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                                : 'bg-slate-800/90 border-slate-700 text-slate-400 hover:bg-slate-700/80 hover:text-slate-200',
                              readOnly ? 'cursor-default' : 'cursor-pointer',
                              alternando && 'opacity-50'
                            )}
                          >
                            {alternando ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <span
                                className={clsx(
                                  'w-2 h-2 rounded-full',
                                  item.ativo ? 'bg-emerald-400' : 'bg-slate-500'
                                )}
                              />
                            )}
                            <span>{item.ativo ? 'Ativo' : 'Inativo'}</span>
                          </button>
                        </td>

                        {!readOnly && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleExcluir(item)}
                              title="Remover CNPJ desta base"
                              className="p-1.5 rounded bg-slate-800/80 text-slate-400 hover:text-red-400 hover:bg-slate-700 transition-colors inline-flex cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3 border-t border-slate-800 bg-slate-900/50 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-slate-500">
            Dica: pressione <strong className="text-slate-300">Enter</strong> ou clique em Salvar (múltiplos Agency IDs separados por vírgula). Clientes Shopee sincronizam com o projeto <strong className="text-slate-300">Shopee 4PL</strong>.
          </span>
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-1.5 px-4">
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
