import React, { useMemo } from 'react'
import clsx from 'clsx'
import { isReadOnlyUser } from '../lib/auth'
import { Users, Blocks, Pencil, Trash2, CheckCircle2, XCircle, Link2 } from 'lucide-react'
import { corDoGrupoLeo } from './VincularEmpresasLeoModal'

export interface LeoEmpresa {
  id: string
  cd_empresa: string
  nome_empresa: string
  tipo: string
  ativo: boolean
  has_usuarios: boolean
  has_modulos: boolean
  senha_padrao: string
  grupo_dono: string | null
}

interface LeoMadeirasTableProps {
  empresas: LeoEmpresa[]
  todasEmpresas: LeoEmpresa[]
  agruparPorDono?: boolean
  onOpenUsuarios: (empresaId: string, nomeEmpresa: string) => void
  onOpenModulos: (empresaId: string, nomeEmpresa: string) => void
  onEdit: (empresa: LeoEmpresa) => void
  onDelete: (empresaId: string, nomeEmpresa: string) => void
  onToggleAtivo: (empresaId: string, novoAtivo: boolean) => void
  onVincular: (empresa?: LeoEmpresa, grupo?: string) => void
}

export function LeoMadeirasTable({
  empresas,
  todasEmpresas,
  agruparPorDono = false,
  onOpenUsuarios,
  onOpenModulos,
  onEdit,
  onDelete,
  onToggleAtivo,
  onVincular,
}: LeoMadeirasTableProps) {
  const readOnly = isReadOnlyUser()

  // Mapa completo: grupo_dono -> todas as empresas daquele dono (para contagem e tooltip reais mesmo durante busca)
  const empresasPorGrupo = useMemo(() => {
    const map = new Map<string, LeoEmpresa[]>()
    for (const e of todasEmpresas) {
      const g = (e.grupo_dono || '').trim()
      if (!g) continue
      const lista = map.get(g) || []
      lista.push(e)
      map.set(g, lista)
    }
    for (const lista of map.values()) {
      lista.sort((a, b) => a.cd_empresa.localeCompare(b.cd_empresa))
    }
    return map
  }, [todasEmpresas])

  // Seções agrupadas quando agruparPorDono está ativo
  const secoesAgrupadas = useMemo(() => {
    if (!agruparPorDono) return null
    const map = new Map<string, LeoEmpresa[]>()
    const semGrupo: LeoEmpresa[] = []

    for (const emp of empresas) {
      const g = (emp.grupo_dono || '').trim()
      if (g) {
        const lista = map.get(g) || []
        lista.push(emp)
        map.set(g, lista)
      } else {
        semGrupo.push(emp)
      }
    }

    const grupos = Array.from(map.entries())
      .map(([nome, lista]) => ({
        nome,
        empresas: lista.sort((a, b) => a.cd_empresa.localeCompare(b.cd_empresa)),
      }))
      .sort((a, b) => b.empresas.length - a.empresas.length || a.nome.localeCompare(b.nome, 'pt-BR'))

    return { grupos, semGrupo }
  }, [empresas, agruparPorDono])

  const renderLinhaEmpresa = (emp: LeoEmpresa) => {
    const isAtivo = emp.ativo !== false
    const grupo = (emp.grupo_dono || '').trim()
    const irmas = grupo ? (empresasPorGrupo.get(grupo) || []) : []
    const cor = grupo ? corDoGrupoLeo(grupo) : null
    const tooltipGrupo = irmas.length > 0
      ? `Empresas do mesmo dono (${grupo}):\n${irmas.map(i => `• ${i.cd_empresa} - ${i.nome_empresa}${i.ativo === false ? ' (Inativa)' : ''}`).join('\n')}`
      : undefined

    return (
      <tr
        key={emp.id}
        className="border-b border-slate-800 hover:bg-slate-800/50 transition-colors"
      >
        <td className="px-4 py-2 font-medium text-blue-400 whitespace-nowrap">
          {emp.cd_empresa}
        </td>
        <td className="px-4 py-2 font-semibold text-slate-100">
          {emp.nome_empresa}
        </td>

        {/* Coluna DONO / VÍNCULO */}
        <td className="px-4 py-2">
          {grupo && cor ? (
            <button
              type="button"
              disabled={readOnly}
              onClick={() => !readOnly && onVincular(emp, grupo)}
              title={tooltipGrupo}
              className={clsx(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all max-w-[230px]',
                cor.badge,
                readOnly ? 'cursor-default' : 'cursor-pointer'
              )}
            >
              <Link2 className="w-3 h-3 shrink-0" />
              <span className="truncate">{grupo}</span>
              {irmas.length > 1 && (
                <span className="px-1.5 py-0.2 rounded-full bg-black/25 text-[10px] font-mono font-bold shrink-0">
                  {irmas.length}
                </span>
              )}
            </button>
          ) : !readOnly ? (
            <button
              type="button"
              onClick={() => onVincular(emp)}
              title="Vincular esta empresa a um dono / outras empresas"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-500 hover:text-slate-200 hover:bg-slate-800 border border-transparent hover:border-slate-700 transition-colors cursor-pointer"
            >
              <Link2 className="w-3 h-3" />
              <span>Vincular</span>
            </button>
          ) : (
            <span className="text-slate-600 text-xs">-</span>
          )}
        </td>

        <td className="px-4 py-2 text-center">
          <span className="px-2.5 py-0.5 rounded text-xs font-medium inline-flex items-center bg-orange-900/30 text-orange-400 border border-orange-800/50">
            {emp.tipo}
          </span>
        </td>

        {/* Column ATIVO (SIM / NÃO toggle badge) */}
        <td className="px-4 py-2 text-center">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => onToggleAtivo(emp.id, !isAtivo)}
            className={clsx(
              "px-2.5 py-0.5 rounded text-xs font-bold transition-all inline-flex items-center gap-1 border shadow-sm",
              readOnly ? "cursor-default opacity-90" : "cursor-pointer",
              isAtivo
                ? "bg-green-500/10 text-green-400 border-green-500/30 hover:bg-green-500/20"
                : "bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500/20"
            )}
            title={readOnly ? `Status: ${isAtivo ? 'ATIVO' : 'INATIVO'}` : `Clique para alterar para ${isAtivo ? 'NÃO' : 'SIM'}`}
          >
            {isAtivo ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-green-400" />
                <span>SIM</span>
              </>
            ) : (
              <>
                <XCircle className="w-3 h-3 text-red-400" />
                <span>NÃO</span>
              </>
            )}
          </button>
        </td>

        <td className="px-4 py-2 text-center">
          <button
            onClick={() => onOpenUsuarios(emp.id, emp.nome_empresa)}
            className={clsx(
              "p-1.5 rounded transition-colors inline-flex cursor-pointer",
              emp.has_usuarios
                ? "bg-brand-500/10 text-brand-400 hover:bg-brand-500/20"
                : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            )}
            title="Gerenciar Usuários"
          >
            <Users className="w-4 h-4" />
          </button>
        </td>

        <td className="px-4 py-2 text-center">
          <button
            onClick={() => onOpenModulos(emp.id, emp.nome_empresa)}
            className={clsx(
              "p-1.5 rounded transition-colors inline-flex cursor-pointer",
              emp.has_modulos
                ? "bg-blue-500/10 text-blue-400 hover:bg-blue-500/20"
                : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            )}
            title="Gerenciar Módulos"
          >
            <Blocks className="w-4 h-4" />
          </button>
        </td>

        <td className="px-4 py-2 text-slate-400 font-mono text-xs">
          {emp.senha_padrao || '-'}
        </td>

        <td className="px-4 py-2 text-center whitespace-nowrap space-x-2">
          {!readOnly ? (
            <>
              <button
                onClick={() => onEdit(emp)}
                className="p-1.5 bg-slate-800 text-slate-300 hover:text-emerald-400 hover:bg-slate-700 rounded transition-colors inline-flex cursor-pointer"
                title="Editar Empresa"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                onClick={() => onDelete(emp.id, emp.nome_empresa)}
                className="p-1.5 bg-slate-800 text-slate-300 hover:text-red-400 hover:bg-slate-700 rounded transition-colors inline-flex cursor-pointer"
                title="Excluir Empresa"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          ) : (
            <span className="text-slate-600">-</span>
          )}
        </td>
      </tr>
    )
  }

  return (
    <div className="card overflow-y-auto p-0 flex-1">
      <table className="w-full text-sm text-left text-slate-300">
        <thead className="text-xs uppercase bg-slate-800 text-slate-400 sticky top-0 z-10 shadow-sm border-b border-slate-700">
          <tr>
            <th className="px-4 py-3 font-semibold">CD_EMPRESA</th>
            <th className="px-4 py-3 font-semibold">EMPRESA</th>
            <th className="px-4 py-3 font-semibold">DONO / VÍNCULO</th>
            <th className="px-4 py-3 font-semibold text-center">TIPO</th>
            <th className="px-4 py-3 font-semibold text-center">ATIVO</th>
            <th className="px-4 py-3 font-semibold text-center">USUÁRIOS</th>
            <th className="px-4 py-3 font-semibold text-center">MÓDULOS</th>
            <th className="px-4 py-3 font-semibold">SENHA</th>
            <th className="px-4 py-3 font-semibold text-center">AÇÕES</th>
          </tr>
        </thead>
        <tbody>
          {secoesAgrupadas ? (
            <>
              {secoesAgrupadas.grupos.map(g => {
                const cor = corDoGrupoLeo(g.nome)
                return (
                  <React.Fragment key={`grp-${g.nome}`}>
                    <tr className="bg-slate-900/80 border-b border-slate-700/80">
                      <td colSpan={9} className="px-4 py-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={clsx('w-2.5 h-2.5 rounded-full shrink-0', cor.dot)} />
                            <span className="text-xs font-bold text-white uppercase tracking-wide truncate">
                              Dono / Grupo: {g.nome}
                            </span>
                            <span className={clsx('text-[10px] font-bold px-2 py-0.5 rounded-full border', cor.header)}>
                              {g.empresas.length} {g.empresas.length === 1 ? 'empresa' : 'empresas'}
                            </span>
                          </div>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => onVincular(undefined, g.nome)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors cursor-pointer shrink-0"
                            >
                              <Link2 className="w-3 h-3" />
                              Gerenciar vínculo
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {g.empresas.map(renderLinhaEmpresa)}
                  </React.Fragment>
                )
              })}

              {secoesAgrupadas.semGrupo.length > 0 && (
                <>
                  <tr className="bg-slate-900/60 border-b border-slate-800">
                    <td colSpan={9} className="px-4 py-2">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wide">
                        Empresas sem vínculo ({secoesAgrupadas.semGrupo.length})
                      </span>
                    </td>
                  </tr>
                  {secoesAgrupadas.semGrupo.map(renderLinhaEmpresa)}
                </>
              )}
            </>
          ) : (
            empresas.map(renderLinhaEmpresa)
          )}

          {empresas.length === 0 && (
            <tr>
              <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                Nenhuma empresa encontrada na base Léo Madeiras.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
