import { supabase } from './supabase'
import { sortEtapasWithOrder } from './implantacaoPrazo'
import { syncCnpjChangeToShopee4PL, removeBaseFromAllProjetos } from './shopee4plSync'

// ----------------------------------------------------
// Supabase-based API (previously DAB/SQL Server)
// All methods maintain the same interface as before
// ----------------------------------------------------

// Retorna o dia civil (YYYY-MM-DD) no fuso de Brasília, independente do fuso do ambiente/servidor.
// Evita que um ponto batido à noite (ex.: 22:19) seja gravado no dia seguinte por causa do UTC.
const _normNomeEmpresa = (s: string | null | undefined) =>
  (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Acesso de PORTAL (tabela `usuario`, perfil Cliente) que pertence a uma empresa
export interface UsuarioPortalEmpresa {
  id: string
  nome: string
  login: string
  email: string | null
  origem: 'implantacao' | 'contato' // login antigo "<Empresa>@Mantran" | acesso de um contato da empresa
  ativo: boolean
}

// Localiza os acessos de portal de uma empresa:
//  - login antigo da implantação "<Empresa>@Mantran" (nome igual, ignorando acento, maiúsculas e pontuação);
//  - acessos dos contatos da empresa (login = e-mail do contato, ticket_contatos.empresa_id = empresa).
// Só considera perfil 'Cliente': nunca toca em funcionários. Não devolve senha.
// Se outra empresa ATIVA tiver nome equivalente, o login antigo não é incluído (evita apagar o de outra empresa).
export async function localizarUsuariosPortalDaEmpresa(clienteId: string, nomeEmpresa: string): Promise<UsuarioPortalEmpresa[]> {
  const alvo = _normNomeEmpresa(nomeEmpresa)

  const [{ data: contatos }, { data: usuarios, error }, { data: outrosClientes }] = await Promise.all([
    supabase.from('ticket_contatos').select('email').eq('empresa_id', clienteId),
    supabase.from('usuario').select('id, nome, login, ativo, email_pessoal').eq('perfil', 'Cliente'),
    supabase.from('clientes').select('id, nome_empresa').neq('id', clienteId)
  ])
  if (error) throw error

  const emailsContatos = new Set(
    (contatos || []).map((c: any) => String(c.email || '').trim().toLowerCase()).filter(Boolean)
  )
  const nomeAmbiguo = !!alvo && (outrosClientes || []).some((c: any) => _normNomeEmpresa(c.nome_empresa) === alvo)

  const achados: UsuarioPortalEmpresa[] = []
  for (const u of (usuarios || []) as any[]) {
    const login = String(u.login || '').trim()
    const emailU = String(u.email_pessoal || '').trim().toLowerCase()
    const ehLegado =
      !!alvo && !nomeAmbiguo && /@mantran$/i.test(login) &&
      (_normNomeEmpresa(login.replace(/@mantran$/i, '')) === alvo || _normNomeEmpresa(u.nome) === alvo)
    const ehContato = !!emailU && emailsContatos.has(emailU)
    if (!ehLegado && !ehContato) continue
    achados.push({
      id: u.id,
      nome: u.nome || '',
      login,
      email: emailU || null,
      origem: ehContato ? 'contato' : 'implantacao',
      ativo: !!u.ativo
    })
  }
  return achados
}

// Extrai todos os e-mails válidos associados a um registro da tabela `usuario`
function extrairEmailsDoUsuario(u?: { login?: string | null; email_pessoal?: string | null; email_corporativo?: string | null } | null): string[] {
  if (!u) return []
  const candidatos = [u.login, u.email_pessoal, u.email_corporativo]
  const emails = new Set<string>()
  for (const c of candidatos) {
    const limpo = String(c || '').trim().toLowerCase()
    if (limpo && limpo.includes('@') && !limpo.endsWith('@mantran')) {
      emails.add(limpo)
    }
  }
  return [...emails]
}

// Busca contatos na tabela `ticket_contatos` que correspondam a qualquer um dos e-mails informados
async function buscarContatosPorEmails(emails: string[]): Promise<{ id: string; email: string | null; email_secundario: string | null }[]> {
  const limpos = [...new Set(emails.map(e => String(e || '').trim().toLowerCase()).filter(Boolean))]
  if (limpos.length === 0) return []
  const filtros: string[] = []
  for (const e of limpos) {
    filtros.push(`email.ilike.${e}`, `email_secundario.ilike.${e}`)
  }
  const { data, error } = await supabase
    .from('ticket_contatos')
    .select('id, email, email_secundario')
    .or(filtros.join(','))
  if (error || !data) return []
  const setEmails = new Set(limpos)
  return data.filter((ct: any) => {
    const e1 = String(ct.email || '').trim().toLowerCase()
    const e2 = String(ct.email_secundario || '').trim().toLowerCase()
    return setEmails.has(e1) || setEmails.has(e2)
  })
}

// Exclui os contatos vinculados aos e-mails informados (desvinculando os tickets antes)
async function excluirContatosPorEmails(emails: string[]): Promise<void> {
  try {
    const contatos = await buscarContatosPorEmails(emails)
    for (const ct of contatos) {
      await supabase.from('tickets').update({ contato_id: null }).eq('contato_id', ct.id)
      await supabase.from('ticket_contatos').delete().eq('id', ct.id)
    }
  } catch (err) {
    console.warn('Falha ao sincronizar exclusão com ticket_contatos:', err)
  }
}

// Sincroniza o status ativo/inativo nos contatos vinculados aos e-mails informados
async function sincronizarStatusContatosPorEmails(emails: string[], ativo: boolean): Promise<void> {
  try {
    const contatos = await buscarContatosPorEmails(emails)
    if (contatos.length === 0) return
    const ids = contatos.map(c => c.id)
    await supabase
      .from('ticket_contatos')
      .update({ ativo, updated_at: new Date().toISOString() })
      .in('id', ids)
  } catch (err) {
    console.warn('Falha ao sincronizar status ativo com ticket_contatos:', err)
  }
}

export function dataBrasilia(d: Date = new Date()): string {
  // en-CA formata como YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d)
}

export function checkCheckpointCompleto(dados: any, isShopee: boolean = true) {
  const pendencias: string[] = []

  // 1. CNPJs
  const cnpjs = dados?.cnpjs || []
  const hasValidCnpj = cnpjs.length > 0 && cnpjs.every((c: any) => c.cnpj && c.cnpj.trim().length >= 14 && c.razao_social)
  if (!hasValidCnpj) {
    pendencias.push('CNPJ dos emissores')
  }

  // 2. Tributação
  const hasValidTrib = cnpjs.length > 0 && cnpjs.every((c: any) => c.tributacao)
  if (!hasValidTrib) {
    pendencias.push('Regime Tributário')
  }

  // 3. Processos Shopee & Line Haul
  if (isShopee) {
    const processos = dados?.processos_shopee || []
    if (processos.length === 0) {
      pendencias.push('Processos Shopee')
    }
    if (processos.includes('Line Haul')) {
      const percursos = dados?.percursos_line_haul || []
      const percursosOk = percursos.length > 0 && percursos.every((p: any) =>
        p.cnpj_hub_shopee && p.cidade_origem && p.cnpj_recebedor && p.endereco_destino
      )
      if (!percursosOk) {
        pendencias.push('Percurso do Line Haul')
      }
    }
  }

  // 4. RNTRC
  const hasValidRntrc = cnpjs.length > 0 && cnpjs.every((c: any) => c.rntrc && c.rntrc.trim().length > 0)
  if (!hasValidRntrc) {
    pendencias.push('RNTRC / ANTT')
  }

  // 5. CTe Anterior
  const hasValidCte = cnpjs.length > 0 && cnpjs.every((c: any) => c.ja_emitiu_cte !== null && c.ja_emitiu_cte !== undefined)
  if (!hasValidCte) {
    pendencias.push('Histórico CTe')
  }

  // 6. Usuários (Email é opcional, apenas Nome é obrigatório)
  const usuarios = dados?.usuarios || []
  const hasValidUsers = usuarios.length > 0 && usuarios.some((u: any) => u.nome && u.nome.trim().length > 0)
  if (!hasValidUsers) {
    pendencias.push('Usuários do Sistema')
  }

  // 7. NFSe
  if (dados?.nfse?.emitira_nfse === null || dados?.nfse?.emitira_nfse === undefined) {
    pendencias.push('Emissão de NFSe')
  }

  // 8. Certificado Digital
  const certsLista = Array.isArray(dados?.certificados_digitais) && dados.certificados_digitais.length > 0
    ? dados.certificados_digitais
    : (dados?.certificado_digital ? [dados.certificado_digital] : [])
  const certsPreenchidos = certsLista.filter((c: any) => c?.arquivo_nome || (c?.senha || '').trim())
  const hasValidCert = certsPreenchidos.length > 0 && certsPreenchidos.every((c: any) => c?.arquivo_nome && (c?.senha || '').trim())
  if (!hasValidCert) {
    pendencias.push('Certificado Digital (.pfx) e Senha')
  }

  // 9. Tabela de Frete (apenas para Shopee)
  if (isShopee) {
    const frete = dados?.tabela_frete
    if (!frete?.arquivo_nome && !frete?.observacoes) {
      pendencias.push('Tabela de Frete')
    }
  }

  // 10. CST & Aditivo (apenas para Shopee; CST customizada é opcional, só é pendência se o cliente marcou que DESEJA habilitar CST mas não anexou o aditivo)
  if (isShopee) {
    const cst = dados?.cst_config
    if (cst?.habilitar_cst === true) {
      if (!cst?.arquivo_aditivo_nome) {
        pendencias.push('Aditivo Assinado')
      }
    }
  }

  return {
    isCompleto: pendencias.length === 0,
    pendencias
  }
}

export const api = {
  // --- Auth ---
  async authenticateUser(login: string, senha: string) {
    const cleanLogin = (login || '').trim()
    const cleanSenha = (senha || '').trim()
    const { data, error } = await supabase
      .from('usuario')
      .select('*')
      .ilike('login', cleanLogin)
      .eq('senha', cleanSenha)
      .eq('ativo', true)

    if (error) throw error
    if (!data || data.length === 0) return null
    const user = data[0]
    const loginLower = (user.login || '').trim().toLowerCase()

    // Cliente do PORTAL DE TICKETS: loga com o próprio e-mail (login contém '@' e NÃO é @mantran).
    // Vê apenas os tickets casados com esse e-mail.
    const ehEmail = loginLower.includes('@') && !loginLower.endsWith('@mantran')
    if (ehEmail && (user.perfil === 'Usuario' || user.perfil === 'Cliente')) {
      return {
        ...user,
        perfil: 'Cliente',
        cliente_email: loginLower,
        implantacao_id: null
      }
    }


    // Perfil Dashboard / Modo TV
    if (user.perfil === 'Dashboard' || (user.cargo || '').trim().toLowerCase() === 'dashboard' || loginLower === 'dashboard') {
      return {
        ...user,
        perfil: 'Dashboard'
      }
    }

    // Cliente "legado" por implantação (login termina em @mantran)
    if (loginLower.endsWith('@mantran') && (user.perfil === 'Usuario' || user.perfil === 'Cliente')) {
      const clienteImpl = await api.getImplantacaoForLoggedCliente(user.nome || user.login).catch(() => null)
      return {
        ...user,
        perfil: 'Cliente',
        implantacao_id: clienteImpl?.id || null
      }
    }
    return user
  },


  // --- Acesso de contatos ao portal (função serverless /api/acesso-contato) ---
  // Lê a resposta com segurança: se a rota não existir neste ambiente (ex.: `npm run dev`),
  // o corpo vem vazio/HTML e não deve quebrar com "Unexpected end of JSON input".
  async _postAcessoContato(payload: Record<string, unknown>): Promise<{ ok: boolean; erro?: string;[k: string]: any }> {
    let resp: Response
    try {
      resp = await fetch('/api/acesso-contato', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
    } catch {
      return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.' }
    }
    const texto = await resp.text()
    try {
      const json = JSON.parse(texto)
      return json && typeof json === 'object' ? json : { ok: false, erro: 'Resposta inesperada do servidor.' }
    } catch {
      return { ok: false, erro: 'O serviço de acesso não está disponível neste ambiente. Use o site publicado ou fale com o suporte.' }
    }
  },

  // "Cadastre-se" na tela de login: CNPJ (acha a empresa), nome, e-mail e senha.
  // Cria o acesso pendente e envia o e-mail de confirmação.
  async cadastrarCliente(dados: { cnpj: string; nome: string; email: string; senha: string; confirmarSenha: string; website?: string }) {
    return api._postAcessoContato({ acao: 'cadastrar', ...dados })
  },

  // Passo 1 do "Cadastre-se": confirma que o CNPJ é de uma empresa cadastrada na Mantran.
  // Em caso de sucesso devolve { ok: true, empresa: 'NOME' }; senão { ok: false, erro }.
  async validarCnpjCliente(cnpj: string) {
    return api._postAcessoContato({ acao: 'validar-cnpj', cnpj })
  },

  // Link do e-mail de confirmação: cria/vincula o contato à empresa e ativa o acesso.
  async confirmarCadastroCliente(token: string) {
    return api._postAcessoContato({ acao: 'confirmar', token })
  },

  // Botão "Liberar Acesso" da tela de Contatos: envia ao e-mail do contato o link para criar a senha.
  async liberarAcessoContato(contatoId: string) {
    return api._postAcessoContato({ acao: 'liberar', contatoId })
  },

  // Botão "Redefinir senha" (acesso já ativo): envia ao contato um link para criar uma nova senha.
  // A senha atual continua valendo até ele usar o link.
  async redefinirSenhaContato(contatoId: string) {
    return api._postAcessoContato({ acao: 'redefinir', contatoId })
  },

  // Página aberta pelo link do e-mail: a pessoa define a própria senha.
  async definirSenhaAcesso(token: string, senha: string, confirmarSenha: string) {
    return api._postAcessoContato({ acao: 'definir-senha', token, senha, confirmarSenha })
  },

  // Situação do acesso de cada contato (chave = e-mail em minúsculas).
  // estado: 'ativo' = já criou a senha | 'pendente' = convite enviado, aguardando a pessoa criar a senha.
  // origem: 'autocadastro' | 'convite' | null | ativadoEm: data do cadastro (confirmação do e-mail / criação da senha).
  // temOrigem = false quando as colunas ainda não existem no banco (scripts/adicionar_origem_cadastro_usuario.sql).
  // Nunca lê a coluna de senha.
  async getAcessosPortal(): Promise<{ mapa: Record<string, AcessoPortal>; temOrigem: boolean }> {
    const mapa: Record<string, AcessoPortal> = {}
    let temOrigem = true
    for (let de = 0; ; de += 1000) {
      const r1 = await supabase
        .from('usuario')
        .select('login, ativo, email_pessoal, created_at, origem_cadastro, acesso_ativado_em')
        .eq('perfil', 'Cliente')
        .not('email_pessoal', 'is', null)
        .range(de, de + 999)
      let data: any[] | null = r1.data as any[] | null
      let error = r1.error
      if (error && /origem_cadastro|acesso_ativado_em/i.test(error.message || '')) {
        temOrigem = false
        const r2 = await supabase
          .from('usuario')
          .select('login, ativo, email_pessoal, created_at')
          .eq('perfil', 'Cliente')
          .not('email_pessoal', 'is', null)
          .range(de, de + 999)
        data = r2.data as any[] | null
        error = r2.error
      }
      if (error) throw error
      for (const u of (data || []) as any[]) {
        const email = String(u.email_pessoal || u.login || '').trim().toLowerCase()
        if (!email) continue
        const jaAtivou = !!u.acesso_ativado_em || !u.origem_cadastro
        mapa[email] = {
          estado: u.ativo ? 'ativo' : (jaAtivou ? 'inativo' : 'pendente'),
          origem: u.origem_cadastro ?? null,
          ativadoEm: u.acesso_ativado_em ?? null,
          criadoEm: u.created_at ?? null
        }
      }
      if (!data || data.length < 1000) break
    }
    return { mapa, temOrigem }
  },

  // --- Bases ---
  async getBasesWithClientes() {
    const { data, error } = await supabase
      .from('bases')
      .select(`
        id,
        nome_base,
        status,
        migrada,
        cliente_id,
        clientes (
          id,
          nome_empresa,
          tipo,
          possui_aditivo,
          arquivo_aditivo_nome,
          arquivo_aditivo_tamanho,
          modulos ( nome_modulo, ativo ),
          usuarios_gpo ( login, senha )
        )
      `)
      .order('nome_base', { ascending: true })

    if (error) throw error

    return (data || []).map((b: any) => ({
      id: b.id,
      nome_base: b.nome_base,
      status: b.status,
      migrada: b.migrada,
      cliente_id: b.cliente_id,
      clientes: b.clientes ? {
        id: b.clientes.id,
        nome_empresa: b.clientes.nome_empresa,
        tipo: b.clientes.tipo,
        possui_aditivo: b.clientes.possui_aditivo,
        arquivo_aditivo_nome: b.clientes.arquivo_aditivo_nome,
        // arquivo_aditivo_base64 NÃO é trazido na listagem (reduz egress); busca-se sob demanda
        arquivo_aditivo_tamanho: b.clientes.arquivo_aditivo_tamanho,
        modulos: b.clientes.modulos || [],
        usuarios_gpo: b.clientes.usuarios_gpo || []
      } : null
    }))
  },

  // Busca o conteúdo (base64) do aditivo de UM cliente — sob demanda, para não trafegar
  // esse arquivo pesado em toda listagem de clientes (economia de egress).
  async getAditivoByClienteId(clienteId: string): Promise<{ nome: string | null; base64: string | null; tamanho: number | null } | null> {
    if (!clienteId) return null
    const { data, error } = await supabase
      .from('clientes')
      .select('arquivo_aditivo_nome, arquivo_aditivo_base64, arquivo_aditivo_tamanho')
      .eq('id', clienteId)
      .maybeSingle()
    if (error) throw error
    if (!data) return null
    return {
      nome: data.arquivo_aditivo_nome ?? null,
      base64: data.arquivo_aditivo_base64 ?? null,
      tamanho: data.arquivo_aditivo_tamanho ?? null
    }
  },

  async getBasesCount() {
    const { count, error } = await supabase
      .from('bases')
      .select('*', { count: 'exact', head: true })

    if (error) throw error
    return count || 0
  },

  async insertBases(basesArray: { nome_base: string }[]) {
    const { error } = await supabase
      .from('bases')
      .insert(basesArray)

    if (error) throw error
  },

  async getBaseByName(nomeBase: string) {
    const { data, error } = await supabase
      .from('bases')
      .select('*')
      .eq('nome_base', nomeBase)
      .single()

    if (error) throw error
    return data
  },

  // --- CNPJs e Agency ID por Base (tabela base_cnpjs) ---
  async getAllBaseCnpjs(): Promise<BaseCnpj[]> {
    const { data, error } = await supabase
      .from('base_cnpjs')
      .select('*')
      .order('cnpj', { ascending: true })
      .limit(5000)

    if (error) throw error
    return (data || []) as BaseCnpj[]
  },

  async getCnpjsByBase(nomeBase: string): Promise<BaseCnpj[]> {
    const { data, error } = await supabase
      .from('base_cnpjs')
      .select('*')
      .eq('nome_base', nomeBase)
      .order('ativo', { ascending: false })
      .order('cnpj', { ascending: true })

    if (error) throw error
    return (data || []) as BaseCnpj[]
  },

  async insertBaseCnpj(payload: { nome_base: string; cnpj: string; agency_id?: string | null; ativo?: boolean }): Promise<BaseCnpj> {
    const cnpjLimpo = String(payload.cnpj || '').replace(/\D/g, '')
    const agencyLimpo = payload.agency_id?.trim() || null
    const row: Record<string, any> = {
      nome_base: payload.nome_base.trim(),
      cnpj: cnpjLimpo,
      ativo: payload.ativo !== undefined ? Boolean(payload.ativo) : true,
    }
    if (agencyLimpo !== null) {
      row.agency_id = agencyLimpo
    }

    let { data, error } = await supabase
      .from('base_cnpjs')
      .insert(row)
      .select('*')
      .single()

    if (error && /agency_id/i.test(error.message || '')) {
      if (agencyLimpo) {
        throw new Error('A coluna "agency_id" ainda não existe na tabela base_cnpjs. Execute o script SQL no Supabase primeiro.')
      }
      const { agency_id: _, ...semAgency } = row
      ; ({ data, error } = await supabase.from('base_cnpjs').insert(semAgency).select('*').single())
    }
    if (error) {
      if (error.code === '23505') {
        throw new Error('Este CNPJ já está cadastrado para esta base.')
      }
      throw error
    }
    const criado = data as BaseCnpj
    if (criado.agency_id) {
      await syncCnpjChangeToShopee4PL({
        nomeBase: criado.nome_base,
        cnpj: criado.cnpj,
        agencyId: criado.agency_id,
        mode: 'upsert',
      })
    }
    return criado
  },

  async updateBaseCnpj(id: string, payload: { agency_id?: string | null; cnpj?: string; ativo?: boolean }): Promise<BaseCnpj> {
    const { data: anterior } = await supabase
      .from('base_cnpjs')
      .select('nome_base, cnpj, agency_id')
      .eq('id', id)
      .maybeSingle()

    const patch: Record<string, any> = { updated_at: new Date().toISOString() }
    if (payload.agency_id !== undefined) patch.agency_id = payload.agency_id?.trim() || null
    if (payload.cnpj !== undefined) patch.cnpj = String(payload.cnpj || '').replace(/\D/g, '')
    if (payload.ativo !== undefined) patch.ativo = Boolean(payload.ativo)

    const { data, error } = await supabase
      .from('base_cnpjs')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single()

    if (error) {
      if (/agency_id/i.test(error.message || '')) {
        throw new Error('A coluna "agency_id" ainda não existe na tabela base_cnpjs. Execute o script SQL no Supabase primeiro.')
      }
      if (error.code === '23505') {
        throw new Error('Este CNPJ já está cadastrado para esta base.')
      }
      throw error
    }
    const atualizado = data as BaseCnpj
    if (payload.agency_id !== undefined || payload.cnpj !== undefined) {
      await syncCnpjChangeToShopee4PL({
        nomeBase: atualizado.nome_base,
        cnpj: atualizado.cnpj,
        agencyId: atualizado.agency_id,
        previousCnpj: anterior?.cnpj,
        mode: 'upsert',
      })
    }
    return atualizado
  },

  async deleteBaseCnpj(id: string): Promise<void> {
    const { data: anterior } = await supabase
      .from('base_cnpjs')
      .select('nome_base, cnpj')
      .eq('id', id)
      .maybeSingle()

    const { error } = await supabase
      .from('base_cnpjs')
      .delete()
      .eq('id', id)

    if (error) throw error

    if (anterior?.nome_base && anterior?.cnpj) {
      await syncCnpjChangeToShopee4PL({
        nomeBase: anterior.nome_base,
        cnpj: anterior.cnpj,
        mode: 'delete',
      })
    }
  },

  async updateBase(baseId: string, updates: any) {
    const { error } = await supabase
      .from('bases')
      .update(updates)
      .eq('id', baseId)

    if (error) throw error
  },

  // --- Clientes ---
  async insertCliente(cliente: {
    nome_empresa: string,
    tipo: string,
    possui_aditivo: boolean,
    arquivo_aditivo_nome?: string | null,
    arquivo_aditivo_base64?: string | null,
    arquivo_aditivo_tamanho?: number | null
  }) {
    const { data, error } = await supabase
      .from('clientes')
      .insert(cliente)
      .select()
      .single()

    if (error) throw error
    return data
  },

  async updateCliente(clienteId: string, updates: any) {
    // Remove chaves undefined para NÃO sobrescrever colunas que não foram alteradas
    // (ex.: arquivo_aditivo_base64 quando o anexo não foi trocado na edição).
    const limpo: Record<string, any> = {}
    for (const [k, v] of Object.entries(updates || {})) {
      if (v !== undefined) limpo[k] = v
    }
    const { error } = await supabase
      .from('clientes')
      .update(limpo)
      .eq('id', clienteId)

    if (error) throw error
  },

  // Busca processos/operações Shopee do cliente (com fallback para implantacoes)
  async getClienteProcessosShopee(clienteId: string, clienteNome?: string): Promise<{ tipo: string; processos: string[] }> {
    if (!clienteId) return { tipo: '', processos: [] }

    let tipo = ''
    let processos: string[] = []

    // 1. Tentar ler do cadastro do cliente
    try {
      const { data: cliente, error } = await supabase
        .from('clientes')
        .select('*')
        .eq('id', clienteId)
        .maybeSingle()

      if (!error && cliente) {
        tipo = cliente.tipo || ''
        if (Array.isArray(cliente.processos_shopee) && cliente.processos_shopee.length > 0) {
          processos = cliente.processos_shopee
        }
      }
    } catch (err) {
      console.warn('Aviso ao buscar cliente para processos:', err)
    }

    // 2. Se processos ainda vazios, tentar ler das implantações desse cliente
    if (processos.length === 0) {
      try {
        let { data: imp } = await supabase
          .from('implantacoes')
          .select('id, tipo_cliente, operacoes_shopee')
          .eq('cliente_id', clienteId)
          .maybeSingle()

        // Fallback por nome se cliente_id não encontrar
        if (!imp && clienteNome) {
          const { data: impNome } = await supabase
            .from('implantacoes')
            .select('id, tipo_cliente, operacoes_shopee')
            .ilike('nome_empresa', clienteNome.trim())
            .maybeSingle()
          imp = impNome
        }

        if (imp) {
          if (!tipo && imp.tipo_cliente) tipo = imp.tipo_cliente
          if (Array.isArray(imp.operacoes_shopee) && imp.operacoes_shopee.length > 0) {
            processos = imp.operacoes_shopee
            // Sincroniza de volta no cliente silenciosamente
            try {
              await supabase
                .from('clientes')
                .update({ processos_shopee: processos })
                .eq('id', clienteId)
            } catch { }
          }
        }
      } catch (err) {
        console.warn('Aviso ao buscar fallback de processos em implantacoes:', err)
      }
    }

    return { tipo, processos }
  },

  // Atualiza processos Shopee do cliente e mantém sincronizado com a tabela de implantações
  async updateClienteProcessosShopee(clienteId: string, processos: string[], clienteNome?: string): Promise<void> {
    if (!clienteId) return

    // 1. Atualizar na tabela clientes
    try {
      await supabase
        .from('clientes')
        .update({ processos_shopee: processos })
        .eq('id', clienteId)
    } catch (err) {
      console.warn('Aviso ao atualizar clientes.processos_shopee:', err)
    }

    // 2. Sincronizar na tabela implantacoes (se existir para este cliente)
    try {
      const { data: impAtualizada } = await supabase
        .from('implantacoes')
        .update({ operacoes_shopee: processos })
        .eq('cliente_id', clienteId)
        .select('id')

      if ((!impAtualizada || impAtualizada.length === 0) && clienteNome) {
        await supabase
          .from('implantacoes')
          .update({ operacoes_shopee: processos })
          .ilike('nome_empresa', clienteNome.trim())
      }
    } catch (err) {
      console.warn('Aviso ao sincronizar operacoes_shopee em implantacoes:', err)
    }
  },

  async getClientesDesativados(): Promise<any[]> {
    const { data, error } = await supabase
      .from('clientes_desativados')
      .select('id, cliente_id_original, nome_empresa, tipo, base_nome, desativado_em')
    if (error) {
      console.warn('Aviso ao buscar clientes desativados:', error)
      return []
    }
    return data || []
  },

  async deleteCliente(clienteId: string) {
    try {
      // 1. Obtém os dados do cliente antes de remover da tabela ativa
      const { data: cli } = await supabase
        .from('clientes')
        .select('nome_empresa')
        .eq('id', clienteId)
        .maybeSingle()

      // 2. Preserva os contatos associados: marca como inativos (ativo = false),
      // garante o preenchimento permanente de empresa_nome e mantém empresa_id
      // para caso o cliente retorne algum dia.
      if (cli?.nome_empresa) {
        await supabase
          .from('ticket_contatos')
          .update({
            ativo: false,
            empresa_nome: cli.nome_empresa,
            empresa_id: clienteId
          })
          .eq('empresa_id', clienteId)
      }
      // 2b. Se ainda houver alguma base vinculada diretamente a este cliente,
      // remove dos projetos para não deixar sujeira
      const { data: basesVinculadas } = await supabase
        .from('bases')
        .select('id, nome_base')
        .eq('cliente_id', clienteId)

      for (const b of basesVinculadas || []) {
        await removeBaseFromAllProjetos(b.id)
      }
    } catch (e) {
      console.warn('Aviso ao preservar contatos ao excluir cliente:', e)
    }

    const { error } = await supabase
      .from('clientes')
      .delete()
      .eq('id', clienteId)

    if (error) throw error
  },

  // Desativa o cliente migrando todo o histórico para a tabela clientes_desativados,
  // preservando a base que utilizava, credenciais, módulos, aditivos e checkpoints,
  // e limpando a base para ficar com status 'Disponível'.
  async desativarCliente(clienteId: string, baseNome: string, nomeEmpresa?: string, motivo?: string) {
    let usuarioExecutor = 'Administrador'
    try {
      const stored = typeof window !== 'undefined' ? localStorage.getItem('@Mantran:user') : null
      if (stored) {
        const u = JSON.parse(stored)
        usuarioExecutor = u.nome || u.login || 'Administrador'
      }
    } catch { }

    // 1. Coletar dados do cliente atual
    const { data: cliente } = await supabase
      .from('clientes')
      .select('*')
      .eq('id', clienteId)
      .maybeSingle()

    // 2. Coletar usuários GPO vinculados
    const { data: usuariosGpo } = await supabase
      .from('usuarios_gpo')
      .select('*')
      .eq('cliente_id', clienteId)

    // 3. Coletar módulos ativos
    const { data: modulos } = await supabase
      .from('modulos')
      .select('*')
      .eq('cliente_id', clienteId)

    // 3b. Coletar os acessos de PORTAL da empresa (login antigo @Mantran e acessos dos contatos).
    // Entram no histórico (sem senha) e são excluídos junto com a empresa, no passo 9.
    const usuariosPortal = await localizarUsuariosPortalDaEmpresa(clienteId, cliente?.nome_empresa || nomeEmpresa || '')

    // 4. Coletar base vinculada, CNPJs e participação em projetos (para histórico antes de limpar)
    const baseData = await api.getBaseByName(baseNome).catch(() => null)
    const baseCnpjsSnapshot = baseNome
      ? await api.getCnpjsByBase(baseNome).catch(() => [])
      : []
    let projetosSnapshot: { projeto_bases: any[]; projeto_dados: any[] } = {
      projeto_bases: [],
      projeto_dados: [],
    }
    if (baseData?.id) {
      try {
        const [{ data: pb }, { data: pd }] = await Promise.all([
          supabase.from('projeto_bases').select('*').eq('base_id', baseData.id),
          supabase.from('projeto_dados').select('*').eq('base_id', baseData.id),
        ])
        projetosSnapshot = { projeto_bases: pb || [], projeto_dados: pd || [] }
      } catch (e) {
        console.warn('Aviso ao coletar snapshot de projetos:', e)
      }
    }

    // 5. Coletar implantação e checkpoint (se houver)
    let implantacaoSnapshot: any = null
    try {
      const { data: imp } = await supabase
        .from('implantacoes')
        .select('*, implantacao_etapas(*)')
        .or(`cliente_id.eq.${clienteId},nome_empresa.ilike.%${cliente?.nome_empresa || nomeEmpresa || ''}%`)
        .limit(1)
        .maybeSingle()

      if (imp) {
        const cp = await api.getImplantacaoCheckpoint(imp.id).catch(() => null)
        implantacaoSnapshot = {
          implantacao: imp,
          checkpoint: cp
        }
      }
    } catch (e) {
      console.warn('Implantação não encontrada para o cliente desativado:', e)
    }

    // 6. Montar o snapshot consolidado
    const senhaPadrao = (usuariosGpo && usuariosGpo[0]?.senha) || null

    const snapshotCompleto = {
      cliente,
      base: baseData,
      base_cnpjs: baseCnpjsSnapshot,
      projetos: projetosSnapshot,
      usuarios_gpo: usuariosGpo || [],
      usuarios_portal: usuariosPortal, // acessos de portal removidos (sem senha)
      modulos: modulos || [],
      implantacao: implantacaoSnapshot,
      desativado_em: new Date().toISOString(),
      desativado_por: usuarioExecutor,
      motivo: motivo || null
    }

    // 7. Salvar na tabela clientes_desativados (se já criada via SQL)
    const registroDesativado = {
      cliente_id_original: clienteId,
      nome_empresa: cliente?.nome_empresa || nomeEmpresa || 'Empresa Desconhecida',
      tipo: cliente?.tipo || 'NORMAL',
      ativo: false,
      base_id: baseData?.id || null,
      base_nome: baseNome,
      base_status_anterior: baseData?.status || 'Ocupada',
      senha_padrao: senhaPadrao,
      usuarios_gpo_json: usuariosGpo || [],
      modulos_json: modulos || [],
      possui_aditivo: cliente?.possui_aditivo || false,
      arquivo_aditivo_nome: cliente?.arquivo_aditivo_nome || null,
      arquivo_aditivo_base64: cliente?.arquivo_aditivo_base64 || null,
      arquivo_aditivo_tamanho: cliente?.arquivo_aditivo_tamanho || null,
      implantacao_id: implantacaoSnapshot?.implantacao?.id || null,
      implantacao_dados_json: implantacaoSnapshot,
      data_cadastro_original: cliente?.created_at || null,
      desativado_em: new Date().toISOString(),
      desativado_por: usuarioExecutor,
      motivo: motivo || null,
      dados_completos_json: snapshotCompleto
    }

    try {
      const { error: insertErr } = await supabase
        .from('clientes_desativados')
        .insert(registroDesativado)

      if (insertErr) {
        console.warn('Aviso ao arquivar em clientes_desativados:', insertErr)
      }
    } catch (e) {
      console.warn('Falha na inserção em clientes_desativados:', e)
    }

    // 8. Liberar a base e definir status 'Disponível'
    if (baseData) {
      await api.updateBase(baseData.id, { cliente_id: null, status: 'Disponível' })
      // 8b. Remover a base de TODOS os projetos ativos (ex.: Shopee 4PL, Migração AWS, etc.)
      // para não deixar sujeira de clientes excluídos nos projetos
      await removeBaseFromAllProjetos(baseData.id)
    }

    // 8c. Limpar os CNPJs/Agency IDs antigos vinculados à base liberada (já arquivados no snapshot)
    if (baseNome) {
      try {
        await supabase.from('base_cnpjs').delete().eq('nome_base', baseNome)
      } catch (e) {
        console.warn('Aviso ao limpar base_cnpjs da base liberada:', e)
      }
    }

    // 9. Excluir dependências ativas
    await api.deleteUsuariosByCliente(clienteId)
    await api.deleteModulosByCliente(clienteId)

    // 9b. Desativar TODOS os contatos da empresa excluída e preservar permanentemente o vínculo
    // (empresa_nome gravado e empresa_id mantido, com ativo = false)
    const nomeEmpresaFinal = (cliente?.nome_empresa || nomeEmpresa || '').trim()
    try {
      if (clienteId) {
        await supabase
          .from('ticket_contatos')
          .update({
            ativo: false,
            ...(nomeEmpresaFinal ? { empresa_nome: nomeEmpresaFinal } : {})
          })
          .eq('empresa_id', clienteId)
      }
      if (nomeEmpresaFinal) {
        await supabase
          .from('ticket_contatos')
          .update({
            ativo: false,
            empresa_nome: nomeEmpresaFinal,
            ...(clienteId ? { empresa_id: clienteId } : {})
          })
          .ilike('empresa_nome', nomeEmpresaFinal)
      }
    } catch (errContatos) {
      console.warn('Aviso ao desativar contatos da empresa excluída:', errContatos)
    }

    // Excluir os acessos de login no portal da empresa (quem tinha login deixa de conseguir entrar).
    // Os contatos NÃO são apagados (preservam o histórico de chamados); ficam marcados como inativos.
    if (usuariosPortal.length > 0) {
      const { error: errPortal } = await supabase
        .from('usuario')
        .delete()
        .in('id', usuariosPortal.map(u => u.id))
        .eq('perfil', 'Cliente') // trava extra: nunca remove funcionário
      if (errPortal) throw errPortal
      await sincronizarStatusContatosPorEmails(
        usuariosPortal.map(u => u.email || '').filter(Boolean),
        false
      )
    }

    // 10. Excluir cliente da tabela ativa
    await api.deleteCliente(clienteId)
  },

  // --- Usuarios_GPO ---
  async getUsuariosByCliente(clienteId: string) {
    const { data, error } = await supabase
      .from('usuarios_gpo')
      .select('*')
      .eq('cliente_id', clienteId)

    if (error) throw error
    return data || []
  },

  async insertUsuario(usuario: { cliente_id: string, login: string, senha?: string }) {
    const { error } = await supabase
      .from('usuarios_gpo')
      .insert(usuario)

    if (error) throw error
  },

  async updateUsuariosByCliente(clienteId: string, updates: any) {
    const { error } = await supabase
      .from('usuarios_gpo')
      .update(updates)
      .eq('cliente_id', clienteId)

    if (error) throw error
  },

  async deleteUsuariosByCliente(clienteId: string) {
    const { error } = await supabase
      .from('usuarios_gpo')
      .delete()
      .eq('cliente_id', clienteId)

    if (error) throw error
  },

  // --- Modulos ---
  async deleteModulosByCliente(clienteId: string) {
    const { error } = await supabase
      .from('modulos')
      .delete()
      .eq('cliente_id', clienteId)

    if (error) throw error
  },

  // --- Projetos ---
  async getProjetosAtivos() {
    const { data, error } = await supabase
      .from('projetos')
      .select('*')
      .eq('status', 'Em Andamento')

    if (error) throw error
    return data || []
  },

  async getProjetoColunas() {
    const { data, error } = await supabase
      .from('projeto_colunas')
      .select('*')
      .limit(1000)

    if (error) throw error
    return data || []
  },

  async getProjetoBases() {
    const { data, error } = await supabase
      .from('projeto_bases')
      .select('*')
      .limit(2000)

    if (error) throw error
    return data || []
  },

  async getProjetoDados() {
    let allData: any[] = []
    let from = 0
    const pageSize = 1000
    while (true) {
      const { data, error } = await supabase
        .from('projeto_dados')
        .select('*')
        .range(from, from + pageSize - 1)

      if (error) throw error
      if (!data || data.length === 0) break
      allData = allData.concat(data)
      if (data.length < pageSize) break
      from += pageSize
    }
    return allData
  },

  // --- Dashboard Analytics ---
  async getBases() {
    const { data, error } = await supabase
      .from('bases')
      .select('*')
      .limit(1000)

    if (error) throw error
    return data || []
  },

  async getClientes() {
    const { data, error } = await supabase
      .from('clientes')
      .select('*')
      .limit(1000)

    if (error) throw error
    return data || []
  },

  async getLeoEmpresas() {
    const { data, error } = await supabase
      .from('leo_empresas')
      .select('*')
      .limit(1000)

    if (error) throw error
    return data || []
  },

  // --- Léo Madeiras API ---
  async getLeoEmpresasWithDetails() {
    const { data, error } = await supabase
      .from('leo_empresas')
      .select(`
        *,
        leo_usuarios ( id, login, senha ),
        leo_modulos ( id, ativo, nome_modulo )
      `)
      .order('cd_empresa', { ascending: true })

    if (error) throw error

    return (data || []).map((e: any) => ({
      ...e,
      leo_usuarios: { items: e.leo_usuarios || [] },
      leo_modulos: { items: e.leo_modulos || [] }
    }))
  },

  async insertLeoEmpresa(empresa: { cd_empresa: string, nome_empresa: string, ativo?: boolean, grupo_dono?: string | null }) {
    const payload: any = {
      cd_empresa: empresa.cd_empresa,
      nome_empresa: empresa.nome_empresa,
      ativo: empresa.ativo ?? true,
    }
    if (empresa.grupo_dono && empresa.grupo_dono.trim()) {
      payload.grupo_dono = empresa.grupo_dono.trim()
    }
    const { data, error } = await supabase
      .from('leo_empresas')
      .insert(payload)
      .select()
      .single()

    if (error) throw error
    return data
  },

  async updateLeoEmpresa(id: string, updates: any) {
    const { error } = await supabase
      .from('leo_empresas')
      .update(updates)
      .eq('id', id)

    if (error) {
      if (String(error.message || '').includes('grupo_dono')) {
        throw new Error('A coluna "grupo_dono" ainda não existe na tabela leo_empresas. Execute o script SQL de atualização no Supabase.')
      }
      throw error
    }
  },

  async vincularGrupoLeoEmpresas(params: {
    nomeGrupo: string
    empresaIds: string[]
    removerIds?: string[]
  }) {
    const nomeLimpo = params.nomeGrupo.trim()
    if (!nomeLimpo) {
      throw new Error('Informe o nome do Dono / Grupo.')
    }

    const removerIds = (params.removerIds || []).filter(id => !params.empresaIds.includes(id))

    if (removerIds.length > 0) {
      const { error: errRem } = await supabase
        .from('leo_empresas')
        .update({ grupo_dono: null })
        .in('id', removerIds)
      if (errRem) {
        if (String(errRem.message || '').includes('grupo_dono')) {
          throw new Error('A coluna "grupo_dono" ainda não existe na tabela leo_empresas. Execute o script SQL no Supabase primeiro.')
        }
        throw errRem
      }
    }

    if (params.empresaIds.length > 0) {
      const { error: errAdd } = await supabase
        .from('leo_empresas')
        .update({ grupo_dono: nomeLimpo })
        .in('id', params.empresaIds)
      if (errAdd) {
        if (String(errAdd.message || '').includes('grupo_dono')) {
          throw new Error('A coluna "grupo_dono" ainda não existe na tabela leo_empresas. Execute o script SQL no Supabase primeiro.')
        }
        throw errAdd
      }
    }
  },

  async desvincularGrupoLeoEmpresas(nomeGrupo: string) {
    const { error } = await supabase
      .from('leo_empresas')
      .update({ grupo_dono: null })
      .eq('grupo_dono', nomeGrupo)
    if (error) throw error
  },

  async deleteLeoEmpresa(id: string) {
    const { error } = await supabase
      .from('leo_empresas')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  async insertLeoUsuario(usuario: { leo_empresa_id: string, login: string, senha?: string }) {
    const { error } = await supabase
      .from('leo_usuarios')
      .insert(usuario)

    if (error) throw error
  },

  async getLeoUsuariosByEmpresa(empresaId: string) {
    const { data, error } = await supabase
      .from('leo_usuarios')
      .select('*')
      .eq('leo_empresa_id', empresaId)

    if (error) throw error
    return data || []
  },

  async deleteLeoUsuario(id: string) {
    const { error } = await supabase
      .from('leo_usuarios')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  async insertLeoModulo(modulo: { empresa_id: string, ativo: boolean, nome_modulo: string }) {
    // A coluna de FK em leo_modulos é `leo_empresa_id` (ver scripts/leo_madeiras_sql.sql).
    // Mapeamos aqui para manter a interface (empresa_id) estável nos chamadores.
    const { empresa_id, ...resto } = modulo
    const { error } = await supabase
      .from('leo_modulos')
      .insert({ ...resto, leo_empresa_id: empresa_id })

    if (error) throw error
  },

  async getLeoModulosByEmpresa(empresaId: string) {
    const { data, error } = await supabase
      .from('leo_modulos')
      .select('*')
      .eq('leo_empresa_id', empresaId)

    if (error) throw error
    return data || []
  },

  async getModulosMantran() {
    const { data, error } = await supabase
      .from('modulos_mantran')
      .select('*')
      .limit(1000)

    if (error) throw error
    return data || []
  },

  // Lê os módulos contratados de um cliente (tabela `modulos`).
  // Retorna apenas os nomes dos módulos ativos.
  async getModulosByCliente(clienteId: string): Promise<string[]> {
    if (!clienteId) return []
    const { data, error } = await supabase
      .from('modulos')
      .select('nome_modulo, ativo')
      .eq('cliente_id', clienteId)
    if (error) throw error
    return (data || [])
      .filter((m: any) => m.ativo !== false)
      .map((m: any) => (m.nome_modulo || '').trim())
      .filter(Boolean)
  },

  async insertClienteModulos(clienteId: string, modulosNomes: string[]) {
    if (!clienteId || !modulosNomes || modulosNomes.length === 0) return []
    const payload = modulosNomes.map(nome => ({
      cliente_id: clienteId,
      nome_modulo: nome,
      ativo: true
    }))
    const { data, error } = await supabase
      .from('modulos')
      .insert(payload)
      .select()

    if (error) throw error
    return data || []
  },

  async deleteLeoModulo(id: string) {
    const { error } = await supabase
      .from('leo_modulos')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  // --- Projetos (detalhes) ---
  async getProjetoById(projetoId: string) {
    const { data, error } = await supabase
      .from('projetos')
      .select('*')
      .eq('id', projetoId)
      .single()

    if (error) throw error
    return data
  },

  async getProjetoColunasById(projetoId: string) {
    const { data, error } = await supabase
      .from('projeto_colunas')
      .select('*')
      .eq('projeto_id', projetoId)
      .order('ordem', { ascending: true })

    if (error) throw error
    return data || []
  },

  async updateProjeto(projetoId: string, updates: { nome?: string, status?: string }) {
    const { error } = await supabase
      .from('projetos')
      .update(updates)
      .eq('id', projetoId)

    if (error) throw error
  },

  async updateProjetoColunas(
    projetoId: string,
    colunas: { id?: string, isNew?: boolean, nome: string, tipo: string, ordem: number, indicador_conclusao: boolean }[],
    removedColumnIds: string[]
  ) {
    // 1. Delete removed columns and their data
    if (removedColumnIds.length > 0) {
      await supabase
        .from('projeto_dados')
        .delete()
        .eq('projeto_id', projetoId)
        .in('coluna_id', removedColumnIds)

      await supabase
        .from('projeto_colunas')
        .delete()
        .eq('projeto_id', projetoId)
        .in('id', removedColumnIds)
    }

    // 2. Process remaining columns (update existing or insert new)
    for (const col of colunas) {
      if (col.isNew || !col.id || col.id.startsWith('temp_')) {
        // Insert new column
        await supabase
          .from('projeto_colunas')
          .insert({
            projeto_id: projetoId,
            nome: col.nome,
            tipo: col.tipo,
            ordem: col.ordem,
            indicador_conclusao: col.indicador_conclusao
          })
      } else {
        // Update existing column
        await supabase
          .from('projeto_colunas')
          .update({
            nome: col.nome,
            tipo: col.tipo,
            ordem: col.ordem,
            indicador_conclusao: col.indicador_conclusao
          })
          .eq('id', col.id)
      }
    }
  },

  async getProjetoBasesWithDetails(projetoId: string) {
    const { data, error } = await supabase
      .from('projeto_bases')
      .select('base_id, bases(nome_base, clientes(nome_empresa))')
      .eq('projeto_id', projetoId)

    if (error) throw error
    return data || []
  },

  async getProjetoDadosByProjeto(projetoId: string) {
    const { data, error } = await supabase
      .from('projeto_dados')
      .select('*')
      .eq('projeto_id', projetoId)

    if (error) throw error
    return data || []
  },

  async upsertProjetoDado(dado: { projeto_id: string, base_id: string, coluna_id: string, valor: string }) {
    const { error } = await supabase
      .from('projeto_dados')
      .upsert(dado, { onConflict: 'projeto_id, base_id, coluna_id' })

    if (error) throw error
  },

  // --- Gerenciar Bases (para modal de projetos) ---
  async getBasesWithClienteInfo() {
    const { data, error } = await supabase
      .from('bases')
      .select('id, nome_base, clientes ( nome_empresa, tipo )')
      .order('nome_base', { ascending: true })

    if (error) throw error
    return data || []
  },

  async deleteProjetoDadosByBase(projetoId: string, baseId: string) {
    const { error } = await supabase
      .from('projeto_dados')
      .delete()
      .eq('projeto_id', projetoId)
      .eq('base_id', baseId)

    if (error) throw error
  },

  async removeBaseFromProjeto(projetoId: string, baseId: string) {
    const { error } = await supabase
      .from('projeto_bases')
      .delete()
      .eq('projeto_id', projetoId)
      .eq('base_id', baseId)

    if (error) throw error
  },

  async addBasesToProjeto(rows: { projeto_id: string, base_id: string }[]) {
    const { error } = await supabase
      .from('projeto_bases')
      .insert(rows)

    if (error) throw error
  },

  // --- Implantações ---
  async getImplantacoes() {
    const { data, error } = await supabase
      .from('implantacoes')
      .select(`
        *,
        bases ( id, nome_base ),
        clientes ( id, tipo ),
        implantacao_etapas ( id, nome_etapa, valor, ordem ),
        implantacao_checkpoint ( id, concluido, dados ),
        implantacao_historico ( id, data_hora, texto, usuario_nome, created_at )
      `)
      .order('created_at', { ascending: false })

    if (error) throw error
    return (data || []).map((imp: any) => {
      const isLeo = imp.clientes?.tipo === 'LEO_MADEIRAS' || imp.bases?.nome_base === 'dbMantranLeo012'
      return {
        ...imp,
        tipo_cliente: isLeo ? 'LEO_MADEIRAS' : imp.tipo_cliente
      }
    })
  },

  async getImplantacaoById(id: string) {
    const { data, error } = await supabase
      .from('implantacoes')
      .select(`
        *,
        bases ( id, nome_base ),
        clientes ( id, tipo ),
        implantacao_etapas ( id, nome_etapa, valor, ordem ),
        implantacao_checkpoint ( id, concluido, dados ),
        implantacao_historico ( id, data_hora, texto, usuario_nome, created_at )
      `)
      .eq('id', id)
      .single()

    if (error) throw error

    // Sort etapas by ordem
    if (data && data.implantacao_etapas) {
      data.implantacao_etapas.sort((a: any, b: any) => a.ordem - b.ordem)
    }
    if (data) {
      const isLeo = data.clientes?.tipo === 'LEO_MADEIRAS' || data.bases?.nome_base === 'dbMantranLeo012'
      if (isLeo) {
        data.tipo_cliente = 'LEO_MADEIRAS'
      }
    }
    return data
  },

  async insertImplantacao(implantacao: {
    cliente_id: string,
    base_id: string,
    nome_empresa: string,
    tipo_cliente: string,
    operacoes_shopee?: string[],
    modulos_normal?: string[],
    analista_responsavel_id?: string | null,
    analista_responsavel?: string | null
  }) {
    // Normaliza para o CHECK do banco ('NORMAL' | 'SHOPEE'), mantendo o cliente como LEO_MADEIRAS
    const dbTipo = implantacao.tipo_cliente === 'SHOPEE' ? 'SHOPEE' : 'NORMAL'
    const { data, error } = await supabase
      .from('implantacoes')
      .insert({
        ...implantacao,
        tipo_cliente: dbTipo
      })
      .select()
      .single()

    if (error) throw error
    return {
      ...data,
      tipo_cliente: implantacao.tipo_cliente
    }
  },

  async updateImplantacao(id: string, updates: any) {
    const { error } = await supabase
      .from('implantacoes')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (error) throw error
  },

  async insertImplantacaoEtapas(etapas: { implantacao_id: string, nome_etapa: string, valor: string, ordem: number }[]) {
    const { data, error } = await supabase
      .from('implantacao_etapas')
      .insert(etapas)
      .select('id, implantacao_id, nome_etapa, valor, ordem')

    if (error) throw error
    return data || []
  },

  async updateImplantacaoEtapa(etapaId: string, valor: string) {
    const { data: etData, error } = await supabase
      .from('implantacao_etapas')
      .update({ valor })
      .eq('id', etapaId)
      .select('id, implantacao_id, nome_etapa, valor')
      .maybeSingle()

    if (error) throw error

    if (
      valor === 'OK' &&
      etData?.implantacao_id &&
      (etData?.nome_etapa || '').trim().toLowerCase() === 'checkpoint'
    ) {
      await this.sincronizarConclusaoCheckpointNoCronograma(etData.implantacao_id)
    }
  },

  async deleteImplantacaoEtapas(ids: string[]) {
    if (ids.length === 0) return
    const { error } = await supabase
      .from('implantacao_etapas')
      .delete()
      .in('id', ids)

    if (error) throw error
  },

  // ===================== MELI (Mercado Livre) =====================
  // MELI é um "selo adicional" que coexiste com NORMAL/SHOPEE. Materializa-se
  // como UMA etapa chamada 'Mercado Livre' na implantação, com um checkpoint
  // próprio (Client ID / Client Secret) guardado em implantacao_checkpoint.dados.meli.
  MELI_ETAPA_NOME: 'Mercado Livre',

  // Retorna a implantação (uma) de um cliente, ou null. Inclui etapas.
  async getImplantacaoByClienteId(clienteId: string) {
    if (!clienteId) return null
    const { data, error } = await supabase
      .from('implantacoes')
      .select(`*, implantacao_etapas ( id, nome_etapa, valor, ordem )`)
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw error
    return data
  },

  // Retorna TODAS as implantações de um cliente (com etapas). Usado para saber
  // se já existe implantação dedicada de NFSE/MELI (para esconder o botão de criar).
  async getImplantacoesByClienteId(clienteId: string) {
    if (!clienteId) return []
    const { data, error } = await supabase
      .from('implantacoes')
      .select(`*, implantacao_etapas ( id, nome_etapa, valor, ordem )`)
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false })
    if (error) throw error
    return data || []
  },

  // Adiciona uma etapa (card) a uma implantação existente (idempotente).
  // Insere logo antes do Feedback (ordem = ordem do feedback; feedback empurrado).
  // Retorna true se adicionou, false se a etapa já existia.
  async addEtapaToImplantacao(implantacaoId: string, nomeEtapa: string) {
    const alvo = (nomeEtapa || '').trim().toLowerCase()
    const { data: etapas, error: errSel } = await supabase
      .from('implantacao_etapas')
      .select('id, nome_etapa, ordem')
      .eq('implantacao_id', implantacaoId)
    if (errSel) throw errSel

    const jaTem = (etapas || []).some(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === alvo
    )
    if (jaTem) return false

    // Ordem: posiciona antes do Feedback, se existir; senão no fim.
    const feedback = (etapas || []).find(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'feedback'
    )
    const maxOrdem = (etapas || []).reduce((m: number, e: any) => Math.max(m, e.ordem || 0), 0)
    const ordem = feedback ? (feedback.ordem || maxOrdem) : (maxOrdem + 1)

    const { error: errIns } = await supabase
      .from('implantacao_etapas')
      .insert({
        implantacao_id: implantacaoId,
        nome_etapa: nomeEtapa,
        valor: 'EM BRANCO',
        ordem
      })
    if (errIns) throw errIns
    return true
  },

  // Wrapper específico MELI (mantido por compatibilidade).
  async addEtapaMeliToImplantacao(implantacaoId: string) {
    return api.addEtapaToImplantacao(implantacaoId, 'Mercado Livre')
  },

  // Lê o checkpoint MELI (Client ID / Client Secret) de uma implantação.
  async getMeliCheckpoint(implantacaoId: string): Promise<{ client_id: string; client_secret: string } | null> {
    const cp = await api.getImplantacaoCheckpoint(implantacaoId)
    const meli = cp?.dados?.meli
    if (!meli) return null
    return {
      client_id: meli.client_id || '',
      client_secret: meli.client_secret || ''
    }
  },

  // Salva o checkpoint MELI, fazendo MERGE em implantacao_checkpoint.dados.meli
  // (sem sobrescrever os demais dados do checkpoint principal).
  // Atualiza a etapa 'Mercado Livre' para 'OK' quando ambos os campos estão
  // preenchidos, senão 'PENDENTE'.
  async saveMeliCheckpoint(implantacaoId: string, meli: { client_id: string; client_secret: string }) {
    const existing = await api.getImplantacaoCheckpoint(implantacaoId)
    const dadosAtuais = existing?.dados || {}
    const novosDados = { ...dadosAtuais, meli: { client_id: (meli.client_id || '').trim(), client_secret: (meli.client_secret || '').trim() } }

    if (existing) {
      const { error } = await supabase
        .from('implantacao_checkpoint')
        .update({ dados: novosDados, updated_at: new Date().toISOString() })
        .eq('id', existing.id)
      if (error) throw error
    } else {
      // Não marca o checkpoint principal como concluído; só guarda os dados do MELI.
      const { error } = await supabase
        .from('implantacao_checkpoint')
        .insert({ implantacao_id: implantacaoId, dados: novosDados, concluido: false })
      if (error) throw error
    }

    // Marca a etapa correta como OK/PENDENTE ao preencher o checkpoint.
    // Na implantação DEDICADA nova (que tem o card 'Checkpoint'), o checkpoint
    // MELI vive no card 'Checkpoint' (espelha a NFSe). No legado (só a etapa
    // 'Mercado Livre'), marca a própria etapa de MELI.
    const completo = !!novosDados.meli.client_id && !!novosDados.meli.client_secret
    const { data: etapas } = await supabase
      .from('implantacao_etapas')
      .select('id, nome_etapa')
      .eq('implantacao_id', implantacaoId)
    const etapaCheckpoint = (etapas || []).find((e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint')
    const etapaMeliLegado = (etapas || []).find((e: any) => {
      const n = (e.nome_etapa || '').trim().toLowerCase()
      return n === 'treinamento meli' || n === 'mercado livre'
    })
    const alvo = etapaCheckpoint || etapaMeliLegado
    if (alvo) {
      await supabase
        .from('implantacao_etapas')
        .update({ valor: completo ? 'OK' : 'PENDENTE' })
        .eq('id', alvo.id)
    }
    if (completo && etapaCheckpoint) {
      await api.sincronizarConclusaoCheckpointNoCronograma(implantacaoId)
    }
    return { completo }
  },

  // ===================== NFSE (checkpoint enxuto) =====================
  // Em implantações dedicadas de NFSE, o Checkpoint é apenas a parte de NFSe
  // (os parâmetros fiscais), e não o questionário completo. Guardado em
  // implantacao_checkpoint.dados.nfse, com emitira_nfse = true.
  async getNfseCheckpoint(implantacaoId: string): Promise<any | null> {
    const cp = await api.getImplantacaoCheckpoint(implantacaoId)
    if (!cp || !cp.dados) return null
    return {
      parametros: cp.dados.nfse?.parametros || [],
      emitira_nfse: cp.dados.nfse?.emitira_nfse ?? true,
      exemplo_xml: cp.dados.nfse?.exemplo_xml || null,
      exemplo_pdf: cp.dados.nfse?.exemplo_pdf || null,
      certificado_digital: cp.dados.certificado_digital || {
        arquivo_nome: '',
        arquivo_base64: '',
        arquivo_tamanho: 0,
        senha: ''
      }
    }
  },

  // Salva o checkpoint NFSE (merge em dados.nfse e dados.certificado_digital) e marca a etapa 'Checkpoint'
  // como OK quando houver ao menos um parâmetro com os campos essenciais
  // (inscrição municipal + município), senão PENDENTE.
  async saveNfseCheckpoint(implantacaoId: string, parametros: any[], certificado_digital?: any) {
    const existing = await api.getImplantacaoCheckpoint(implantacaoId)
    const dadosAtuais = existing?.dados || {}
    const primeiroXml = (parametros || []).find((p: any) => p?.exemplo_xml?.arquivo_base64)?.exemplo_xml || null
    const primeiroPdf = (parametros || []).find((p: any) => p?.exemplo_pdf?.arquivo_base64)?.exemplo_pdf || null

    const novosDados = {
      ...dadosAtuais,
      nfse: {
        emitira_nfse: true,
        parametros: parametros || [],
        ...(primeiroXml ? { exemplo_xml: primeiroXml } : {}),
        ...(primeiroPdf ? { exemplo_pdf: primeiroPdf } : {})
      },
      ...(certificado_digital !== undefined ? { certificado_digital } : {})
    }

    if (existing) {
      const { error } = await supabase
        .from('implantacao_checkpoint')
        .update({ dados: novosDados, updated_at: new Date().toISOString() })
        .eq('id', existing.id)
      if (error) throw error
    } else {
      const { error } = await supabase
        .from('implantacao_checkpoint')
        .insert({ implantacao_id: implantacaoId, dados: novosDados, concluido: false })
      if (error) throw error
    }

    // Considera preenchido se ao menos um parâmetro tem inscrição municipal e município.
    const completo = (parametros || []).some(
      (p: any) => (p?.inscricao_municipal || '').trim() && (p?.nome_municipio || '').trim()
    )
    const { data: etapas } = await supabase
      .from('implantacao_etapas')
      .select('id, nome_etapa')
      .eq('implantacao_id', implantacaoId)
    const etapaCheckpoint = (etapas || []).find(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint'
    )
    if (etapaCheckpoint) {
      await supabase
        .from('implantacao_etapas')
        .update({ valor: completo ? 'OK' : 'PENDENTE' })
        .eq('id', etapaCheckpoint.id)
    }
    if (completo && etapaCheckpoint) {
      await api.sincronizarConclusaoCheckpointNoCronograma(implantacaoId)
    }
    return { completo }
  },

  // Cria uma implantação mínima para um cliente que ainda não possui nenhuma,
  // contendo apenas a etapa 'Mercado Livre'. O tipo_cliente e a base são
  // DERIVADOS do próprio cliente (tabela clientes + bases), e não do que a UI
  // passa — assim a implantação nasce com o tipo correto (NORMAL/SHOPEE) e a
  // base já vinculada. Permite override opcional via params.
  // `cards` define as etapas iniciais (ex.: ['Mercado Livre', 'NFSE']).
  async createImplantacaoComCards(params: {
    cliente_id: string
    cards: string[]
    nome_empresa?: string
    tipo_cliente?: string
    base_id?: string | null
    analista_responsavel_id?: string | null
    analista_responsavel?: string | null
  }) {
    // 1. Busca dados do cliente (nome + tipo)
    let nomeEmpresa = params.nome_empresa || ''
    let tipoCliente = params.tipo_cliente || ''
    try {
      const { data: cli } = await supabase
        .from('clientes')
        .select('nome_empresa, tipo')
        .eq('id', params.cliente_id)
        .maybeSingle()
      if (cli) {
        if (!nomeEmpresa) nomeEmpresa = cli.nome_empresa || ''
        if (!tipoCliente) tipoCliente = cli.tipo || ''
      }
    } catch (e) {
      console.warn('Aviso ao buscar cliente para implantação:', e)
    }

    // tipo_cliente só pode ser NORMAL ou SHOPEE (CHECK do banco). Qualquer
    // outro valor (ex.: TESTE, COMMERSYS) cai para NORMAL.
    const tipoNormalizado = (tipoCliente || '').toUpperCase() === 'SHOPEE' ? 'SHOPEE' : 'NORMAL'

    // 2. Resolve a base do cliente (se não veio no override)
    let baseId: string | null = params.base_id || null
    if (!baseId) {
      try {
        const { data: base } = await supabase
          .from('bases')
          .select('id')
          .eq('cliente_id', params.cliente_id)
          .limit(1)
          .maybeSingle()
        if (base) baseId = base.id
      } catch (e) {
        console.warn('Aviso ao buscar base do cliente para implantação:', e)
      }
    }

    const { data: impl, error } = await supabase
      .from('implantacoes')
      .insert({
        cliente_id: params.cliente_id,
        base_id: baseId,
        nome_empresa: nomeEmpresa,
        tipo_cliente: tipoNormalizado,
        operacoes_shopee: [],
        modulos_normal: [],
        analista_responsavel_id: params.analista_responsavel_id || null,
        analista_responsavel: params.analista_responsavel || null
      })
      .select()
      .single()
    if (error) throw error

    // Semeia os cards (etapas) iniciais na ordem recebida.
    const cards = (params.cards || []).filter(Boolean)
    if (cards.length > 0) {
      const etapasToInsert = cards.map((nome, i) => ({
        implantacao_id: impl.id,
        nome_etapa: nome,
        valor: 'EM BRANCO',
        ordem: i + 1
      }))
      await supabase.from('implantacao_etapas').insert(etapasToInsert)
    }
    return impl
  },

  // Wrapper específico MELI (mantido por compatibilidade).
  async createImplantacaoMeli(params: {
    cliente_id: string
    nome_empresa?: string
    tipo_cliente?: string
    base_id?: string | null
  }) {
    return api.createImplantacaoComCards({ ...params, cards: ['Mercado Livre'] })
  },

  // Conta quantos clientes DISTINTOS têm o módulo/integração 'Mercado Livre' ativo.
  async countClientesMeli(): Promise<number> {
    const { data, error } = await supabase
      .from('modulos')
      .select('cliente_id, ativo')
      .eq('nome_modulo', 'Mercado Livre')
    if (error) throw error
    const ids = new Set(
      (data || [])
        .filter((m: any) => m.ativo !== false && m.cliente_id)
        .map((m: any) => m.cliente_id)
    )
    return ids.size
  },

  // Conta quantos clientes DISTINTOS têm a flag 'MantranWeb' ativa.
  async countClientesMantranWeb(): Promise<number> {
    try {
      const { data, error } = await supabase
        .from('modulos')
        .select('cliente_id, ativo')
        .eq('nome_modulo', 'MantranWeb')
      if (error) return 0
      const ids = new Set(
        (data || [])
          .filter((m: any) => m.ativo !== false && m.cliente_id)
          .map((m: any) => m.cliente_id)
      )
      return ids.size
    } catch {
      return 0
    }
  },

  // Retorna conjunto de IDs de clientes no MantranWeb
  async getClientesMantranWebIds(): Promise<Set<string>> {
    try {
      const { data, error } = await supabase
        .from('modulos')
        .select('cliente_id, ativo')
        .eq('nome_modulo', 'MantranWeb')
      if (error) return new Set()
      return new Set(
        (data || [])
          .filter((m: any) => m.ativo !== false && m.cliente_id)
          .map((m: any) => m.cliente_id)
      )
    } catch {
      return new Set()
    }
  },

  // Define a flag MantranWeb para um cliente (em modulos e clientes se coluna existir)
  async setClienteMantranWeb(clienteId: string, ativo: boolean): Promise<void> {
    if (!clienteId) return
    if (ativo) {
      try {
        const { error } = await supabase.from('modulos').upsert([
          { cliente_id: clienteId, nome_modulo: 'MantranWeb', ativo: true }
        ], { onConflict: 'cliente_id,nome_modulo' })
        if (error) {
          // fallback insert se não houver constraint de conflito
          await supabase.from('modulos').insert([
            { cliente_id: clienteId, nome_modulo: 'MantranWeb', ativo: true }
          ])
        }
      } catch {
        try {
          await supabase.from('modulos').insert([
            { cliente_id: clienteId, nome_modulo: 'MantranWeb', ativo: true }
          ])
        } catch (_) { }
      }
    } else {
      try {
        await supabase.from('modulos')
          .delete()
          .eq('cliente_id', clienteId)
          .eq('nome_modulo', 'MantranWeb')
      } catch (_) { }
    }

    // Tenta atualizar também na tabela clientes caso a coluna exista
    try {
      await supabase.from('clientes').update({ mantran_web: ativo }).eq('id', clienteId)
    } catch (_) { }
  },

  async updateImplantacaoStatus(id: string, status: string) {
    const { error } = await supabase
      .from('implantacoes')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (error) throw error
  },

  async deleteImplantacao(id: string) {
    const { error } = await supabase
      .from('implantacoes')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  // --- Implantação Histórico ---
  async getImplantacaoHistorico(implantacaoId: string) {
    const { data, error } = await supabase
      .from('implantacao_historico')
      .select('*')
      .eq('implantacao_id', implantacaoId)
      .order('data_hora', { ascending: false })

    if (error) throw error
    return data || []
  },

  async insertImplantacaoHistorico(entry: {
    implantacao_id: string,
    data_hora?: string,
    texto: string,
    usuario_id?: string | null,
    usuario_nome?: string | null
  }) {
    const { data, error } = await supabase
      .from('implantacao_historico')
      .insert(entry)
      .select()
      .single()

    if (error) throw error
    return data
  },

  async deleteImplantacaoHistorico(id: string) {
    const { error } = await supabase
      .from('implantacao_historico')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  // --- Implantação Checkpoint / Formulário do Cliente ---
  async getImplantacaoCheckpoint(implantacaoId: string) {
    const { data, error } = await supabase
      .from('implantacao_checkpoint')
      .select('*')
      .eq('implantacao_id', implantacaoId)
      .maybeSingle()

    if (error) throw error
    return data
  },

  async saveImplantacaoCheckpoint(implantacaoId: string, dados: any, _usuarioNome?: string, _isFinal: boolean = true) {
    // 1. Check if implantacao is Shopee or Normal to validate required fields
    let isShopee = true
    let impInfo: any = null
    try {
      const { data: imp } = await supabase
        .from('implantacoes')
        .select('id, tipo_cliente, nome_empresa, cliente_id, base_id, bases ( id, nome_base ), clientes ( id, tipo )')
        .eq('id', implantacaoId)
        .single()
      if (imp) {
        impInfo = imp
        const tipoNorm = String(imp.tipo_cliente || '').toUpperCase()
        const isLeo = tipoNorm === 'LEO_MADEIRAS' ||
          tipoNorm === 'LEO MADEIRAS' ||
          (imp as any).clientes?.tipo === 'LEO_MADEIRAS' ||
          (imp as any).bases?.nome_base === 'dbMantranLeo012'
        isShopee = !isLeo && tipoNorm === 'SHOPEE'
      }
    } catch (e) {
      console.warn('Aviso ao consultar tipo de cliente:', e)
    }

    const { isCompleto, pendencias } = checkCheckpointCompleto(dados, isShopee)
    const isReallyConcluido = isCompleto // ONLY true if 100% of required fields are provided

    // 2. Check if checkpoint already exists
    const existing = await api.getImplantacaoCheckpoint(implantacaoId)
    const dadosPreservados = {
      ...(existing?.dados || {}),
      ...dados,
      agendamentos_etapas: dados?.agendamentos_etapas || existing?.dados?.agendamentos_etapas || undefined
    }

    let result: any = null
    if (existing) {
      const { data, error } = await supabase
        .from('implantacao_checkpoint')
        .update({
          dados: dadosPreservados,
          concluido: isReallyConcluido,
          updated_at: new Date().toISOString()
        })
        .eq('id', existing.id)
        .select()
        .single()
      if (error) throw error
      result = data
    } else {
      const { data, error } = await supabase
        .from('implantacao_checkpoint')
        .insert({
          implantacao_id: implantacaoId,
          dados: dadosPreservados,
          concluido: isReallyConcluido
        })
        .select()
        .single()
      if (error) throw error
      result = data
    }

    // 3. Update the Checkpoint step in implantacao_etapas (OK only if 100% complete, else PENDENTE)
    try {
      const { data: etapas } = await supabase
        .from('implantacao_etapas')
        .select('id, nome_etapa')
        .eq('implantacao_id', implantacaoId)

      const checkpointEtapa = etapas?.find(
        (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint'
      )

      if (checkpointEtapa) {
        await supabase
          .from('implantacao_etapas')
          .update({ valor: isReallyConcluido ? 'OK' : 'PENDENTE' })
          .eq('id', checkpointEtapa.id)
      }
      if (isReallyConcluido) {
        await this.sincronizarConclusaoCheckpointNoCronograma(implantacaoId, new Date().toISOString(), _usuarioNome)
      }
    } catch (etapaErr) {
      console.warn('Aviso ao atualizar etapa Checkpoint:', etapaErr)
    }

    // 4. Register detailed entry in history
    try {
      const respondidas: string[] = []

      // P1. CNPJs
      const cnpjsValidos = (dados?.cnpjs || []).filter((c: any) => c.cnpj || c.razao_social)
      if (cnpjsValidos.length > 0) {
        respondidas.push(`P1: CNPJs (${cnpjsValidos.length} filial/empresa)`)
      }

      // P2. Tributação
      const tribValidos = (dados?.cnpjs || []).filter((c: any) => c.tributacao)
      if (tribValidos.length > 0) {
        respondidas.push(`P2: Tributação (${tribValidos.map((c: any) => c.tributacao).join(', ')})`)
      }

      // P3. Processos Shopee
      if ((dados?.processos_shopee || []).length > 0) {
        respondidas.push(`P3: Processos Shopee (${dados.processos_shopee.join(', ')})`)
      }

      // P4. Line Haul
      const percursosValidos = (dados?.percursos_line_haul || []).filter((p: any) => p.cnpj_hub_shopee || p.cidade_origem || p.cnpj_recebedor)
      if (percursosValidos.length > 0) {
        respondidas.push(`P4: Line Haul (${percursosValidos.length} percurso${percursosValidos.length > 1 ? 's' : ''})`)
      }

      // P5. RNTRC
      const rntrcValidos = (dados?.cnpjs || []).filter((c: any) => c.rntrc)
      if (rntrcValidos.length > 0) {
        respondidas.push(`P5: RNTRC/ANTT`)
      }

      // P6. CTe Anterior
      const cteValidos = (dados?.cnpjs || []).filter((c: any) => c.ja_emitiu_cte !== null)
      if (cteValidos.length > 0) {
        respondidas.push(`P6: Histórico CTe`)
      }

      // P7. Usuários
      const usuariosValidos = (dados?.usuarios || []).filter((u: any) => u.nome || u.email)
      if (usuariosValidos.length > 0) {
        respondidas.push(`P7: Usuários (${usuariosValidos.length} cadastrado${usuariosValidos.length > 1 ? 's' : ''})`)
      }

      // P8. NFSe
      if (dados?.nfse?.emitira_nfse !== null) {
        respondidas.push(`P8: NFSe (${dados.nfse.emitira_nfse ? 'Sim' : 'Não'})`)
      }

      // P9. Certificado Digital
      const certsResp = Array.isArray(dados?.certificados_digitais) && dados.certificados_digitais.length > 0
        ? dados.certificados_digitais.filter((c: any) => c?.arquivo_nome || c?.senha)
        : (dados?.certificado_digital?.arquivo_nome || dados?.certificado_digital?.senha ? [dados.certificado_digital] : [])
      if (certsResp.length > 0) {
        respondidas.push(
          certsResp.length > 1
            ? `P9: Certificado Digital (${certsResp.length} certificados)`
            : `P9: Certificado Digital (${certsResp[0].arquivo_nome ? 'Anexado' : 'Senha'})`
        )
      }

      // P10. Tabela de Frete
      if (dados?.tabela_frete?.arquivo_nome || dados?.tabela_frete?.observacoes) {
        respondidas.push(`P10: Tabela de Frete`)
      }

      // P11. CST & Aditivo
      if (dados?.cst_config?.habilitar_cst !== null || dados?.cst_config?.arquivo_aditivo_nome) {
        const cstStatus = dados.cst_config.habilitar_cst ? 'Sim (Aditivo anexado)' : 'Padrão'
        respondidas.push(`P11: CST & Aditivo (${cstStatus})`)
      }

      let historicoTexto = ''
      if (isReallyConcluido) {
        historicoTexto = `Checkpoint Concluído 100% pelo Cliente. Todas as informações e anexos foram enviados com sucesso.`
      } else {
        const pendenciasStr = pendencias.join(', ')
        if (respondidas.length > 0) {
          historicoTexto = `Formulário salvo pelo Cliente com pendências. Perguntas respondidas: ${respondidas.join(' • ')} | Pendências: ${pendenciasStr}.`
        } else {
          historicoTexto = `Formulário iniciado pelo Cliente com pendências: ${pendenciasStr}.`
        }
      }

      await api.insertImplantacaoHistorico({
        implantacao_id: implantacaoId,
        texto: historicoTexto,
        usuario_nome: 'Cliente'
      })

      // 5. Inserir Notificação para a equipe do sistema
      try {
        const nomeEmpresa = impInfo?.nome_empresa || 'Cliente'
        const tituloNotif = isReallyConcluido
          ? `🎉 Checkpoint Concluído!`
          : `📝 Checkpoint Preenchido`

        const msgNotif = isReallyConcluido
          ? `O cliente "${nomeEmpresa}" completou 100% do Checkpoint e enviou todas as informações e arquivos.`
          : `O cliente "${nomeEmpresa}" preencheu e salvou informações no Checkpoint (${respondidas.length} itens respondidos).`

        await api.createNotificacao({
          titulo: tituloNotif,
          mensagem: msgNotif,
          tipo: 'checkpoint',
          implantacao_id: implantacaoId,
          cliente_id: impInfo?.cliente_id || null,
          dados_extras: {
            nome_empresa: nomeEmpresa,
            isCompleto: isReallyConcluido,
            respondidas,
            pendencias
          }
        })
      } catch (notifErr) {
        console.warn('Aviso ao gerar notificação de checkpoint:', notifErr)
      }

    } catch (histErr) {
      console.warn('Aviso ao inserir histórico:', histErr)
    }

    // 6. Update cliente possui_aditivo if aditivo is attached or confirmed
    try {
      const temAditivo = !!(
        dados?.cst_config?.arquivo_aditivo_base64 ||
        (dados?.cst_config?.habilitar_cst && dados?.cst_config?.arquivo_aditivo_nome)
      )

      if (temAditivo) {
        const clienteId = impInfo?.cliente_id
        const nomeEmp = impInfo?.nome_empresa

        if (clienteId) {
          await supabase
            .from('clientes')
            .update({ possui_aditivo: true })
            .eq('id', clienteId)
        } else if (nomeEmp) {
          await supabase
            .from('clientes')
            .update({ possui_aditivo: true })
            .ilike('nome_empresa', nomeEmp)
        }
      }
    } catch (aditivoErr) {
      console.warn('Aviso ao atualizar possui_aditivo no cliente:', aditivoErr)
    }

    // 7. Sincronizar Usuários informados no Checkpoint para a tabela usuarios_gpo (Tela Clientes)
    try {
      const usuariosList = dados?.usuarios || []
      let clienteId = impInfo?.cliente_id

      if (!clienteId && impInfo?.nome_empresa) {
        const { data: clis } = await supabase
          .from('clientes')
          .select('id')
          .ilike('nome_empresa', impInfo.nome_empresa)
          .limit(1)
        if (clis && clis.length > 0) {
          clienteId = clis[0].id
        }
      }

      if (clienteId && usuariosList.length > 0) {
        // Obter número da base para formar a senha padrão (ex: dbMantran120 -> 120@Mantran)
        let nomeBase = ''
        try {
          const { data: impWithBase } = await supabase
            .from('implantacoes')
            .select('base_id, bases ( nome_base )')
            .eq('id', implantacaoId)
            .single()
          nomeBase = (impWithBase?.bases as any)?.nome_base || impWithBase?.base_id || ''
        } catch { }

        const baseDigits = (nomeBase || '').replace(/\D/g, '')
        const senhaPadrao = baseDigits
          ? `${baseDigits}@Mantran`
          : `${(impInfo?.nome_empresa || 'Cliente').replace(/\s+/g, '')}@Mantran`

        // Consultar usuários já existentes em usuarios_gpo
        const { data: existingGpo } = await supabase
          .from('usuarios_gpo')
          .select('id, login')
          .eq('cliente_id', clienteId)

        const existingLogins = (existingGpo || []).map((u: any) => (u.login || '').trim().toLowerCase())

        for (const u of usuariosList) {
          const login = (u.nome || '').trim()
          if (!login) continue

          if (!existingLogins.includes(login.toLowerCase())) {
            await supabase
              .from('usuarios_gpo')
              .insert({
                cliente_id: clienteId,
                login: login,
                senha: senhaPadrao
              })
            existingLogins.push(login.toLowerCase())
          }
        }
      }
    } catch (usersSyncErr) {
      console.warn('Aviso ao sincronizar usuarios_gpo a partir do Checkpoint:', usersSyncErr)
    }

    // 8. Sincronizar Usuários informados no Checkpoint para a tabela ticket_contatos (Tela Empresas & Contatos)
    try {
      await api.sincronizarUsuariosCheckpointComContatos(implantacaoId, dados)
    } catch (contatosSyncErr) {
      console.warn('Aviso ao sincronizar ticket_contatos a partir do Checkpoint:', contatosSyncErr)
    }

    return result
  },

  // Sincroniza os usuários preenchidos no Checkpoint (implantacao_checkpoint.dados.usuarios)
  // diretamente para a tabela ticket_contatos, permitindo que a empresa passe a exibir
  // a quantidade correta de contatos e os contatos fiquem disponíveis na tela de Empresas e Contatos.
  async sincronizarUsuariosCheckpointComContatos(implantacaoId: string, dadosCheckpoint?: any): Promise<number> {
    try {
      // 1. Obter dados da implantação
      const { data: imp } = await supabase
        .from('implantacoes')
        .select('id, nome_empresa, cliente_id, implantacao_checkpoint ( dados )')
        .eq('id', implantacaoId)
        .maybeSingle()
      if (!imp) return 0

      const dados = dadosCheckpoint || (imp.implantacao_checkpoint as any)?.[0]?.dados || {}
      const usuariosList = dados?.usuarios
      if (!Array.isArray(usuariosList) || usuariosList.length === 0) return 0

      // Resolver cliente_id se ausente
      let clienteId = imp.cliente_id
      if (!clienteId && imp.nome_empresa) {
        const { data: clis } = await supabase
          .from('clientes')
          .select('id')
          .ilike('nome_empresa', imp.nome_empresa.trim())
          .limit(1)
        if (clis && clis.length > 0) {
          clienteId = clis[0].id
        }
      }

      let count = 0
      for (const u of usuariosList) {
        const nome = (u.nome || '').trim()
        if (!nome) continue

        const rawEmail = (u.email || '').trim().toLowerCase()
        const email = rawEmail && rawEmail.includes('@') ? rawEmail : null
        const cargo = (u.funcao || '').trim() || 'Operador'
        const telefone = (u.telefone || '').trim() || null
        const celular = (u.celular || '').trim() || null

        if (email) {
          const { data: existente } = await supabase
            .from('ticket_contatos')
            .select('id, nome, cargo, empresa_id, empresa_nome, telefone_comercial, celular')
            .ilike('email', email)
            .maybeSingle()

          if (existente) {
            await supabase
              .from('ticket_contatos')
              .update({
                nome: existente.nome || nome,
                cargo: cargo || existente.cargo,
                empresa_id: existente.empresa_id || clienteId,
                empresa_nome: existente.empresa_nome || imp.nome_empresa,
                telefone_comercial: existente.telefone_comercial || telefone,
                celular: existente.celular || celular,
                ativo: true,
                updated_at: new Date().toISOString()
              })
              .eq('id', existente.id)
          } else {
            await supabase
              .from('ticket_contatos')
              .insert({
                nome,
                email,
                cargo,
                empresa_id: clienteId,
                empresa_nome: imp.nome_empresa,
                telefone_comercial: telefone,
                celular,
                ativo: true,
                ve_todos_empresa: false
              })
            count++
          }
        } else {
          // Sem email: busca por nome e empresa
          const { data: existente } = await supabase
            .from('ticket_contatos')
            .select('id')
            .ilike('nome', nome)
            .ilike('empresa_nome', imp.nome_empresa)
            .maybeSingle()

          if (!existente) {
            await supabase
              .from('ticket_contatos')
              .insert({
                nome,
                email: null,
                cargo,
                empresa_id: clienteId,
                empresa_nome: imp.nome_empresa,
                telefone_comercial: telefone,
                celular,
                ativo: true,
                ve_todos_empresa: false
              })
            count++
          }
        }
      }

      return count
    } catch (err) {
      console.warn('Erro ao sincronizar usuarios com ticket_contatos:', err)
      return 0
    }
  },

  // --- Usuários do Sistema ---
  async getUsuariosSuporte() {
    const { data, error } = await supabase
      .from('usuario')
      .select('id, nome, login, perfil, ativo')
      .eq('perfil', 'Suporte')
      .eq('ativo', true)
      .order('nome', { ascending: true })

    if (error) throw error
    return data || []
  },

  // --- Usuários Perfil Cliente ---
  async getUsuarioClienteByEmpresa(nomeEmpresa: string) {
    const cleanNome = (nomeEmpresa || '').trim().toLowerCase()
    const expectedLogin = `${cleanNome}@mantran`

    const { data, error } = await supabase
      .from('usuario')
      .select('*')

    if (error) throw error
    if (!data || data.length === 0) return null

    const found = data.find((u: any) => {
      const uNome = (u.nome || '').trim().toLowerCase()
      const uLogin = (u.login || '').trim().toLowerCase()
      const isClientLogin = uLogin.endsWith('@mantran')
      // Ignora quem se cadastrou sozinho (email_pessoal): não é o acesso da implantação
      if (u.email_pessoal) return false
      return (isClientLogin || u.perfil === 'Cliente') && (
        uNome === cleanNome ||
        uLogin === expectedLogin ||
        uLogin.startsWith(cleanNome) ||
        cleanNome.startsWith(uNome)
      )
    })

    return found || null
  },


  async insertUsuarioCliente(dados: { nome: string, login: string, senha: string }) {
    const cleanNome = (dados.nome || '').trim()
    const cleanLogin = (dados.login || '').trim()
    const cleanSenha = (dados.senha || '').trim()

    const { data, error } = await supabase
      .from('usuario')
      .insert({
        nome: cleanNome,
        login: cleanLogin,
        senha: cleanSenha,
        perfil: 'Cliente',
        ativo: true,
        e_tecnico: false,
        meta_semanal: 0
      })
      .select()
      .single()

    if (error) throw error
    return data
  },

  async updateUsuarioCliente(id: string, updates: { nome?: string, login?: string, senha?: string, ativo?: boolean }) {
    const payload: any = {}
    if (updates.nome !== undefined) payload.nome = updates.nome.trim()
    if (updates.login !== undefined) payload.login = updates.login.trim()
    if (updates.senha !== undefined) payload.senha = updates.senha.trim()
    if (updates.ativo !== undefined) payload.ativo = updates.ativo

    const { data, error } = await supabase
      .from('usuario')
      .update(payload)
      .eq('id', id)
      .select()
      .single()

    if (error) throw error
    return data
  },

  async deleteUsuarioCliente(id: string) {
    const { error } = await supabase
      .from('usuario')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  async getImplantacaoForLoggedCliente(userNameOrLogin: string) {
    const raw = (userNameOrLogin || '').trim()
    const baseName = raw.replace(/@mantran$/i, '').trim()

    // Helper to sanitize for comparison: remove accents, lowercase, remove non-alphanumeric
    const normalize = (str: string) => {
      return (str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
    }

    const normRaw = normalize(raw)
    const normBase = normalize(baseName)

    // Query all implantacoes and match client
    const { data, error } = await supabase
      .from('implantacoes')
      .select(`
        *,
        bases ( id, nome_base ),
        implantacao_etapas ( id, nome_etapa, valor, ordem )
      `)
      .order('created_at', { ascending: false })

    if (error) throw error
    if (!data || data.length === 0) return null

    // Exact or partial match
    const found = data.find((imp: any) => {
      const normImp = normalize(imp.nome_empresa)
      return (
        normImp === normBase ||
        normImp === normRaw ||
        (normBase.length >= 3 && normImp.includes(normBase)) ||
        (normImp.length >= 3 && normBase.includes(normImp))
      )
    })

    return found || data[0] || null
  },

  // --- Notificações do Sistema ---
  async getNotificacoes(limit: number = 40) {
    try {
      const { data, error } = await supabase
        .from('notificacoes')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit)

      if (error) {
        console.warn('Aviso ao buscar notificações:', error.message)
        return []
      }
      return data || []
    } catch (err) {
      console.warn('Erro ao buscar notificações:', err)
      return []
    }
  },

  async getUnreadNotificacoesCount() {
    try {
      const { count, error } = await supabase
        .from('notificacoes')
        .select('*', { count: 'exact', head: true })
        .eq('lida', false)

      if (error) return 0
      return count || 0
    } catch {
      return 0
    }
  },

  async createNotificacao(payload: {
    titulo: string
    mensagem: string
    tipo?: string
    implantacao_id?: string | null
    cliente_id?: string | null
    dados_extras?: any
  }) {
    try {
      const { data, error } = await supabase
        .from('notificacoes')
        .insert({
          titulo: payload.titulo,
          mensagem: payload.mensagem,
          tipo: payload.tipo || 'checkpoint',
          lida: false,
          implantacao_id: payload.implantacao_id || null,
          cliente_id: payload.cliente_id || null,
          dados_extras: payload.dados_extras || null
        })
        .select()
        .single()

      if (error) {
        console.warn('Aviso ao criar notificação:', error.message)
        return null
      }
      return data
    } catch (err) {
      console.warn('Erro ao inserir notificação:', err)
      return null
    }
  },

  // Cria a notificação de "Day Off hoje" para toda a equipe — mas APENAS UMA VEZ por
  // Day Off (dedupe pelo dayoff_id em dados_extras). Chamada quando o app detecta que
  // há um Day Off aprovado com data = hoje. Idempotente: se já existe, não cria de novo.
  async criarNotificacaoDayOffDoDia(dayoff: { id: string; usuario_id?: string; usuario_nome: string; data_solicitada: string }): Promise<boolean> {
    try {
      // Verifica se já existe uma notificação para este Day Off
      const { data: existentes, error: errBusca } = await supabase
        .from('notificacoes')
        .select('id, dados_extras')
        .eq('tipo', 'dayoff')
        .contains('dados_extras', { dayoff_id: dayoff.id })
        .limit(1)

      // Se a consulta por 'contains' não for suportada/der erro, cai no fallback de não duplicar via created_at do dia
      if (!errBusca && existentes && existentes.length > 0) return false

      await supabase.from('notificacoes').insert({
        titulo: `🎂 Day Off hoje: ${dayoff.usuario_nome}`,
        mensagem: `${dayoff.usuario_nome} está de Day Off (folga de aniversário) hoje.`,
        tipo: 'dayoff',
        lida: false,
        dados_extras: {
          dayoff_id: dayoff.id,
          usuario_id: dayoff.usuario_id || null,
          usuario_nome: dayoff.usuario_nome,
          data_solicitada: dayoff.data_solicitada,
          modulo: 'dayoff'
        }
      })
      return true
    } catch (err) {
      console.warn('Erro ao criar notificação de Day Off do dia:', err)
      return false
    }
  },

  // Estado por-usuário (lida/excluída) persistido em notificacao_status.
  // Cada usuário tem seu próprio status; não afeta os demais.
  async getNotificacaoStatus(usuarioId: string): Promise<{ lidas: string[]; excluidas: string[] }> {
    if (!usuarioId) return { lidas: [], excluidas: [] }
    try {
      const { data, error } = await supabase
        .from('notificacao_status')
        .select('notificacao_id, lida, excluida')
        .eq('usuario_id', usuarioId)
      if (error) {
        console.warn('Aviso ao buscar status de notificações:', error.message)
        return { lidas: [], excluidas: [] }
      }
      const lidas: string[] = []
      const excluidas: string[] = []
      for (const r of data || []) {
        if (r.excluida) excluidas.push(r.notificacao_id)
        else if (r.lida) lidas.push(r.notificacao_id)
      }
      return { lidas, excluidas }
    } catch (err) {
      console.warn('Erro ao buscar status de notificações:', err)
      return { lidas: [], excluidas: [] }
    }
  },

  async markNotificacaoAsLida(id: string, usuarioId: string) {
    return this._upsertNotificacaoStatus(usuarioId, [id], { lida: true })
  },

  async markAllNotificacoesAsLidas(ids: string[], usuarioId: string) {
    return this._upsertNotificacaoStatus(usuarioId, ids, { lida: true })
  },

  async deleteNotificacao(id: string, usuarioId: string) {
    return this._upsertNotificacaoStatus(usuarioId, [id], { lida: true, excluida: true })
  },

  async clearAllNotificacoes(ids: string[], usuarioId: string) {
    return this._upsertNotificacaoStatus(usuarioId, ids, { lida: true, excluida: true })
  },

  async _upsertNotificacaoStatus(
    usuarioId: string,
    ids: string[],
    flags: { lida?: boolean; excluida?: boolean }
  ) {
    if (!usuarioId || !ids || ids.length === 0) return true
    try {
      const nowIso = new Date().toISOString()
      const rows = ids.map(nid => ({
        usuario_id: usuarioId,
        notificacao_id: nid,
        lida: flags.lida ?? false,
        excluida: flags.excluida ?? false,
        updated_at: nowIso
      }))
      const { error } = await supabase
        .from('notificacao_status')
        .upsert(rows, { onConflict: 'usuario_id,notificacao_id' })
      if (error) {
        console.warn('Aviso ao salvar status de notificações:', error.message)
        return false
      }
      return true
    } catch (err) {
      console.warn('Erro ao salvar status de notificações:', err)
      return false
    }
  },

  // --- Usuários do Sistema ---
  async getUsuariosSistema(): Promise<UsuarioSistema[]> {
    const { data, error } = await supabase
      .from('usuario')
      .select('*')
      .order('nome', { ascending: true })

    if (error) throw error
    let localAdmissoes: Record<string, string | null> = {}
    try {
      const raw = localStorage.getItem('@Mantran:rh_datas_admissao')
      if (raw) localAdmissoes = JSON.parse(raw)
    } catch { }
    return (data || []).map((u: any) => ({
      ...u,
      data_admissao: u.data_admissao ?? localAdmissoes[u.id] ?? null
    }))
  },

  // E-mails corporativos dos funcionários da Mantran (para classificar contatos como "Mantran")
  async getEmailsFuncionarios(): Promise<string[]> {
    const { data, error } = await supabase
      .from('usuario')
      .select('email_corporativo')
      .not('email_corporativo', 'is', null)
    if (error) throw error
    return (data || [])
      .map(u => (u.email_corporativo || '').trim().toLowerCase())
      .filter(Boolean)
  },

  // Funcionários da Mantran (nome + e-mail corporativo) para o tipo "Funcionários"
  // no envio de campanhas internas.
  async getFuncionariosMantran(): Promise<{ nome: string; email: string }[]> {
    const { data, error } = await supabase
      .from('usuario')
      .select('nome, login, email_corporativo')
      .not('email_corporativo', 'is', null)
    if (error) return []
    return (data || [])
      .map((u: any) => ({
        nome: (u.nome || u.login || '').trim() || (u.email_corporativo || '').split('@')[0],
        email: (u.email_corporativo || '').trim().toLowerCase()
      }))
      .filter(u => u.email)
  },

  async createUsuarioSistema(payload: {
    nome: string
    login: string
    senha?: string
    perfil: string
    ativo?: boolean
    e_tecnico?: boolean
    meta_semanal?: number
    data_nascimento?: string | null
    email_corporativo?: string | null
    email_pessoal?: string | null
    cargo?: string | null
    telefone_empresarial?: string | null
    telefone_particular?: string | null
  }): Promise<UsuarioSistema> {
    const cleanLogin = (payload.login || '').trim()

    // Verifica se já existe login duplicado
    const { data: existing } = await supabase
      .from('usuario')
      .select('id')
      .ilike('login', cleanLogin)
      .maybeSingle()

    if (existing) {
      throw new Error(`O login "${cleanLogin}" já está em uso por outro usuário.`)
    }

    const { data, error } = await supabase
      .from('usuario')
      .insert({
        nome: payload.nome.trim(),
        login: cleanLogin,
        senha: payload.senha?.trim() || 'M4ntr4n@',
        perfil: payload.perfil || 'Usuario',
        ativo: payload.ativo !== undefined ? payload.ativo : true,
        e_tecnico: payload.e_tecnico !== undefined ? payload.e_tecnico : payload.perfil === 'Tecnico',
        meta_semanal: Number(payload.meta_semanal) || 0,
        data_nascimento: payload.data_nascimento || null,
        email_corporativo: payload.email_corporativo?.trim() || null,
        email_pessoal: payload.email_pessoal?.trim() || null,
        cargo: payload.cargo?.trim() || null,
        telefone_empresarial: payload.telefone_empresarial?.trim() || null,
        telefone_particular: payload.telefone_particular?.trim() || null
      })
      .select('*')
      .single()

    if (error) throw error
    return data
  },

  async updateUsuarioSistema(id: string, payload: {
    nome?: string
    login?: string
    senha?: string
    perfil?: string
    ativo?: boolean
    e_tecnico?: boolean
    meta_semanal?: number
    foto_url?: string | null
    data_nascimento?: string | null
    data_admissao?: string | null
    email_corporativo?: string | null
    email_pessoal?: string | null
    cargo?: string | null
    telefone_empresarial?: string | null
    telefone_particular?: string | null
    tipo_vinculo?: 'CLT' | 'CNPJ'
    registra_ponto?: boolean
  }): Promise<UsuarioSistema> {
    const updateData: any = {}
    if (payload.nome !== undefined) updateData.nome = payload.nome.trim()
    if (payload.login !== undefined) {
      const cleanLogin = payload.login.trim()
      // Verifica duplicação de login em outro usuário
      const { data: existing } = await supabase
        .from('usuario')
        .select('id')
        .ilike('login', cleanLogin)
        .neq('id', id)
        .maybeSingle()

      if (existing) {
        throw new Error(`O login "${cleanLogin}" já está em uso por outro usuário.`)
      }
      updateData.login = cleanLogin
    }
    if (payload.senha && payload.senha.trim() !== '') {
      updateData.senha = payload.senha.trim()
    }
    if (payload.perfil !== undefined) {
      updateData.perfil = payload.perfil
    }
    if (payload.ativo !== undefined) {
      updateData.ativo = payload.ativo
    }
    if (payload.e_tecnico !== undefined) {
      updateData.e_tecnico = payload.e_tecnico
    }
    if (payload.meta_semanal !== undefined) {
      updateData.meta_semanal = Number(payload.meta_semanal) || 0
    }
    if (payload.foto_url !== undefined) {
      updateData.foto_url = payload.foto_url
    }
    if (payload.data_nascimento !== undefined) {
      updateData.data_nascimento = payload.data_nascimento
    }
    if (payload.data_admissao !== undefined) {
      updateData.data_admissao = payload.data_admissao || null
      // Espelha também em localStorage para funcionar mesmo antes da coluna existir no Supabase
      try {
        const raw = localStorage.getItem('@Mantran:rh_datas_admissao')
        const map: Record<string, string | null> = raw ? JSON.parse(raw) : {}
        if (payload.data_admissao) map[id] = payload.data_admissao
        else delete map[id]
        localStorage.setItem('@Mantran:rh_datas_admissao', JSON.stringify(map))
      } catch { }
    }
    if (payload.email_corporativo !== undefined) {
      updateData.email_corporativo = payload.email_corporativo ? payload.email_corporativo.trim() : null
    }
    if (payload.email_pessoal !== undefined) {
      updateData.email_pessoal = payload.email_pessoal ? payload.email_pessoal.trim() : null
    }
    if (payload.cargo !== undefined) {
      updateData.cargo = payload.cargo ? payload.cargo.trim() : null
    }
    if (payload.telefone_empresarial !== undefined) {
      updateData.telefone_empresarial = payload.telefone_empresarial ? payload.telefone_empresarial.trim() : null
    }
    if (payload.telefone_particular !== undefined) {
      updateData.telefone_particular = payload.telefone_particular ? payload.telefone_particular.trim() : null
    }
    if (payload.tipo_vinculo !== undefined) {
      updateData.tipo_vinculo = payload.tipo_vinculo === 'CNPJ' ? 'CNPJ' : 'CLT'
    }
    if (payload.registra_ponto !== undefined) {
      updateData.registra_ponto = !!payload.registra_ponto
    }

    // Busca estado anterior do usuário para sincronizar alterações de e-mail / status com a tela de Contatos
    const { data: usuarioAntes } = await supabase
      .from('usuario')
      .select('id, login, email_pessoal, email_corporativo, ativo')
      .eq('id', id)
      .maybeSingle()

    let { data, error } = await supabase
      .from('usuario')
      .update(updateData)
      .eq('id', id)
      .select('*')
      .single()

    // Caso a coluna data_admissao ainda não tenha sido criada no Supabase, persiste os demais campos normalmente
    if (error && 'data_admissao' in updateData && /data_admissao/i.test(error.message || '')) {
      const semAdmissao = { ...updateData }
      delete semAdmissao.data_admissao
      if (Object.keys(semAdmissao).length > 0) {
        const retry = await supabase.from('usuario').update(semAdmissao).eq('id', id).select('*').single()
        data = retry.data
        error = retry.error
      } else {
        const fetchAtual = await supabase.from('usuario').select('*').eq('id', id).single()
        data = fetchAtual.data
        error = fetchAtual.error
      }
    }

    if (error) throw error
    if (data && payload.data_admissao !== undefined) {
      data.data_admissao = payload.data_admissao || null
    }

    // Sincronizar com ticket_contatos (Contatos)
    const emailsAntes = extrairEmailsDoUsuario(usuarioAntes)
    const emailsDepois = extrairEmailsDoUsuario(data)
    const emailsRemovidos = emailsAntes.filter(e => !emailsDepois.includes(e))

    if (emailsRemovidos.length > 0) {
      if (emailsAntes.length === 1 && emailsDepois.length === 1) {
        // O e-mail foi trocado por outro: atualiza o e-mail no contato correspondente
        const contatosAntigos = await buscarContatosPorEmails(emailsRemovidos)
        for (const ct of contatosAntigos) {
          await supabase
            .from('ticket_contatos')
            .update({ email: emailsDepois[0], ativo: data.ativo, updated_at: new Date().toISOString() })
            .eq('id', ct.id)
        }
      } else {
        // O e-mail foi excluído/limpo do usuário: exclui também da tela de Contatos
        await excluirContatosPorEmails(emailsRemovidos)
      }
    }

    if (payload.ativo !== undefined && emailsDepois.length > 0) {
      await sincronizarStatusContatosPorEmails(emailsDepois, !!data.ativo)
    }

    return data
  },

  // Atualiza somente a foto do usuário (avatar). Retorna a URL salva.
  async updateFotoUsuario(id: string, fotoUrl: string | null): Promise<string | null> {
    const { data, error } = await supabase
      .from('usuario')
      .update({ foto_url: fotoUrl })
      .eq('id', id)
      .select('foto_url')
      .single()

    if (error) throw error
    return data?.foto_url ?? null
  },

  async toggleUsuarioAtivo(id: string, ativo: boolean): Promise<boolean> {
    const { data: userRow } = await supabase
      .from('usuario')
      .select('id, login, email_pessoal, email_corporativo')
      .eq('id', id)
      .maybeSingle()

    const { error } = await supabase
      .from('usuario')
      .update({ ativo })
      .eq('id', id)

    if (error) throw error

    const emails = extrairEmailsDoUsuario(userRow)
    if (emails.length > 0) {
      await sincronizarStatusContatosPorEmails(emails, ativo)
    }

    return true
  },

  async deleteUsuarioSistema(id: string): Promise<boolean> {
    const { data: userRow } = await supabase
      .from('usuario')
      .select('id, login, email_pessoal, email_corporativo')
      .eq('id', id)
      .maybeSingle()

    const emails = extrairEmailsDoUsuario(userRow)
    if (emails.length > 0) {
      await excluirContatosPorEmails(emails)
    }

    const { error } = await supabase
      .from('usuario')
      .delete()
      .eq('id', id)

    if (error) throw error
    return true
  },

  // --- Comercial / CRM ---
  async getOportunidadesComerciais(): Promise<OportunidadeComercial[]> {
    const { data, error } = await supabase
      .from('comercial_oportunidades')
      .select('*')
      .order('updated_at', { ascending: false })

    if (error) throw error
    return (data || []).map((row: any) => ({
      ...row,
      valor_setup: Number(row.valor_setup) || 0,
      valor_mensalidade: Number(row.valor_mensalidade) || 0,
      modulos_interesse: Array.isArray(row.modulos_interesse)
        ? row.modulos_interesse
        : typeof row.modulos_interesse === 'string'
          ? JSON.parse(row.modulos_interesse || '[]')
          : []
    }))
  },

  async createOportunidadeComercial(payload: Partial<OportunidadeComercial>): Promise<OportunidadeComercial> {
    const { data, error } = await supabase
      .from('comercial_oportunidades')
      .insert({
        nome_empresa: payload.nome_empresa?.trim(),
        nome_contato: payload.nome_contato?.trim() || null,
        telefone: payload.telefone?.trim() || null,
        email: payload.email?.trim() || null,
        estagio: payload.estagio || 'lead',
        valor_setup: Number(payload.valor_setup) || 0,
        valor_mensalidade: Number(payload.valor_mensalidade) || 0,
        tipo_cliente: payload.tipo_cliente || 'NORMAL',
        volume_estimado_cte: Number(payload.volume_estimado_cte) || 0,
        qtd_usuarios: Number(payload.qtd_usuarios) || 1,
        modulos_interesse: payload.modulos_interesse || [],
        origem_lead: payload.origem_lead || 'Site Mantran',
        vendedor_id: payload.vendedor_id || null,
        vendedor_nome: payload.vendedor_nome || null,
        motivo_perda: payload.motivo_perda || null,
        tms_atual: payload.tms_atual || null,
        observacoes: payload.observacoes || null,
        data_previsao_fechamento: payload.data_previsao_fechamento || null
      })
      .select('*')
      .single()

    if (error) throw error
    return {
      ...data,
      valor_setup: Number(data.valor_setup) || 0,
      valor_mensalidade: Number(data.valor_mensalidade) || 0,
      modulos_interesse: Array.isArray(data.modulos_interesse) ? data.modulos_interesse : []
    }
  },

  async updateOportunidadeComercial(id: string, payload: Partial<OportunidadeComercial>): Promise<OportunidadeComercial> {
    const updateData: any = {
      updated_at: new Date().toISOString()
    }
    if (payload.nome_empresa !== undefined) updateData.nome_empresa = payload.nome_empresa.trim()
    if (payload.nome_contato !== undefined) updateData.nome_contato = payload.nome_contato.trim()
    if (payload.telefone !== undefined) updateData.telefone = payload.telefone.trim()
    if (payload.email !== undefined) updateData.email = payload.email.trim()
    if (payload.estagio !== undefined) updateData.estagio = payload.estagio
    if (payload.valor_setup !== undefined) updateData.valor_setup = Number(payload.valor_setup) || 0
    if (payload.valor_mensalidade !== undefined) updateData.valor_mensalidade = Number(payload.valor_mensalidade) || 0
    if (payload.tipo_cliente !== undefined) updateData.tipo_cliente = payload.tipo_cliente
    if (payload.volume_estimado_cte !== undefined) updateData.volume_estimado_cte = Number(payload.volume_estimado_cte) || 0
    if (payload.qtd_usuarios !== undefined) updateData.qtd_usuarios = Number(payload.qtd_usuarios) || 1
    if (payload.modulos_interesse !== undefined) updateData.modulos_interesse = payload.modulos_interesse
    if (payload.origem_lead !== undefined) updateData.origem_lead = payload.origem_lead
    if (payload.vendedor_id !== undefined) updateData.vendedor_id = payload.vendedor_id
    if (payload.vendedor_nome !== undefined) updateData.vendedor_nome = payload.vendedor_nome
    if (payload.motivo_perda !== undefined) updateData.motivo_perda = payload.motivo_perda
    if (payload.tms_atual !== undefined) updateData.tms_atual = payload.tms_atual
    if (payload.observacoes !== undefined) updateData.observacoes = payload.observacoes
    if (payload.data_previsao_fechamento !== undefined) updateData.data_previsao_fechamento = payload.data_previsao_fechamento
    if (payload.implantacao_id !== undefined) updateData.implantacao_id = payload.implantacao_id

    const { data, error } = await supabase
      .from('comercial_oportunidades')
      .update(updateData)
      .eq('id', id)
      .select('*')
      .single()

    if (error) throw error
    return {
      ...data,
      valor_setup: Number(data.valor_setup) || 0,
      valor_mensalidade: Number(data.valor_mensalidade) || 0,
      modulos_interesse: Array.isArray(data.modulos_interesse) ? data.modulos_interesse : []
    }
  },

  async updateEstagioOportunidade(id: string, estagio: string, motivo_perda?: string): Promise<boolean> {
    const updatePayload: any = {
      estagio,
      updated_at: new Date().toISOString()
    }
    if (motivo_perda !== undefined) {
      updatePayload.motivo_perda = motivo_perda
    }

    const { error } = await supabase
      .from('comercial_oportunidades')
      .update(updatePayload)
      .eq('id', id)

    if (error) throw error
    return true
  },

  async deleteOportunidadeComercial(id: string): Promise<boolean> {
    const { error } = await supabase
      .from('comercial_oportunidades')
      .delete()
      .eq('id', id)

    if (error) throw error
    return true
  },

  async getMetasComerciais(mesAno: string): Promise<MetaComercial[]> {
    const { data, error } = await supabase
      .from('comercial_metas')
      .select('*')
      .eq('mes_ano', mesAno)

    if (error) throw error
    return (data || []).map((r: any) => ({
      ...r,
      meta_mrr: Number(r.meta_mrr) || 0,
      meta_setup: Number(r.meta_setup) || 0,
      meta_qtd_fechamentos: Number(r.meta_qtd_fechamentos) || 0
    }))
  },

  async saveMetaComercial(payload: {
    mes_ano: string
    vendedor_id?: string | null
    vendedor_nome?: string | null
    meta_mrr: number
    meta_setup: number
    meta_qtd_fechamentos: number
  }): Promise<MetaComercial> {
    // Check if exists
    let query = supabase
      .from('comercial_metas')
      .select('id')
      .eq('mes_ano', payload.mes_ano)

    if (payload.vendedor_id) {
      query = query.eq('vendedor_id', payload.vendedor_id)
    } else {
      query = query.is('vendedor_id', null)
    }

    const { data: existing } = await query.maybeSingle()

    if (existing) {
      const { data, error } = await supabase
        .from('comercial_metas')
        .update({
          meta_mrr: payload.meta_mrr,
          meta_setup: payload.meta_setup,
          meta_qtd_fechamentos: payload.meta_qtd_fechamentos,
          vendedor_nome: payload.vendedor_nome
        })
        .eq('id', existing.id)
        .select('*')
        .single()

      if (error) throw error
      return data
    } else {
      const { data, error } = await supabase
        .from('comercial_metas')
        .insert({
          mes_ano: payload.mes_ano,
          vendedor_id: payload.vendedor_id || null,
          vendedor_nome: payload.vendedor_nome || null,
          meta_mrr: payload.meta_mrr,
          meta_setup: payload.meta_setup,
          meta_qtd_fechamentos: payload.meta_qtd_fechamentos
        })
        .select('*')
        .single()

      if (error) throw error
      return data
    }
  },

  async getVendedoresComerciais() {
    const { data, error } = await supabase
      .from('usuario')
      .select('id, nome, login, perfil')
      .in('perfil', ['Comercial', 'Administrador', 'Tecnico', 'Suporte'])
      .eq('ativo', true)
      .order('nome', { ascending: true })

    if (error) throw error
    return data || []
  },

  // --- RH: Férias (Quinzenas) & Atestados/Faltas ---
  async getSolicitacoesFerias(usuarioId?: string): Promise<SolicitacaoFerias[]> {
    try {
      let query = supabase
        .from('rh_ferias')
        .select('*')
        .order('created_at', { ascending: false })

      if (usuarioId) {
        query = query.eq('usuario_id', usuarioId)
      }

      const { data, error } = await query
      if (error) {
        // Fallback local caso tabela ainda não exista
        const local = localStorage.getItem('@Mantran:rh_ferias')
        const list: SolicitacaoFerias[] = local ? JSON.parse(local) : []
        if (usuarioId) return list.filter(i => i.usuario_id === usuarioId)
        return list
      }

      return data || []
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ferias')
      const list: SolicitacaoFerias[] = local ? JSON.parse(local) : []
      if (usuarioId) return list.filter(i => i.usuario_id === usuarioId)
      return list
    }
  },

  async insertSolicitacaoFerias(payload: Partial<SolicitacaoFerias>): Promise<SolicitacaoFerias> {
    const item: SolicitacaoFerias = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15),
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      ano_vigencia: payload.ano_vigencia || new Date().getFullYear(),
      quinzena_1_inicio: payload.quinzena_1_inicio!,
      quinzena_1_fim: payload.quinzena_1_fim!,
      quinzena_1_dias: payload.quinzena_1_dias || 15,
      quinzena_2_inicio: payload.quinzena_2_inicio || null,
      quinzena_2_fim: payload.quinzena_2_fim || null,
      quinzena_2_dias: payload.quinzena_2_dias || (payload.quinzena_2_inicio ? 15 : null),
      status: payload.status || 'Pendente',
      observacoes: payload.observacoes || null,
      resposta_rh: payload.resposta_rh || null,
      aprovado_por: payload.aprovado_por || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_ferias')
        .insert(item)
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      // Fallback local storage
      const local = localStorage.getItem('@Mantran:rh_ferias')
      const list: SolicitacaoFerias[] = local ? JSON.parse(local) : []
      list.unshift(item)
      localStorage.setItem('@Mantran:rh_ferias', JSON.stringify(list))
      return item
    }
  },

  async updateStatusFerias(id: string, status: 'Pendente' | 'Aprovado' | 'Reprovado', respostaRh?: string, aprovadoPor?: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_ferias')
        .update({
          status,
          resposta_rh: respostaRh || null,
          aprovado_por: aprovadoPor || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      // Fallback local
      const local = localStorage.getItem('@Mantran:rh_ferias')
      if (local) {
        const list: SolicitacaoFerias[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? {
          ...i,
          status,
          resposta_rh: respostaRh || null,
          aprovado_por: aprovadoPor || null,
          updated_at: new Date().toISOString()
        } : i)
        localStorage.setItem('@Mantran:rh_ferias', JSON.stringify(updated))
      }
      return true
    }
  },

  async updateSolicitacaoFerias(id: string, payload: Partial<SolicitacaoFerias>): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_ferias')
        .update({
          ...payload,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ferias')
      if (local) {
        const list: SolicitacaoFerias[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? {
          ...i,
          ...payload,
          updated_at: new Date().toISOString()
        } : i)
        localStorage.setItem('@Mantran:rh_ferias', JSON.stringify(updated))
      }
      return true
    }
  },

  async deleteSolicitacaoFerias(id: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_ferias')
        .delete()
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ferias')
      if (local) {
        const list: SolicitacaoFerias[] = JSON.parse(local)
        localStorage.setItem('@Mantran:rh_ferias', JSON.stringify(list.filter(i => i.id !== id)))
      }
      return true
    }
  },

  // --- RH: Day Off (Folga de Aniversário) ---
  async getDayOff(usuarioId?: string): Promise<SolicitacaoDayOff[]> {
    try {
      let query = supabase
        .from('rh_dayoff')
        .select('*')
        .order('data_solicitada', { ascending: false })

      if (usuarioId) {
        query = query.eq('usuario_id', usuarioId)
      }

      const { data, error } = await query
      if (error) {
        const local = localStorage.getItem('@Mantran:rh_dayoff')
        const list: SolicitacaoDayOff[] = local ? JSON.parse(local) : []
        if (usuarioId) return list.filter(i => i.usuario_id === usuarioId)
        return list
      }

      return data || []
    } catch {
      const local = localStorage.getItem('@Mantran:rh_dayoff')
      const list: SolicitacaoDayOff[] = local ? JSON.parse(local) : []
      if (usuarioId) return list.filter(i => i.usuario_id === usuarioId)
      return list
    }
  },

  async insertDayOff(payload: Partial<SolicitacaoDayOff>): Promise<SolicitacaoDayOff> {
    const item: SolicitacaoDayOff = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15),
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      ano_vigencia: payload.ano_vigencia || new Date().getFullYear(),
      data_nascimento: payload.data_nascimento!,
      data_solicitada: payload.data_solicitada!,
      status: payload.status || 'Pendente',
      observacoes: payload.observacoes || null,
      resposta_rh: payload.resposta_rh || null,
      aprovado_por: payload.aprovado_por || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_dayoff')
        .insert(item)
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      const local = localStorage.getItem('@Mantran:rh_dayoff')
      const list: SolicitacaoDayOff[] = local ? JSON.parse(local) : []
      list.unshift(item)
      localStorage.setItem('@Mantran:rh_dayoff', JSON.stringify(list))
      return item
    }
  },

  async updateStatusDayOff(id: string, status: 'Pendente' | 'Aprovado' | 'Reprovado', respostaRh?: string, aprovadoPor?: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_dayoff')
        .update({
          status,
          resposta_rh: respostaRh || null,
          aprovado_por: aprovadoPor || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_dayoff')
      if (local) {
        const list: SolicitacaoDayOff[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? {
          ...i,
          status,
          resposta_rh: respostaRh || null,
          aprovado_por: aprovadoPor || null,
          updated_at: new Date().toISOString()
        } : i)
        localStorage.setItem('@Mantran:rh_dayoff', JSON.stringify(updated))
      }
      return true
    }
  },

  async updateDayOff(id: string, payload: Partial<SolicitacaoDayOff>): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_dayoff')
        .update({
          ...payload,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_dayoff')
      if (local) {
        const list: SolicitacaoDayOff[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? {
          ...i,
          ...payload,
          updated_at: new Date().toISOString()
        } : i)
        localStorage.setItem('@Mantran:rh_dayoff', JSON.stringify(updated))
      }
      return true
    }
  },

  async deleteDayOff(id: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_dayoff')
        .delete()
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_dayoff')
      if (local) {
        const list: SolicitacaoDayOff[] = JSON.parse(local)
        localStorage.setItem('@Mantran:rh_dayoff', JSON.stringify(list.filter(i => i.id !== id)))
      }
      return true
    }
  },

  async getFaltasEAtestados(usuarioId?: string): Promise<FaltaAtestado[]> {
    try {
      let query = supabase
        .from('rh_faltas_atestados')
        .select('*')
        .order('data_falta_inicio', { ascending: false })

      if (usuarioId) {
        query = query.eq('usuario_id', usuarioId)
      }

      const { data, error } = await query
      if (error) {
        const local = localStorage.getItem('@Mantran:rh_faltas')
        const list: FaltaAtestado[] = local ? JSON.parse(local) : []
        if (usuarioId) return list.filter(i => i.usuario_id === usuarioId)
        return list
      }

      return data || []
    } catch {
      const local = localStorage.getItem('@Mantran:rh_faltas')
      const list: FaltaAtestado[] = local ? JSON.parse(local) : []
      if (usuarioId) return list.filter(i => i.usuario_id === usuarioId)
      return list
    }
  },

  async insertFaltaAtestado(payload: Partial<FaltaAtestado>): Promise<FaltaAtestado> {
    const item: FaltaAtestado = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15),
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      data_falta_inicio: payload.data_falta_inicio!,
      data_falta_fim: payload.data_falta_fim || payload.data_falta_inicio!,
      dias_afastamento: payload.dias_afastamento || 1,
      motivo: payload.motivo || 'Atestado Médico',
      descricao: payload.descricao || null,
      possui_atestado: payload.possui_atestado !== undefined ? payload.possui_atestado : true,
      arquivo_atestado_nome: payload.arquivo_atestado_nome || null,
      arquivo_atestado_url: payload.arquivo_atestado_url || null,
      arquivo_atestado_tipo: payload.arquivo_atestado_tipo || null,
      status: payload.status || 'Pendente',
      observacoes_rh: payload.observacoes_rh || null,
      aprovado_por: payload.aprovado_por || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_faltas_atestados')
        .insert(item)
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      const local = localStorage.getItem('@Mantran:rh_faltas')
      const list: FaltaAtestado[] = local ? JSON.parse(local) : []
      list.unshift(item)
      localStorage.setItem('@Mantran:rh_faltas', JSON.stringify(list))
      return item
    }
  },

  async updateStatusFalta(id: string, status: 'Pendente' | 'Abonado / Aprovado' | 'Em Análise' | 'Recusado', observacoesRh?: string, aprovadoPor?: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_faltas_atestados')
        .update({
          status,
          observacoes_rh: observacoesRh || null,
          aprovado_por: aprovadoPor || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_faltas')
      if (local) {
        const list: FaltaAtestado[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? {
          ...i,
          status,
          observacoes_rh: observacoesRh || null,
          aprovado_por: aprovadoPor || null,
          updated_at: new Date().toISOString()
        } : i)
        localStorage.setItem('@Mantran:rh_faltas', JSON.stringify(updated))
      }
      return true
    }
  },

  // Edita os dados de uma falta/atestado já cadastrada (datas, motivo, descrição, dias)
  async updateFaltaAtestado(id: string, payload: Partial<FaltaAtestado>): Promise<boolean> {
    const updateData: any = { updated_at: new Date().toISOString() }
    if (payload.data_falta_inicio !== undefined) updateData.data_falta_inicio = payload.data_falta_inicio
    if (payload.data_falta_fim !== undefined) updateData.data_falta_fim = payload.data_falta_fim
    if (payload.dias_afastamento !== undefined) updateData.dias_afastamento = payload.dias_afastamento
    if (payload.motivo !== undefined) updateData.motivo = payload.motivo
    if (payload.descricao !== undefined) updateData.descricao = payload.descricao
    if (payload.arquivo_atestado_nome !== undefined) updateData.arquivo_atestado_nome = payload.arquivo_atestado_nome
    if (payload.arquivo_atestado_url !== undefined) updateData.arquivo_atestado_url = payload.arquivo_atestado_url
    if (payload.arquivo_atestado_tipo !== undefined) updateData.arquivo_atestado_tipo = payload.arquivo_atestado_tipo
    if (payload.possui_atestado !== undefined) updateData.possui_atestado = payload.possui_atestado

    try {
      const { error } = await supabase
        .from('rh_faltas_atestados')
        .update(updateData)
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_faltas')
      if (local) {
        const list: FaltaAtestado[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? { ...i, ...updateData } : i)
        localStorage.setItem('@Mantran:rh_faltas', JSON.stringify(updated))
      }
      return true
    }
  },

  async deleteFaltaAtestado(id: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_faltas_atestados')
        .delete()
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_faltas')
      if (local) {
        const list: FaltaAtestado[] = JSON.parse(local)
        localStorage.setItem('@Mantran:rh_faltas', JSON.stringify(list.filter(i => i.id !== id)))
      }
      return true
    }
  },

  // --- RH: Escala de Home Office ---
  async getEscalasHomeOffice(): Promise<EscalaHomeOffice[]> {
    try {
      const { data, error } = await supabase
        .from('rh_home_office')
        .select('*')
        .order('usuario_nome', { ascending: true })

      if (error) {
        const local = localStorage.getItem('@Mantran:rh_home_office')
        return local ? JSON.parse(local) : []
      }

      return data || []
    } catch {
      const local = localStorage.getItem('@Mantran:rh_home_office')
      return local ? JSON.parse(local) : []
    }
  },

  async upsertEscalaHomeOffice(payload: Partial<EscalaHomeOffice>): Promise<EscalaHomeOffice> {
    const item: EscalaHomeOffice = {
      id: payload.id || (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      modalidade: payload.modalidade || 'Híbrido',
      segunda: !!payload.segunda,
      terca: !!payload.terca,
      quarta: !!payload.quarta,
      quinta: !!payload.quinta,
      sexta: !!payload.sexta,
      sabado: !!payload.sabado,
      observacoes: payload.observacoes || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      // Upsert by usuario_id
      const { data, error } = await supabase
        .from('rh_home_office')
        .upsert(item, { onConflict: 'usuario_id' })
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      const local = localStorage.getItem('@Mantran:rh_home_office')
      let list: EscalaHomeOffice[] = local ? JSON.parse(local) : []
      const index = list.findIndex(i => i.usuario_id === item.usuario_id)
      if (index >= 0) {
        list[index] = { ...list[index], ...item }
      } else {
        list.push(item)
      }
      localStorage.setItem('@Mantran:rh_home_office', JSON.stringify(list))
      return item
    }
  },

  async deleteEscalaHomeOffice(id: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_home_office')
        .delete()
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_home_office')
      if (local) {
        const list: EscalaHomeOffice[] = JSON.parse(local)
        localStorage.setItem('@Mantran:rh_home_office', JSON.stringify(list.filter(i => i.id !== id)))
      }
      return true
    }
  },

  // --- RH: Escala de Fim de Ano (Natal & Ano Novo) e VR de Dezembro ---
  async getEscalaFimAno(ano?: number): Promise<EscalaFimAno[]> {
    const anoRef = ano || new Date().getFullYear()
    try {
      let query = supabase
        .from('rh_escala_fim_ano')
        .select('*')
        .eq('ano', anoRef)
        .order('usuario_nome', { ascending: true })

      const { data, error } = await query
      if (error) {
        const local = localStorage.getItem(`@Mantran:rh_escala_fim_ano_${anoRef}`) || localStorage.getItem('@Mantran:rh_escala_fim_ano')
        const list: EscalaFimAno[] = local ? JSON.parse(local) : []
        return list.filter(i => i.ano === anoRef)
      }

      if (data && data.length > 0) {
        localStorage.setItem(`@Mantran:rh_escala_fim_ano_${anoRef}`, JSON.stringify(data))
      } else {
        const local = localStorage.getItem(`@Mantran:rh_escala_fim_ano_${anoRef}`) || localStorage.getItem('@Mantran:rh_escala_fim_ano')
        if (local) {
          const list: EscalaFimAno[] = JSON.parse(local)
          return list.filter(i => i.ano === anoRef)
        }
      }

      return data || []
    } catch {
      const local = localStorage.getItem(`@Mantran:rh_escala_fim_ano_${anoRef}`) || localStorage.getItem('@Mantran:rh_escala_fim_ano')
      const list: EscalaFimAno[] = local ? JSON.parse(local) : []
      return list.filter(i => i.ano === anoRef)
    }
  },

  async upsertEscalaFimAno(payload: Partial<EscalaFimAno>): Promise<EscalaFimAno> {
    const anoRef = payload.ano || new Date().getFullYear()
    const item: EscalaFimAno = {
      id: payload.id || (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
      ano: anoRef,
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      turma: payload.turma || 'natal',
      regime: payload.regime || 'Home Office',
      dias_trabalhados: Number(payload.dias_trabalhados ?? 12),
      dias_folga: Number(payload.dias_folga ?? 10),
      valor_vr_diario: Number(payload.valor_vr_diario ?? 30),
      total_vr: Number(payload.total_vr ?? (Number(payload.dias_trabalhados ?? 12) * Number(payload.valor_vr_diario ?? 30))),
      observacoes: payload.observacoes || null,
      atualizado_por: payload.atualizado_por || null,
      created_at: payload.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_escala_fim_ano')
        .upsert(item, { onConflict: 'ano,usuario_id' })
        .select('*')
        .single()

      if (error) throw error

      const local = localStorage.getItem(`@Mantran:rh_escala_fim_ano_${anoRef}`)
      let list: EscalaFimAno[] = local ? JSON.parse(local) : []
      const idx = list.findIndex(i => i.ano === anoRef && (i.usuario_id === item.usuario_id || i.id === item.id))
      if (idx >= 0) {
        list[idx] = data
      } else {
        list.push(data)
      }
      localStorage.setItem(`@Mantran:rh_escala_fim_ano_${anoRef}`, JSON.stringify(list))

      return data
    } catch {
      const local = localStorage.getItem(`@Mantran:rh_escala_fim_ano_${anoRef}`)
      let list: EscalaFimAno[] = local ? JSON.parse(local) : []
      const idx = list.findIndex(i => i.ano === anoRef && (i.usuario_id === item.usuario_id || i.id === item.id))
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...item }
      } else {
        list.push(item)
      }
      localStorage.setItem(`@Mantran:rh_escala_fim_ano_${anoRef}`, JSON.stringify(list))
      return item
    }
  },

  async salvarEscalaFimAnoLote(items: Partial<EscalaFimAno>[]): Promise<boolean> {
    for (const item of items) {
      await this.upsertEscalaFimAno(item)
    }
    return true
  },

  async deleteEscalaFimAno(id: string, ano?: number): Promise<boolean> {
    const anoRef = ano || new Date().getFullYear()
    try {
      const { error } = await supabase
        .from('rh_escala_fim_ano')
        .delete()
        .eq('id', id)

      if (error) throw error
    } catch { }

    const local = localStorage.getItem(`@Mantran:rh_escala_fim_ano_${anoRef}`)
    if (local) {
      const list: EscalaFimAno[] = JSON.parse(local)
      localStorage.setItem(`@Mantran:rh_escala_fim_ano_${anoRef}`, JSON.stringify(list.filter(i => i.id !== id)))
    }
    return true
  },

  getConfigEscalaFimAno(ano?: number): ConfigEscalaFimAno {
    const anoRef = ano || new Date().getFullYear()
    const chave = `@Mantran:config_escala_fim_ano_${anoRef}`
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem(chave) : null
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed.valor_vr_diario_padrao === 35 || !parsed.valor_vr_diario_padrao) {
          parsed.valor_vr_diario_padrao = 30.00
        }
        if (parsed.dias_home_office_recesso === undefined) {
          parsed.dias_home_office_recesso = 5
        }
        return parsed
      }
    } catch { }

    return {
      ano: anoRef,
      data_natal_inicio: `${anoRef}-12-21`,
      data_natal_fim: `${anoRef}-12-25`,
      data_ano_novo_inicio: `${anoRef}-12-28`,
      data_ano_novo_fim: `${anoRef + 1}-01-01`,
      dias_uteis_mes: 22,
      dias_home_office_recesso: 5,
      dias_folga_recesso: 5,
      valor_vr_diario_padrao: 30.00
    }
  },

  salvarConfigEscalaFimAno(config: ConfigEscalaFimAno): void {
    const chave = `@Mantran:config_escala_fim_ano_${config.ano}`
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(chave, JSON.stringify(config))
      }
    } catch { }
  },

  // --- RH: Plantões de Final de Semana (Técnicos) ---
  async getPlantoes(tecnicoId?: string): Promise<PlantaoTecnico[]> {
    try {
      let query = supabase
        .from('rh_plantoes')
        .select('*')
        .order('data_inicio', { ascending: false })

      if (tecnicoId) {
        query = query.eq('tecnico_id', tecnicoId)
      }

      const { data, error } = await query
      if (error) {
        const local = localStorage.getItem('@Mantran:rh_plantoes')
        const list: PlantaoTecnico[] = local ? JSON.parse(local) : []
        if (tecnicoId) return list.filter(i => i.tecnico_id === tecnicoId)
        return list
      }

      return data || []
    } catch {
      const local = localStorage.getItem('@Mantran:rh_plantoes')
      const list: PlantaoTecnico[] = local ? JSON.parse(local) : []
      if (tecnicoId) return list.filter(i => i.tecnico_id === tecnicoId)
      return list
    }
  },

  async insertPlantao(payload: Partial<PlantaoTecnico>): Promise<PlantaoTecnico> {
    const item: PlantaoTecnico = {
      id: payload.id || (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
      tecnico_id: payload.tecnico_id!,
      tecnico_nome: payload.tecnico_nome!,
      data_inicio: payload.data_inicio!,
      data_fim: payload.data_fim || payload.data_inicio!,
      status_pagamento: payload.status_pagamento || 'Pendente',
      valor_plantao: payload.valor_plantao !== undefined ? payload.valor_plantao : null,
      observacoes: payload.observacoes || null,
      registrado_por: payload.registrado_por || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_plantoes')
        .insert(item)
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      const local = localStorage.getItem('@Mantran:rh_plantoes')
      const list: PlantaoTecnico[] = local ? JSON.parse(local) : []
      list.unshift(item)
      localStorage.setItem('@Mantran:rh_plantoes', JSON.stringify(list))
      return item
    }
  },

  async updateStatusPagamentoPlantao(
    id: string,
    statusPagamento: 'Pendente' | 'Aprovado' | 'Pago',
    valorPlantao?: number | null,
    observacoes?: string
  ): Promise<boolean> {
    const updatePayload: any = {
      status_pagamento: statusPagamento,
      updated_at: new Date().toISOString()
    }
    if (valorPlantao !== undefined) updatePayload.valor_plantao = valorPlantao
    if (observacoes !== undefined) updatePayload.observacoes = observacoes

    try {
      const { error } = await supabase
        .from('rh_plantoes')
        .update(updatePayload)
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_plantoes')
      if (local) {
        const list: PlantaoTecnico[] = JSON.parse(local)
        const updated = list.map(i => i.id === id ? { ...i, ...updatePayload } : i)
        localStorage.setItem('@Mantran:rh_plantoes', JSON.stringify(updated))
      }
      return true
    }
  },

  async deletePlantao(id: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_plantoes')
        .delete()
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_plantoes')
      if (local) {
        const list: PlantaoTecnico[] = JSON.parse(local)
        localStorage.setItem('@Mantran:rh_plantoes', JSON.stringify(list.filter(i => i.id !== id)))
      }
      return true
    }
  },

  // --- RH: Controle de Ponto (Registro de Expediente) ---
  async getRegistrosPonto(usuarioId?: string, data?: string): Promise<RegistroPonto[]> {
    try {
      const todos: RegistroPonto[] = []
      const pageSize = 1000
      for (let from = 0; ; from += pageSize) {
        let query = supabase
          .from('rh_ponto')
          .select('*')
          .order('data_hora', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1)

        if (usuarioId) query = query.eq('usuario_id', usuarioId)
        if (data) query = query.eq('data', data)

        const { data: rows, error } = await query
        if (error) throw error
        if (rows && rows.length > 0) {
          todos.push(...rows)
        }
        if (!rows || rows.length < pageSize) break
      }
      return todos
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ponto')
      let list: RegistroPonto[] = local ? JSON.parse(local) : []
      if (usuarioId) list = list.filter(i => i.usuario_id === usuarioId)
      if (data) list = list.filter(i => i.data === data)
      return list.sort((a, b) => (a.data_hora || '').localeCompare(b.data_hora || ''))
    }
  },

  // Retorna os registros de ponto do dia atual para um usuário (no fuso de Brasília YYYY-MM-DD)
  async getRegistrosPontoDoDia(usuarioId: string): Promise<RegistroPonto[]> {
    return this.getRegistrosPonto(usuarioId, dataBrasilia())
  },

  // Retorna todos os registros de ponto da equipe em um intervalo de datas (ex.: mês inteiro YYYY-MM-01 a YYYY-MM-31)
  async getRegistrosPontoPeriodo(dataInicio: string, dataFim: string): Promise<RegistroPonto[]> {
    try {
      const todos: RegistroPonto[] = []
      const pageSize = 1000
      for (let from = 0; ; from += pageSize) {
        const { data: rows, error } = await supabase
          .from('rh_ponto')
          .select('*')
          .gte('data', dataInicio)
          .lte('data', dataFim)
          .order('data', { ascending: true })
          .order('data_hora', { ascending: true })
          .range(from, from + pageSize - 1)

        if (error) throw error
        if (rows && rows.length > 0) todos.push(...rows)
        if (!rows || rows.length < pageSize) break
      }
      return todos
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ponto')
      const list: RegistroPonto[] = local ? JSON.parse(local) : []
      return list
        .filter(i => i.data >= dataInicio && i.data <= dataFim)
        .sort((a, b) => (a.data_hora || '').localeCompare(b.data_hora || ''))
    }
  },

  async insertRegistroPonto(payload: Partial<RegistroPonto>): Promise<RegistroPonto> {
    const agora = new Date()
    // O "dia do ponto" é sempre o dia civil no fuso de Brasília, independente do fuso do ambiente.
    const dataLocal = dataBrasilia(agora)

    const item: RegistroPonto = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15),
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      tipo: payload.tipo!,
      data_hora: payload.data_hora || agora.toISOString(),
      data: payload.data || dataLocal,
      observacoes: payload.observacoes || null,
      created_at: agora.toISOString(),
      updated_at: agora.toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_ponto')
        .insert(item)
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ponto')
      const list: RegistroPonto[] = local ? JSON.parse(local) : []
      list.push(item)
      localStorage.setItem('@Mantran:rh_ponto', JSON.stringify(list))
      return item
    }
  },

  // Correção (Admin/RH): define o horário de um marco de ponto de um colaborador em um dia.
  // - Se já existe registro do tipo naquele dia, atualiza o horário.
  // - Se não existe e horaHHMM foi informado, cria.
  // - Se horaHHMM for vazio e existe registro, remove.
  async corrigirRegistroPonto(params: {
    usuarioId: string
    usuarioNome: string
    tipo: TipoPonto
    data: string        // YYYY-MM-DD
    horaHHMM: string     // 'HH:MM' (vazio = remover o marco)
  }): Promise<boolean> {
    const { usuarioId, usuarioNome, tipo, data, horaHHMM } = params

    // Registros do colaborador naquele dia
    const doDia = await this.getRegistrosPonto(usuarioId, data)
    const existente = doDia.find(r => r.tipo === tipo)

    // Vazio => remover o marco existente
    if (!horaHHMM) {
      if (existente) await this.deleteRegistroPonto(existente.id)
      return true
    }

    // Monta o timestamp no fuso de Brasília (UTC-3) a partir de data + hora
    const [hh, mm] = horaHHMM.split(':')
    const dataHoraIso = `${data}T${(hh || '00').padStart(2, '0')}:${(mm || '00').padStart(2, '0')}:00-03:00`
    const isoUtc = new Date(dataHoraIso).toISOString()

    if (existente) {
      try {
        const { error } = await supabase
          .from('rh_ponto')
          .update({ data_hora: isoUtc, updated_at: new Date().toISOString() })
          .eq('id', existente.id)
        if (error) throw error
        return true
      } catch {
        const local = localStorage.getItem('@Mantran:rh_ponto')
        if (local) {
          const list: RegistroPonto[] = JSON.parse(local)
          localStorage.setItem('@Mantran:rh_ponto', JSON.stringify(
            list.map(i => i.id === existente.id ? { ...i, data_hora: isoUtc, updated_at: new Date().toISOString() } : i)
          ))
        }
        return true
      }
    }

    // Não existe => cria o marco
    await this.insertRegistroPonto({ usuario_id: usuarioId, usuario_nome: usuarioNome, tipo, data, data_hora: isoUtc })
    return true
  },

  async deleteRegistroPonto(id: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('rh_ponto')
        .delete()
        .eq('id', id)

      if (error) throw error
      return true
    } catch {
      const local = localStorage.getItem('@Mantran:rh_ponto')
      if (local) {
        const list: RegistroPonto[] = JSON.parse(local)
        localStorage.setItem('@Mantran:rh_ponto', JSON.stringify(list.filter(i => i.id !== id)))
      }
      return true
    }
  },

  // --- RH: Jornada de Trabalho (Horário do Funcionário) ---
  async getJornadas(): Promise<JornadaTrabalho[]> {
    try {
      const { data, error } = await supabase
        .from('rh_jornada')
        .select('*')
        .order('usuario_nome', { ascending: true })

      if (error) throw error
      return data || []
    } catch {
      const local = localStorage.getItem('@Mantran:rh_jornada')
      return local ? JSON.parse(local) : []
    }
  },

  async getJornadaPorUsuario(usuarioId: string): Promise<JornadaTrabalho | null> {
    try {
      const { data, error } = await supabase
        .from('rh_jornada')
        .select('*')
        .eq('usuario_id', usuarioId)
        .maybeSingle()

      if (error) throw error
      return data || null
    } catch {
      const local = localStorage.getItem('@Mantran:rh_jornada')
      const list: JornadaTrabalho[] = local ? JSON.parse(local) : []
      return list.find(i => i.usuario_id === usuarioId) || null
    }
  },

  // Indica se o funcionário bate ponto. Usa a coluna registra_ponto; se ela
  // ainda não existir no banco (ou a leitura falhar), assume o default pelo
  // vínculo: CNPJ não bate ponto, demais batem. Nunca lança — retorna boolean.
  async getRegistraPonto(usuarioId: string): Promise<boolean> {
    try {
      const { data, error } = await supabase
        .from('usuario')
        .select('registra_ponto, tipo_vinculo')
        .eq('id', usuarioId)
        .maybeSingle()

      if (error) throw error
      if (!data) return true
      if (data.registra_ponto !== null && data.registra_ponto !== undefined) {
        return !!data.registra_ponto
      }
      // Sem valor explícito: default pelo vínculo
      return data.tipo_vinculo !== 'CNPJ'
    } catch {
      // Falha de rede ou coluna ausente: preserva o comportamento atual (bate ponto)
      return true
    }
  },

  async upsertJornada(payload: Partial<JornadaTrabalho>): Promise<JornadaTrabalho> {
    const item: JornadaTrabalho = {
      id: payload.id || (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
      usuario_id: payload.usuario_id!,
      usuario_nome: payload.usuario_nome!,
      segunda: payload.segunda ?? true,
      terca: payload.terca ?? true,
      quarta: payload.quarta ?? true,
      quinta: payload.quinta ?? true,
      sexta: payload.sexta ?? true,
      sabado: payload.sabado ?? false,
      domingo: payload.domingo ?? false,
      hora_entrada: payload.hora_entrada || '08:00',
      hora_saida: payload.hora_saida || '17:00',
      almoco_inicio: payload.almoco_inicio ?? '12:00',
      almoco_fim: payload.almoco_fim ?? '13:00',
      observacoes: payload.observacoes || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    try {
      const { data, error } = await supabase
        .from('rh_jornada')
        .upsert(item, { onConflict: 'usuario_id' })
        .select('*')
        .single()

      if (error) throw error
      return data
    } catch {
      const local = localStorage.getItem('@Mantran:rh_jornada')
      let list: JornadaTrabalho[] = local ? JSON.parse(local) : []
      const index = list.findIndex(i => i.usuario_id === item.usuario_id)
      if (index >= 0) {
        list[index] = { ...list[index], ...item }
      } else {
        list.push(item)
      }
      localStorage.setItem('@Mantran:rh_jornada', JSON.stringify(list))
      return item
    }
  },

  // Cache curto para evitar ficar esperando timeout repetido quando o SQL Server local (3333) ou remoto está inacessível
  _localSqlOfflineUntil: 0 as number,
  _remoteSqlOfflineUntil: 0 as number,
  _faqUltimaFonte: 'SQL_SERVER' as 'SQL_SERVER' | 'SUPABASE',

  getFaqUltimaFonte(): 'SQL_SERVER' | 'SUPABASE' {
    return this._faqUltimaFonte
  },

  // Helper para consulta direta ao SQL Server (dbSuporte) para Tickets — cai automaticamente para Supabase se inacessível
  async _fetchTicketsSql(action: string, options?: { id?: string; method?: string; body?: any }): Promise<any> {
    const method = options?.method || 'GET'
    const idQuery = options?.id ? `&id=${encodeURIComponent(options.id)}` : ''
    const payload = options?.body ? JSON.stringify(options.body) : undefined
    const headers = { 'Content-Type': 'application/json' }
    const agora = Date.now()

    // 1. Tentar serviço direto SQL Server local (porta 3333 — Connection Pool persistente ~50ms)
    if (agora > this._localSqlOfflineUntil) {
      try {
        const ctrl = new AbortController()
        const tid = setTimeout(() => ctrl.abort(), 1800)
        const res = await fetch(`http://127.0.0.1:3333/api/tickets-sql?action=${action}${idQuery}`, {
          method,
          headers,
          body: payload,
          signal: ctrl.signal
        })
        clearTimeout(tid)
        if (res.ok) {
          const data = await res.json()
          if (data.ok) return data
        }
      } catch (_) {
        // Evita desperdiçar 1.8s em cada clique se o usuário não tiver o serviço local 3333
        this._localSqlOfflineUntil = Date.now() + 60_000
      }
    }

    // 2. Se local não respondeu, tentar rota da API (/api/tickets-sql) com timeout curto (3.5s) e circuit-breaker
    if (agora > this._remoteSqlOfflineUntil) {
      try {
        const ctrl = new AbortController()
        const tid = setTimeout(() => ctrl.abort(), 3500)
        const res = await fetch(`/api/tickets-sql?action=${action}${idQuery}`, {
          method,
          headers,
          body: payload,
          signal: ctrl.signal
        })
        clearTimeout(tid)
        if (res.ok) {
          const data = await res.json()
          if (data.ok) return data
        }
        this._remoteSqlOfflineUntil = Date.now() + 60_000
      } catch (_) {
        this._remoteSqlOfflineUntil = Date.now() + 60_000
      }
    }

    return null
  },

  // --- Tickets: Cadastros auxiliares (tipos, classificações, grupos, departamentos, customizações) ---
  async getTicketCadastros(): Promise<{
    tipos: TicketCadastro[]
    classificacoes: TicketCadastro[]
    grupos: TicketCadastro[]
    departamentos: TicketCadastro[]
    customizacoes: TicketCadastro[]
  }> {
    const sqlData = await this._fetchTicketsSql('getCadastros')
    if (sqlData?.cadastros) {
      return {
        tipos: sqlData.cadastros.tipos || [],
        classificacoes: sqlData.cadastros.classificacoes || [],
        grupos: sqlData.cadastros.grupos || [],
        departamentos: sqlData.cadastros.departamentos || [],
        customizacoes: sqlData.cadastros.customizacoes || []
      }
    }
    const carregar = async (tabela: string): Promise<TicketCadastro[]> => {
      try {
        const { data } = await supabase.from(tabela).select('*').order('nome')
        return data || []
      } catch {
        return []
      }
    }
    const [tipos, classificacoes, grupos, departamentos, customizacoes] = await Promise.all([
      carregar('ticket_tipos'),
      carregar('ticket_classificacoes'),
      carregar('ticket_grupos'),
      carregar('ticket_departamentos'),
      carregar('ticket_customizacoes')
    ])
    return { tipos, classificacoes, grupos, departamentos, customizacoes }
  },

  async createTicketCadastro(
    tabela: 'ticket_tipos' | 'ticket_classificacoes' | 'ticket_grupos' | 'ticket_departamentos' | 'ticket_customizacoes',
    nome: string
  ): Promise<TicketCadastro> {
    const nomeLimpo = nome.trim()
    const sqlRes = await this._fetchTicketsSql('createCadastro', {
      method: 'POST',
      body: { action: 'createCadastro', tabela, nome: nomeLimpo }
    })
    if (sqlRes?.item) {
      // Espelha no Supabase com o mesmo ID em segundo plano
      supabase
        .from(tabela)
        .upsert({ id: sqlRes.item.id, nome: sqlRes.item.nome || nomeLimpo, ativo: true }, { onConflict: 'id' })
        .then(() => { }, () => { })
      return sqlRes.item
    }
    const { data, error } = await supabase.from(tabela).insert({ nome: nomeLimpo }).select('*').single()
    if (error) throw error
    return data
  },

  async deleteTicketCadastro(
    tabela: 'ticket_tipos' | 'ticket_classificacoes' | 'ticket_grupos' | 'ticket_departamentos' | 'ticket_customizacoes',
    id: string
  ): Promise<boolean> {
    const sqlRes = await this._fetchTicketsSql('deleteCadastro', {
      method: 'POST',
      body: { action: 'deleteCadastro', tabela, id }
    })
    const supaPromise = supabase.from(tabela).delete().eq('id', id)
    if (sqlRes?.ok) {
      supaPromise.then(() => { }, () => { })
      return true
    }
    const { error } = await supaPromise
    if (error) throw error
    return true
  },

  // --- Configuração de E-mail (SMTP/entrada) ---
  async getConfigEmail(): Promise<ConfigEmail | null> {
    try {
      const { data, error } = await supabase
        .from('config_email')
        .select('*')
        .eq('id', 'default')
        .maybeSingle()
      if (error) {
        console.warn('Aviso ao buscar config de e-mail:', error.message)
        return null
      }
      return data
    } catch (err) {
      console.warn('Erro ao buscar config de e-mail:', err)
      return null
    }
  },

  async saveConfigEmail(payload: Partial<ConfigEmail>): Promise<boolean> {
    const row = { ...payload, id: 'default', updated_at: new Date().toISOString() }
    const { error } = await supabase
      .from('config_email')
      .upsert(row, { onConflict: 'id' })
    if (error) throw error
    return true
  },

  // Envia um e-mail pela função serverless (backend). Usado no teste e nas respostas de chamado.
  async enviarEmail(payload: { para: string; assunto: string; html?: string; texto?: string; cc?: string; anexos?: { nome: string; tipo?: string; conteudo: string }[] }): Promise<{ ok: boolean; erro?: string }> {
    try {
      const resp = await fetch('/api/enviar-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      const json = await resp.json().catch(() => ({}))
      if (!resp.ok || !json.ok) {
        return { ok: false, erro: json.erro || `Falha no envio (HTTP ${resp.status}).` }
      }
      return { ok: true }
    } catch (err: any) {
      return { ok: false, erro: err?.message || 'Não foi possível contatar o servidor de envio.' }
    }
  },

  // ===================== E-mail em massa (campanhas) =====================
  // Todas as chamadas abaixo são "best-effort": se as tabelas de histórico
  // ainda não existirem no banco, o envio continua funcionando sem gravar.

  // Lista de e-mails descadastrados (opt-out). Retorna Set em minúsculo.
  async getEmailDescadastros(): Promise<Set<string>> {
    try {
      const { data, error } = await supabase.from('email_descadastros').select('email')
      if (error) return new Set()
      return new Set((data || []).map((r: any) => (r.email || '').trim().toLowerCase()))
    } catch { return new Set() }
  },

  async registrarDescadastro(email: string, motivo?: string): Promise<boolean> {
    const e = (email || '').trim().toLowerCase()
    if (!e) return false
    const { error } = await supabase
      .from('email_descadastros')
      .upsert({ email: e, motivo: motivo || null }, { onConflict: 'email' })
    if (error) throw error
    return true
  },

  // Cria a campanha (lote) e retorna o id. Null se a tabela não existir.
  async createEmailCampanha(payload: {
    assunto: string
    corpo_html?: string | null
    filtro_tipo?: string | null
    somente_ativos?: boolean
    intervalo_ms?: number
    total_destinatarios?: number
    criado_por_id?: string | null
    criado_por_nome?: string | null
  }): Promise<string | null> {
    try {
      const { data, error } = await supabase
        .from('email_campanhas')
        .insert({
          assunto: payload.assunto,
          corpo_html: payload.corpo_html ?? null,
          filtro_tipo: payload.filtro_tipo ?? null,
          somente_ativos: payload.somente_ativos ?? true,
          intervalo_ms: payload.intervalo_ms ?? 4000,
          total_destinatarios: payload.total_destinatarios ?? 0,
          status: 'EM_ANDAMENTO',
          criado_por_id: payload.criado_por_id ?? null,
          criado_por_nome: payload.criado_por_nome ?? null
        })
        .select('id')
        .single()
      if (error) return null
      return data?.id ?? null
    } catch { return null }
  },

  // Registra o resultado de um envio individual.
  async registrarEmailEnvio(payload: {
    campanha_id?: string | null
    contato_id?: string | null
    email: string
    nome?: string | null
    empresa_nome?: string | null
    tipo_empresa?: string | null
    status: 'ENVIADO' | 'ERRO' | 'IGNORADO'
    erro?: string | null
  }): Promise<void> {
    try {
      await supabase.from('email_envios').insert({
        campanha_id: payload.campanha_id ?? null,
        contato_id: payload.contato_id ?? null,
        email: payload.email,
        nome: payload.nome ?? null,
        empresa_nome: payload.empresa_nome ?? null,
        tipo_empresa: payload.tipo_empresa ?? null,
        status: payload.status,
        erro: payload.erro ?? null,
        enviado_em: payload.status === 'ENVIADO' ? new Date().toISOString() : null
      })
    } catch { /* histórico best-effort */ }
  },

  // Atualiza totais/estado da campanha ao final (ou ao pausar/cancelar).
  async atualizarEmailCampanha(id: string | null, updates: {
    total_enviados?: number
    total_falhas?: number
    status?: 'EM_ANDAMENTO' | 'CONCLUIDA' | 'CANCELADA' | 'PAUSADA'
  }): Promise<void> {
    if (!id) return
    try {
      await supabase
        .from('email_campanhas')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
    } catch { /* best-effort */ }
  },

  // Histórico de campanhas (mais recentes primeiro).
  async getEmailCampanhas(limite = 50): Promise<any[]> {
    try {
      const { data, error } = await supabase
        .from('email_campanhas')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limite)
      if (error) return []
      return data || []
    } catch { return [] }
  },

  // Técnicos (perfil Técnico) para "Responsável Técnico"
  async getUsuariosTecnicos() {
    const { data, error } = await supabase
      .from('usuario')
      .select('id, nome, login, perfil, ativo')
      .eq('perfil', 'Tecnico')
      .eq('ativo', true)
      .order('nome', { ascending: true })
    if (error) throw error
    return data || []
  },

  // Agentes = perfil Suporte OU Administrador
  async getUsuariosAgentes() {
    const { data, error } = await supabase
      .from('usuario')
      .select('id, nome, login, perfil, ativo')
      .in('perfil', ['Suporte', 'Administrador'])
      .eq('ativo', true)
      .order('nome', { ascending: true })
    if (error) throw error
    return data || []
  },

  // --- Tickets (Chamados de Suporte) ---
  async getTickets(): Promise<Ticket[]> {
    const lerDataImplantacaoLocal = (): Record<string, string | null> => {
      try {
        const raw = typeof window !== 'undefined' ? localStorage.getItem('@Mantran:ticket_data_implantacao') : null
        return raw ? JSON.parse(raw) : {}
      } catch {
        return {}
      }
    }

    const sqlData = await this._fetchTicketsSql('getTickets')
    if (Array.isArray(sqlData?.tickets)) {
      return sqlData.tickets
    }
    const baseCols = 'id, numero, titulo, cliente_id, cliente_nome, cliente_email, cliente_cc, cliente_telefone, prioridade, tipo, origem, status, tipo_id, classificacao_id, grupo_id, departamento_id, agente_id, agente_nome, tecnico_id, tecnico_nome, tags, lido, contato_id, fechado_por_id, fechado_por_nome, created_at, updated_at'
    let { data, error } = await supabase
      .from('tickets')
      .select(`${baseCols}, data_implantacao`)
      .order('created_at', { ascending: false })

    if (error && /data_implantacao/i.test(error.message || '')) {
      const retry = await supabase
        .from('tickets')
        .select(baseCols)
        .order('created_at', { ascending: false })
      data = retry.data as any
      error = retry.error
    }

    if (error) throw error
    const localMap = lerDataImplantacaoLocal()
    return ((data || []) as Ticket[]).map(t => ({
      ...t,
      data_implantacao: t.data_implantacao !== undefined ? t.data_implantacao : (localMap[t.id] ?? null)
    }))
  },

  async getTicketById(id: string): Promise<Ticket & { mensagens: TicketMensagem[]; anexos: TicketAnexo[] }> {
    const parseCust = (raw: any): TicketCustomizacaoItem[] => {
      if (Array.isArray(raw)) return raw
      if (typeof raw === 'string' && raw.trim()) {
        try {
          const parsed = JSON.parse(raw)
          return Array.isArray(parsed) ? parsed : []
        } catch {
          return []
        }
      }
      return []
    }
    const lerCustLocal = (): TicketCustomizacaoItem[] | null => {
      try {
        const raw = typeof window !== 'undefined' ? localStorage.getItem('@Mantran:ticket_customizacoes_itens') : null
        const map = raw ? JSON.parse(raw) : {}
        return id in map ? parseCust(map[id]) : null
      } catch {
        return null
      }
    }

    const sqlData = await this._fetchTicketsSql('getTicketById', { id })
    if (sqlData?.ticket) {
      const custSql = parseCust(sqlData.ticket.customizacoes_itens)
      const custLocal = lerCustLocal()
      return {
        ...sqlData.ticket,
        customizacoes_itens: custSql.length > 0 ? custSql : (custLocal ?? [])
      }
    }
    const [{ data: ticket, error: e1 }, { data: mensagens, error: e2 }, { data: anexos, error: e3 }] = await Promise.all([
      supabase.from('tickets').select('*').eq('id', id).single(),
      supabase.from('ticket_mensagens').select('*').eq('ticket_id', id).order('created_at', { ascending: true }),
      supabase.from('ticket_anexos').select('*').eq('ticket_id', id).order('created_at', { ascending: true })
    ])
    if (e1) throw e1
    if (e2) throw e2
    if (e3) throw e3
    let dataImpl = (ticket as Ticket)?.data_implantacao
    if (dataImpl === undefined) {
      try {
        const raw = typeof window !== 'undefined' ? localStorage.getItem('@Mantran:ticket_data_implantacao') : null
        const map = raw ? JSON.parse(raw) : {}
        if (id in map) dataImpl = map[id]
      } catch { }
    }
    const custSupa = (ticket as any)?.customizacoes_itens !== undefined
      ? parseCust((ticket as any).customizacoes_itens)
      : (lerCustLocal() ?? [])
    return {
      ...(ticket as Ticket),
      data_implantacao: dataImpl ?? null,
      customizacoes_itens: custSupa,
      mensagens: mensagens || [],
      anexos: anexos || []
    }
  },

  async createTicket(payload: Partial<Ticket>): Promise<Ticket> {
    const resSql = await this._fetchTicketsSql('createTicket', { method: 'POST', body: { action: 'createTicket', payload } })
    if (resSql?.ticket) {
      // Espelha no Supabase em segundo plano com o mesmo ID para manter clientes externos sincronizados
      const t = resSql.ticket
      supabase
        .from('tickets')
        .upsert({
          id: t.id,
          titulo: t.titulo,
          descricao: t.descricao || null,
          cliente_id: t.cliente_id || null,
          cliente_nome: t.cliente_nome || null,
          cliente_email: t.cliente_email || null,
          cliente_cc: t.cliente_cc || null,
          cliente_telefone: t.cliente_telefone || null,
          prioridade: t.prioridade || 'Média',
          tipo: t.tipo || null,
          origem: t.origem || 'manual',
          status: t.status || 'Novo',
          tipo_id: t.tipo_id || null,
          classificacao_id: t.classificacao_id || null,
          grupo_id: t.grupo_id || null,
          departamento_id: t.departamento_id || null,
          agente_id: t.agente_id || null,
          agente_nome: t.agente_nome || null,
          tecnico_id: t.tecnico_id || null,
          tecnico_nome: t.tecnico_nome || null,
          tags: t.tags || null,
          lido: t.lido ?? false
        }, { onConflict: 'id' })
        .then(() => { }, () => { })
      return resSql.ticket
    }
    const { data, error } = await supabase
      .from('tickets')
      .insert({
        titulo: payload.titulo,
        descricao: payload.descricao || null,
        cliente_id: payload.cliente_id || null,
        cliente_nome: payload.cliente_nome || null,
        cliente_email: payload.cliente_email || null,
        cliente_cc: payload.cliente_cc || null,
        cliente_telefone: payload.cliente_telefone || null,
        prioridade: payload.prioridade || 'Média',
        tipo: payload.tipo || null,
        origem: payload.origem || 'manual',
        status: payload.status || 'Novo',
        tipo_id: payload.tipo_id || null,
        classificacao_id: payload.classificacao_id || null,
        grupo_id: payload.grupo_id || null,
        departamento_id: payload.departamento_id || null,
        agente_id: payload.agente_id || null,
        agente_nome: payload.agente_nome || null,
        tecnico_id: payload.tecnico_id || null,
        tecnico_nome: payload.tecnico_nome || null,
        tags: payload.tags || null,
        lido: false
      })
      .select('*')
      .single()

    if (error) throw error
    return data
  },

  async updateTicket(id: string, updates: Partial<Ticket>): Promise<boolean> {
    if (updates.data_implantacao !== undefined) {
      try {
        if (typeof window !== 'undefined') {
          const raw = localStorage.getItem('@Mantran:ticket_data_implantacao')
          const map = raw ? JSON.parse(raw) : {}
          map[id] = updates.data_implantacao || null
          localStorage.setItem('@Mantran:ticket_data_implantacao', JSON.stringify(map))
        }
      } catch { }
    }
    if (updates.customizacoes_itens !== undefined) {
      try {
        if (typeof window !== 'undefined') {
          const raw = localStorage.getItem('@Mantran:ticket_customizacoes_itens')
          const map = raw ? JSON.parse(raw) : {}
          map[id] = updates.customizacoes_itens || []
          localStorage.setItem('@Mantran:ticket_customizacoes_itens', JSON.stringify(map))
        }
      } catch { }
    }

    const sqlRes = await this._fetchTicketsSql('updateTicket', { method: 'POST', body: { action: 'updateTicket', id, updates } })
    const supaPromise = supabase
      .from('tickets')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (sqlRes?.ok) {
      // Já persistido no SQL Server; espelha no Supabase em segundo plano sem travar a UI
      supaPromise.then(() => { }, () => { })
      return true
    }

    const { error } = await supaPromise
    if (error && /data_implantacao|customizacoes_itens/i.test(error.message || '')) {
      // Coluna nova ainda não criada no Supabase: salva os demais campos e mantém fallback local
      const { data_implantacao: _ign1, customizacoes_itens: _ign2, ...resto } = updates
      if (Object.keys(resto).length > 0) {
        const { error: errResto } = await supabase
          .from('tickets')
          .update({ ...resto, updated_at: new Date().toISOString() })
          .eq('id', id)
        if (errResto) throw errResto
      }
      return true
    }
    if (error) throw error
    return true
  },

  // Marca o ticket como lido (deixa de aparecer como "Novo")
  async marcarTicketLido(id: string): Promise<boolean> {
    this._fetchTicketsSql('updateTicket', { method: 'POST', body: { action: 'updateTicket', id, updates: { lido: true } } }).catch(() => { })
    const { error } = await supabase
      .from('tickets')
      .update({ lido: true })
      .eq('id', id)
    if (error) throw error
    return true
  },

  async deleteTicket(id: string): Promise<boolean> {
    const sqlRes = await this._fetchTicketsSql('deleteTicket', { method: 'POST', body: { action: 'deleteTicket', id } })
    const supaPromise = supabase.from('tickets').delete().eq('id', id)
    if (sqlRes?.ok) {
      supaPromise.then(() => { }, () => { })
      return true
    }
    const { error } = await supaPromise
    if (error) throw error
    return true
  },

  // --- Tickets: Histórico (troca de agente/técnico, mudança de status, fechamento) ---
  async getTicketHistorico(ticketId: string): Promise<TicketHistorico[]> {
    const { data, error } = await supabase
      .from('ticket_historico')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: false })
    if (error) throw error
    return data || []
  },

  async addTicketHistorico(payload: {
    ticket_id: string
    tipo: 'agente' | 'tecnico' | 'status' | 'fechamento'
    descricao: string
    usuario_id?: string | null
    usuario_nome?: string | null
  }): Promise<void> {
    const { error } = await supabase
      .from('ticket_historico')
      .insert({
        ticket_id: payload.ticket_id,
        tipo: payload.tipo,
        descricao: payload.descricao,
        usuario_id: payload.usuario_id || null,
        usuario_nome: payload.usuario_nome || null
      })
    if (error) throw error
  },

  // Mescla tickets secundários no principal: move mensagens e anexos para o principal,
  // registra a descrição inicial de cada secundário como anotação interna no principal,
  // fecha os secundários (com histórico) e registra o evento no principal.
  // opts.adicionarCcSecundarios: acumula os e-mails dos secundários no Cc do principal.
  async mergeTickets(
    principalId: string,
    secundariosIds: string[],
    opts?: { usuarioId?: string | null; usuarioNome?: string | null; adicionarCcSecundarios?: boolean }
  ): Promise<boolean> {
    const usuarioNome = opts?.usuarioNome || 'Usuário'
    const usuarioId = opts?.usuarioId || null

    // Dados do principal (para número e Cc)
    const { data: principal, error: ePrinc } = await supabase
      .from('tickets').select('*').eq('id', principalId).single()
    if (ePrinc) throw ePrinc

    const ccAcumulado = new Set(
      (principal.cliente_cc || '').split(',').map((e: string) => e.trim().toLowerCase()).filter(Boolean)
    )

    for (const secId of secundariosIds) {
      if (!secId || secId === principalId) continue

      const { data: sec, error: eSec } = await supabase
        .from('tickets').select('*').eq('id', secId).single()
      if (eSec) throw eSec

      // 1) A descrição inicial do secundário vira uma anotação interna no principal
      if (sec.descricao && String(sec.descricao).trim()) {
        await supabase.from('ticket_mensagens').insert({
          ticket_id: principalId,
          tipo: 'anotacao',
          conteudo: `<p><b>↳ Mesclado do chamado #${sec.numero} — ${sec.titulo || ''}</b></p>${sec.descricao}`,
          autor_id: usuarioId,
          autor_nome: usuarioNome,
          autor_tipo: 'agente'
        })
      }

      // 2) Move as mensagens e anexos do secundário para o principal
      const { error: eMsg } = await supabase
        .from('ticket_mensagens').update({ ticket_id: principalId }).eq('ticket_id', secId)
      if (eMsg) throw eMsg
      const { error: eAnx } = await supabase
        .from('ticket_anexos').update({ ticket_id: principalId }).eq('ticket_id', secId)
      if (eAnx) throw eAnx

      // 3) Acumula o Cc, se solicitado (destinatários do secundário)
      if (opts?.adicionarCcSecundarios) {
        for (const campo of [sec.cliente_email, sec.cliente_cc]) {
          String(campo || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
            .forEach(e => ccAcumulado.add(e))
        }
      }

      // 4) Fecha o secundário e registra o histórico apontando ao principal
      await supabase.from('tickets').update({
        status: 'Fechado',
        fechado_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }).eq('id', secId)

      await supabase.from('ticket_historico').insert({
        ticket_id: secId,
        tipo: 'status',
        descricao: `Chamado mesclado no #${principal.numero} e fechado.`,
        usuario_id: usuarioId,
        usuario_nome: usuarioNome
      })

      await supabase.from('ticket_historico').insert({
        ticket_id: principalId,
        tipo: 'status',
        descricao: `Chamado #${sec.numero} (${sec.titulo || ''}) foi mesclado neste chamado.`,
        usuario_id: usuarioId,
        usuario_nome: usuarioNome
      })
    }

    // 5) Atualiza o principal (Cc acumulado + touch no updated_at)
    const principalUpdate: any = { updated_at: new Date().toISOString(), lido: false }
    if (opts?.adicionarCcSecundarios && ccAcumulado.size) {
      principalUpdate.cliente_cc = Array.from(ccAcumulado).join(', ')
    }
    await supabase.from('tickets').update(principalUpdate).eq('id', principalId)

    return true
  },

  // Adiciona uma mensagem à thread (resposta ao cliente ou anotação interna)
  async addTicketMensagem(payload: {
    ticket_id: string
    tipo: 'resposta' | 'anotacao' | 'cliente'
    conteudo: string
    autor_id?: string | null
    autor_nome?: string | null
    autor_tipo?: 'agente' | 'cliente'
    novo_status?: string | null
    para?: string | null
    cc?: string | null
  }): Promise<TicketMensagem> {
    const { data, error } = await supabase
      .from('ticket_mensagens')
      .insert({
        ticket_id: payload.ticket_id,
        tipo: payload.tipo,
        conteudo: payload.conteudo,
        autor_id: payload.autor_id || null,
        autor_nome: payload.autor_nome || null,
        autor_tipo: payload.autor_tipo || 'agente',
        para: payload.para || null,
        cc: payload.cc || null
      })
      .select('*')
      .single()

    if (error) throw error

    // Atualiza o ticket: marca como lido e, se informado, muda o status
    const ticketUpdate: any = { lido: true, updated_at: new Date().toISOString() }
    if (payload.novo_status) ticketUpdate.status = payload.novo_status
    // Marca primeira resposta ao cliente
    if (payload.tipo === 'resposta') ticketUpdate.primeira_resposta_at = new Date().toISOString()
    await supabase.from('tickets').update(ticketUpdate).eq('id', payload.ticket_id)

    // Espelha a mensagem também no SQL Server (com o mesmo ID) para manter ambos os bancos sincronizados
    this._fetchTicketsSql('addMensagem', {
      method: 'POST',
      body: { action: 'addMensagem', payload: { ...payload, id: data.id } }
    }).catch(() => { })

    return data
  },

  async addTicketAnexo(payload: {
    ticket_id: string
    mensagem_id?: string | null
    arquivo_nome: string
    arquivo_tipo?: string | null
    arquivo_url: string
    tamanho_bytes?: number | null
  }): Promise<TicketAnexo> {
    const { data, error } = await supabase
      .from('ticket_anexos')
      .insert({
        ticket_id: payload.ticket_id,
        mensagem_id: payload.mensagem_id || null,
        arquivo_nome: payload.arquivo_nome,
        arquivo_tipo: payload.arquivo_tipo || null,
        arquivo_url: payload.arquivo_url,
        tamanho_bytes: payload.tamanho_bytes || null
      })
      .select('*')
      .single()

    if (error) throw error
    return data
  },

  // --- Tickets: Contatos (solicitantes) ---
  async getContatos(): Promise<TicketContato[]> {
    const sqlData = await this._fetchTicketsSql('getContatos')
    if (Array.isArray(sqlData?.contatos) && sqlData.contatos.length > 0) {
      return sqlData.contatos
    }
    const { data, error } = await supabase
      .from('ticket_contatos')
      .select('*')
      .order('nome', { ascending: true })
    if (error) throw error
    return data || []
  },

  async getContatoById(id: string): Promise<TicketContato | null> {
    const { data, error } = await supabase
      .from('ticket_contatos')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (error) throw error
    return data || null
  },

  // Busca um contato pelo e-mail; se não existir, cria um novo
  async getOrCreateContatoByEmail(email: string, nome: string): Promise<TicketContato> {
    const cleanEmail = (email || '').trim().toLowerCase()
    if (cleanEmail) {
      const { data: existente } = await supabase
        .from('ticket_contatos')
        .select('*')
        .ilike('email', cleanEmail)
        .maybeSingle()
      if (existente) return existente
    }
    const { data, error } = await supabase
      .from('ticket_contatos')
      .insert({ nome: nome.trim() || cleanEmail || 'Contato', email: cleanEmail || null })
      .select('*')
      .single()
    if (error) throw error
    return data
  },

  async createContato(payload: Partial<TicketContato>): Promise<TicketContato> {
    const resSql = await this._fetchTicketsSql('createContato', { method: 'POST', body: { action: 'createContato', payload } })
    if (resSql?.contato) {
      // Espelha no Supabase em segundo plano com o mesmo ID
      const c = resSql.contato
      supabase
        .from('ticket_contatos')
        .upsert({
          id: c.id,
          nome: c.nome,
          email: c.email || null,
          email_secundario: c.email_secundario || null,
          telefone_comercial: c.telefone_comercial || null,
          celular: c.celular || null,
          cargo: c.cargo || null,
          empresa_id: c.empresa_id || null,
          empresa_nome: c.empresa_nome || null,
          grupo_id: c.grupo_id || null,
          ve_todos_empresa: c.ve_todos_empresa || false
        }, { onConflict: 'id' })
        .then(() => { }, () => { })
      return resSql.contato
    }
    const { data, error } = await supabase
      .from('ticket_contatos')
      .insert({
        nome: payload.nome,
        email: payload.email || null,
        email_secundario: payload.email_secundario || null,
        telefone_comercial: payload.telefone_comercial || null,
        celular: payload.celular || null,
        cargo: payload.cargo || null,
        empresa_id: payload.empresa_id || null,
        empresa_nome: payload.empresa_nome || null,
        grupo_id: payload.grupo_id || null,
        ve_todos_empresa: payload.ve_todos_empresa || false
      })
      .select('*')
      .single()
    if (error) throw error
    return data
  },

  async updateContato(id: string, updates: Partial<TicketContato>): Promise<boolean> {
    await this._fetchTicketsSql('updateContato', { method: 'POST', body: { action: 'updateContato', id, updates } })
    const { error } = await supabase
      .from('ticket_contatos')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) throw error
    return true
  },

  async deleteContato(id: string): Promise<boolean> {
    const { data: ct } = await supabase
      .from('ticket_contatos')
      .select('email, email_secundario')
      .eq('id', id)
      .maybeSingle()

    // Desvincula os tickets antes de remover o contato
    await supabase.from('tickets').update({ contato_id: null }).eq('contato_id', id)
    const { error } = await supabase.from('ticket_contatos').delete().eq('id', id)
    if (error) throw error

    // Também remove o usuário Cliente correspondente na Gestão de Usuários, se existir
    const emails = [ct?.email, ct?.email_secundario]
      .map(e => String(e || '').trim().toLowerCase())
      .filter(e => e && e.includes('@'))
    for (const email of emails) {
      await supabase.from('usuario').delete().eq('perfil', 'Cliente').ilike('login', email)
      await supabase.from('usuario').delete().eq('perfil', 'Cliente').ilike('email_pessoal', email)
    }

    return true
  },

  // Propaga nome/e-mail do contato para os tickets vinculados a ele
  async propagarContatoNosTickets(contatoId: string, updates: { cliente_nome?: string | null; cliente_email?: string | null }): Promise<boolean> {
    const { error } = await supabase
      .from('tickets')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('contato_id', contatoId)
    if (error) throw error
    return true
  },

  // Tickets de um contato (por contato_id OU pelo e-mail/nome, para dados legados)
  async getTicketsPorContato(contato: TicketContato): Promise<Ticket[]> {
    const filtros: string[] = [`contato_id.eq.${contato.id}`]
    if (contato.email) filtros.push(`cliente_email.ilike.${contato.email}`)
    if (contato.nome) filtros.push(`cliente_nome.eq.${contato.nome}`)

    const { data, error } = await supabase
      .from('tickets')
      .select('*')
      .or(filtros.join(','))
      .order('created_at', { ascending: false })
    if (error) throw error
    return data || []
  },

  // Tickets do CLIENTE logado no portal: casa por e-mail (cliente_email) e, se houver
  // contato com esse e-mail, também pelo contato_id.
  async getTicketsDoCliente(email: string): Promise<Ticket[]> {
    const e = (email || '').trim().toLowerCase()
    if (!e) return []
    const filtros: string[] = [`cliente_email.ilike.${e}`]
    try {
      const { data: ct } = await supabase
        .from('ticket_contatos')
        .select('id')
        .ilike('email', e)
        .maybeSingle()
      if (ct?.id) filtros.push(`contato_id.eq.${ct.id}`)
    } catch (_) { /* segue só pelo e-mail */ }

    const { data, error } = await supabase
      .from('tickets')
      .select('*')
      .or(filtros.join(','))
      .order('created_at', { ascending: false })
    if (error) throw error
    return data || []
  },

  // ============================================================
  // --- Calendário / Agenda ---
  // ============================================================

  // Lista eventos num intervalo [inicioISO, fimISO) já com os convidados aninhados.
  async getEventosCalendario(inicioISO: string, fimISO: string): Promise<EventoCalendario[]> {
    const { data, error } = await supabase
      .from('calendario_eventos')
      .select('*, convidados:calendario_convidados(*)')
      .gte('inicio', inicioISO)
      .lt('inicio', fimISO)
      .order('inicio', { ascending: true })

    if (error) {
      console.warn('Aviso ao buscar eventos do calendário:', error.message)
      return []
    }
    return (data || []) as EventoCalendario[]
  },

  // Eventos em que o usuário participa (criou ou foi convidado) a partir de agora.
  // Usado para avaliar os lembretes in-app.
  async getEventosFuturosDoUsuario(usuarioId: string, aPartirDeISO?: string): Promise<EventoCalendario[]> {
    if (!usuarioId) return []
    // Inclui eventos que começaram há poucos minutos (janela de graça), para que
    // lembretes "Na hora" e os que caem logo após o início ainda sejam avaliados.
    const desde = aPartirDeISO || new Date(Date.now() - 5 * 60000).toISOString()
    try {
      const { data, error } = await supabase
        .from('calendario_eventos')
        .select('*, convidados:calendario_convidados(*)')
        .gte('inicio', desde)
        .order('inicio', { ascending: true })
        .limit(200)

      if (error) {
        console.warn('Aviso ao buscar eventos futuros:', error.message)
        return []
      }

      // Mantém apenas eventos onde o usuário é criador ou convidado
      return ((data || []) as EventoCalendario[]).filter(ev =>
        ev.criado_por_id === usuarioId ||
        (ev.convidados || []).some(c => c.usuario_id === usuarioId)
      )
    } catch (err) {
      console.warn('Erro ao buscar eventos futuros do usuário:', err)
      return []
    }
  },

  // Cria um evento com seus convidados e materializa os lembretes de e-mail.
  async createEventoCalendario(payload: {
    titulo: string
    descricao?: string | null
    local?: string | null
    tipo?: string
    cor?: string | null
    inicio: string            // ISO
    fim?: string | null       // ISO
    dia_inteiro?: boolean
    criado_por_id?: string | null
    criado_por_nome?: string | null
    convidados: Array<{
      usuario_id: string
      usuario_nome?: string | null
      usuario_email?: string | null
      organizador?: boolean
      antecedencia_min?: number
    }>
  }): Promise<EventoCalendario | null> {
    try {
      const { data: evento, error } = await supabase
        .from('calendario_eventos')
        .insert({
          titulo: payload.titulo,
          descricao: payload.descricao || null,
          local: payload.local || null,
          tipo: payload.tipo || 'outro',
          cor: payload.cor || null,
          inicio: payload.inicio,
          fim: payload.fim || null,
          dia_inteiro: !!payload.dia_inteiro,
          criado_por_id: payload.criado_por_id || null,
          criado_por_nome: payload.criado_por_nome || null,
          updated_at: new Date().toISOString()
        })
        .select()
        .single()

      if (error || !evento) {
        console.warn('Aviso ao criar evento:', error?.message)
        return null
      }

      await this._syncConvidadosELembretes(evento.id, payload.inicio, payload.convidados)

      // Notificação in-app imediata para os convidados (fora o próprio criador)
      await this._notificarConvite(evento, payload.convidados)

      return (await this.getEventoCalendario(evento.id)) || (evento as EventoCalendario)
    } catch (err) {
      console.warn('Erro ao criar evento do calendário:', err)
      return null
    }
  },

  async getEventoCalendario(id: string): Promise<EventoCalendario | null> {
    const { data, error } = await supabase
      .from('calendario_eventos')
      .select('*, convidados:calendario_convidados(*)')
      .eq('id', id)
      .single()
    if (error) return null
    return data as EventoCalendario
  },

  async updateEventoCalendario(id: string, payload: {
    titulo?: string
    descricao?: string | null
    local?: string | null
    tipo?: string
    cor?: string | null
    inicio?: string
    fim?: string | null
    dia_inteiro?: boolean
    convidados?: Array<{
      usuario_id: string
      usuario_nome?: string | null
      usuario_email?: string | null
      organizador?: boolean
      antecedencia_min?: number
    }>
  }): Promise<EventoCalendario | null> {
    try {
      const patch: Record<string, any> = { updated_at: new Date().toISOString() }
      for (const k of ['titulo', 'descricao', 'local', 'tipo', 'cor', 'inicio', 'fim', 'dia_inteiro'] as const) {
        if (payload[k] !== undefined) patch[k] = payload[k]
      }

      const { error } = await supabase
        .from('calendario_eventos')
        .update(patch)
        .eq('id', id)

      if (error) {
        console.warn('Aviso ao atualizar evento:', error.message)
        return null
      }

      // Se os convidados foram enviados, regrava-os (e os lembretes)
      if (payload.convidados) {
        const ev = await this.getEventoCalendario(id)
        const inicio = payload.inicio || ev?.inicio || new Date().toISOString()
        await supabase.from('calendario_convidados').delete().eq('evento_id', id)
        await supabase.from('calendario_lembretes').delete().eq('evento_id', id)
        await this._syncConvidadosELembretes(id, inicio, payload.convidados)
      }

      return this.getEventoCalendario(id)
    } catch (err) {
      console.warn('Erro ao atualizar evento do calendário:', err)
      return null
    }
  },

  async deleteEventoCalendario(id: string): Promise<boolean> {
    // ON DELETE CASCADE remove convidados e lembretes
    const { error } = await supabase.from('calendario_eventos').delete().eq('id', id)
    if (error) {
      console.warn('Aviso ao excluir evento:', error.message)
      return false
    }
    return true
  },

  // Verifica conflitos de horário: retorna os eventos que se sobrepõem ao intervalo
  // [inicioISO, fimISO) e que envolvem algum dos usuarioIds informados (como criador
  // ou convidado). Útil para avisar antes de criar/editar um evento.
  // excluirEventoId: ignora um evento específico (ao editar o próprio evento).
  async getEventosConflitantes(
    inicioISO: string,
    fimISO: string,
    usuarioIds: string[],
    excluirEventoId?: string
  ): Promise<Array<{ evento: EventoCalendario; usuariosEmConflito: string[] }>> {
    if (!usuarioIds || usuarioIds.length === 0) return []
    const inicioMs = new Date(inicioISO).getTime()
    const fimMs = fimISO ? new Date(fimISO).getTime() : inicioMs + 60 * 60000 // sem fim => assume 1h

    // Janela de busca ampla (um dia antes/depois) para pegar eventos que começam antes
    // e terminam dentro do intervalo. O overlap real é checado no cliente.
    const janelaDe = new Date(inicioMs - 24 * 60 * 60000).toISOString()
    const janelaAte = new Date(fimMs + 24 * 60 * 60000).toISOString()

    const { data, error } = await supabase
      .from('calendario_eventos')
      .select('*, convidados:calendario_convidados(*)')
      .gte('inicio', janelaDe)
      .lte('inicio', janelaAte)

    if (error) {
      console.warn('Aviso ao verificar conflitos:', error.message)
      return []
    }

    const alvo = new Set(usuarioIds)
    const resultado: Array<{ evento: EventoCalendario; usuariosEmConflito: string[] }> = []

    for (const ev of (data || []) as EventoCalendario[]) {
      if (excluirEventoId && ev.id === excluirEventoId) continue

      const evIniMs = new Date(ev.inicio).getTime()
      const evFimMs = ev.fim ? new Date(ev.fim).getTime() : evIniMs + 60 * 60000

      // Sobreposição de intervalos: (iniA < fimB) && (iniB < fimA)
      const sobrepoe = inicioMs < evFimMs && evIniMs < fimMs
      if (!sobrepoe) continue

      // Quais dos usuários-alvo participam deste evento (criador ou convidado)?
      const participantes = new Set<string>()
      if (ev.criado_por_id && alvo.has(ev.criado_por_id)) participantes.add(ev.criado_por_id)
      for (const c of ev.convidados || []) {
        if (alvo.has(c.usuario_id) && c.status !== 'recusado') participantes.add(c.usuario_id)
      }

      if (participantes.size > 0) {
        resultado.push({ evento: ev, usuariosEmConflito: Array.from(participantes) })
      }
    }

    return resultado
  },

  // Resolve o Analista Responsável de uma implantação (por ID ou Nome)
  async resolverAnalistaImplantacao(implantacao: any): Promise<{
    id: string | null
    nome: string
    email: string | null
  }> {
    const idDireto = implantacao?.analista_responsavel_id || null
    const nomeDireto = (implantacao?.analista_responsavel || '').trim()

    if (idDireto) {
      const { data: u } = await supabase
        .from('usuario')
        .select('id, nome, login, email_corporativo, email_pessoal')
        .eq('id', idDireto)
        .maybeSingle()
      if (u) {
        return {
          id: u.id,
          nome: u.nome || u.login || nomeDireto || 'Analista Mantran',
          email: u.email_corporativo || u.email_pessoal || null
        }
      }
    }

    if (nomeDireto) {
      const { data: list } = await supabase
        .from('usuario')
        .select('id, nome, login, email_corporativo, email_pessoal')
        .or(`nome.ilike.${nomeDireto},login.ilike.${nomeDireto}`)
        .limit(1)
      const u = list?.[0]
      if (u) {
        return {
          id: u.id,
          nome: u.nome || u.login || nomeDireto,
          email: u.email_corporativo || u.email_pessoal || null
        }
      }
    }

    return {
      id: idDireto,
      nome: nomeDireto || 'Analista Responsável',
      email: null
    }
  },

  // Busca todos os horários ocupados do analista em uma data específica (YYYY-MM-DD)
  async getHorariosOcupadosAnalistaNoDia(
    analistaId: string | null | undefined,
    dataYMD: string,
    excluirEventoId?: string | null
  ): Promise<Array<{ id: string; inicio: string; fim: string; dia_inteiro: boolean; titulo: string }>> {
    if (!analistaId || !dataYMD) return []
    const [ano, mes, dia] = dataYMD.split('-').map(Number)
    if (!ano || !mes || !dia) return []

    const iniDia = new Date(ano, mes - 1, dia, 0, 0, 0, 0)
    const fimDia = new Date(ano, mes - 1, dia, 23, 59, 59, 999)

    const conflitos = await this.getEventosConflitantes(
      iniDia.toISOString(),
      fimDia.toISOString(),
      [analistaId],
      excluirEventoId || undefined
    )

    return conflitos
      .map(c => ({
        id: c.evento.id,
        inicio: c.evento.inicio,
        fim: c.evento.fim || new Date(new Date(c.evento.inicio).getTime() + 60 * 60000).toISOString(),
        dia_inteiro: !!c.evento.dia_inteiro,
        titulo: c.evento.titulo
      }))
      .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
  },

  // Retorna todos os períodos/dias bloqueados para agendamento de Implantação/Treinamento:
  // 1) Eventos do Calendário com tipo = 'bloqueio' (Toda a Empresa ou Analista específico)
  // 2) Escala de Fim de Ano do RH (semana de descanso do Analista Responsável: Natal ou Ano Novo)
  // 3) Férias, Day Off e Faltas/Atestados do Analista Responsável no RH
  async getDiasBloqueadosAgendamento(
    analistaId?: string | null,
    analistaNome?: string | null
  ): Promise<Array<{ inicio: string; fim: string; motivo: string; tipo: 'empresa' | 'analista' }>> {
    const toLocalYmd = (iso?: string | null): string | null => {
      if (!iso) return null
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
      const d = new Date(iso)
      if (isNaN(d.getTime())) return null
      const pad = (n: number) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    }
    const normNome = (s?: string | null) =>
      (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

    const aIdLower = (analistaId || '').trim().toLowerCase()
    const aNomeNorm = normNome(analistaNome)
    const matchAnalista = (uid?: string | null, unome?: string | null) => {
      if (aIdLower && uid && uid.trim().toLowerCase() === aIdLower) return true
      if (aNomeNorm && unome && normNome(unome) === aNomeNorm) return true
      return false
    }

    const anoAtual = new Date().getFullYear()
    const anosEscala = [anoAtual - 1, anoAtual, anoAtual + 1]

    const [
      resBloqueiosCal,
      feriasList,
      dayOffList,
      faltasList,
      ...escalasFimAnoAnos
    ] = await Promise.all([
      supabase
        .from('calendario_eventos')
        .select('id, titulo, local, inicio, fim, dia_inteiro, criado_por_id, calendario_convidados(usuario_id, organizador)')
        .eq('tipo', 'bloqueio')
        .then(r => r.data || [], () => [] as any[]),
      aIdLower || aNomeNorm ? this.getSolicitacoesFerias(analistaId || undefined).catch(() => []) : Promise.resolve([]),
      aIdLower || aNomeNorm ? this.getDayOff(analistaId || undefined).catch(() => []) : Promise.resolve([]),
      aIdLower || aNomeNorm ? this.getFaltasEAtestados(analistaId || undefined).catch(() => []) : Promise.resolve([]),
      ...(aIdLower || aNomeNorm ? anosEscala.map(ano => this.getEscalaFimAno(ano).catch(() => [])) : [])
    ])

    const bloqueios: Array<{ inicio: string; fim: string; motivo: string; tipo: 'empresa' | 'analista' }> = []

    // 1. Bloqueios do Calendário (tipo = 'bloqueio')
    for (const ev of (resBloqueiosCal as any[])) {
      const ini = toLocalYmd(ev.inicio)
      const fim = toLocalYmd(ev.fim) || ini
      if (!ini || !fim) continue
      const escopoLocal = String(ev.local || '').trim().toUpperCase()
      const convidados: Array<{ usuario_id?: string; organizador?: boolean }> = ev.calendario_convidados || []

      if (escopoLocal === 'INDIVIDUAL') {
        if (!aIdLower) continue
        const idsAlvo = convidados.map(c => String(c.usuario_id || '').trim().toLowerCase()).filter(Boolean)
        if (idsAlvo.includes(aIdLower)) {
          bloqueios.push({
            inicio: ini,
            fim: fim >= ini ? fim : ini,
            motivo: ev.titulo ? `Analista indisponível: ${ev.titulo}` : 'Analista indisponível',
            tipo: 'analista'
          })
        }
      } else {
        // Bloqueio geral da Empresa (ex: Confraternização, Emenda de feriado, etc.)
        bloqueios.push({
          inicio: ini,
          fim: fim >= ini ? fim : ini,
          motivo: ev.titulo ? `Sem expediente: ${ev.titulo}` : 'Empresa sem expediente',
          tipo: 'empresa'
        })
      }
    }

    // 2. Escala de Fim de Ano do Analista (Natal x Ano Novo — bloqueia a semana de descanso dele)
    if (aIdLower || aNomeNorm) {
      anosEscala.forEach((ano, idx) => {
        const lista = (escalasFimAnoAnos[idx] || []) as EscalaFimAno[]
        const escalaUser = lista.find(e => matchAnalista(e.usuario_id, e.usuario_nome))
        if (!escalaUser) return
        const cfg = this.getConfigEscalaFimAno(ano)
        if (escalaUser.turma === 'natal' && cfg.data_ano_novo_inicio && cfg.data_ano_novo_fim) {
          // Turma Natal trabalha no Natal e DESCANSA na semana do Ano Novo
          bloqueios.push({
            inicio: cfg.data_ano_novo_inicio,
            fim: cfg.data_ano_novo_fim,
            motivo: 'Analista em descanso de Fim de Ano (Ano Novo)',
            tipo: 'analista'
          })
        } else if (escalaUser.turma === 'ano_novo' && cfg.data_natal_inicio && cfg.data_natal_fim) {
          // Turma Ano Novo DESCANSA na semana do Natal e trabalha no Ano Novo
          bloqueios.push({
            inicio: cfg.data_natal_inicio,
            fim: cfg.data_natal_fim,
            motivo: 'Analista em descanso de Fim de Ano (Natal)',
            tipo: 'analista'
          })
        }
      })

      // 3. Férias do Analista
      for (const f of (feriasList as SolicitacaoFerias[])) {
        if (f.status === 'Reprovado') continue
        if (!matchAnalista(f.usuario_id, f.usuario_nome)) continue
        if (f.quinzena_1_inicio && f.quinzena_1_fim) {
          bloqueios.push({ inicio: f.quinzena_1_inicio, fim: f.quinzena_1_fim, motivo: 'Analista em férias', tipo: 'analista' })
        }
        if (f.quinzena_2_inicio && f.quinzena_2_fim) {
          bloqueios.push({ inicio: f.quinzena_2_inicio, fim: f.quinzena_2_fim, motivo: 'Analista em férias', tipo: 'analista' })
        }
      }

      // 4. Day Off do Analista
      for (const d of (dayOffList as SolicitacaoDayOff[])) {
        if (d.status === 'Reprovado') continue
        if (!matchAnalista(d.usuario_id, d.usuario_nome)) continue
        if (d.data_solicitada) {
          bloqueios.push({ inicio: d.data_solicitada, fim: d.data_solicitada, motivo: 'Analista em Day Off', tipo: 'analista' })
        }
      }

      // 5. Faltas / Atestados do Analista
      for (const ft of (faltasList as FaltaAtestado[])) {
        if (ft.status === 'Recusado') continue
        if (!matchAnalista(ft.usuario_id, ft.usuario_nome)) continue
        if (ft.data_falta_inicio && ft.data_falta_fim) {
          bloqueios.push({ inicio: ft.data_falta_inicio, fim: ft.data_falta_fim, motivo: 'Analista indisponível', tipo: 'analista' })
        }
      }
    }

    return bloqueios
  },

  // Agenda ou replaneja a data/horário de uma etapa da implantação:
  // - Bloqueia se o horário já estiver ocupado no calendário do Analista Responsável
  // - Cria/atualiza o evento no Calendário do Analista Responsável
  // - Grava no Histórico da Implantação (agendamento inicial ou replanejamento com de -> para)
  // - Recalcula automaticamente a data de Feedback para 15 dias após a última data de Treinamento
  async agendarEtapaImplantacao(params: {
    implantacao: any
    etapa: { id: string; nome_etapa: string }
    inicioISO: string
    fimISO: string
    motivoReplanejamento?: string
    usuarioLogado?: { id?: string | null; nome?: string | null; login?: string | null; perfil?: string | null } | null
  }) {
    const { implantacao, etapa, inicioISO, fimISO, motivoReplanejamento, usuarioLogado } = params
    const implantacaoId = implantacao.id
    const nomeEmpresa = implantacao.nome_empresa || 'Cliente'
    const nomeEtapa = etapa.nome_etapa
    const autorNome = usuarioLogado?.nome || usuarioLogado?.login || nomeEmpresa
    const autorId = usuarioLogado?.id || null

    // 0. Validação de prazo mínimo de 2 horas para perfil Cliente
    const ehCliente = usuarioLogado?.perfil?.trim().toLowerCase() === 'cliente'
    if (ehCliente) {
      const dtIniMs = new Date(inicioISO).getTime()
      const agoraMais2hMs = Date.now() + 2 * 60 * 60 * 1000
      if (dtIniMs < agoraMais2hMs) {
        const horaMinimaStr = new Date(agoraMais2hMs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        throw new Error(
          `Clientes só podem agendar com no mínimo 2 horas de antecedência (a partir das ${horaMinimaStr}). Por favor, escolha um horário válido.`
        )
      }
    }

    // 1. Resolver Analista Responsável
    const analista = await this.resolverAnalistaImplantacao(implantacao)

    // 2. Carregar checkpoint atual para ver se já existia agendamento nesta etapa
    const existingChk = await this.getImplantacaoCheckpoint(implantacaoId)
    const dadosAtuais = existingChk?.dados || {}
    const agendamentosAtuais: Record<string, any> = { ...(dadosAtuais.agendamentos_etapas || {}) }
    const agendamentoAnterior = agendamentosAtuais[etapa.id] || null

    // 3. Validar conflito no calendário do Analista Responsável (bloqueio obrigatório)
    if (analista.id) {
      const conflitos = await this.getEventosConflitantes(
        inicioISO,
        fimISO,
        [analista.id],
        agendamentoAnterior?.evento_calendario_id || undefined
      )
      if (conflitos.length > 0) {
        const horariosStr = conflitos
          .map(c => {
            const dIni = new Date(c.evento.inicio)
            const dFim = c.evento.fim ? new Date(c.evento.fim) : new Date(dIni.getTime() + 60 * 60000)
            return `${dIni.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} às ${dFim.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
          })
          .join(', ')
        throw new Error(
          `Este horário já está ocupado no calendário do analista responsável (${analista.nome}: ${horariosStr}). Por favor, selecione outro horário disponível.`
        )
      }
    }

    // 4. Criar ou atualizar evento no Calendário do Analista Responsável
    const isKickoff = (nomeEtapa || '').trim().toLowerCase() === 'kickoff'
    const isTreinamento = !isKickoff && (nomeEtapa || '').trim().toLowerCase().includes('treinamento')
    const tipoEvento = isKickoff ? 'reuniao' : isTreinamento ? 'treinamento' : 'validacao'
    const corEvento = isKickoff ? 'blue' : isTreinamento ? 'violet' : 'emerald'
    const tituloEvento = `${isKickoff ? 'Kickoff (Apresentação e Alinhamento)' : nomeEtapa} - ${nomeEmpresa}`
    const descricaoEvento = agendamentoAnterior
      ? `${isKickoff ? 'Reunião de Kickoff' : `Etapa "${nomeEtapa}"`} da implantação de ${nomeEmpresa} (Replanejado por ${autorNome}${motivoReplanejamento ? ` — Motivo: ${motivoReplanejamento}` : ''}).`
      : `${isKickoff ? 'Reunião de Kickoff (Apresentação e Alinhamento)' : `Etapa "${nomeEtapa}"`} da implantação de ${nomeEmpresa} (Agendado por ${autorNome}).`

    const convidadosAnalista = analista.id
      ? [
        {
          usuario_id: analista.id,
          usuario_nome: analista.nome,
          usuario_email: analista.email,
          organizador: true,
          antecedencia_min: 30
        }
      ]
      : []

    let eventoCalendarioId: string | null = agendamentoAnterior?.evento_calendario_id || null
    if (analista.id) {
      if (eventoCalendarioId) {
        const atualizado = await this.updateEventoCalendario(eventoCalendarioId, {
          titulo: tituloEvento,
          descricao: descricaoEvento,
          tipo: tipoEvento,
          cor: corEvento,
          inicio: inicioISO,
          fim: fimISO,
          dia_inteiro: false,
          convidados: convidadosAnalista
        })
        if (!atualizado) {
          const novoEv = await this.createEventoCalendario({
            titulo: tituloEvento,
            descricao: descricaoEvento,
            tipo: tipoEvento,
            cor: corEvento,
            inicio: inicioISO,
            fim: fimISO,
            dia_inteiro: false,
            criado_por_id: analista.id,
            criado_por_nome: analista.nome,
            convidados: convidadosAnalista
          })
          eventoCalendarioId = novoEv?.id || null
        }
      } else {
        const novoEv = await this.createEventoCalendario({
          titulo: tituloEvento,
          descricao: descricaoEvento,
          tipo: tipoEvento,
          cor: corEvento,
          inicio: inicioISO,
          fim: fimISO,
          dia_inteiro: false,
          criado_por_id: analista.id,
          criado_por_nome: analista.nome,
          convidados: convidadosAnalista
        })
        eventoCalendarioId = novoEv?.id || null
      }
    }

    // 5. Atualizar objeto de agendamento da etapa (preservando histórico de replanejamentos)
    const agoraISO = new Date().toISOString()
    const replanejamentosAnteriores = Array.isArray(agendamentoAnterior?.replanejamentos)
      ? [...agendamentoAnterior.replanejamentos]
      : []

    if (agendamentoAnterior?.inicio) {
      replanejamentosAnteriores.push({
        de_inicio: agendamentoAnterior.inicio,
        de_fim: agendamentoAnterior.fim || null,
        para_inicio: inicioISO,
        para_fim: fimISO,
        motivo: motivoReplanejamento?.trim() || null,
        alterado_em: agoraISO,
        alterado_por: autorNome
      })
    }

    agendamentosAtuais[etapa.id] = {
      etapa_id: etapa.id,
      nome_etapa: nomeEtapa,
      inicio: inicioISO,
      fim: fimISO,
      evento_calendario_id: eventoCalendarioId,
      automatico: false,
      atualizado_em: agoraISO,
      atualizado_por: autorNome,
      replanejamentos: replanejamentosAnteriores
    }

    const fmtDataHora = (iso: string) => {
      const d = new Date(iso)
      return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    }
    const fmtHora = (iso: string) =>
      new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

    // 6. Registrar no Histórico da Implantação (Agendamento inicial ou Replanejamento)
    const textoHistorico = agendamentoAnterior?.inicio
      ? `🔄 [REPLANEJAMENTO DE DATA - ${nomeEtapa}] Data replanejada por ${autorNome}: de ${fmtDataHora(agendamentoAnterior.inicio)} para ${fmtDataHora(inicioISO)} (até ${fmtHora(fimISO)})${motivoReplanejamento?.trim() ? ` | Motivo: ${motivoReplanejamento.trim()}` : ''} — Agenda do analista: ${analista.nome}.`
      : `📅 [AGENDAMENTO DE DATA - ${nomeEtapa}] Data agendada por ${autorNome} para ${fmtDataHora(inicioISO)} (até ${fmtHora(fimISO)}) — Sincronizado no calendário de ${analista.nome}.`

    await this.insertImplantacaoHistorico({
      implantacao_id: implantacaoId,
      data_hora: agoraISO,
      texto: textoHistorico,
      usuario_id: autorId,
      usuario_nome: autorNome
    })

    // 7. Regras de Datas Automáticas:
    //    - Configurar Base: 1 dia útil após a data que o cliente informar no Checkpoint
    //    - Testes: 1 dia útil após a data de Configurar Base
    //    - Feedback: 15 dias após a última data definida pelo cliente
    //    - Ativo 4PL: Não tem data
    const { data: todasEtapas } = await supabase
      .from('implantacao_etapas')
      .select('id, nome_etapa, valor')
      .eq('implantacao_id', implantacaoId)

    const somarDiasUteis = (dataBase: Date, diasUteis: number): Date => {
      const d = new Date(dataBase)
      let adicionados = 0
      while (adicionados < diasUteis) {
        d.setDate(d.getDate() + 1)
        const diaSemana = d.getDay() // 0 = Domingo, 6 = Sábado
        if (diaSemana !== 0 && diaSemana !== 6) {
          adicionados++
        }
      }
      return d
    }

    const programarEtapaAutomatica = async (
      etapaAlvo: { id: string; nome_etapa: string },
      dtAlvoBase: Date,
      regraDescricao: string
    ) => {
      let ini = new Date(dtAlvoBase)
      ini.setMinutes(0, 0, 0)
      let fim = new Date(ini.getTime() + 60 * 60000)
      fim.setMinutes(0, 0, 0)
      const agAnt = agendamentosAtuais[etapaAlvo.id] || null

      // Se o usuário/analista definiu manualmente esta etapa (automatico === false), não sobrescreve
      if (agAnt?.inicio && agAnt.automatico === false) return

      const mudouData =
        !agAnt?.inicio ||
        new Date(agAnt.inicio).toISOString().slice(0, 13) !== ini.toISOString().slice(0, 13)

      if (!mudouData) return

      if (analista.id) {
        for (let tentativa = 0; tentativa < 8; tentativa++) {
          const conf = await this.getEventosConflitantes(
            ini.toISOString(),
            fim.toISOString(),
            [analista.id],
            agAnt?.evento_calendario_id || undefined
          )
          if (conf.length === 0) break
          ini = new Date(ini.getTime() + 60 * 60000)
          ini.setMinutes(0, 0, 0)
          fim = new Date(ini.getTime() + 60 * 60000)
          fim.setMinutes(0, 0, 0)
        }
      }

      const iniISO = ini.toISOString()
      const fimISO = fim.toISOString()
      let evId: string | null = agAnt?.evento_calendario_id || null

      if (analista.id) {
        const payloadEv = {
          titulo: `${etapaAlvo.nome_etapa} - ${nomeEmpresa}`,
          descricao: `Data programada automaticamente (${regraDescricao}).`,
          tipo: 'validacao',
          cor: 'emerald',
          inicio: iniISO,
          fim: fimISO,
          dia_inteiro: false,
          convidados: convidadosAnalista
        }
        if (evId) {
          const up = await this.updateEventoCalendario(evId, payloadEv)
          if (!up) {
            const cr = await this.createEventoCalendario({
              ...payloadEv,
              criado_por_id: analista.id,
              criado_por_nome: analista.nome
            })
            evId = cr?.id || null
          }
        } else {
          const cr = await this.createEventoCalendario({
            ...payloadEv,
            criado_por_id: analista.id,
            criado_por_nome: analista.nome
          })
          evId = cr?.id || null
        }
      }

      agendamentosAtuais[etapaAlvo.id] = {
        etapa_id: etapaAlvo.id,
        nome_etapa: etapaAlvo.nome_etapa,
        inicio: iniISO,
        fim: fimISO,
        evento_calendario_id: evId,
        automatico: true,
        regra_automatica: regraDescricao,
        atualizado_em: agoraISO,
        atualizado_por: `Sistema (${regraDescricao})`
      }

      await this.insertImplantacaoHistorico({
        implantacao_id: implantacaoId,
        data_hora: agoraISO,
        texto: `📅 [DATA AUTOMÁTICA - ${etapaAlvo.nome_etapa}] Programada automaticamente para ${fmtDataHora(iniISO)} (${regraDescricao}).`,
        usuario_id: autorId,
        usuario_nome: autorNome
      })
    }

    const etapaCheckpoint = (todasEtapas || []).find(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint'
    )
    const etapaConfigurarBase = (todasEtapas || []).find(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'configurar base'
    )
    const etapaTestes = (todasEtapas || []).find(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'testes'
    )
    const etapaFeedback = (todasEtapas || []).find(
      (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'feedback'
    )

    // 7.1. Se o Checkpoint tem data definida, calcula Configurar Base (+1 dia útil) e Testes (+1 dia útil após Configurar Base)
    const etapaAindaAberta = (et: any) => {
      const v = (et?.valor || 'EM BRANCO').trim().toUpperCase()
      return v === 'EM BRANCO' || v === 'PENDENTE'
    }

    const agCheckpoint = etapaCheckpoint ? agendamentosAtuais[etapaCheckpoint.id] : null
    if (agCheckpoint?.inicio) {
      const dtCheckpoint = new Date(agCheckpoint.inicio)
      dtCheckpoint.setMinutes(0, 0, 0)
      const dtConfigBase = somarDiasUteis(dtCheckpoint, 1)
      dtConfigBase.setMinutes(0, 0, 0)
      const agConfigBaseAtual = etapaConfigurarBase ? agendamentosAtuais[etapaConfigurarBase.id] : null
      if (etapaConfigurarBase && etapaAindaAberta(etapaConfigurarBase) && (!agConfigBaseAtual?.inicio || agConfigBaseAtual.automatico !== false)) {
        await programarEtapaAutomatica(
          etapaConfigurarBase,
          dtConfigBase,
          `1 dia útil após o Checkpoint em ${dtCheckpoint.toLocaleDateString('pt-BR')}`
        )
      }
      const agConfigBaseApos = etapaConfigurarBase ? agendamentosAtuais[etapaConfigurarBase.id] : null
      const dtBaseParaTestes = agConfigBaseApos?.inicio
        ? new Date(agConfigBaseApos.inicio)
        : dtConfigBase
      dtBaseParaTestes.setMinutes(0, 0, 0)
      const dtTestes = somarDiasUteis(dtBaseParaTestes, 1)
      dtTestes.setMinutes(0, 0, 0)
      const agTestesAtual = etapaTestes ? agendamentosAtuais[etapaTestes.id] : null
      if (etapaTestes && etapaAindaAberta(etapaTestes) && (!agTestesAtual?.inicio || agTestesAtual.automatico !== false)) {
        await programarEtapaAutomatica(
          etapaTestes,
          dtTestes,
          `1 dia útil após Configurar Base em ${dtBaseParaTestes.toLocaleDateString('pt-BR')}`
        )
      }
    }

    // Se o funcionário alterou manualmente a etapa "Configurar Base", recalcula "Testes" (se Testes for automático)
    if (nomeEtapa.toLowerCase() === 'configurar base' && etapaTestes && etapaAindaAberta(etapaTestes)) {
      const agTestesAtual = agendamentosAtuais[etapaTestes.id]
      if (!agTestesAtual?.inicio || agTestesAtual.automatico !== false) {
        const dtBaseParaTestes = new Date(inicioISO)
        dtBaseParaTestes.setMinutes(0, 0, 0)
        const dtTestes = somarDiasUteis(dtBaseParaTestes, 1)
        dtTestes.setMinutes(0, 0, 0)
        await programarEtapaAutomatica(
          etapaTestes,
          dtTestes,
          `1 dia útil após Configurar Base em ${dtBaseParaTestes.toLocaleDateString('pt-BR')}`
        )
      }
    }

    // 7.2. Feedback: 15 dias após o card imediatamente anterior ao Feedback (somente se este tiver data definida)
    if (etapaFeedback && etapaAindaAberta(etapaFeedback)) {
      const isShopee = implantacao.tipo_cliente === 'SHOPEE'
      const etapasOrdenadas = sortEtapasWithOrder(todasEtapas || [], isShopee)
      const idxFb = etapasOrdenadas.findIndex(
        (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'feedback'
      )
      const etapaAnterior = idxFb > 0 ? etapasOrdenadas[idxFb - 1] : null
      const agAnterior = etapaAnterior ? agendamentosAtuais[etapaAnterior.id] : null
      const dataAnteriorISO = agAnterior?.inicio || null

      if (dataAnteriorISO) {
        const dtFeedback = new Date(new Date(dataAnteriorISO).getTime() + 15 * 24 * 60 * 60 * 1000)
        dtFeedback.setMinutes(0, 0, 0)
        await programarEtapaAutomatica(
          etapaFeedback,
          dtFeedback,
          `15 dias após ${etapaAnterior.nome_etapa} em ${new Date(dataAnteriorISO).toLocaleDateString('pt-BR')}`
        )
      } else {
        // Se a etapa anterior ao Feedback NÃO tem data definida, Feedback não deve ter data automática
        if (agendamentosAtuais[etapaFeedback.id]?.automatico) {
          if (analista.id && agendamentosAtuais[etapaFeedback.id]?.evento_calendario_id) {
            await this.deleteEventoCalendario(agendamentosAtuais[etapaFeedback.id].evento_calendario_id)
          }
          delete agendamentosAtuais[etapaFeedback.id]
        }
      }
    }

    // 8. Salvar agendamentos_etapas em implantacao_checkpoint.dados
    const novosDados = {
      ...dadosAtuais,
      agendamentos_etapas: agendamentosAtuais
    }

    if (existingChk) {
      const { error } = await supabase
        .from('implantacao_checkpoint')
        .update({ dados: novosDados, updated_at: agoraISO })
        .eq('id', existingChk.id)
      if (error) throw error
    } else {
      const { error } = await supabase
        .from('implantacao_checkpoint')
        .insert({ implantacao_id: implantacaoId, dados: novosDados, concluido: false })
      if (error) throw error
    }

    return agendamentosAtuais
  },

  // Sincroniza a conclusão do Checkpoint com o cronograma:
  // - Se o Checkpoint NÃO tinha data definida: assume a data de quando foi concluído.
  // - Se o Checkpoint JÁ tinha data definida diferente do dia em que foi concluído:
  //   gera uma Data Replanejada no Checkpoint e atualiza todo o cronograma dos cards
  //   que ainda estão com Status EM BRANCO ou PENDENTE.
  async sincronizarConclusaoCheckpointNoCronograma(
    implantacaoId: string,
    dataConclusaoISO?: string,
    usuarioNome?: string
  ) {
    try {
      const [impRes, etapasRes, existingChk] = await Promise.all([
        supabase.from('implantacoes').select('*').eq('id', implantacaoId).maybeSingle(),
        supabase.from('implantacao_etapas').select('id, nome_etapa, valor, ordem').eq('implantacao_id', implantacaoId),
        this.getImplantacaoCheckpoint(implantacaoId)
      ])

      const implantacao = impRes.data
      const todasEtapas = etapasRes.data || []
      if (!implantacao || todasEtapas.length === 0) return

      const etapaCheckpoint = todasEtapas.find(
        (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'checkpoint'
      )
      if (!etapaCheckpoint) return

      const analista = await this.resolverAnalistaImplantacao(implantacao)
      const nomeEmpresa = implantacao.nome_empresa || 'Cliente'
      const autorNome = usuarioNome || nomeEmpresa
      const agoraISO = new Date().toISOString()
      const dtConclusao = dataConclusaoISO ? new Date(dataConclusaoISO) : new Date()
      dtConclusao.setMinutes(0, 0, 0)
      const dtConclusaoFim = new Date(dtConclusao.getTime() + 60 * 60000)
      dtConclusaoFim.setMinutes(0, 0, 0)

      const convidadosAnalista = analista.id
        ? [{
          usuario_id: analista.id,
          usuario_nome: analista.nome,
          usuario_email: analista.email,
          organizador: true,
          antecedencia_min: 30
        }]
        : []

      const extrairYMDLocal = (d: Date) => {
        const pad = (n: number) => String(n).padStart(2, '0')
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      }

      const somarDiasUteis = (dataBase: Date, diasUteis: number): Date => {
        const d = new Date(dataBase)
        let adicionados = 0
        while (adicionados < diasUteis) {
          d.setDate(d.getDate() + 1)
          const diaSemana = d.getDay()
          if (diaSemana !== 0 && diaSemana !== 6) adicionados++
        }
        return d
      }

      const ajustarParaDiaUtil = (dataBase: Date): Date => {
        const d = new Date(dataBase)
        while (d.getDay() === 0 || d.getDay() === 6) {
          d.setDate(d.getDate() + 1)
        }
        return d
      }

      const fmtDataHora = (iso: string) => {
        const d = new Date(iso)
        return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
      }

      const etapaAindaAberta = (et: any) => {
        const v = (et?.valor || 'EM BRANCO').trim().toUpperCase()
        return v === 'EM BRANCO' || v === 'PENDENTE'
      }

      const dadosAtuais = existingChk?.dados || {}
      const agendamentosAtuais: Record<string, any> = { ...(dadosAtuais.agendamentos_etapas || {}) }
      const agCheckpoint = agendamentosAtuais[etapaCheckpoint.id] || null

      const diaConclusaoYMD = extrairYMDLocal(dtConclusao)
      const diaAgendadoYMD = agCheckpoint?.inicio ? extrairYMDLocal(new Date(agCheckpoint.inicio)) : null

      let houveMudancaCheckpoint = false
      let diffDias = 0

      if (!agCheckpoint?.inicio) {
        // Caso 1: O Card Checkpoint NÃO tinha data definida -> assume a data de quando foi concluído
        agendamentosAtuais[etapaCheckpoint.id] = {
          etapa_id: etapaCheckpoint.id,
          nome_etapa: 'Checkpoint',
          inicio: dtConclusao.toISOString(),
          fim: dtConclusaoFim.toISOString(),
          evento_calendario_id: null,
          automatico: false,
          assumido_da_conclusao: true,
          atualizado_em: agoraISO,
          atualizado_por: autorNome,
          replanejamentos: []
        }
        houveMudancaCheckpoint = true

        await this.insertImplantacaoHistorico({
          implantacao_id: implantacaoId,
          data_hora: agoraISO,
          texto: `📅 [DATA DO CHECKPOINT] O Checkpoint não possuía data agendada previamente e assumiu a data de sua conclusão (${fmtDataHora(dtConclusao.toISOString())}).`,
          usuario_id: null,
          usuario_nome: autorNome
        })
      } else if (diaAgendadoYMD !== diaConclusaoYMD) {
        // Caso 2: O Card Checkpoint tinha data definida DIFERENTE da data em que foi concluído -> Replaneja e desloca cronograma
        const dtAntiga = new Date(agCheckpoint.inicio)
        const meiaNoiteAntiga = new Date(dtAntiga.getFullYear(), dtAntiga.getMonth(), dtAntiga.getDate(), 12, 0, 0).getTime()
        const meiaNoiteNova = new Date(dtConclusao.getFullYear(), dtConclusao.getMonth(), dtConclusao.getDate(), 12, 0, 0).getTime()
        diffDias = Math.round((meiaNoiteNova - meiaNoiteAntiga) / (24 * 60 * 60 * 1000))

        const replanejamentosChk = Array.isArray(agCheckpoint.replanejamentos)
          ? [...agCheckpoint.replanejamentos]
          : []
        replanejamentosChk.push({
          de_inicio: agCheckpoint.inicio,
          de_fim: agCheckpoint.fim || null,
          para_inicio: dtConclusao.toISOString(),
          para_fim: dtConclusaoFim.toISOString(),
          motivo: 'Concluído em data diferente da definida inicialmente',
          alterado_em: agoraISO,
          alterado_por: autorNome
        })

        if (analista.id && agCheckpoint.evento_calendario_id) {
          await this.updateEventoCalendario(agCheckpoint.evento_calendario_id, {
            inicio: dtConclusao.toISOString(),
            fim: dtConclusaoFim.toISOString(),
            descricao: `Checkpoint concluído em ${fmtDataHora(dtConclusao.toISOString())} (replanejado automaticamente).`
          })
        }

        agendamentosAtuais[etapaCheckpoint.id] = {
          ...agCheckpoint,
          inicio: dtConclusao.toISOString(),
          fim: dtConclusaoFim.toISOString(),
          atualizado_em: agoraISO,
          atualizado_por: autorNome,
          replanejamentos: replanejamentosChk
        }
        houveMudancaCheckpoint = true

        await this.insertImplantacaoHistorico({
          implantacao_id: implantacaoId,
          data_hora: agoraISO,
          texto: `🔄 [REPLANEJAMENTO AUTOMÁTICO - Checkpoint] O Checkpoint estava definido para ${dtAntiga.toLocaleDateString('pt-BR')}, mas foi concluído em ${dtConclusao.toLocaleDateString('pt-BR')}. Data replanejada e cronograma das etapas pendentes/em branco atualizado automaticamente.`,
          usuario_id: null,
          usuario_nome: autorNome
        })

        // Atualizar as demais etapas definidas pelo cliente que ainda estão EM BRANCO ou PENDENTE
        const nomesAutomaticosOuSemData = new Set(['checkpoint', 'configurar base', 'testes', 'feedback', 'ativo 4pl', 'ativo 4pi'])
        if (diffDias !== 0) {
          for (const et of todasEtapas) {
            const nomeLow = (et.nome_etapa || '').trim().toLowerCase()
            if (nomesAutomaticosOuSemData.has(nomeLow)) continue
            if (!etapaAindaAberta(et)) continue

            const agEt = agendamentosAtuais[et.id]
            if (!agEt?.inicio || agEt.automatico) continue

            const antIni = new Date(agEt.inicio)
            const duracaoMs = agEt.fim ? (new Date(agEt.fim).getTime() - antIni.getTime()) : 60 * 60000
            let novoIni = ajustarParaDiaUtil(new Date(antIni.getTime() + diffDias * 24 * 60 * 60 * 1000))
            let novoFim = new Date(novoIni.getTime() + Math.max(duracaoMs, 60 * 60000))

            if (analista.id) {
              for (let tentativa = 0; tentativa < 8; tentativa++) {
                const conf = await this.getEventosConflitantes(
                  novoIni.toISOString(),
                  novoFim.toISOString(),
                  [analista.id],
                  agEt.evento_calendario_id || undefined
                )
                if (conf.length === 0) break
                novoIni = new Date(novoIni.getTime() + 60 * 60000)
                novoFim = new Date(novoIni.getTime() + Math.max(duracaoMs, 60 * 60000))
              }
            }

            if (analista.id && agEt.evento_calendario_id) {
              await this.updateEventoCalendario(agEt.evento_calendario_id, {
                inicio: novoIni.toISOString(),
                fim: novoFim.toISOString(),
                convidados: convidadosAnalista
              })
            }

            const repsEt = Array.isArray(agEt.replanejamentos) ? [...agEt.replanejamentos] : []
            repsEt.push({
              de_inicio: agEt.inicio,
              de_fim: agEt.fim || null,
              para_inicio: novoIni.toISOString(),
              para_fim: novoFim.toISOString(),
              motivo: `Replanejado automaticamente pela conclusão do Checkpoint em ${dtConclusao.toLocaleDateString('pt-BR')}`,
              alterado_em: agoraISO,
              alterado_por: 'Sistema (Ajuste de Cronograma)'
            })

            agendamentosAtuais[et.id] = {
              ...agEt,
              inicio: novoIni.toISOString(),
              fim: novoFim.toISOString(),
              atualizado_em: agoraISO,
              atualizado_por: 'Sistema (Ajuste de Cronograma)',
              replanejamentos: repsEt
            }

            await this.insertImplantacaoHistorico({
              implantacao_id: implantacaoId,
              data_hora: agoraISO,
              texto: `🔄 [REPLANEJAMENTO AUTOMÁTICO - ${et.nome_etapa}] Data atualizada de ${fmtDataHora(agEt.inicio)} para ${fmtDataHora(novoIni.toISOString())} devido à conclusão do Checkpoint em ${dtConclusao.toLocaleDateString('pt-BR')}.`,
              usuario_id: null,
              usuario_nome: autorNome
            })
          }
        }
      }

      if (!houveMudancaCheckpoint) return

      // Recalcular as etapas automáticas (Configurar Base, Testes, Feedback)
      const programarOuReplanejarAutomatica = async (
        etapaAlvo: any,
        dtAlvoBase: Date,
        regraDescricao: string
      ) => {
        if (!etapaAlvo) return
        const agAnt = agendamentosAtuais[etapaAlvo.id] || null
        // Se a etapa já estiver concluída e já tiver data registrada, não altera
        if (!etapaAindaAberta(etapaAlvo) && agAnt?.inicio) return
        // Se a etapa foi alterada manualmente pelo funcionário (automatico === false), não sobrescreve
        if (agAnt?.inicio && agAnt.automatico === false) return

        let ini = new Date(dtAlvoBase)
        ini.setMinutes(0, 0, 0)
        let fim = new Date(ini.getTime() + 60 * 60000)
        fim.setMinutes(0, 0, 0)

        if (agAnt?.inicio && extrairYMDLocal(new Date(agAnt.inicio)) === extrairYMDLocal(ini)) return

        if (analista.id) {
          for (let tentativa = 0; tentativa < 8; tentativa++) {
            const conf = await this.getEventosConflitantes(
              ini.toISOString(),
              fim.toISOString(),
              [analista.id],
              agAnt?.evento_calendario_id || undefined
            )
            if (conf.length === 0) break
            ini = new Date(ini.getTime() + 60 * 60000)
            ini.setMinutes(0, 0, 0)
            fim = new Date(ini.getTime() + 60 * 60000)
            fim.setMinutes(0, 0, 0)
          }
        }

        const iniISO = ini.toISOString()
        const fimISO = fim.toISOString()
        let evId: string | null = agAnt?.evento_calendario_id || null

        if (analista.id) {
          const payloadEv = {
            titulo: `${etapaAlvo.nome_etapa} - ${nomeEmpresa}`,
            descricao: `Data programada automaticamente (${regraDescricao}).`,
            tipo: 'validacao',
            cor: 'emerald',
            inicio: iniISO,
            fim: fimISO,
            dia_inteiro: false,
            convidados: convidadosAnalista
          }
          if (evId) {
            const up = await this.updateEventoCalendario(evId, payloadEv)
            if (!up) {
              const cr = await this.createEventoCalendario({
                ...payloadEv,
                criado_por_id: analista.id,
                criado_por_nome: analista.nome
              })
              evId = cr?.id || null
            }
          } else {
            const cr = await this.createEventoCalendario({
              ...payloadEv,
              criado_por_id: analista.id,
              criado_por_nome: analista.nome
            })
            evId = cr?.id || null
          }
        }

        const reps = Array.isArray(agAnt?.replanejamentos) ? [...agAnt.replanejamentos] : []
        if (agAnt?.inicio) {
          reps.push({
            de_inicio: agAnt.inicio,
            de_fim: agAnt.fim || null,
            para_inicio: iniISO,
            para_fim: fimISO,
            motivo: regraDescricao,
            alterado_em: agoraISO,
            alterado_por: 'Sistema (Ajuste de Cronograma)'
          })
        }

        agendamentosAtuais[etapaAlvo.id] = {
          etapa_id: etapaAlvo.id,
          nome_etapa: etapaAlvo.nome_etapa,
          inicio: iniISO,
          fim: fimISO,
          evento_calendario_id: evId,
          automatico: true,
          regra_automatica: regraDescricao,
          atualizado_em: agoraISO,
          atualizado_por: `Sistema (${regraDescricao})`,
          replanejamentos: reps
        }

        await this.insertImplantacaoHistorico({
          implantacao_id: implantacaoId,
          data_hora: agoraISO,
          texto: `📅 [DATA AUTOMÁTICA - ${etapaAlvo.nome_etapa}] Programada automaticamente para ${fmtDataHora(iniISO)} (${regraDescricao}).`,
          usuario_id: null,
          usuario_nome: autorNome
        })
      }

      const etapaConfigurarBase = todasEtapas.find(
        (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'configurar base'
      )
      const etapaTestes = todasEtapas.find(
        (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'testes'
      )
      const etapaFeedback = todasEtapas.find(
        (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'feedback'
      )

      const dtChkEfetiva = new Date(agendamentosAtuais[etapaCheckpoint.id].inicio)
      dtChkEfetiva.setMinutes(0, 0, 0)
      const dtConfigBase = somarDiasUteis(dtChkEfetiva, 1)
      dtConfigBase.setMinutes(0, 0, 0)
      await programarOuReplanejarAutomatica(
        etapaConfigurarBase,
        dtConfigBase,
        `1 dia útil após a conclusão do Checkpoint em ${dtChkEfetiva.toLocaleDateString('pt-BR')}`
      )

      const dtBaseParaTestes = etapaConfigurarBase && agendamentosAtuais[etapaConfigurarBase.id]?.inicio
        ? new Date(agendamentosAtuais[etapaConfigurarBase.id].inicio)
        : dtConfigBase
      dtBaseParaTestes.setMinutes(0, 0, 0)
      const dtTestes = somarDiasUteis(dtBaseParaTestes, 1)
      dtTestes.setMinutes(0, 0, 0)
      await programarOuReplanejarAutomatica(
        etapaTestes,
        dtTestes,
        `1 dia útil após Configurar Base em ${dtBaseParaTestes.toLocaleDateString('pt-BR')}`
      )

      if (etapaFeedback) {
        const isShopee = implantacao.tipo_cliente === 'SHOPEE'
        const etapasOrdenadas = sortEtapasWithOrder(todasEtapas || [], isShopee)
        const idxFb = etapasOrdenadas.findIndex(
          (e: any) => (e.nome_etapa || '').trim().toLowerCase() === 'feedback'
        )
        const etapaAnterior = idxFb > 0 ? etapasOrdenadas[idxFb - 1] : null
        const agAnterior = etapaAnterior ? agendamentosAtuais[etapaAnterior.id] : null
        const dataAnteriorISO = agAnterior?.inicio || null

        if (dataAnteriorISO) {
          const dtFeedback = new Date(new Date(dataAnteriorISO).getTime() + 15 * 24 * 60 * 60 * 1000)
          dtFeedback.setMinutes(0, 0, 0)
          await programarOuReplanejarAutomatica(
            etapaFeedback,
            dtFeedback,
            `15 dias após ${etapaAnterior.nome_etapa} em ${new Date(dataAnteriorISO).toLocaleDateString('pt-BR')}`
          )
        } else {
          // Se o card anterior não tem data definida, Feedback não deve ser preenchido
          if (agendamentosAtuais[etapaFeedback.id]?.automatico) {
            if (analista.id && agendamentosAtuais[etapaFeedback.id]?.evento_calendario_id) {
              await this.deleteEventoCalendario(agendamentosAtuais[etapaFeedback.id].evento_calendario_id)
            }
            delete agendamentosAtuais[etapaFeedback.id]
          }
        }
      }

      // Persistir em implantacao_checkpoint.dados
      const novosDados = {
        ...dadosAtuais,
        agendamentos_etapas: agendamentosAtuais
      }

      if (existingChk) {
        await supabase
          .from('implantacao_checkpoint')
          .update({ dados: novosDados, updated_at: agoraISO })
          .eq('id', existingChk.id)
      } else {
        await supabase
          .from('implantacao_checkpoint')
          .insert({ implantacao_id: implantacaoId, dados: novosDados, concluido: true })
      }
    } catch (err) {
      console.warn('Aviso ao sincronizar conclusão do Checkpoint no cronograma:', err)
    }
  },

  // Responder a um convite (aceito | recusado | talvez)
  async responderConviteCalendario(convidadoId: string, status: 'aceito' | 'recusado' | 'talvez'): Promise<boolean> {
    const { error } = await supabase
      .from('calendario_convidados')
      .update({ status })
      .eq('id', convidadoId)
    if (error) {
      console.warn('Aviso ao responder convite:', error.message)
      return false
    }
    return true
  },

  // Grava convidados e recria os lembretes materializados (disparar_em = inicio - antecedencia)
  async _syncConvidadosELembretes(
    eventoId: string,
    inicioISO: string,
    convidados: Array<{
      usuario_id: string
      usuario_nome?: string | null
      usuario_email?: string | null
      organizador?: boolean
      antecedencia_min?: number
    }>
  ): Promise<void> {
    if (!convidados || convidados.length === 0) return

    const linhasConvidados = convidados.map(c => ({
      evento_id: eventoId,
      usuario_id: c.usuario_id,
      usuario_nome: c.usuario_nome || null,
      usuario_email: c.usuario_email || null,
      organizador: !!c.organizador,
      status: c.organizador ? 'aceito' : 'pendente',
      antecedencia_min: typeof c.antecedencia_min === 'number' ? c.antecedencia_min : 30
    }))

    const { data: inseridos, error } = await supabase
      .from('calendario_convidados')
      .insert(linhasConvidados)
      .select()

    if (error || !inseridos) {
      console.warn('Aviso ao gravar convidados:', error?.message)
      return
    }

    const inicioMs = new Date(inicioISO).getTime()
    const lembretes = inseridos
      .filter((c: any) => (c.antecedencia_min ?? 0) >= 0)
      .map((c: any) => ({
        evento_id: eventoId,
        convidado_id: c.id,
        usuario_id: c.usuario_id,
        usuario_email: c.usuario_email || null,
        disparar_em: new Date(inicioMs - (c.antecedencia_min || 0) * 60000).toISOString(),
        enviado: false
      }))

    if (lembretes.length) {
      const { error: errLemb } = await supabase.from('calendario_lembretes').insert(lembretes)
      if (errLemb) console.warn('Aviso ao gravar lembretes:', errLemb.message)
    }
  },

  // Dispara notificação in-app (sininho) direcionada a cada convidado ao ser incluído no evento.
  async _notificarConvite(
    evento: EventoCalendario,
    convidados: Array<{ usuario_id: string; organizador?: boolean }>
  ): Promise<void> {
    try {
      const dataFmt = new Date(evento.inicio).toLocaleString('pt-BR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
      })
      const alvos = convidados.filter(c => !c.organizador)
      for (const c of alvos) {
        await this.createNotificacao({
          titulo: `📅 Convite: ${evento.titulo}`,
          mensagem: `Você foi convidado para "${evento.titulo}" em ${dataFmt}${evento.local ? ` • ${evento.local}` : ''}.`,
          tipo: 'calendario_convite',
          dados_extras: {
            modulo: 'calendario',
            evento_id: evento.id,
            destinatario_usuario_id: c.usuario_id
          }
        })
      }
    } catch (err) {
      console.warn('Aviso ao notificar convite:', err)
    }
  },

  // ===================== FAQ / Wiki de Procedimentos (SQL Server + Fallback Supabase) =====================
  // Prioriza SQL Server (dbSuporte). Se o SQL Server estiver inacessível (ex: fora da rede/VPN),
  // migra automaticamente para o Supabase para garantir disponibilidade 100%.
  // Storage de imagens/arquivos permanece em uploadFaqImagem / uploadFaqArquivo.
  async _fetchFaqSql(action: string, options?: { method?: string; body?: any }): Promise<any | null> {
    const method = options?.method || 'GET'
    const payload = options?.body ? JSON.stringify(options.body) : undefined
    const headers = { 'Content-Type': 'application/json' }
    const agora = Date.now()

    // 1. Tentar serviço direto SQL Server local (porta 3333 — rede interna / VPN)
    if (agora > this._localSqlOfflineUntil) {
      try {
        const ctrl = new AbortController()
        const tid = setTimeout(() => ctrl.abort(), 1800)
        const res = await fetch(`http://127.0.0.1:3333/api/faq-sql?action=${encodeURIComponent(action)}`, {
          method,
          headers,
          body: payload,
          signal: ctrl.signal
        })
        clearTimeout(tid)
        const data = await res.json().catch(() => null)
        if (res.ok && data?.ok) {
          this._faqUltimaFonte = 'SQL_SERVER'
          return data
        }
      } catch (_) {
        this._localSqlOfflineUntil = Date.now() + 60_000
      }
    }

    // 2. Rota da API (/api/faq-sql -> SQL Server dbSuporte) com timeout curto (3.5s) e circuit-breaker
    if (agora > this._remoteSqlOfflineUntil) {
      try {
        const ctrl = new AbortController()
        const tid = setTimeout(() => ctrl.abort(), 3500)
        const res = await fetch(`/api/faq-sql?action=${encodeURIComponent(action)}`, {
          method,
          headers,
          body: payload,
          signal: ctrl.signal
        })
        clearTimeout(tid)
        const data = await res.json().catch(() => null)
        if (res.ok && data?.ok) {
          this._faqUltimaFonte = 'SQL_SERVER'
          return data
        }
        this._remoteSqlOfflineUntil = Date.now() + 60_000
      } catch (_) {
        this._remoteSqlOfflineUntil = Date.now() + 60_000
      }
    }

    return null
  },

  // Carrega o FAQ inteiro: categorias (ordenadas) com seus procedimentos,
  // e cada procedimento com seus passos ordenados.
  // Fonte principal única: Supabase (compartilhada por toda a equipe e clientes em produção,
  // evitando divergência entre máquinas com/sem servidor SQL local). Fallback para SQL Server se necessário.
  async getFaqCompleto(): Promise<FaqCategoria[]> {
    let categorias: any[] = []
    let procedimentos: any[] = []
    let passos: any[] = []

    try {
      const [catRes, procRes, passoRes] = await Promise.all([
        supabase.from('faq_categorias').select('*').eq('ativo', true).order('ordem', { ascending: true }),
        supabase.from('faq_procedimentos').select('*').eq('ativo', true).order('ordem', { ascending: true }),
        supabase.from('faq_passos').select('*').order('ordem', { ascending: true })
      ])
      if (catRes.error) throw catRes.error
      if (procRes.error) throw procRes.error
      if (passoRes.error) throw passoRes.error
      this._faqUltimaFonte = 'SUPABASE'
      categorias = catRes.data || []
      procedimentos = procRes.data || []
      passos = passoRes.data || []
    } catch (supErr) {
      const sqlRes = await this._fetchFaqSql('getCompleto')
      if (!sqlRes) throw supErr
      categorias = sqlRes.categorias || []
      procedimentos = sqlRes.procedimentos || []
      passos = sqlRes.passos || []
    }

    const passosPorProc = new Map<string, FaqPasso[]>()
    passos.forEach((p: any) => {
      const arr = passosPorProc.get(p.procedimento_id) || []
      arr.push(p)
      passosPorProc.set(p.procedimento_id, arr)
    })

    const procPorCat = new Map<string, FaqProcedimento[]>()
    procedimentos.forEach((pr: any) => {
      const comPassos = { ...pr, botoes: parseFaqBotoes(pr.botoes), passos: passosPorProc.get(pr.id) || [] }
      const arr = procPorCat.get(pr.categoria_id) || []
      arr.push(comPassos)
      procPorCat.set(pr.categoria_id, arr)
    })

    return categorias.map((c: any) => ({
      ...c,
      procedimentos: procPorCat.get(c.id) || []
    }))
  },

  // --- Categorias (Supabase principal + espelhamento silencioso SQL Server) ---
  async createFaqCategoria(payload: { nome: string; modulo?: string | null; ordem?: number }): Promise<FaqCategoria> {
    const { data, error } = await supabase
      .from('faq_categorias')
      .insert({
        nome: payload.nome.trim(),
        modulo: payload.modulo?.trim() || null,
        ordem: payload.ordem ?? 0,
        ativo: true
      })
      .select('*')
      .single()
    if (error) throw error
    this._faqUltimaFonte = 'SUPABASE'

    // Espelha no SQL Server em segundo plano (se disponível)
    void this._fetchFaqSql('createCategoria', {
      method: 'POST',
      body: { action: 'createCategoria', payload: { ...payload, id: data.id } }
    }).catch(() => { })

    return data
  },

  async updateFaqCategoria(id: string, payload: { nome?: string; modulo?: string | null; ordem?: number; ativo?: boolean }): Promise<void> {
    const patch: any = { updated_at: new Date().toISOString() }
    if (payload.nome !== undefined) patch.nome = payload.nome.trim()
    if (payload.modulo !== undefined) patch.modulo = payload.modulo?.trim() || null
    if (payload.ordem !== undefined) patch.ordem = payload.ordem
    if (payload.ativo !== undefined) patch.ativo = payload.ativo

    const { error } = await supabase.from('faq_categorias').update(patch).eq('id', id)
    if (error) throw error
    this._faqUltimaFonte = 'SUPABASE'

    void this._fetchFaqSql('updateCategoria', {
      method: 'POST',
      body: { action: 'updateCategoria', id, payload }
    }).catch(() => { })
  },

  async deleteFaqCategoria(id: string): Promise<void> {
    const { error } = await supabase.from('faq_categorias').delete().eq('id', id)
    if (error) throw error
    this._faqUltimaFonte = 'SUPABASE'

    void this._fetchFaqSql('deleteCategoria', {
      method: 'POST',
      body: { action: 'deleteCategoria', id }
    }).catch(() => { })
  },

  // --- Procedimentos (Supabase principal + espelhamento silencioso SQL Server) ---
  async createFaqProcedimento(payload: {
    categoria_id: string
    titulo: string
    descricao?: string | null
    caminho_menu?: string | null
    ordem?: number
    botoes?: FaqBotao[]
    criado_por_id?: string | null
    criado_por_nome?: string | null
  }): Promise<FaqProcedimento> {
    const botoesLimpos = limparFaqBotoes(payload.botoes)
    const { data, error } = await supabase
      .from('faq_procedimentos')
      .insert({
        categoria_id: payload.categoria_id,
        titulo: payload.titulo.trim(),
        descricao: payload.descricao?.trim() || null,
        caminho_menu: payload.caminho_menu?.trim() || null,
        ordem: payload.ordem ?? 0,
        botoes: botoesLimpos,
        criado_por_id: payload.criado_por_id || null,
        criado_por_nome: payload.criado_por_nome || null,
        ativo: true
      })
      .select('*')
      .single()
    if (error) throw error
    this._faqUltimaFonte = 'SUPABASE'

    void this._fetchFaqSql('createProcedimento', {
      method: 'POST',
      body: {
        action: 'createProcedimento',
        payload: { ...payload, id: data.id, botoes: botoesLimpos }
      }
    }).catch(() => { })

    return { ...data, botoes: parseFaqBotoes(data.botoes) }
  },

  async updateFaqProcedimento(id: string, payload: {
    categoria_id?: string
    titulo?: string
    descricao?: string | null
    caminho_menu?: string | null
    ordem?: number
    ativo?: boolean
    botoes?: FaqBotao[]
  }): Promise<void> {
    const bodyPayload: any = { ...payload }
    if (payload.botoes !== undefined) {
      bodyPayload.botoes = limparFaqBotoes(payload.botoes)
    }

    const patch: any = { updated_at: new Date().toISOString() }
    if (payload.categoria_id !== undefined) patch.categoria_id = payload.categoria_id
    if (payload.titulo !== undefined) patch.titulo = payload.titulo.trim()
    if (payload.descricao !== undefined) patch.descricao = payload.descricao?.trim() || null
    if (payload.caminho_menu !== undefined) patch.caminho_menu = payload.caminho_menu?.trim() || null
    if (payload.ordem !== undefined) patch.ordem = payload.ordem
    if (payload.ativo !== undefined) patch.ativo = payload.ativo
    if (payload.botoes !== undefined) patch.botoes = bodyPayload.botoes

    const { error } = await supabase.from('faq_procedimentos').update(patch).eq('id', id)
    if (error) throw error
    this._faqUltimaFonte = 'SUPABASE'

    void this._fetchFaqSql('updateProcedimento', {
      method: 'POST',
      body: { action: 'updateProcedimento', id, payload: bodyPayload }
    }).catch(() => { })
  },

  async deleteFaqProcedimento(id: string): Promise<void> {
    const { error } = await supabase.from('faq_procedimentos').delete().eq('id', id)
    if (error) throw error
    this._faqUltimaFonte = 'SUPABASE'

    void this._fetchFaqSql('deleteProcedimento', {
      method: 'POST',
      body: { action: 'deleteProcedimento', id }
    }).catch(() => { })
  },

  // --- Passos (Supabase principal + espelhamento silencioso SQL Server) ---
  // Substitui todos os passos de um procedimento pela lista informada.
  async salvarFaqPassos(procedimentoId: string, passos: { texto: string; imagem_url: string | null }[]): Promise<void> {
    const { error: delErr } = await supabase.from('faq_passos').delete().eq('procedimento_id', procedimentoId)
    if (delErr) throw delErr
    if (passos.length > 0) {
      const rows = passos.map((p, idx) => ({
        procedimento_id: procedimentoId,
        ordem: idx + 1,
        texto: p.texto || null,
        imagem_url: p.imagem_url || null
      }))
      const { error: insErr } = await supabase.from('faq_passos').insert(rows)
      if (insErr) throw insErr
    }
    this._faqUltimaFonte = 'SUPABASE'

    void this._fetchFaqSql('salvarPassos', {
      method: 'POST',
      body: { action: 'salvarPassos', procedimentoId, passos }
    }).catch(() => { })
  },

  // Upload de imagem do passo no Supabase Storage (bucket "faq"). Retorna a URL pública.
  async uploadFaqImagem(file: File | Blob, nomeSugerido?: string): Promise<string> {
    const ext = (nomeSugerido && nomeSugerido.includes('.')) ? nomeSugerido.split('.').pop() : 'png'
    const path = `passos/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
    const { error } = await supabase.storage.from('faq').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: (file as File).type || 'image/png'
    })
    if (error) throw error
    const { data } = supabase.storage.from('faq').getPublicUrl(path)
    return data.publicUrl
  },

  // Upload de arquivo (modelo .xlsx, .pdf etc.) para o botão de download do FAQ.
  // Mesmo bucket "faq", prefixo "botoes/". Retorna a URL pública.
  async uploadFaqArquivo(file: File, nomeSugerido?: string): Promise<string> {
    const nome = nomeSugerido || (file as File).name || 'arquivo'
    const ext = nome.includes('.') ? nome.split('.').pop() : 'bin'
    const path = `botoes/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
    const { error } = await supabase.storage.from('faq').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'application/octet-stream'
    })
    if (error) throw error
    const { data } = supabase.storage.from('faq').getPublicUrl(path)
    return data.publicUrl
  },

  // ===================== Academia Mantran (vídeos de treinamento) =====================
  // Guardamos só o link do YouTube. Lança erro se a tabela ainda não existir,
  // para a tela poder orientar quem cadastra.
  async getAcademiaVideos(): Promise<AcademiaVideo[]> {
    const { data, error } = await supabase
      .from('academia_videos')
      .select('*')
      .eq('ativo', true)
      .order('ordem', { ascending: true })
      .order('titulo', { ascending: true })
    if (error) throw error
    return (data || []).map(normalizarAcademiaVideo)
  },

  async createAcademiaVideo(payload: {
    titulo: string
    descricao?: string | null
    youtube_url: string
    youtube_id: string
    ordem?: number
    modulos?: string[]
    tipos_cliente?: TipoClienteAcademia[]
    secao?: string | null
    criado_por_nome?: string | null
  }): Promise<AcademiaVideo> {
    const tiposLimpos = normalizarTiposClienteAcademia(payload.tipos_cliente)
    const base: any = {
      titulo: payload.titulo.trim(),
      descricao: payload.descricao?.trim() || null,
      youtube_url: payload.youtube_url.trim(),
      youtube_id: payload.youtube_id,
      ordem: payload.ordem ?? 0,
      criado_por_nome: payload.criado_por_nome ?? null
    }
    const comClassificacao: any = {
      ...base,
      modulos: payload.modulos ?? [],
      tipos_cliente: tiposLimpos,
      secao: payload.secao?.trim() || null
    }
    let { data, error } = await supabase.from('academia_videos').insert(comClassificacao).select('*').single()
    if (error && /tipos_cliente/i.test(error.message || '')) {
      if (tiposLimpos.length > 0) {
        throw new Error('A coluna "tipos_cliente" ainda não existe na tabela academia_videos. Execute o script SQL no Supabase primeiro.')
      }
      const { tipos_cliente: _, ...semTipos } = comClassificacao
      ; ({ data, error } = await supabase.from('academia_videos').insert(semTipos).select('*').single())
    }
    // Colunas modulos/secao ainda não criadas no banco: grava sem elas
    if (error && /modulos?|secao/i.test(error.message || '')) {
      console.warn('Colunas modulos/secao ausentes em academia_videos. Execute scripts/adicionar_modulo_secao_academia.sql')
        ; ({ data, error } = await supabase.from('academia_videos').insert(base).select('*').single())
    }
    if (error) throw error
    return normalizarAcademiaVideo(data)
  },

  async updateAcademiaVideo(id: string, payload: {
    titulo?: string
    descricao?: string | null
    youtube_url?: string
    youtube_id?: string
    ordem?: number
    modulos?: string[]
    tipos_cliente?: TipoClienteAcademia[]
    secao?: string | null
  }): Promise<void> {
    const patch: any = { updated_at: new Date().toISOString() }
    if (payload.titulo !== undefined) patch.titulo = payload.titulo.trim()
    if (payload.descricao !== undefined) patch.descricao = payload.descricao?.trim() || null
    if (payload.youtube_url !== undefined) patch.youtube_url = payload.youtube_url.trim()
    if (payload.youtube_id !== undefined) patch.youtube_id = payload.youtube_id
    if (payload.ordem !== undefined) patch.ordem = payload.ordem
    const classificacao: any = {}
    if (payload.modulos !== undefined) classificacao.modulos = payload.modulos
    if (payload.tipos_cliente !== undefined) classificacao.tipos_cliente = normalizarTiposClienteAcademia(payload.tipos_cliente)
    if (payload.secao !== undefined) classificacao.secao = payload.secao?.trim() || null
    let { error } = await supabase.from('academia_videos').update({ ...patch, ...classificacao }).eq('id', id)
    if (error && /tipos_cliente/i.test(error.message || '')) {
      if ((classificacao.tipos_cliente || []).length > 0) {
        throw new Error('A coluna "tipos_cliente" ainda não existe na tabela academia_videos. Execute o script SQL no Supabase primeiro.')
      }
      const { tipos_cliente: _, ...semTipos } = classificacao
      ; ({ error } = await supabase.from('academia_videos').update({ ...patch, ...semTipos }).eq('id', id))
    }
    // Colunas modulos/secao ainda não criadas no banco: grava sem elas
    if (error && /modulos?|secao/i.test(error.message || '')) {
      console.warn('Colunas modulos/secao ausentes em academia_videos. Execute scripts/adicionar_modulo_secao_academia.sql')
        ; ({ error } = await supabase.from('academia_videos').update(patch).eq('id', id))
    }
    if (error) throw error
  },

  // Módulos contratados e tipo(s) do cliente logado (para filtrar os vídeos da Academia).
  // Caminhos para achar o cliente:
  //  - login legado (@mantran): implantacao_id -> implantacoes.cliente_id
  //  - login por e-mail (portal): ticket_contatos.email -> empresa_id (clientes.id ou leo_empresas.id) ou nome da empresa
  // Módulos vêm da tabela `modulos` / `leo_modulos` (ativos). Cliente do tipo SHOPEE também recebe "Shopee".
  // `tiposCliente`: conjunto normalizado de 'SHOPEE' | 'NORMAL' | 'LEO'.
  // `resolvido=false` quando não foi possível identificar o cliente.
  async getModulosContratadosDoUsuario(
    user: {
      implantacao_id?: string | null
      cliente_email?: string | null
      email_corporativo?: string | null
      email_pessoal?: string | null
      login?: string | null
      nome?: string | null
    } | null
  ): Promise<{ resolvido: boolean; modulos: string[]; tiposCliente: TipoClienteAcademia[] }> {
    const clienteIds = new Set<string>()
    const leoEmpresaIds = new Set<string>()
    const extras = new Set<string>()
    const tiposCliente = new Set<TipoClienteAcademia>()
    let modulosImplantacao: string[] = []

    const extrairNomesBase = (basesRaw: any): string[] => {
      if (!basesRaw) return []
      const arr = Array.isArray(basesRaw) ? basesRaw : [basesRaw]
      return arr.map(b => String(b?.nome_base || '').trim()).filter(Boolean)
    }

    const registrarTipoRaw = (tipoRaw?: string | null, basesRaw?: any) => {
      const basesNomes = extrairNomesBase(basesRaw).map(b => b.toLowerCase())
      const t = String(tipoRaw || '').trim().toUpperCase()
      if (basesNomes.includes('dbmantranleo012') || t === 'LEO' || t === 'LEO_MADEIRAS' || t === 'LÉO') {
        tiposCliente.add('LEO')
      } else if (t === 'SHOPEE') {
        tiposCliente.add('SHOPEE')
        // Todo cliente Shopee utiliza o pacote base Shopee / E-commerce / Operação
        extras.add('Shopee')
        extras.add('E-commerce')
        extras.add('Operação')
      } else if (t) {
        tiposCliente.add('NORMAL')
      }
    }

    const emailCandidato = (
      user?.cliente_email ||
      user?.email_corporativo ||
      user?.email_pessoal ||
      (user?.login && user.login.includes('@') ? user.login : '')
    ).trim().toLowerCase()

    try {
      if (user?.implantacao_id) {
        const { data } = await supabase
          .from('implantacoes')
          .select('cliente_id, tipo_cliente, modulos_normal, bases(nome_base), clientes(tipo)')
          .eq('id', user.implantacao_id)
          .maybeSingle()
        if (data?.cliente_id) clienteIds.add(data.cliente_id)
        const cliTipo = (data as any)?.clientes?.tipo
        registrarTipoRaw(cliTipo || data?.tipo_cliente, (data as any)?.bases)
        if (Array.isArray(data?.modulos_normal)) modulosImplantacao = data.modulos_normal
      } else if (emailCandidato) {
        const { data: contatos } = await supabase
          .from('ticket_contatos')
          .select('empresa_id, empresa_nome')
          .or(`email.ilike.${emailCandidato},email_secundario.ilike.${emailCandidato}`)
        for (const ct of contatos || []) {
          if (ct.empresa_id) {
            clienteIds.add(ct.empresa_id)
            leoEmpresaIds.add(ct.empresa_id)
          } else if (ct.empresa_nome) {
            const nomeBusca = ct.empresa_nome.trim()
            const [{ data: cli }, { data: leo }] = await Promise.all([
              supabase.from('clientes').select('id').ilike('nome_empresa', nomeBusca),
              supabase.from('leo_empresas').select('id').ilike('nome_empresa', nomeBusca)
            ])
            if (cli?.length === 1) clienteIds.add(cli[0].id)
            if (leo?.length === 1) leoEmpresaIds.add(leo[0].id)
          }
        }
      } else if (user?.nome) {
        // Fallback para cliente legado sem implantacao_id nem e-mail de portal
        const nomeBusca = user.nome.trim()
        const [{ data: cli }, { data: leo }] = await Promise.all([
          supabase.from('clientes').select('id').ilike('nome_empresa', nomeBusca),
          supabase.from('leo_empresas').select('id').ilike('nome_empresa', nomeBusca)
        ])
        if (cli?.length === 1) clienteIds.add(cli[0].id)
        if (leo?.length === 1) leoEmpresaIds.add(leo[0].id)
      }
    } catch (e) {
      console.warn('Academia: não foi possível identificar o cliente:', e)
    }

    if (clienteIds.size === 0 && leoEmpresaIds.size === 0) {
      return { resolvido: false, modulos: [...extras], tiposCliente: [...tiposCliente] }
    }

    const idsCli = [...clienteIds]
    const idsLeo = [...leoEmpresaIds]
    const nomes = new Set<string>()
    let encontrouEmpresa = false

    try {
      const [modsRes, clisRes, leoEmpRes, leoModsRes] = await Promise.all([
        idsCli.length > 0 ? supabase.from('modulos').select('nome_modulo, ativo').in('cliente_id', idsCli) : Promise.resolve({ data: [] as any[] }),
        idsCli.length > 0 ? supabase.from('clientes').select('id, tipo, bases(nome_base)').in('id', idsCli) : Promise.resolve({ data: [] as any[] }),
        idsLeo.length > 0 ? supabase.from('leo_empresas').select('id').in('id', idsLeo) : Promise.resolve({ data: [] as any[] }),
        idsLeo.length > 0 ? supabase.from('leo_modulos').select('nome_modulo, ativo').in('leo_empresa_id', idsLeo) : Promise.resolve({ data: [] as any[] }),
      ])

      const clis = clisRes.data || []
      const leoEmps = leoEmpRes.data || []
      if (clis.length > 0 || leoEmps.length > 0) encontrouEmpresa = true

      ;(modsRes.data || []).forEach((m: any) => { if (m.ativo !== false && m.nome_modulo) nomes.add(String(m.nome_modulo)) })
      ;(leoModsRes.data || []).forEach((m: any) => { if (m.ativo !== false && m.nome_modulo) nomes.add(String(m.nome_modulo)) })
      clis.forEach((c: any) => registrarTipoRaw(c.tipo, c.bases))
      if (leoEmps.length > 0) tiposCliente.add('LEO')
    } catch (e) {
      console.warn('Academia: erro ao ler módulos contratados:', e)
    }

    if (!encontrouEmpresa && tiposCliente.size === 0) {
      return { resolvido: false, modulos: [...extras], tiposCliente: [] }
    }

    // Mescla extras DEPOIS de registrarTipoRaw (ex.: Shopee / E-commerce / Operação para clientes SHOPEE)
    extras.forEach(m => nomes.add(m))

    // Verifica se há módulos funcionais cadastrados (ignora flag técnica 'MantranWeb')
    const modulosFuncionais = [...nomes].filter(m => m.trim().toLowerCase() !== 'mantranweb')
    if (modulosFuncionais.length === 0) {
      if (modulosImplantacao.length > 0) {
        modulosImplantacao.forEach(m => nomes.add(String(m)))
      } else {
        // Cliente sem módulos funcionais cadastrados: garante ao menos o módulo base Operação
        nomes.add('Operação')
      }
    }

    // Se encontrou empresa em clientes mas tipo veio nulo, considera NORMAL
    if (tiposCliente.size === 0 && encontrouEmpresa) tiposCliente.add('NORMAL')

    return { resolvido: true, modulos: [...nomes], tiposCliente: [...tiposCliente] }
  },

  async deleteAcademiaVideo(id: string): Promise<void> {
    const { error } = await supabase.from('academia_videos').delete().eq('id', id)
    if (error) throw error
  },

  // Progresso de visualização por usuário (tabela academia_visualizacoes).
  // Tolerante: se a tabela ainda não existir, devolve vazio e não quebra a tela.
  async getAcademiaProgresso(usuarioChave: string): Promise<Record<string, { assistido: boolean; progresso_pct: number }>> {
    if (!usuarioChave) return {}
    try {
      const { data, error } = await supabase
        .from('academia_visualizacoes')
        .select('video_id, assistido, progresso_pct')
        .eq('usuario_chave', usuarioChave)
      if (error) {
        console.warn('Progresso da Academia indisponível (tabela academia_visualizacoes existe?):', error.message)
        return {}
      }
      const mapa: Record<string, { assistido: boolean; progresso_pct: number }> = {}
        ; (data || []).forEach((r: any) => {
          mapa[r.video_id] = { assistido: !!r.assistido, progresso_pct: Number(r.progresso_pct) || 0 }
        })
      return mapa
    } catch {
      return {}
    }
  },

  // `concluidoAgora` só deve ser true na PRIMEIRA vez que o vídeo é concluído:
  // assim a data original de conclusão é preservada nos salvamentos seguintes.
  async salvarAcademiaProgresso(p: {
    usuario_chave: string
    usuario_nome?: string | null
    video_id: string
    progresso_pct: number
    assistido: boolean
    concluidoAgora?: boolean
  }): Promise<void> {
    if (!p.usuario_chave || !p.video_id) return
    try {
      const row: any = {
        usuario_chave: p.usuario_chave,
        usuario_nome: p.usuario_nome ?? null,
        video_id: p.video_id,
        progresso_pct: Math.max(0, Math.min(100, Math.round(p.progresso_pct))),
        assistido: p.assistido,
        ultima_vez: new Date().toISOString()
      }
      if (p.concluidoAgora) row.concluido_em = new Date().toISOString()
      const { error } = await supabase
        .from('academia_visualizacoes')
        .upsert(row, { onConflict: 'usuario_chave,video_id' })
      if (error) console.warn('Não foi possível salvar o progresso da Academia:', error.message)
    } catch (e) {
      console.warn('Não foi possível salvar o progresso da Academia:', e)
    }
  },

  // --- Vínculos Diretos entre Empresas do mesmo Cliente/Grupo ---
  async getEmpresaVinculos(): Promise<EmpresaVinculoItem[]> {
    try {
      const { data, error } = await supabase
        .from('empresa_vinculos')
        .select('*')
      if (error) {
        return getLocalEmpresaVinculos()
      }
      saveLocalEmpresaVinculos(data || [])
      return data || []
    } catch {
      return getLocalEmpresaVinculos()
    }
  },

  async salvarEmpresaVinculos(
    empresa: { chave: string; nome: string; origem: 'cliente' | 'leo' },
    vinculadas: { chave: string; nome: string; origem: 'cliente' | 'leo' }[]
  ): Promise<{ sucesso: boolean; banco: boolean }> {
    const local = getLocalEmpresaVinculos()
    const todosAlvos = [empresa, ...vinculadas]

    // Se não há vinculadas, remove a empresa do seu vínculo
    if (vinculadas.length === 0) {
      const itemAtual = local.find(i => i.empresa_chave === empresa.chave)
      let novoLocal = local.filter(i => i.empresa_chave !== empresa.chave)
      if (itemAtual) {
        const restantes = novoLocal.filter(i => i.grupo_id === itemAtual.grupo_id)
        if (restantes.length <= 1) {
          novoLocal = novoLocal.filter(i => i.grupo_id !== itemAtual.grupo_id)
        }
      }
      saveLocalEmpresaVinculos(novoLocal)

      try {
        if (itemAtual) {
          await supabase.from('empresa_vinculos').delete().eq('empresa_chave', empresa.chave)
          const { data: noGrupo } = await supabase.from('empresa_vinculos').select('id').eq('grupo_id', itemAtual.grupo_id)
          if (noGrupo && noGrupo.length <= 1) {
            await supabase.from('empresa_vinculos').delete().eq('grupo_id', itemAtual.grupo_id)
          }
          return { sucesso: true, banco: true }
        }
      } catch {
        return { sucesso: true, banco: false }
      }
      return { sucesso: true, banco: true }
    }

    // Identifica o grupoId a ser usado
    const chavesTodos = new Set(todosAlvos.map(t => t.chave))
    const existentesNoGrupo = local.filter(i => chavesTodos.has(i.empresa_chave))
    const grupoId = existentesNoGrupo[0]?.grupo_id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : ('grp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)))

    const itemAtual = local.find(i => i.empresa_chave === empresa.chave)
    const antigoGrupoId = itemAtual?.grupo_id

    let novoLocal = local.filter(i => {
      if (antigoGrupoId && i.grupo_id === antigoGrupoId && !chavesTodos.has(i.empresa_chave)) {
        return false
      }
      return !chavesTodos.has(i.empresa_chave)
    })

    const novosItens: EmpresaVinculoItem[] = todosAlvos.map(t => ({
      grupo_id: grupoId,
      empresa_chave: t.chave,
      empresa_nome: t.nome,
      origem: t.origem
    }))

    novoLocal.push(...novosItens)
    saveLocalEmpresaVinculos(novoLocal)

    try {
      if (antigoGrupoId && antigoGrupoId !== grupoId) {
        await supabase.from('empresa_vinculos').delete().eq('grupo_id', antigoGrupoId)
      }

      const chavesArray = Array.from(chavesTodos)
      await supabase.from('empresa_vinculos').delete().in('empresa_chave', chavesArray)
      const { error: errInsert } = await supabase.from('empresa_vinculos').insert(
        novosItens.map(i => ({
          grupo_id: i.grupo_id,
          empresa_chave: i.empresa_chave,
          empresa_nome: i.empresa_nome,
          origem: i.origem
        }))
      )
      if (errInsert) {
        return { sucesso: true, banco: false }
      }
      return { sucesso: true, banco: true }
    } catch {
      return { sucesso: true, banco: false }
    }
  },

  async desvincularEmpresa(empresaChave: string): Promise<boolean> {
    const local = getLocalEmpresaVinculos()
    const item = local.find(i => i.empresa_chave === empresaChave)
    if (!item) return true

    let novoLocal = local.filter(i => i.empresa_chave !== empresaChave)
    const restantes = novoLocal.filter(i => i.grupo_id === item.grupo_id)
    if (restantes.length <= 1) {
      novoLocal = novoLocal.filter(i => i.grupo_id !== item.grupo_id)
    }
    saveLocalEmpresaVinculos(novoLocal)

    try {
      await supabase.from('empresa_vinculos').delete().eq('empresa_chave', empresaChave)
      if (restantes.length <= 1) {
        await supabase.from('empresa_vinculos').delete().eq('grupo_id', item.grupo_id)
      }
    } catch { }
    return true
  }
}

