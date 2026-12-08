import type { BaseMantran } from '../data/mockBases'
import { isReadOnlyUser } from '../lib/auth'
import clsx from 'clsx'
import { Users, Blocks, Pencil, Trash2, Eye, Paperclip, Globe, Building2 } from 'lucide-react'

interface ClientesTableProps {
  clientes: BaseMantran[]
  mantranWebIds?: Set<string>
  cnpjsCountByBase?: Record<string, number>
  onOpenCnpjs: (baseNome: string, empresaNome: string) => void
  onOpenUsuarios: (clienteDbId: string, clienteNome: string, baseId: string) => void
  onOpenModulos: (clienteDbId: string, clienteNome: string, clienteTipo?: string) => void
  onEdit: (cliente: BaseMantran) => void
  onDelete: (clienteDbId: string, baseId: string, empresa: string) => void
  onVisualizarAditivo?: (cliente: BaseMantran) => void
}

export function ClientesTable({ clientes, mantranWebIds, cnpjsCountByBase, onOpenCnpjs, onOpenUsuarios, onOpenModulos, onEdit, onDelete, onVisualizarAditivo }: ClientesTableProps) {
  
  const getBadgeStyle = (col: string, value: string) => {
    if (!value) return ''
    
    if (col === 'tipo') {
      if (value === 'SHOPEE') return 'bg-green-900/30 text-green-400 border border-green-800/50'
      if (value === 'NORMAL') return 'bg-blue-900/30 text-blue-400 border border-blue-800/50'
      if (value === 'COMMERSYS') return 'bg-purple-900/30 text-purple-400 border border-purple-800/50'
      if (value === 'LEO' || value === 'LEO_MADEIRAS') return 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
      if (value === 'TESTE') return 'bg-amber-900/30 text-amber-400 border border-amber-800/50'
    }
    
    if (value === 'OK') {
      if (col === 'ts') return 'bg-purple-900/30 text-purple-400 border border-purple-800/50'
      if (col === 'servico') return 'bg-red-900/30 text-red-400 border border-red-800/50'
      if (col === 'lic') return 'bg-emerald-900/30 text-emerald-400 border border-emerald-800/50'
      return 'bg-slate-800 text-slate-300 border border-slate-700'
    }
    
    if (value === 'NOK') {
      return 'bg-slate-800 text-slate-500 border border-slate-700'
    }

    return 'bg-slate-800 text-slate-300 border border-slate-700'
  }

  return (
    <div className="card overflow-y-auto p-0 flex-1">
      <table className="w-full text-sm text-left text-slate-300">
        <thead className="text-xs uppercase bg-slate-800 text-slate-400 sticky top-0 z-10 shadow-sm border-b border-slate-700">
          <tr>
            <th className="px-4 py-3 font-semibold">BASES</th>
            <th className="px-4 py-3 font-semibold">EMPRESA</th>
            <th className="px-2 py-3 font-semibold text-center w-16">CNPJ</th>
            <th className="px-4 py-3 font-semibold text-center">TIPO</th>
            <th className="px-4 py-3 font-semibold text-center">USUÁRIOS</th>
            <th className="px-4 py-3 font-semibold text-center">MÓDULOS</th>
            <th className="px-4 py-3 font-semibold">SENHA</th>
            <th className="px-4 py-3 font-semibold text-center">ADITIVO</th>
            <th className="px-4 py-3 font-semibold text-center">AÇÕES</th>
          </tr>
        </thead>
        <tbody>
          {clientes.map((cliente) => (
            <tr 
              key={cliente.id} 
              className={clsx(
                "border-b border-slate-800 hover:bg-slate-800/50 transition-colors",
                !cliente.empresa && "bg-slate-900/30" // Destaca linhas vazias sutilmente
              )}
            >
              <td className="px-4 py-2 font-medium text-blue-400 whitespace-nowrap">
                {cliente.id}
              </td>
              <td className="px-4 py-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={clsx("font-semibold", cliente.empresa === 'GRAN MILAN' ? 'text-red-500' : 'text-slate-100')}>
                    {cliente.empresa}
                  </span>
                  {cliente.clienteDbId && mantranWebIds?.has(cliente.clienteDbId) && (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0 shadow-sm"
                      title="Cliente migrado para o MantranWeb"
                    >
                      <Globe className="w-2.5 h-2.5" /> MantranWeb
                    </span>
                  )}
                </div>
              </td>

              {/* Coluna compacta CNPJ / Agency ID */}
              <td className="px-2 py-2 text-center whitespace-nowrap">
                {(() => {
                  const qtd = cnpjsCountByBase?.[cliente.id] || 0
                  return (
                    <button
                      type="button"
                      onClick={() => onOpenCnpjs(cliente.id, cliente.empresa || '')}
                      title={
                        qtd > 0
                          ? `${qtd} CNPJ(s) vinculado(s) a ${cliente.id} — clique para ver CNPJs e Agency ID`
                          : `Ver ou cadastrar CNPJs e Agency ID de ${cliente.id}`
                      }
                      className={clsx(
                        "px-2 py-1 rounded text-xs font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer border",
                        qtd > 0
                          ? "bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20"
                          : "bg-slate-800/80 text-slate-400 border-slate-700/70 hover:text-amber-300 hover:bg-slate-700"
                      )}
                    >
                      <Building2 className="w-3.5 h-3.5 shrink-0" />
                      {qtd > 0 && <span className="font-mono text-[11px] leading-none">{qtd}</span>}
                    </button>
                  )
                })()}
              </td>
              
              {['tipo'].map((col) => {
                const val = cliente[col as keyof BaseMantran]
                return (
                  <td key={col} className="px-4 py-2 text-center">
                    {val ? (
                      <span className={clsx("px-2.5 py-0.5 rounded text-xs font-medium inline-flex items-center", getBadgeStyle(col, val as string))}>
                        {val}
                        <svg className="w-3 h-3 ml-1 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
                      </span>
                    ) : (
                      <span className="text-slate-600">-</span>
                    )}
                  </td>
                )
              })}
              
              <td className="px-4 py-2 text-center">
                {cliente.empresa && cliente.clienteDbId ? (
                  <button 
                    onClick={() => onOpenUsuarios(cliente.clienteDbId!, cliente.empresa, cliente.id)}
                    className="p-1.5 bg-slate-800 text-slate-300 hover:text-brand-400 hover:bg-slate-700 rounded transition-colors inline-flex"
                    title="Gerenciar Usuários"
                  >
                    <Users className="w-4 h-4" />
                  </button>
                ) : <span className="text-slate-600">-</span>}
              </td>

              <td className="px-4 py-2 text-center">
                {cliente.empresa && cliente.clienteDbId ? (
                  <button 
                    onClick={() => onOpenModulos(cliente.clienteDbId!, cliente.empresa, cliente.tipo)}
                    className="p-1.5 bg-slate-800 text-slate-300 hover:text-blue-400 hover:bg-slate-700 rounded transition-colors inline-flex"
                    title="Gerenciar Módulos"
                  >
                    <Blocks className="w-4 h-4" />
                  </button>
                ) : <span className="text-slate-600">-</span>}
              </td>
              
              <td className="px-4 py-2 text-slate-400 font-mono text-xs">
                {cliente.senha}
              </td>

              <td className="px-4 py-2 text-center">
                {cliente.empresa && cliente.clienteDbId ? (
                  cliente.possui_aditivo ? (
                    <button
                      type="button"
                      onClick={() => onVisualizarAditivo?.(cliente)}
                      className="px-2 py-0.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 text-xs font-semibold rounded border border-emerald-500/30 inline-flex items-center gap-1 transition-colors cursor-pointer"
                      title={cliente.arquivo_aditivo_nome ? `Anexo: ${cliente.arquivo_aditivo_nome} (Clique para baixar/visualizar)` : "Visualizar / Baixar Aditivo Contratual"}
                    >
                      <span>SIM</span>
                      {cliente.arquivo_aditivo_nome ? (
                        <Paperclip className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Eye className="w-3 h-3 text-emerald-300" />
                      )}
                    </button>
                  ) : (
                    <span className="px-2 py-0.5 bg-slate-800/50 text-slate-500 text-xs font-medium rounded border border-slate-700/50">NÃO</span>
                  )
                ) : <span className="text-slate-600">-</span>}
              </td>

              <td className="px-4 py-2 text-center whitespace-nowrap space-x-2">
                {cliente.empresa && cliente.clienteDbId && !isReadOnlyUser() ? (
                  <>
                    <button 
                      onClick={() => onEdit(cliente)}
                      className="p-1.5 bg-slate-800 text-slate-300 hover:text-emerald-400 hover:bg-slate-700 rounded transition-colors inline-flex"
                      title="Editar Cliente"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => onDelete(cliente.clienteDbId!, cliente.id, cliente.empresa)}
                      className="p-1.5 bg-slate-800 text-slate-300 hover:text-red-400 hover:bg-slate-700 rounded transition-colors inline-flex"
                      title="Excluir Cliente (Limpar Base)"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                ) : <span className="text-slate-600">-</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
