import type { VercelRequest, VercelResponse } from '@vercel/node'
import sql from 'mssql'
import crypto from 'crypto'

export const maxDuration = 30

const SQL_CONFIG: sql.config = {
  user: process.env.SQL_SERVER_USER || 'ALAN1',
  password: process.env.SQL_SERVER_PASSWORD || '@@mnt',
  server: process.env.SQL_SERVER_HOST || '56.126.50.39',
  port: Number(process.env.SQL_SERVER_PORT) || 39533,
  database: process.env.SQL_SERVER_DATABASE || 'dbSuporte',
  pool: {
    max: 5,
    min: 0,
    idleTimeoutMillis: 30000
  },
  options: {
    encrypt: true,
    trustServerCertificate: true,
    connectTimeout: 2500,
    requestTimeout: 10000
  }
}

const TICKETS_LIST_COLS = `
  id, numero, titulo, cliente_id, cliente_nome, cliente_email, cliente_cc, cliente_telefone,
  prioridade, tipo, origem, status, tipo_id, classificacao_id, grupo_id, departamento_id,
  agente_id, agente_nome, tecnico_id, tecnico_nome, tags, lido, contato_id,
  fechado_por_id, fechado_por_nome, data_implantacao, created_at, updated_at
`

let cachedPool: sql.ConnectionPool | null = null

async function getPool(): Promise<sql.ConnectionPool> {
  if (cachedPool && cachedPool.connected) return cachedPool
  const poolInstance = new sql.ConnectionPool(SQL_CONFIG)
  poolInstance.on('error', () => { cachedPool = null })
  cachedPool = await poolInstance.connect()
  return cachedPool
}