export type TipoClienteAcademia = 'SHOPEE' | 'NORMAL' | 'LEO'

function normalizarTiposClienteAcademia(raw: unknown): TipoClienteAcademia[] {
  let arr: unknown = raw
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr) } catch { arr = [] }
  }
  if (!Array.isArray(arr)) return []
  const set = new Set<TipoClienteAcademia>()
  for (const item of arr) {
    const v = String(item || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()
    if (v === 'SHOPEE') set.add('SHOPEE')
    else if (v === 'NORMAL' || v === 'NORMAIS') set.add('NORMAL')
    else if (v === 'LEO' || v === 'LEO_MADEIRAS') set.add('LEO')
  }
  return Array.from(set)
}

// `modulos` e `tipos_cliente` vêm como array (Supabase/jsonb) ou como texto JSON (SQL Server). Padroniza em array.
function normalizarAcademiaVideo(row: any): AcademiaVideo {
  let mods: unknown = row?.modulos
  if (typeof mods === 'string') {
    try { mods = JSON.parse(mods) } catch { mods = [] }
  }
  const lista = Array.isArray(mods)
    ? mods.filter((m): m is string => typeof m === 'string' && m.trim() !== '').map(m => m.trim())
    : []
  const tipos = normalizarTiposClienteAcademia(row?.tipos_cliente)
  return { ...row, modulos: lista, tipos_cliente: tipos } as AcademiaVideo
}

