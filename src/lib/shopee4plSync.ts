import { supabase } from './supabase'
import { parsePipeValues } from './pipeValues'

export function isProjetoShopee4PL(nome?: string | null): boolean {
  const n = (nome || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  return n.includes('shopee') && n.includes('4pl')
}

export function isColunaAgency(col: { nome?: string; tipo?: string }): boolean {
  const nome = (col.nome || '').toLowerCase()
  const tipo = (col.tipo || '').toUpperCase()
  return nome.includes('agency') || tipo === 'TEXTO_MULTI'
}

export function isColunaCnpj(col: { nome?: string }): boolean {
  return (col.nome || '').toLowerCase().includes('cnpj')
}

export function parseAgencyList(agencyStr?: string | null): string[] {
  if (!agencyStr) return []
  const parts = String(agencyStr)
    .split(/[,;|]+/)
    .map(s => s.trim())
    .filter(Boolean)
  const unique: string[] = []
  for (const p of parts) {
    if (!unique.includes(p)) unique.push(p)
  }
  return unique
}

const onlyDigits = (v?: string | null) => String(v || '').replace(/\D/g, '')

interface Shopee4PLContext {
  projetoId: string
  colunas: Array<{ id: string; nome: string; tipo: string }>
  agencyCol: { id: string; nome: string; tipo: string }
  cnpjCol: { id: string; nome: string; tipo: string }
}

async function getShopee4PLContext(): Promise<Shopee4PLContext | null> {
  const { data: projetos, error: errProj } = await supabase
    .from('projetos')
    .select('id, nome, status')

  if (errProj || !projetos) return null

  const proj4pl = projetos.find(p => isProjetoShopee4PL(p.nome))
  if (!proj4pl) return null

  const { data: colunas, error: errCols } = await supabase
    .from('projeto_colunas')
    .select('id, nome, tipo, ordem')
    .eq('projeto_id', proj4pl.id)
    .order('ordem', { ascending: true })

  if (errCols || !colunas || colunas.length === 0) return null

  const agencyCol = colunas.find(c => isColunaAgency(c))
  const cnpjCol = colunas.find(c => isColunaCnpj(c))
  if (!agencyCol || !cnpjCol) return null

  return {
    projetoId: proj4pl.id,
    colunas,
    agencyCol,
    cnpjCol,
  }
}

async function getBaseComClienteShopee(
  filtro: { nomeBase?: string; baseId?: string }
): Promise<{ id: string; nome_base: string; tipo: string } | null> {
  let query = supabase
    .from('bases')
    .select('id, nome_base, cliente_id, clientes(id, tipo)')

  if (filtro.baseId) {
    query = query.eq('id', filtro.baseId)
  } else if (filtro.nomeBase) {
    query = query.eq('nome_base', filtro.nomeBase)
  } else {
    return null
  }

  const { data, error } = await query.maybeSingle()
  if (error || !data || !data.cliente_id) return null

  const cli = Array.isArray((data as any).clientes)
    ? (data as any).clientes[0]
    : (data as any).clientes

  const tipo = String(cli?.tipo || '').toUpperCase()
  if (tipo !== 'SHOPEE') return null

  return {
    id: data.id,
    nome_base: data.nome_base,
    tipo,
  }
}

/**
 * Sincroniza alterações feitas em Clientes -> Modal CNPJ (base_cnpjs)
 * para o projeto Shopee 4PL, caso o cliente atual da base seja do tipo SHOPEE.
 * Preserva integralmente o alinhamento e os status das demais colunas por agência.
 */
export async function syncCnpjChangeToShopee4PL(params: {
  nomeBase: string
  cnpj: string
  agencyId?: string | null
  previousCnpj?: string | null
  mode: 'upsert' | 'delete'
}): Promise<void> {
  try {
    const base = await getBaseComClienteShopee({ nomeBase: params.nomeBase })
    if (!base) return

    const ctx = await getShopee4PLContext()
    if (!ctx) return

    const cnpjLimpo = onlyDigits(params.cnpj)
    const prevCnpjLimpo = onlyDigits(params.previousCnpj || params.cnpj)
    if (!cnpjLimpo && !prevCnpjLimpo) return

    const newAgencies = params.mode === 'delete' ? [] : parseAgencyList(params.agencyId)

    // Verifica se a base já participa do projeto Shopee 4PL
    const { data: vinculo } = await supabase
      .from('projeto_bases')
      .select('id')
      .eq('projeto_id', ctx.projetoId)
      .eq('base_id', base.id)
      .maybeSingle()

    // Caso 1: base ainda NÃO está no projeto Shopee 4PL
    if (!vinculo) {
      if (params.mode === 'upsert' && newAgencies.length > 0 && cnpjLimpo) {
        const { error: errLink } = await supabase
          .from('projeto_bases')
          .upsert(
            { projeto_id: ctx.projetoId, base_id: base.id },
            { onConflict: 'projeto_id, base_id', ignoreDuplicates: true }
          )
        if (errLink) {
          // Fallback caso não exista constraint composta com esse nome
          await supabase
            .from('projeto_bases')
            .insert({ projeto_id: ctx.projetoId, base_id: base.id })
        }

        const agencyJoined = newAgencies.join(' | ')
        const cnpjJoined = newAgencies.map(() => cnpjLimpo).join(' | ')

        await supabase.from('projeto_dados').upsert(
          [
            {
              projeto_id: ctx.projetoId,
              base_id: base.id,
              coluna_id: ctx.agencyCol.id,
              valor: agencyJoined,
            },
            {
              projeto_id: ctx.projetoId,
              base_id: base.id,
              coluna_id: ctx.cnpjCol.id,
              valor: cnpjJoined,
            },
          ],
          { onConflict: 'projeto_id, base_id, coluna_id' }
        )
      }
      return
    }

    // Caso 2: base JÁ está no projeto Shopee 4PL
    const { data: dadosRows, error: errDados } = await supabase
      .from('projeto_dados')
      .select('coluna_id, valor')
      .eq('projeto_id', ctx.projetoId)
      .eq('base_id', base.id)

    if (errDados) return

    const dadosMap = new Map<string, string>()
    for (const r of dadosRows || []) {
      dadosMap.set(r.coluna_id, r.valor || '')
    }

    // Descobre quantidade atual de sub-itens (agências) na base
    let totalItems = 1
    for (const col of ctx.colunas) {
      if (col.tipo?.toUpperCase() === 'JSON') continue
      const val = dadosMap.get(col.id) || ''
      if (val.includes('|')) {
        const len = val.split('|').length
        if (len > totalItems) totalItems = len
      }
    }

    const curAgencies = parsePipeValues(dadosMap.get(ctx.agencyCol.id), totalItems, false).map(s => s.trim())
    const curCnpjs = parsePipeValues(dadosMap.get(ctx.cnpjCol.id), totalItems, false).map(s => s.trim())

    // Índices atualmente associados a esse CNPJ
    const matchingIndices: number[] = []
    for (let i = 0; i < totalItems; i++) {
      const d = onlyDigits(curCnpjs[i])
      if (d && (d === prevCnpjLimpo || d === cnpjLimpo)) {
        matchingIndices.push(i)
      }
    }

    const indicesToRemove = new Set<number>()

    if (params.mode === 'delete') {
      if (matchingIndices.length === 0) return

      if (matchingIndices.length >= totalItems) {
        // Era o único CNPJ na base dentro do 4PL: limpa os campos sem quebrar a linha
        for (const idx of matchingIndices) {
          curAgencies[idx] = ''
          curCnpjs[idx] = ''
        }
      } else {
        matchingIndices.forEach(idx => indicesToRemove.add(idx))
      }
    } else if (newAgencies.length > 0) {
      if (matchingIndices.length > 0) {
        // Atualiza in-place os índices existentes (preservando status das colunas)
        const minLen = Math.min(matchingIndices.length, newAgencies.length)
        for (let k = 0; k < minLen; k++) {
          const idx = matchingIndices[k]
          curAgencies[idx] = newAgencies[k]
          curCnpjs[idx] = cnpjLimpo
        }

        // Se adicionou mais agências para o mesmo CNPJ
        if (newAgencies.length > matchingIndices.length) {
          for (let k = matchingIndices.length; k < newAgencies.length; k++) {
            const ag = newAgencies[k]
            // Primeiro procura slot que já tenha essa agência sem CNPJ, ou slot totalmente vazio
            let targetIdx = curAgencies.findIndex((a, i) => a === ag && !onlyDigits(curCnpjs[i]))
            if (targetIdx < 0) {
              targetIdx = curAgencies.findIndex((a, i) => !a && !onlyDigits(curCnpjs[i]))
            }
            if (targetIdx >= 0) {
              curAgencies[targetIdx] = ag
              curCnpjs[targetIdx] = cnpjLimpo
            } else {
              curAgencies.push(ag)
              curCnpjs.push(cnpjLimpo)
            }
          }
        }

        // Se reduziu o número de agências daquele mesmo CNPJ
        if (newAgencies.length < matchingIndices.length) {
          const extras = matchingIndices.slice(newAgencies.length)
          for (const idx of extras) {
            // Verifica se essa sub-linha excedente possui algum status preenchido nas outras colunas
            const temStatusPreenchido = ctx.colunas.some(col => {
              if (col.id === ctx.agencyCol.id || col.id === ctx.cnpjCol.id) return false
              if (col.tipo?.toUpperCase() === 'JSON') return false
              const isStatus = ['STATUS', 'STATUS_SN'].includes(col.tipo?.toUpperCase() || '')
              const vals = parsePipeValues(dadosMap.get(col.id), totalItems, isStatus)
              return Boolean((vals[idx] || '').trim())
            })

            if (!temStatusPreenchido && totalItems - indicesToRemove.size > 1) {
              indicesToRemove.add(idx)
            } else {
              curAgencies[idx] = ''
            }
          }
        }
      } else {
        // CNPJ ainda não existia nas sub-linhas desta base no 4PL
        for (const ag of newAgencies) {
          let targetIdx = curAgencies.findIndex((a, i) => a === ag && !onlyDigits(curCnpjs[i]))
          if (targetIdx < 0) {
            targetIdx = curAgencies.findIndex((a, i) => !a && !onlyDigits(curCnpjs[i]))
          }
          if (targetIdx >= 0) {
            curAgencies[targetIdx] = ag
            curCnpjs[targetIdx] = cnpjLimpo
          } else {
            curAgencies.push(ag)
            curCnpjs.push(cnpjLimpo)
          }
        }
      }
    } else {
      // Usuário limpou o Agency ID no modal de Clientes
      if (matchingIndices.length === 0) return
      for (const idx of matchingIndices) {
        curAgencies[idx] = ''
        if (cnpjLimpo) curCnpjs[idx] = cnpjLimpo
      }
    }

    // Monta os upserts em projeto_dados
    const upserts: Array<{ projeto_id: string; base_id: string; coluna_id: string; valor: string }> = []

    if (indicesToRemove.size > 0) {
      // Remove os índices de todas as colunas não-JSON para manter o alinhamento perfeito
      const keepIndex = (_: any, i: number) => !indicesToRemove.has(i)
      const finalAgencies = curAgencies.filter(keepIndex)
      const finalCnpjs = curCnpjs.filter(keepIndex)

      upserts.push(
        {
          projeto_id: ctx.projetoId,
          base_id: base.id,
          coluna_id: ctx.agencyCol.id,
          valor: finalAgencies.join(' | '),
        },
        {
          projeto_id: ctx.projetoId,
          base_id: base.id,
          coluna_id: ctx.cnpjCol.id,
          valor: finalCnpjs.join(' | '),
        }
      )

      for (const col of ctx.colunas) {
        if (col.id === ctx.agencyCol.id || col.id === ctx.cnpjCol.id) continue
        if (col.tipo?.toUpperCase() === 'JSON') continue
        const raw = dadosMap.get(col.id)
        if (!raw) continue
        const isStatus = ['STATUS', 'STATUS_SN'].includes(col.tipo?.toUpperCase() || '')
        const vals = parsePipeValues(raw, totalItems, isStatus).filter(keepIndex)
        upserts.push({
          projeto_id: ctx.projetoId,
          base_id: base.id,
          coluna_id: col.id,
          valor: vals.join(' | '),
        })
      }
    } else {
      upserts.push(
        {
          projeto_id: ctx.projetoId,
          base_id: base.id,
          coluna_id: ctx.agencyCol.id,
          valor: curAgencies.join(' | '),
        },
        {
          projeto_id: ctx.projetoId,
          base_id: base.id,
          coluna_id: ctx.cnpjCol.id,
          valor: curCnpjs.join(' | '),
        }
      )
    }

    await supabase
      .from('projeto_dados')
      .upsert(upserts, { onConflict: 'projeto_id, base_id, coluna_id' })
  } catch (err) {
    console.warn('Aviso ao sincronizar base_cnpjs -> Shopee 4PL:', err)
  }
}

/**
 * Sincroniza alterações de Agency ID / CNPJ feitas na tela do projeto Shopee 4PL
 * de volta para a tabela base_cnpjs (tela de Clientes -> botão CNPJ).
 * Só atua se o projeto for Shopee 4PL e a base pertencer a um cliente ativo do tipo SHOPEE.
 */
export async function syncShopee4PLToBaseCnpjs(params: {
  projetoNome: string
  baseId: string
  nomeBase: string
  agencyValor: string
  cnpjValor: string
  removedCnpj?: string | null
}): Promise<void> {
  try {
    if (!isProjetoShopee4PL(params.projetoNome)) return

    const base = await getBaseComClienteShopee({ baseId: params.baseId })
    if (!base) return

    const rawAg = params.agencyValor || ''
    const rawCn = params.cnpjValor || ''
    const count = Math.max(
      rawAg.includes('|') ? rawAg.split('|').length : 1,
      rawCn.includes('|') ? rawCn.split('|').length : 1
    )

    const agArr = parsePipeValues(rawAg, count, false).map(s => s.trim())
    const cnArr = parsePipeValues(rawCn, count, false).map(s => onlyDigits(s))

    // Agrupa agências por CNPJ válido de 14 dígitos
    const cnpjToAgencies = new Map<string, string[]>()
    for (let i = 0; i < count; i++) {
      const cnpj = cnArr[i]
      if (!cnpj || cnpj.length !== 14) continue
      if (!cnpjToAgencies.has(cnpj)) cnpjToAgencies.set(cnpj, [])
      const ags = parseAgencyList(agArr[i])
      for (const ag of ags) {
        const list = cnpjToAgencies.get(cnpj)!
        if (!list.includes(ag)) list.push(ag)
      }
    }

    // Se uma sub-linha foi removida e o CNPJ dela não aparece mais em nenhuma linha do 4PL,
    // limpamos o agency_id desse CNPJ em base_cnpjs (mantendo o CNPJ cadastrado).
    const removedLimpo = onlyDigits(params.removedCnpj)
    if (removedLimpo.length === 14 && !cnpjToAgencies.has(removedLimpo)) {
      await supabase
        .from('base_cnpjs')
        .update({ agency_id: null, updated_at: new Date().toISOString() })
        .eq('nome_base', base.nome_base)
        .eq('cnpj', removedLimpo)
    }

    if (cnpjToAgencies.size === 0) return

    // Busca registros atuais da base em base_cnpjs
    const { data: existentes, error: errEx } = await supabase
      .from('base_cnpjs')
      .select('id, cnpj, agency_id, ativo')
      .eq('nome_base', base.nome_base)

    if (errEx) return

    const mapExist = new Map<string, { id: string; cnpj: string; agency_id: string | null; ativo: boolean }>()
    for (const row of existentes || []) {
      mapExist.set(onlyDigits(row.cnpj), row as any)
    }

    const now = new Date().toISOString()

    for (const [cnpj, agencies] of cnpjToAgencies.entries()) {
      const agencyJoined = agencies.length > 0 ? agencies.join(', ') : null
      const atual = mapExist.get(cnpj)

      if (atual) {
        const atualAgency = atual.agency_id?.trim() || null
        if (atualAgency !== agencyJoined || !atual.ativo) {
          await supabase
            .from('base_cnpjs')
            .update({ agency_id: agencyJoined, ativo: true, updated_at: now })
            .eq('id', atual.id)
        }
      } else {
        const { error: errIns } = await supabase
          .from('base_cnpjs')
          .insert({
            nome_base: base.nome_base,
            cnpj,
            agency_id: agencyJoined,
            ativo: true,
          })

        if (errIns && errIns.code === '23505') {
          await supabase
            .from('base_cnpjs')
            .update({ agency_id: agencyJoined, ativo: true, updated_at: now })
            .eq('nome_base', base.nome_base)
            .eq('cnpj', cnpj)
        }
      }
    }
  } catch (err) {
    console.warn('Aviso ao sincronizar Shopee 4PL -> base_cnpjs:', err)
  }
}

/**
 * Remove uma base de TODOS os projetos ativos (projeto_dados + projeto_bases)
 * para evitar sujeira quando um cliente é excluído/desativado da tela de Clientes.
 * Retorna um snapshot dos registros removidos (para arquivamento no histórico).
 */
export async function removeBaseFromAllProjetos(baseId: string): Promise<{
  projeto_bases: any[]
  projeto_dados: any[]
}> {
  const snapshot = { projeto_bases: [] as any[], projeto_dados: [] as any[] }
  if (!baseId) return snapshot

  try {
    const [{ data: pb }, { data: pd }] = await Promise.all([
      supabase.from('projeto_bases').select('*').eq('base_id', baseId),
      supabase.from('projeto_dados').select('*').eq('base_id', baseId),
    ])
    snapshot.projeto_bases = pb || []
    snapshot.projeto_dados = pd || []

    await supabase.from('projeto_dados').delete().eq('base_id', baseId)
    await supabase.from('projeto_bases').delete().eq('base_id', baseId)
  } catch (err) {
    console.warn('Aviso ao remover base dos projetos:', err)
  }

  return snapshot
}