function normalizarRow(r: any) {
  if (!r) return r
  const out: any = {}
  for (const [k, v] of Object.entries(r)) {
    if (v instanceof Date) {
      out[k] = v.toISOString()
    } else if (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) {
      out[k] = v.toLowerCase()
    } else {
      out[k] = v
    }
  }
  return out
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST,PUT,DELETE')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  )

  if (req.method === 'OPTIONS') {
    res.status(200).end()
    return
  }

  const action = String(req.query.action || req.body?.action || 'getTickets')

  try {
    const pool = await getPool()

    if (req.method === 'GET') {
      if (action === 'getTickets') {
        const resTickets = await pool.request().query(`SELECT ${TICKETS_LIST_COLS} FROM tickets ORDER BY created_at DESC`)
        res.status(200).json({
          ok: true,
          fonte: 'SQL Server (dbSuporte)',
          tickets: (resTickets.recordset || []).map(normalizarRow)
        })
        return
      }

      if (action === 'getAll') {
        const [
          resTickets,
          resContatos,
          resTipos,
          resClas,
          resGrupos,
          resDeps,
          resClientes,
          resLeo,
          resAgentes,
          resTecnicos
        ] = await Promise.all([
          pool.request().query(`SELECT ${TICKETS_LIST_COLS} FROM tickets ORDER BY created_at DESC`),
          pool.request().query("SELECT * FROM ticket_contatos ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_tipos ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_classificacoes ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_grupos ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_departamentos ORDER BY nome ASC"),
          pool.request().query("SELECT id, nome_empresa, tipo, ativo FROM Clientes ORDER BY nome_empresa ASC"),
          pool.request().query("SELECT id, nome_empresa, cnpj FROM Leo_Empresas ORDER BY nome_empresa ASC"),
          pool.request().query("SELECT id, nome, login, perfil, ativo FROM Usuario WHERE perfil IN ('Suporte', 'Administrador') AND ativo = 1 ORDER BY nome ASC"),
          pool.request().query("SELECT id, nome, login, perfil, ativo FROM Usuario WHERE perfil = 'Tecnico' AND ativo = 1 ORDER BY nome ASC")
        ])

        res.status(200).json({
          ok: true,
          fonte: 'SQL Server (dbSuporte)',
          tickets: (resTickets.recordset || []).map(normalizarRow),
          contatos: (resContatos.recordset || []).map(normalizarRow),
          cadastros: {
            tipos: (resTipos.recordset || []).map(normalizarRow),
            classificacoes: (resClas.recordset || []).map(normalizarRow),
            grupos: (resGrupos.recordset || []).map(normalizarRow),
            departamentos: (resDeps.recordset || []).map(normalizarRow)
          },
          clientes: (resClientes.recordset || []).map(normalizarRow),
          leoEmpresas: (resLeo.recordset || []).map(normalizarRow),
          agentes: (resAgentes.recordset || []).map(normalizarRow),
          tecnicos: (resTecnicos.recordset || []).map(normalizarRow)
        })
        return
      }

      if (action === 'getTicketById') {
        const ticketId = String(req.query.id || '').trim()
        if (!ticketId) {
          res.status(400).json({ ok: false, erro: 'ID do ticket não informado' })
          return
        }

        const requestT = pool.request()
        requestT.input('tid', sql.UniqueIdentifier, ticketId)
        const resT = await requestT.query("SELECT TOP 1 * FROM tickets WHERE id = @tid")
        if (!resT.recordset || resT.recordset.length === 0) {
          res.status(404).json({ ok: false, erro: 'Ticket não encontrado' })
          return
        }

        const [resM, resA, resH] = await Promise.all([
          pool.request().input('tid', sql.UniqueIdentifier, ticketId).query("SELECT * FROM ticket_mensagens WHERE ticket_id = @tid ORDER BY created_at ASC"),
          pool.request().input('tid', sql.UniqueIdentifier, ticketId).query("SELECT * FROM ticket_anexos WHERE ticket_id = @tid ORDER BY created_at ASC"),
          pool.request().input('tid', sql.UniqueIdentifier, ticketId).query("SELECT * FROM ticket_historico WHERE ticket_id = @tid ORDER BY created_at DESC")
        ])

        const ticket = normalizarRow(resT.recordset[0])
        ticket.mensagens = (resM.recordset || []).map(normalizarRow)
        ticket.anexos = (resA.recordset || []).map(normalizarRow)
        ticket.historico = (resH.recordset || []).map(normalizarRow)

        res.status(200).json({
          ok: true,
          fonte: 'SQL Server (dbSuporte)',
          ticket
        })
        return
      }

      if (action === 'getContatos') {
        const resContatos = await pool.request().query("SELECT * FROM ticket_contatos ORDER BY nome ASC")
        res.status(200).json({
          ok: true,
          fonte: 'SQL Server (dbSuporte)',
          contatos: (resContatos.recordset || []).map(normalizarRow)
        })
        return
      }

      if (action === 'getCadastros') {
        const [resTipos, resClas, resGrupos, resDeps, resCust] = await Promise.all([
          pool.request().query("SELECT * FROM ticket_tipos ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_classificacoes ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_grupos ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_departamentos ORDER BY nome ASC"),
          pool.request().query("SELECT * FROM ticket_customizacoes ORDER BY nome ASC").catch(() => ({ recordset: [] }))
        ])
        res.status(200).json({
          ok: true,
          fonte: 'SQL Server (dbSuporte)',
          cadastros: {
            tipos: (resTipos.recordset || []).map(normalizarRow),
            classificacoes: (resClas.recordset || []).map(normalizarRow),
            grupos: (resGrupos.recordset || []).map(normalizarRow),
            departamentos: (resDeps.recordset || []).map(normalizarRow),
            customizacoes: (resCust.recordset || []).map(normalizarRow)
          }
        })
        return
      }
    }

    if (req.method === 'POST') {
      const body = req.body || {}
      const CADASTRO_TABLES = new Set([
        'ticket_tipos',
        'ticket_classificacoes',
        'ticket_grupos',
        'ticket_departamentos',
        'ticket_customizacoes'
      ])

      if (action === 'createCadastro') {
        const tabela = String(body.tabela || '')
        const nome = String(body.nome || '').trim()
        if (!CADASTRO_TABLES.has(tabela) || !nome) {
          res.status(400).json({ ok: false, erro: 'Tabela ou nome inválido' })
          return
        }
        const newId = body.id || crypto.randomUUID()
        await pool.request()
          .input('id', sql.UniqueIdentifier, newId)
          .input('nome', sql.NVarChar(200), nome)
          .query(`INSERT INTO [${tabela}] (id, nome) VALUES (@id, @nome)`)
        const inserted = await pool.request()
          .input('id', sql.UniqueIdentifier, newId)
          .query(`SELECT * FROM [${tabela}] WHERE id = @id`)
        res.status(200).json({ ok: true, item: normalizarRow(inserted.recordset?.[0] || { id: newId, nome, ativo: true }) })
        return
      }

      if (action === 'deleteCadastro') {
        const tabela = String(body.tabela || '')
        const id = String(body.id || '')
        if (!CADASTRO_TABLES.has(tabela) || !id) {
          res.status(400).json({ ok: false, erro: 'Tabela ou ID inválido' })
          return
        }
        await pool.request()
          .input('id', sql.UniqueIdentifier, id)
          .query(`DELETE FROM [${tabela}] WHERE id = @id`)
        res.status(200).json({ ok: true })
        return
      }

      if (action === 'createTicket') {
        const p = body.payload || {}
        const newId = p.id || crypto.randomUUID()
        const now = new Date()

        const reqIns = pool.request()
        reqIns.input('id', sql.UniqueIdentifier, newId)
        reqIns.input('titulo', sql.NVarChar, p.titulo || '')
        reqIns.input('descricao', sql.NVarChar, p.descricao || null)
        reqIns.input('cliente_id', sql.UniqueIdentifier, p.cliente_id || null)
        reqIns.input('cliente_nome', sql.NVarChar, p.cliente_nome || null)
        reqIns.input('cliente_email', sql.NVarChar, p.cliente_email || null)
        reqIns.input('cliente_cc', sql.NVarChar, p.cliente_cc || null)
        reqIns.input('cliente_telefone', sql.NVarChar, p.cliente_telefone || null)
        reqIns.input('prioridade', sql.NVarChar, p.prioridade || 'Média')
        reqIns.input('tipo', sql.NVarChar, p.tipo || null)
        reqIns.input('origem', sql.NVarChar, p.origem || 'manual')
        reqIns.input('status', sql.NVarChar, p.status || 'Novo')
        reqIns.input('tipo_id', sql.UniqueIdentifier, p.tipo_id || null)
        reqIns.input('classificacao_id', sql.UniqueIdentifier, p.classificacao_id || null)
        reqIns.input('grupo_id', sql.UniqueIdentifier, p.grupo_id || null)
        reqIns.input('departamento_id', sql.UniqueIdentifier, p.departamento_id || null)
        reqIns.input('agente_id', sql.UniqueIdentifier, p.agente_id || null)
        reqIns.input('agente_nome', sql.NVarChar, p.agente_nome || null)
        reqIns.input('tecnico_id', sql.UniqueIdentifier, p.tecnico_id || null)
        reqIns.input('tecnico_nome', sql.NVarChar, p.tecnico_nome || null)
        reqIns.input('tags', sql.NVarChar, p.tags || null)
        reqIns.input('lido', sql.Bit, false)
        reqIns.input('contato_id', sql.UniqueIdentifier, p.contato_id || null)
        reqIns.input('created_at', sql.DateTime2, now)
        reqIns.input('updated_at', sql.DateTime2, now)

        await reqIns.query(`
          INSERT INTO tickets (
            id, titulo, descricao, cliente_id, cliente_nome, cliente_email, cliente_cc, cliente_telefone,
            prioridade, tipo, origem, status, tipo_id, classificacao_id, grupo_id, departamento_id,
            agente_id, agente_nome, tecnico_id, tecnico_nome, tags, lido, contato_id, created_at, updated_at
          ) VALUES (
            @id, @titulo, @descricao, @cliente_id, @cliente_nome, @cliente_email, @cliente_cc, @cliente_telefone,
            @prioridade, @tipo, @origem, @status, @tipo_id, @classificacao_id, @grupo_id, @departamento_id,
            @agente_id, @agente_nome, @tecnico_id, @tecnico_nome, @tags, @lido, @contato_id, @created_at, @updated_at
          )
        `)

        const resCreated = await pool.request().input('id', sql.UniqueIdentifier, newId).query("SELECT TOP 1 * FROM tickets WHERE id = @id")
        const ticketCriado = normalizarRow(resCreated.recordset[0])

        // Duplo-write assíncrono para o Supabase manter réplica
        try {
          const { createClient } = await import('@supabase/supabase-js')
          const supa = createClient(
            process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
            process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
          )
          await supa.from('tickets').insert([ticketCriado])
        } catch (_) {}

        res.status(200).json({ ok: true, ticket: ticketCriado })
        return
      }

      if (action === 'updateTicket') {
        const { id, updates } = body
        if (!id || !updates) {
          res.status(400).json({ ok: false, erro: 'ID ou updates ausentes' })
          return
        }

        const setClauses: string[] = ['updated_at = GETDATE()']
        const reqUp = pool.request()
        reqUp.input('id', sql.UniqueIdentifier, id)

        for (const [key, val] of Object.entries(updates)) {
          if (key === 'id' || key === 'created_at') continue
          setClauses.push(`[${key}] = @${key}`)
          if (typeof val === 'boolean') {
            reqUp.input(key, sql.Bit, val)
          } else if (typeof val === 'number') {
            reqUp.input(key, sql.Int, val)
          } else if (val === null || val === undefined) {
            reqUp.input(key, sql.NVarChar, null)
          } else if (typeof val === 'object') {
            reqUp.input(key, sql.NVarChar(sql.MAX), JSON.stringify(val))
          } else {
            reqUp.input(key, sql.NVarChar, String(val))
          }
        }

        await reqUp.query(`UPDATE tickets SET ${setClauses.join(', ')} WHERE id = @id`)

        // Sincronizar update com Supabase
        try {
          const { createClient } = await import('@supabase/supabase-js')
          const supa = createClient(
            process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
            process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
          )
          await supa.from('tickets').update(updates).eq('id', id)
        } catch (_) {}

        res.status(200).json({ ok: true })
        return
      }

      if (action === 'addMensagem') {
        const p = body.payload || {}
        const newId = p.id || crypto.randomUUID()
        const now = new Date()

        const reqMsg = pool.request()
        reqMsg.input('id', sql.UniqueIdentifier, newId)
        reqMsg.input('ticket_id', sql.UniqueIdentifier, p.ticket_id)
        reqMsg.input('tipo', sql.NVarChar, p.tipo || 'resposta')
        reqMsg.input('conteudo', sql.NVarChar, p.conteudo || '')
        reqMsg.input('autor_id', sql.UniqueIdentifier, p.autor_id || null)
        reqMsg.input('autor_nome', sql.NVarChar, p.autor_nome || null)
        reqMsg.input('autor_tipo', sql.NVarChar, p.autor_tipo || 'agente')
        reqMsg.input('para', sql.NVarChar, p.para || null)
        reqMsg.input('cc', sql.NVarChar, p.cc || null)
        reqMsg.input('created_at', sql.DateTime2, now)

        await reqMsg.query(`
          INSERT INTO ticket_mensagens (id, ticket_id, tipo, conteudo, autor_id, autor_nome, autor_tipo, para, cc, created_at)
          VALUES (@id, @ticket_id, @tipo, @conteudo, @autor_id, @autor_nome, @autor_tipo, @para, @cc, @created_at)
        `)

        if (p.novo_status) {
          await pool.request()
            .input('tid', sql.UniqueIdentifier, p.ticket_id)
            .input('st', sql.NVarChar, p.novo_status)
            .query("UPDATE tickets SET status = @st, updated_at = GETDATE() WHERE id = @tid")
        } else {
          await pool.request()
            .input('tid', sql.UniqueIdentifier, p.ticket_id)
            .query("UPDATE tickets SET updated_at = GETDATE() WHERE id = @tid")
        }

        // Duplo-write no Supabase
        try {
          const { createClient } = await import('@supabase/supabase-js')
          const supa = createClient(
            process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
            process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
          )
          await supa.from('ticket_mensagens').insert([{ ...p, id: newId, created_at: now.toISOString() }])
          if (p.novo_status) await supa.from('tickets').update({ status: p.novo_status }).eq('id', p.ticket_id)
        } catch (_) {}

        res.status(200).json({ ok: true, id: newId })
        return
      }

      if (action === 'deleteTicket') {
        const { id } = body
        if (!id) {
          res.status(400).json({ ok: false, erro: 'ID ausente' })
          return
        }

        const reqDel = pool.request().input('id', sql.UniqueIdentifier, id)
        await reqDel.query(`
          DELETE FROM ticket_anexos WHERE ticket_id = @id;
          DELETE FROM ticket_mensagens WHERE ticket_id = @id;
          DELETE FROM ticket_historico WHERE ticket_id = @id;
          DELETE FROM tickets WHERE id = @id;
        `)

        try {
          const { createClient } = await import('@supabase/supabase-js')
          const supa = createClient(
            process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
            process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
          )
          await supa.from('ticket_anexos').delete().eq('ticket_id', id)
          await supa.from('ticket_mensagens').delete().eq('ticket_id', id)
          await supa.from('ticket_historico').delete().eq('ticket_id', id)
          await supa.from('tickets').delete().eq('id', id)
        } catch (_) {}

        res.status(200).json({ ok: true })
        return
      }

      if (action === 'createContato') {
        const p = body.payload || {}
        const newId = p.id || crypto.randomUUID()
        const now = new Date()

        const reqCt = pool.request()
        reqCt.input('id', sql.UniqueIdentifier, newId)
        reqCt.input('nome', sql.NVarChar, p.nome || '')
        reqCt.input('email', sql.NVarChar, p.email || null)
        reqCt.input('email_secundario', sql.NVarChar, p.email_secundario || null)
        reqCt.input('telefone_comercial', sql.NVarChar, p.telefone_comercial || null)
        reqCt.input('celular', sql.NVarChar, p.celular || null)
        reqCt.input('cargo', sql.NVarChar, p.cargo || null)
        reqCt.input('empresa_id', sql.UniqueIdentifier, p.empresa_id || null)
        reqCt.input('empresa_nome', sql.NVarChar, p.empresa_nome || null)
        reqCt.input('grupo_id', sql.UniqueIdentifier, p.grupo_id || null)
        reqCt.input('ve_todos_empresa', sql.Bit, !!p.ve_todos_empresa)
        reqCt.input('ativo', sql.Bit, true)
        reqCt.input('created_at', sql.DateTime2, now)
        reqCt.input('updated_at', sql.DateTime2, now)

        await reqCt.query(`
          INSERT INTO ticket_contatos (
            id, nome, email, email_secundario, telefone_comercial, celular, cargo,
            empresa_id, empresa_nome, grupo_id, ve_todos_empresa, ativo, created_at, updated_at
          ) VALUES (
            @id, @nome, @email, @email_secundario, @telefone_comercial, @celular, @cargo,
            @empresa_id, @empresa_nome, @grupo_id, @ve_todos_empresa, @ativo, @created_at, @updated_at
          )
        `)

        const resCreated = await pool.request().input('id', sql.UniqueIdentifier, newId).query("SELECT TOP 1 * FROM ticket_contatos WHERE id = @id")
        const contatoCriado = normalizarRow(resCreated.recordset[0])

        try {
          const { createClient } = await import('@supabase/supabase-js')
          const supa = createClient(
            process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
            process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
          )
          await supa.from('ticket_contatos').insert([contatoCriado])
        } catch (_) {}

        res.status(200).json({ ok: true, contato: contatoCriado })
        return
      }

      if (action === 'updateContato') {
        const { id, updates } = body
        if (!id || !updates) {
          res.status(400).json({ ok: false, erro: 'ID ou updates ausentes' })
          return
        }

        const setClauses: string[] = ['updated_at = GETDATE()']
        const reqUp = pool.request()
        reqUp.input('id', sql.UniqueIdentifier, id)

        for (const [key, val] of Object.entries(updates)) {
          if (key === 'id' || key === 'created_at') continue
          setClauses.push(`[${key}] = @${key}`)
          if (typeof val === 'boolean') {
            reqUp.input(key, sql.Bit, val)
          } else if (val === null || val === undefined) {
            reqUp.input(key, sql.NVarChar, null)
          } else {
            reqUp.input(key, sql.NVarChar, String(val))
          }
        }

        await reqUp.query(`UPDATE ticket_contatos SET ${setClauses.join(', ')} WHERE id = @id`)

        try {
          const { createClient } = await import('@supabase/supabase-js')
          const supa = createClient(
            process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
            process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
          )
          await supa.from('ticket_contatos').update(updates).eq('id', id)
        } catch (_) {}

        res.status(200).json({ ok: true })
        return
      }
    }

    res.status(400).json({ ok: false, erro: `Ação não reconhecida: ${action}` })
  } catch (err: any) {
    cachedPool = null
    console.warn('Erro ao consultar SQL Server dbSuporte para Tickets:', err.message)

    // Para POST, retorna rápido sem fazer 10 SELECTs no fallback (o cliente persiste no Supabase direto)
    if (req.method !== 'GET') {
      res.status(503).json({ ok: false, erro: err.message || 'SQL Server indisponível' })
      return
    }

    // Fallback enxuto por ação para Supabase
    try {
      const { createClient } = await import('@supabase/supabase-js')
      const supa = createClient(
        process.env.SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co',
        process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
      )

      const listCols = 'id, numero, titulo, cliente_id, cliente_nome, cliente_email, cliente_cc, cliente_telefone, prioridade, tipo, origem, status, tipo_id, classificacao_id, grupo_id, departamento_id, agente_id, agente_nome, tecnico_id, tecnico_nome, tags, lido, contato_id, fechado_por_id, fechado_por_nome, created_at, updated_at'

      if (action === 'getTickets') {
        let { data, error } = await supa.from('tickets').select(`${listCols}, data_implantacao`).order('created_at', { ascending: false })
        if (error && /data_implantacao/i.test(error.message || '')) {
          const retry = await supa.from('tickets').select(listCols).order('created_at', { ascending: false })
          data = retry.data as any
        }
        res.status(200).json({ ok: true, fonte: 'Supabase (Fallback)', tickets: data || [] })
        return
      }

      if (action === 'getContatos') {
        const { data } = await supa.from('ticket_contatos').select('*').order('nome', { ascending: true })
        res.status(200).json({ ok: true, fonte: 'Supabase (Fallback)', contatos: data || [] })
        return
      }

      if (action === 'getCadastros') {
        const [resTipos, resClas, resGrupos, resDeps, resCust] = await Promise.all([
          supa.from('ticket_tipos').select('*').order('nome', { ascending: true }),
          supa.from('ticket_classificacoes').select('*').order('nome', { ascending: true }),
          supa.from('ticket_grupos').select('*').order('nome', { ascending: true }),
          supa.from('ticket_departamentos').select('*').order('nome', { ascending: true }),
          supa.from('ticket_customizacoes').select('*').order('nome', { ascending: true })
        ])
        res.status(200).json({
          ok: true,
          fonte: 'Supabase (Fallback)',
          cadastros: {
            tipos: resTipos.data || [],
            classificacoes: resClas.data || [],
            grupos: resGrupos.data || [],
            departamentos: resDeps.data || [],
            customizacoes: resCust.data || []
          }
        })
        return
      }

      if (action === 'getTicketById') {
        const ticketId = String(req.query.id || '').trim()
        const [{ data: t }, { data: m }, { data: a }, { data: h }] = await Promise.all([
          supa.from('tickets').select('*').eq('id', ticketId).single(),
          supa.from('ticket_mensagens').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
          supa.from('ticket_anexos').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
          supa.from('ticket_historico').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: false })
        ])
        if (!t) {
          res.status(404).json({ ok: false, erro: 'Ticket não encontrado' })
          return
        }
        res.status(200).json({ ok: true, fonte: 'Supabase (Fallback)', ticket: { ...t, mensagens: m || [], anexos: a || [], historico: h || [] } })
        return
      }

      const [
        resTickets, resContatos, resTipos, resClas, resGrupos, resDeps, resClientes, resLeo, resAgentes, resTecnicos
      ] = await Promise.all([
        supa.from('tickets').select(listCols).order('created_at', { ascending: false }),
        supa.from('ticket_contatos').select('*').order('nome', { ascending: true }),
        supa.from('ticket_tipos').select('*').order('nome', { ascending: true }),
        supa.from('ticket_classificacoes').select('*').order('nome', { ascending: true }),
        supa.from('ticket_grupos').select('*').order('nome', { ascending: true }),
        supa.from('ticket_departamentos').select('*').order('nome', { ascending: true }),
        supa.from('clientes').select('id, nome_empresa, tipo, cnpj').order('nome_empresa', { ascending: true }),
        supa.from('leo_empresas').select('id, nome_empresa, cnpj').order('nome_empresa', { ascending: true }),
        supa.from('usuario').select('id, nome, login, perfil, ativo').in('perfil', ['Suporte', 'Administrador']).eq('ativo', true).order('nome', { ascending: true }),
        supa.from('usuario').select('id, nome, login, perfil, ativo').eq('perfil', 'Tecnico').eq('ativo', true).order('nome', { ascending: true })
      ])

      res.status(200).json({
        ok: true,
        fonte: 'Supabase (Fallback)',
        tickets: resTickets.data || [],
        contatos: resContatos.data || [],
        cadastros: {
          tipos: resTipos.data || [],
          classificacoes: resClas.data || [],
          grupos: resGrupos.data || [],
          departamentos: resDeps.data || []
        },
        clientes: resClientes.data || [],
        leoEmpresas: resLeo.data || [],
        agentes: resAgentes.data || [],
        tecnicos: resTecnicos.data || []
      })
    } catch (fallbackErr: any) {
      res.status(500).json({ ok: false, erro: fallbackErr.message || 'Erro ao consultar tickets' })
    }
  }
}