export interface BaseCnpj {
  id: string
  nome_base: string
  cnpj: string
  agency_id?: string | null
  ativo?: boolean
  created_at?: string
  updated_at?: string
}

export interface AcademiaVideo {
  id: string
  titulo: string
  descricao?: string | null
  youtube_url: string
  youtube_id: string
  ordem: number
  modulos?: string[]
  tipos_cliente?: TipoClienteAcademia[]
  secao?: string | null
  ativo?: boolean
  criado_por_nome?: string | null
  created_at?: string
  updated_at?: string
}

export interface FaqPasso {
  id?: string
  procedimento_id?: string
  ordem: number
  texto: string | null
  imagem_url: string | null
  created_at?: string
}

// Acesso de um contato ao portal do cliente (ver api.getAcessosPortal)
export interface AcessoPortal {
  estado: 'ativo' | 'pendente' | 'inativo'
  origem: string | null       // 'autocadastro' | 'convite' | null
  ativadoEm: string | null    // data do cadastro (confirmação do e-mail / criação da senha)
  criadoEm: string | null
}

// Botão de download configurável no procedimento (ex.: "Baixar Planilha Modelo")
export interface FaqBotao {
  label: string            // texto do botão
  url: string              // URL do arquivo (Supabase Storage) ou link externo
  filename?: string | null // nome sugerido ao baixar (quando for arquivo)
}

