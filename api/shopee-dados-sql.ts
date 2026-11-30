import type { VercelRequest, VercelResponse } from '@vercel/node'
import sql from 'mssql'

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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // CORS
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST')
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

    const { quinzena, mes, ano } = req.query

    // 1. Query shopee_processamentos
    let queryProc = `
      SELECT 
        id, 
        transportadora_id, 
        nome_empresa, 
        nome_base, 
        cnpj, 
        quinzena, 
        mes, 
        ano, 
        processo, 
        status, 
        segundos_processamento, 
        registros_processados, 
        data_inicio, 
        data_fim, 
        created_at, 
        updated_at
      FROM shopee_processamentos
    `
    const request = pool.request()

    if (quinzena && mes && ano) {
      request.input('q', sql.Int, Number(quinzena))
      request.input('m', sql.Int, Number(mes))
      request.input('a', sql.Int, Number(ano))
      queryProc += ` WHERE quinzena = @q AND mes = @m AND ano = @a`
    }

    const [resProc, resCli, resBases] = await Promise.all([
      request.query(queryProc),
      pool.request().query(`
        SELECT id, nome_empresa, tipo, processos_shopee 
        FROM Clientes 
        WHERE tipo = 'SHOPEE'
      `),
      pool.request().query(`
        SELECT id, nome_base, cliente_id 
        FROM Bases
      `)
    ])

    // Converter processos_shopee de string JSON para array se necessário
    const clientes = (resCli.recordset || []).map((c: any) => {
      let processos = c.processos_shopee
      if (typeof processos === 'string') {
        try {
          processos = JSON.parse(processos)
        } catch (_) {
          processos = []
        }
      }
      return {
        ...c,
        id: c.id ? String(c.id).toLowerCase() : c.id,
        processos_shopee: Array.isArray(processos) ? processos : []
      }
    })

    const bases = (resBases.recordset || []).map((b: any) => ({
      ...b,
      id: b.id ? String(b.id).toLowerCase() : b.id,
      cliente_id: b.cliente_id ? String(b.cliente_id).toLowerCase() : b.cliente_id
    }))

    const processamentos = (resProc.recordset || []).map((p: any) => ({
      ...p,
      id: p.id ? String(p.id).toLowerCase() : p.id,
      transportadora_id: p.transportadora_id ? String(p.transportadora_id).toLowerCase() : p.transportadora_id,
      data_inicio: p.data_inicio ? new Date(p.data_inicio).toISOString() : null,
      data_fim: p.data_fim ? new Date(p.data_fim).toISOString() : null,
      created_at: p.created_at ? new Date(p.created_at).toISOString() : null,
      updated_at: p.updated_at ? new Date(p.updated_at).toISOString() : null
    }))

    res.status(200).json({
      ok: true,
      fonte: 'SQL Server (dbSuporte)',
      totalProcessamentos: processamentos.length,
      totalClientes: clientes.length,
      totalBases: bases.length,
      processamentos,
      clientes,
      bases
    })
  } catch (err: any) {
    console.warn('Erro ao conectar diretamente no SQL Server dbSuporte via Vercel (firewall AWS/IP restrito):', err.message)
    // Fallback gracioso para Supabase na nuvem quando Vercel não possui IP liberado no firewall do SQL Server
    try {
      const { createClient } = await import('@supabase/supabase-js')
      const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://dnrlcidwgkwfsivlqtba.supabase.co'
      const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ZCYndadkUgmhVx7FdDxdJA_KeooUPsk'
      const supabase = createClient(supabaseUrl, supabaseKey)

      const { quinzena, mes, ano } = req.query
      let qBuilder = supabase.from('shopee_processamentos').select('*')
      if (quinzena && mes && ano) {
        qBuilder = qBuilder.eq('quinzena', Number(quinzena)).eq('mes', Number(mes)).eq('ano', Number(ano))
      }

      const [resProc, resCli, resBases] = await Promise.all([
        qBuilder,
        supabase.from('clientes').select('id, nome_empresa, tipo, processos_shopee').eq('tipo', 'SHOPEE'),
        supabase.from('bases').select('id, nome_base, cliente_id')
      ])

      const clientes = (resCli.data || []).map((c: any) => ({
        ...c,
        id: c.id ? String(c.id).toLowerCase() : c.id,
        processos_shopee: Array.isArray(c.processos_shopee) ? c.processos_shopee : []
      }))

      const bases = (resBases.data || []).map((b: any) => ({
        ...b,
        id: b.id ? String(b.id).toLowerCase() : b.id,
        cliente_id: b.cliente_id ? String(b.cliente_id).toLowerCase() : b.cliente_id
      }))

      const processamentos = (resProc.data || []).map((p: any) => ({
        ...p,
        id: p.id ? String(p.id).toLowerCase() : p.id,
        transportadora_id: p.transportadora_id ? String(p.transportadora_id).toLowerCase() : p.transportadora_id
      }))

      res.status(200).json({
        ok: true,
        fonte: 'Supabase (Sincronizado)',
        totalProcessamentos: processamentos.length,
        totalClientes: clientes.length,
        totalBases: bases.length,
        processamentos,
        clientes,
        bases
      })
    } catch (fallbackErr: any) {
      console.error('Erro no fallback do Supabase:', fallbackErr)
      res.status(500).json({
        ok: false,
        erro: fallbackErr.message || 'Erro ao consultar base de dados'
      })
    }
  } finally {
    if (pool) {
      try {
        await pool.close()
      } catch (_) {}
    }
  }
}
