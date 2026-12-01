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
  options: {
    encrypt: true,
    trustServerCertificate: true,
    connectTimeout: 15000,
    requestTimeout: 25000
  }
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

  let pool: sql.ConnectionPool | null = null

  try {
    const poolInstance = new sql.ConnectionPool(SQL_CONFIG)
    pool = await poolInstance.connect()

    const action = String(req.query.action || req.body?.action || 'getCompleto')

    if (req.method === 'GET' && action === 'getCompleto') {
      const [resCat, resProc, resPassos] = await Promise.all([
        pool.request().query('SELECT * FROM faq_categorias WHERE ativo = 1 ORDER BY ordem ASC, nome ASC'),
        pool.request().query('SELECT * FROM faq_procedimentos WHERE ativo = 1 ORDER BY ordem ASC, titulo ASC'),
        pool.request().query('SELECT * FROM faq_passos ORDER BY ordem ASC')
      ])

      res.status(200).json({
        ok: true,
        fonte: 'SQL Server (dbSuporte)',
        categorias: (resCat.recordset || []).map(normalizarRow),
        procedimentos: (resProc.recordset || []).map(normalizarRow),
        passos: (resPassos.recordset || []).map(normalizarRow)
      })
      return
    }

    if (req.method === 'POST') {
      const body = req.body || {}

      if (action === 'createCategoria') {
        const p = body.payload || {}
        const newId = crypto.randomUUID()
        const now = new Date()
        await pool.request()
          .input('id', sql.UniqueIdentifier, newId)
          .input('nome', sql.NVarChar, String(p.nome || '').trim())
          .input('modulo', sql.NVarChar, p.modulo ? String(p.modulo).trim() : null)
          .input('ordem', sql.Int, Number(p.ordem ?? 0))
          .input('ativo', sql.Bit, true)
          .input('created_at', sql.DateTime2, now)
          .input('updated_at', sql.DateTime2, now)
          .query(`
            INSERT INTO faq_categorias (id, nome, modulo, ordem, ativo, created_at, updated_at)
            VALUES (@id, @nome, @modulo, @ordem, @ativo, @created_at, @updated_at)
          `)
        const resCreated = await pool.request().input('id', sql.UniqueIdentifier, newId).query('SELECT TOP 1 * FROM faq_categorias WHERE id = @id')
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)', categoria: normalizarRow(resCreated.recordset[0]) })
        return
      }

      if (action === 'updateCategoria') {
        const { id, payload } = body
        if (!id) {
          res.status(400).json({ ok: false, erro: 'ID da categoria ausente' })
          return
        }
        const setClauses = ['updated_at = GETDATE()']
        const reqUp = pool.request().input('id', sql.UniqueIdentifier, id)
        if (payload?.nome !== undefined) {
          setClauses.push('nome = @nome')
          reqUp.input('nome', sql.NVarChar, String(payload.nome).trim())
        }
        if (payload?.modulo !== undefined) {
          setClauses.push('modulo = @modulo')
          reqUp.input('modulo', sql.NVarChar, payload.modulo ? String(payload.modulo).trim() : null)
        }
        if (payload?.ordem !== undefined) {
          setClauses.push('ordem = @ordem')
          reqUp.input('ordem', sql.Int, Number(payload.ordem))
        }
        if (payload?.ativo !== undefined) {
          setClauses.push('ativo = @ativo')
          reqUp.input('ativo', sql.Bit, !!payload.ativo)
        }
        await reqUp.query(`UPDATE faq_categorias SET ${setClauses.join(', ')} WHERE id = @id`)
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)' })
        return
      }

      if (action === 'deleteCategoria') {
        const { id } = body
        if (!id) {
          res.status(400).json({ ok: false, erro: 'ID da categoria ausente' })
          return
        }
        await pool.request().input('id', sql.UniqueIdentifier, id).query(`
          DELETE FROM faq_passos WHERE procedimento_id IN (SELECT id FROM faq_procedimentos WHERE categoria_id = @id);
          DELETE FROM faq_procedimentos WHERE categoria_id = @id;
          DELETE FROM faq_categorias WHERE id = @id;
        `)
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)' })
        return
      }

      if (action === 'createProcedimento') {
        const p = body.payload || {}
        const newId = crypto.randomUUID()
        const now = new Date()
        const botoesStr = p.botoes ? (typeof p.botoes === 'string' ? p.botoes : JSON.stringify(p.botoes)) : '[]'

        await pool.request()
          .input('id', sql.UniqueIdentifier, newId)
          .input('categoria_id', sql.UniqueIdentifier, p.categoria_id)
          .input('titulo', sql.NVarChar, String(p.titulo || '').trim())
          .input('descricao', sql.NVarChar, p.descricao || null)
          .input('caminho_menu', sql.NVarChar, p.caminho_menu || null)
          .input('ordem', sql.Int, Number(p.ordem ?? 0))
          .input('ativo', sql.Bit, true)
          .input('criado_por_id', sql.UniqueIdentifier, p.criado_por_id || null)
          .input('criado_por_nome', sql.NVarChar, p.criado_por_nome || null)
          .input('botoes', sql.NVarChar, botoesStr)
          .input('created_at', sql.DateTime2, now)
          .input('updated_at', sql.DateTime2, now)
          .query(`
            INSERT INTO faq_procedimentos (
              id, categoria_id, titulo, descricao, caminho_menu, ordem, ativo,
              criado_por_id, criado_por_nome, botoes, created_at, updated_at
            ) VALUES (
              @id, @categoria_id, @titulo, @descricao, @caminho_menu, @ordem, @ativo,
              @criado_por_id, @criado_por_nome, @botoes, @created_at, @updated_at
            )
          `)

        const resCreated = await pool.request().input('id', sql.UniqueIdentifier, newId).query('SELECT TOP 1 * FROM faq_procedimentos WHERE id = @id')
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)', procedimento: normalizarRow(resCreated.recordset[0]) })
        return
      }

      if (action === 'updateProcedimento') {
        const { id, payload } = body
        if (!id) {
          res.status(400).json({ ok: false, erro: 'ID do procedimento ausente' })
          return
        }
        const setClauses = ['updated_at = GETDATE()']
        const reqUp = pool.request().input('id', sql.UniqueIdentifier, id)

        if (payload?.categoria_id !== undefined) {
          setClauses.push('categoria_id = @categoria_id')
          reqUp.input('categoria_id', sql.UniqueIdentifier, payload.categoria_id)
        }
        if (payload?.titulo !== undefined) {
          setClauses.push('titulo = @titulo')
          reqUp.input('titulo', sql.NVarChar, String(payload.titulo).trim())
        }
        if (payload?.descricao !== undefined) {
          setClauses.push('descricao = @descricao')
          reqUp.input('descricao', sql.NVarChar, payload.descricao)
        }
        if (payload?.caminho_menu !== undefined) {
          setClauses.push('caminho_menu = @caminho_menu')
          reqUp.input('caminho_menu', sql.NVarChar, payload.caminho_menu)
        }
        if (payload?.ordem !== undefined) {
          setClauses.push('ordem = @ordem')
          reqUp.input('ordem', sql.Int, Number(payload.ordem))
        }
        if (payload?.ativo !== undefined) {
          setClauses.push('ativo = @ativo')
          reqUp.input('ativo', sql.Bit, !!payload.ativo)
        }
        if (payload?.botoes !== undefined) {
          setClauses.push('botoes = @botoes')
          const bStr = typeof payload.botoes === 'string' ? payload.botoes : JSON.stringify(payload.botoes)
          reqUp.input('botoes', sql.NVarChar, bStr)
        }

        await reqUp.query(`UPDATE faq_procedimentos SET ${setClauses.join(', ')} WHERE id = @id`)
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)' })
        return
      }

      if (action === 'deleteProcedimento') {
        const { id } = body
        if (!id) {
          res.status(400).json({ ok: false, erro: 'ID do procedimento ausente' })
          return
        }
        await pool.request().input('id', sql.UniqueIdentifier, id).query(`
          DELETE FROM faq_passos WHERE procedimento_id = @id;
          DELETE FROM faq_procedimentos WHERE id = @id;
        `)
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)' })
        return
      }

      if (action === 'salvarPassos') {
        const { procedimentoId, passos } = body
        if (!procedimentoId) {
          res.status(400).json({ ok: false, erro: 'procedimentoId ausente' })
          return
        }
        const tx = new sql.Transaction(pool)
        await tx.begin()
        try {
          await new sql.Request(tx)
            .input('pid', sql.UniqueIdentifier, procedimentoId)
            .query('DELETE FROM faq_passos WHERE procedimento_id = @pid')

          const lista = Array.isArray(passos) ? passos : []
          for (let i = 0; i < lista.length; i++) {
            const p = lista[i]
            await new sql.Request(tx)
              .input('id', sql.UniqueIdentifier, crypto.randomUUID())
              .input('pid', sql.UniqueIdentifier, procedimentoId)
              .input('ordem', sql.Int, i + 1)
              .input('texto', sql.NVarChar, p.texto || null)
              .input('imagem_url', sql.NVarChar, p.imagem_url || null)
              .input('created_at', sql.DateTime2, new Date())
              .query(`
                INSERT INTO faq_passos (id, procedimento_id, ordem, texto, imagem_url, created_at)
                VALUES (@id, @pid, @ordem, @texto, @imagem_url, @created_at)
              `)
          }
          await tx.commit()
        } catch (errTx) {
          await tx.rollback()
          throw errTx
        }

        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)' })
        return
      }

      if (action === 'registrarVisualizacao') {
        const p = body.payload || {}
        await pool.request()
          .input('id', sql.UniqueIdentifier, crypto.randomUUID())
          .input('procedimento_id', sql.UniqueIdentifier, p.procedimento_id)
          .input('procedimento_titulo', sql.NVarChar, p.procedimento_titulo || null)
          .input('categoria_nome', sql.NVarChar, p.categoria_nome || null)
          .input('usuario_id', sql.NVarChar, p.usuario_id ? String(p.usuario_id) : null)
          .input('usuario_nome', sql.NVarChar, p.usuario_nome || null)
          .input('cliente_nome', sql.NVarChar, p.cliente_nome || null)
          .input('origem', sql.NVarChar, p.origem || 'portal')
          .input('created_at', sql.DateTimeOffset, new Date())
          .query(`
            INSERT INTO faq_visualizacoes (
              id, procedimento_id, procedimento_titulo, categoria_nome,
              usuario_id, usuario_nome, cliente_nome, origem, created_at
            ) VALUES (
              @id, @procedimento_id, @procedimento_titulo, @categoria_nome,
              @usuario_id, @usuario_nome, @cliente_nome, @origem, @created_at
            )
          `)
        res.status(200).json({ ok: true, fonte: 'SQL Server (dbSuporte)' })
        return
      }
    }

    res.status(400).json({ ok: false, erro: `Ação inválida: ${action}` })
  } catch (err: any) {
    console.error('Erro em /api/faq-sql (SQL Server):', err)
    res.status(503).json({
      ok: false,
      fonte: 'SQL Server (dbSuporte)',
      erro: `Falha ao conectar/operar no SQL Server: ${err?.message || 'Erro desconhecido'}`
    })
  } finally {
    if (pool) {
      try { await pool.close() } catch (_) {}
    }
  }
}