// `botoes` vem como array (jsonb) ou texto JSON (SQL Server). Padroniza em array seguro.
function parseFaqBotoes(raw: any): FaqBotao[] {
  let v = raw
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { v = [] } }
  if (!Array.isArray(v)) return []
  return v
    .filter((b: any) => b && typeof b.url === 'string' && b.url.trim() && typeof b.label === 'string')
    .map((b: any) => ({ label: String(b.label).trim(), url: String(b.url).trim(), filename: b.filename ? String(b.filename) : null }))
}

// Normaliza antes de gravar: descarta botões sem label ou sem url.
function limparFaqBotoes(botoes?: FaqBotao[]): FaqBotao[] {
  return (botoes || [])
    .map(b => ({ label: (b.label || '').trim(), url: (b.url || '').trim(), filename: b.filename?.trim() || null }))
    .filter(b => b.label && b.url)
}

export interface FaqProcedimento {
  id: string
  categoria_id: string
  titulo: string
  descricao?: string | null
  caminho_menu?: string | null
  ordem: number
  ativo?: boolean
  botoes?: FaqBotao[]
  criado_por_id?: string | null
  criado_por_nome?: string | null
  passos?: FaqPasso[]
  created_at?: string
  updated_at?: string
}

export interface FaqCategoria {
  id: string
  nome: string
  modulo?: string | null
  ordem: number
  ativo?: boolean
  procedimentos?: FaqProcedimento[]
  created_at?: string
  updated_at?: string
}

