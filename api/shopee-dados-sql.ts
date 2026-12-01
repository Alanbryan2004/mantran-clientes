import type { VercelRequest, VercelResponse } from '@vercel/node'
import sql from 'mssql'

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

let cachedPool: sql.ConnectionPool | null = null

async function getPool(): Promise<sql.ConnectionPool> {
  if (cachedPool && cachedPool.connected) return cachedPool
  const poolInstance = new sql.ConnectionPool(SQL_CONFIG)
  poolInstance.on('error', () => { cachedPool = null })
  cachedPool = await poolInstance.connect()
  return cachedPool
}

async function fetchAllDab(url: string): Promise<any[]> {
  let rows: any[] = []
  let next: string | null = url
  while (next) {
    const r = await fetch(next)
    if (!r.ok) throw new Error(`DAB HTTP ${r.status}`)
    const j: any = await r.json()
    if (Array.isArray(j.value)) rows = rows.concat(j.value)
    next = j.nextLink || null
  }
  return rows
}

function normalizarClientes(raw: any[]) {
  return (raw || []).map((c: any) => {
    let processos = c.processos_shopee
    if (typeof processos === 'string') {
      try { processos = JSON.parse(processos) } catch { processos = [] }
    }
    return {
      ...c,
      id: c.id ? String(c.id).toLowerCase() : c.id,
      processos_shopee: Array.isArray(processos) ? processos : []
    }
  })
}

function normalizarBases(raw: any[]) {
  return (raw || []).map((b: any) => ({
    ...b,
    id: b.id ? String(b.id).toLowerCase() : b.id,
    cliente_id: b.cliente_id ? String(b.cliente_id).toLowerCase() : b.cliente_id
  }))
}

function normalizarProcessamentos(raw: any[]) {
  return (raw || []).map((p: any) => ({
    ...p,
    id: p.id ? String(p.id).toLowerCase() : p.id,
    transportadora_id: p.transportadora_id ? String(p.transportadora_id).toLowerCase() : p.transportadora_id,
    data_inicio: p.data_inicio ? new Date(p.data_inicio).toISOString() : null,
    data_fim: p.data_fim ? new Date(p.data_fim).toISOString() : null,
    created_at: p.created_at ? new Date(p.created_at).toISOString() : null,
    updated_at: p.updated_at ? new Date(p.updated_at).toISOString() : null
  }))
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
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

  const { quinzena, mes, ano } = req.query

  // 1. Se DAB_URL estiver configurada no ambiente, consulta o DAB (SQL Server)
  const dabUrl = (process.env.DAB_URL || '').replace(/\/+$/, '')
  if (dabUrl) {
    try {
      const filtroProc = quinzena && mes && ano
        ? `&$filter=${encodeURIComponent(`quinzena eq ${Number(quinzena)} and mes eq ${Number(mes)} and ano eq ${Number(ano)}`)}`
        : ''
      const [rawProc, rawCli, rawBases] = await Promise.all([
        fetchAllDab(`${dabUrl}/api/shopee_processamentos?$first=500${filtroProc}`),
        fetchAllDab(`${dabUrl}/api/clientes?$select=id,nome_empresa,tipo,processos_shopee&$filter=${encodeURIComponent("tipo eq 'SHOPEE'")}&$first=500`),
        fetchAllDab(`${dabUrl}/api/bases?$select=id,nome_base,cliente_id&$first=500`)
      ])
      const clientes = normalizarClientes(rawCli)
      const bases = normalizarBases(rawBases)
      const processamentos = normalizarProcessamentos(rawProc)
      res.status(200).json({
        ok: true,
        fonte: 'SQL Server (DAB)',
        totalProcessamentos: processamentos.length,
        totalClientes: clientes.length,
        totalBases: bases.length,
        processamentos,
        clientes,
        bases
      })
      return
    } catch (dabErr: any) {
      console.warn('Erro ao consultar DAB_URL, tentando conexão direta SQL Server:', dabErr?.message)
    }
  }

  // 2. Conexão direta 100% SQL Server (dbSuporte) — SEM fallback para Supabase
  try {
    const pool = await getPool()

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

    const clientes = normalizarClientes(resCli.recordset || [])
    const bases = normalizarBases(resBases.recordset || [])
    const processamentos = normalizarProcessamentos(resProc.recordset || [])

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
    cachedPool = null
    console.error('Erro ao consultar SQL Server dbSuporte para Processamento Shopee:', err?.message)
    res.status(503).json({
      ok: false,
      fonte: 'SQL Server (dbSuporte)',
      erro: `Não foi possível conectar ao SQL Server (dbSuporte): ${err?.message || 'Erro desconhecido'}`
    })
  }
}