export interface ConvidadoCalendario {
  id: string
  evento_id: string
  usuario_id: string
  usuario_nome?: string | null
  usuario_email?: string | null
  status: 'pendente' | 'aceito' | 'recusado' | 'talvez'
  organizador: boolean
  antecedencia_min: number
  created_at?: string
}

export interface EventoCalendario {
  id: string
  titulo: string
  descricao?: string | null
  local?: string | null
  tipo: 'treinamento' | 'validacao' | 'reuniao' | 'tarefa' | 'outro' | string
  cor?: string | null
  inicio: string
  fim?: string | null
  dia_inteiro: boolean
  criado_por_id?: string | null
  criado_por_nome?: string | null
  convidados?: ConvidadoCalendario[]
  created_at?: string
  updated_at?: string
}

export interface TicketContato {
  id: string
  nome: string
  email?: string | null
  email_secundario?: string | null
  telefone_comercial?: string | null
  celular?: string | null
  cargo?: string | null
  empresa_id?: string | null
  empresa_nome?: string | null
  grupo_id?: string | null
  ve_todos_empresa: boolean
  foto_url?: string | null
  ativo?: boolean
  created_at?: string
  updated_at?: string
}

export interface ConfigEmail {
  id: string
  smtp_host?: string | null
  smtp_porta?: number | null
  smtp_seguranca?: 'STARTTLS' | 'SSL' | 'NENHUMA' | null
  smtp_usuario?: string | null
  smtp_senha?: string | null
  remetente_nome?: string | null
  remetente_email?: string | null
  entrada_protocolo?: 'IMAP' | 'POP' | null
  entrada_host?: string | null
  entrada_porta?: number | null
  entrada_ssl?: boolean | null
  ativo?: boolean
  // Threads automáticas: destinos dos disparos por tipo de chamado
  email_customizacao?: string | null
  email_suporte_estendido?: string | null
  updated_at?: string
}

export interface TicketCustomizacaoItem {
  id: string
  nome: string
  quantidade: number
}

export interface Ticket {
  id: string
  numero: number
  titulo: string
  descricao?: string | null
  cliente_id?: string | null
  cliente_nome?: string | null
  cliente_email?: string | null
  cliente_cc?: string | null
  cliente_telefone?: string | null
  agente_id?: string | null
  agente_nome?: string | null
  status: string
  prioridade: string
  tipo?: string | null
  origem: string
  lido: boolean
  // Cadastros auxiliares
  tipo_id?: string | null
  classificacao_id?: string | null
  grupo_id?: string | null
  departamento_id?: string | null
  tecnico_id?: string | null
  tecnico_nome?: string | null
  tags?: string | null
  contato_id?: string | null
  created_at?: string
  updated_at?: string
  primeira_resposta_at?: string | null
  resolvido_at?: string | null
  fechado_at?: string | null
  fechado_por_id?: string | null
  fechado_por_nome?: string | null
  data_implantacao?: string | null
  customizacoes_itens?: TicketCustomizacaoItem[] | null
}

export interface TicketHistorico {
  id: string
  ticket_id: string
  tipo: 'agente' | 'tecnico' | 'status' | 'fechamento'
  descricao: string
  usuario_id?: string | null
  usuario_nome?: string | null
  created_at?: string
}

export interface TicketCadastro {
  id: string
  nome: string
  ativo?: boolean
  created_at?: string
}

export interface TicketMensagem {
  id: string
  ticket_id: string
  tipo: 'resposta' | 'anotacao' | 'cliente'
  conteudo: string
  autor_id?: string | null
  autor_nome?: string | null
  autor_tipo: 'agente' | 'cliente'
  para?: string | null
  cc?: string | null
  created_at?: string
}

export interface TicketAnexo {
  id: string
  ticket_id: string
  mensagem_id?: string | null
  arquivo_nome: string
  arquivo_tipo?: string | null
  arquivo_url: string
  tamanho_bytes?: number | null
  created_at?: string
}

export interface UsuarioSistema {
  id: string
  nome: string
  login: string
  senha?: string
  perfil: string
  ativo: boolean
  e_tecnico?: boolean
  meta_semanal?: number
  foto_url?: string | null
  data_nascimento?: string | null
  data_admissao?: string | null
  email_corporativo?: string | null
  email_pessoal?: string | null
  cargo?: string | null
  telefone_empresarial?: string | null
  telefone_particular?: string | null
  tipo_vinculo?: 'CLT' | 'CNPJ'
  registra_ponto?: boolean
  created_at?: string
}

export interface SolicitacaoDayOff {
  id: string
  usuario_id: string
  usuario_nome: string
  ano_vigencia: number
  data_nascimento: string // YYYY-MM-DD
  data_solicitada: string // YYYY-MM-DD
  status: 'Pendente' | 'Aprovado' | 'Reprovado'
  observacoes?: string | null
  resposta_rh?: string | null
  aprovado_por?: string | null
  created_at?: string
  updated_at?: string
}

export type TipoPonto =
  | 'inicio_expediente'
  | 'pausa_almoco'
  | 'retorno_almoco'
  | 'fim_expediente'

export interface RegistroPonto {
  id: string
  usuario_id: string
  usuario_nome: string
  tipo: TipoPonto
  data_hora: string // ISO timestamp do momento do registro
  data: string // YYYY-MM-DD (facilita filtro por dia)
  observacoes?: string | null
  created_at?: string
  updated_at?: string
}

export interface JornadaTrabalho {
  id: string
  usuario_id: string
  usuario_nome: string
  segunda: boolean
  terca: boolean
  quarta: boolean
  quinta: boolean
  sexta: boolean
  sabado: boolean
  domingo: boolean
  hora_entrada: string // 'HH:MM'
  hora_saida: string // 'HH:MM'
  almoco_inicio?: string | null // 'HH:MM'
  almoco_fim?: string | null // 'HH:MM'
  observacoes?: string | null
  created_at?: string
  updated_at?: string
}

export interface OportunidadeComercial {
  id: string
  nome_empresa: string
  nome_contato?: string
  telefone?: string
  email?: string
  estagio: 'lead' | 'apresentacao' | 'proposta' | 'negociacao' | 'ganho' | 'perdido'
  valor_setup?: number
  valor_mensalidade?: number
  tipo_cliente?: 'NORMAL' | 'SHOPEE'
  volume_estimado_cte?: number
  qtd_usuarios?: number
  modulos_interesse?: string[]
  origem_lead?: string
  vendedor_id?: string | null
  vendedor_nome?: string | null
  motivo_perda?: string | null
  tms_atual?: string | null
  observacoes?: string | null
  data_previsao_fechamento?: string | null
  implantacao_id?: string | null
  created_at?: string
  updated_at?: string
}

export interface MetaComercial {
  id: string
  mes_ano: string
  vendedor_id?: string | null
  vendedor_nome?: string | null
  meta_mrr?: number
  meta_setup?: number
  meta_qtd_fechamentos?: number
  created_at?: string
}

export interface SolicitacaoFerias {
  id: string
  usuario_id: string
  usuario_nome: string
  ano_vigencia: number
  quinzena_1_inicio: string
  quinzena_1_fim: string
  quinzena_1_dias: number
  quinzena_2_inicio?: string | null
  quinzena_2_fim?: string | null
  quinzena_2_dias?: number | null
  status: 'Pendente' | 'Aprovado' | 'Reprovado'
  observacoes?: string | null
  resposta_rh?: string | null
  aprovado_por?: string | null
  created_at?: string
  updated_at?: string
}

export interface FaltaAtestado {
  id: string
  usuario_id: string
  usuario_nome: string
  data_falta_inicio: string
  data_falta_fim: string
  dias_afastamento: number
  motivo: string
  descricao?: string | null
  possui_atestado: boolean
  arquivo_atestado_nome?: string | null
  arquivo_atestado_url?: string | null
  arquivo_atestado_tipo?: string | null
  status: 'Pendente' | 'Abonado / Aprovado' | 'Em Análise' | 'Recusado'
  observacoes_rh?: string | null
  aprovado_por?: string | null
  created_at?: string
  updated_at?: string
}

export interface EscalaHomeOffice {
  id: string
  usuario_id: string
  usuario_nome: string
  modalidade: 'Híbrido' | '100% Presencial' | '100% Remoto'
  segunda: boolean
  terca: boolean
  quarta: boolean
  quinta: boolean
  sexta: boolean
  sabado: boolean
  observacoes?: string | null
  created_at?: string
  updated_at?: string
}

export interface PlantaoTecnico {
  id: string
  tecnico_id: string
  tecnico_nome: string
  data_inicio: string // Sábado
  data_fim: string    // Domingo
  status_pagamento: 'Pendente' | 'Aprovado' | 'Pago'
  valor_plantao?: number | null
  observacoes?: string | null
  registrado_por?: string | null
  created_at?: string
  updated_at?: string
}

export interface EmpresaVinculoItem {
  id?: string
  grupo_id: string
  empresa_chave: string
  empresa_nome: string
  origem: 'cliente' | 'leo'
  created_at?: string
}

const STORAGE_KEY_EMPRESA_VINCULOS = '@Mantran:empresa_vinculos'

function getLocalEmpresaVinculos(): EmpresaVinculoItem[] {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_EMPRESA_VINCULOS) : null
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

function saveLocalEmpresaVinculos(items: EmpresaVinculoItem[]) {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_EMPRESA_VINCULOS, JSON.stringify(items))
    }
  } catch { }
}

export interface EscalaFimAno {
  id: string
  ano: number
  usuario_id: string
  usuario_nome: string
  turma: 'natal' | 'ano_novo'
  regime: string
  dias_trabalhados: number
  dias_folga: number
  valor_vr_diario: number
  total_vr: number
  observacoes?: string | null
  atualizado_por?: string | null
  created_at?: string
  updated_at?: string
}

export interface ConfigEscalaFimAno {
  ano: number
  data_natal_inicio: string
  data_natal_fim: string
  data_ano_novo_inicio: string
  data_ano_novo_fim: string
  dias_uteis_mes: number
  dias_home_office_recesso: number
  dias_folga_recesso: number
  valor_vr_diario_padrao: number
}










