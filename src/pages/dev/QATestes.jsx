import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppShell from "./components/AppShell";
import { apiGet, apiPost, apiPatch, apiDelete, criarNotificacao } from "./services/api";
import { useAuth } from "./contexts/AuthContext";
import {
  CheckCircle2,
  XCircle,
  Clock,
  HelpCircle,
  PlusCircle,
  Trash2,
  Edit3,
  AlertTriangle,
  RotateCcw,
  Search,
  User,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Copy,
  Check,
  Camera,
  Image as ImageIcon,
  Maximize2,
  X,
  FlaskConical,
  Layers,
  Code2,
  ArrowRightLeft
} from "lucide-react";

// Função para processar e comprimir imagem do print
function processarImagem(file, callback) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let width = img.width;
      let height = img.height;
      const MAX_WIDTH = 1200;
      const MAX_HEIGHT = 1200;

      if (width > height) {
        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }
      } else {
        if (height > MAX_HEIGHT) {
          width = Math.round((width * MAX_HEIGHT) / height);
          height = MAX_HEIGHT;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
      callback(dataUrl);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// Extrai array de imagens do cenário (com suporte a JSON array ou string legada)
export function getImagensCenario(cenario) {
  if (!cenario || !cenario.evidencia_imagem) return [];
  if (Array.isArray(cenario.evidencia_imagem)) return cenario.evidencia_imagem;
  try {
    const parsed = JSON.parse(cenario.evidencia_imagem);
    if (Array.isArray(parsed)) return parsed.filter(Boolean);
    if (typeof parsed === "string" && parsed.trim()) return [parsed];
  } catch {
    if (typeof cenario.evidencia_imagem === "string" && cenario.evidencia_imagem.trim()) {
      return [cenario.evidencia_imagem];
    }
  }
  return [];
}

// Prints anexados pelo técnico na correção (coluna evidencia_correcao).
function getImagensCorrecaoLocal(cenario) {
  if (!cenario || !cenario.evidencia_correcao) return [];
  if (Array.isArray(cenario.evidencia_correcao)) return cenario.evidencia_correcao;
  try {
    const parsed = JSON.parse(cenario.evidencia_correcao);
    if (Array.isArray(parsed)) return parsed.filter(Boolean);
    if (typeof parsed === "string" && parsed.trim()) return [parsed];
  } catch {
    if (typeof cenario.evidencia_correcao === "string" && cenario.evidencia_correcao.trim()) {
      return [cenario.evidencia_correcao];
    }
  }
  return [];
}

// Formata data YYYY-MM-DD ou ISO timestamp de forma compacta (dd/mm/aaaa ou dd/mm/aaaa hh:mm)
function formatarDataCurta(valor, incluirHora = true) {
  if (!valor) return null;
  const s = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [ano, mes, dia] = s.split("-");
    return `${dia}/${mes}/${ano}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  const dataStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  if (!incluirHora) return dataStr;
  return `${dataStr} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toTimestampMs(valor) {
  if (!valor) return 0;
  const s = String(valor).trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

export default function QATestes() {
  const { user } = useAuth();
  const isAdmin = (user?.perfil || "").trim().toLowerCase() === "administrador";

  const [telas, setTelas] = useState([]);
  const [cenarios, setCenarios] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [notifsQa, setNotifsQa] = useState([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");
  const [tableMissing, setTableMissing] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Filtros
  const [buscaTela, setBuscaTela] = useState("");
  const [buscaTecnico, setBuscaTecnico] = useState("");
  const [filtroModulo, setFiltroModulo] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("TODOS");
  const [apenasMinhasHomologacoes, setApenasMinhasHomologacoes] = useState(false);
  const [apenasMinhasTelasTecnico, setApenasMinhasTelasTecnico] = useState(false);

  // Tela selecionada / expandida
  const [telaExpandida, setTelaExpandida] = useState(null);

  // Cenários expandidos na visão de detalhe (Set de ids). Retraídos por padrão.
  const [cenariosExpandidos, setCenariosExpandidos] = useState(() => new Set());
  const toggleCenario = (id) =>
    setCenariosExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  // Prioridade de ordenação dos cenários: PENDENTE < ERRO < CORRIGIDO < OK
  const ordemStatusCenario = (s) => {
    const v = (s || "").toUpperCase();
    if (v === "PENDENTE") return 0;
    if (v === "ERRO") return 1;
    if (v === "CORRIGIDO") return 2;
    if (v === "OK") return 3;
    return 4;
  };

  // Modal de Adicionar/Editar Cenário
  const [modalCenario, setModalCenario] = useState(null); // { tela, cenarioId, titulo, descricao, tecnico_id, tecnico_nome }
  const [tituloCenario, setTituloCenario] = useState("");
  const [descricaoCenario, setDescricaoCenario] = useState("");
  const [salvandoCenario, setSalvandoCenario] = useState(false);
  const [salvandoCrud, setSalvandoCrud] = useState(false);

  // Modal de Registro de Erro pelo QA
  const [modalErro, setModalErro] = useState(null); // { cenario, erroTexto, imagens }
  const [textoErro, setTextoErro] = useState("");
  const [imagensErro, setImagensErro] = useState([]); // array de data URLs
  const [salvandoErro, setSalvandoErro] = useState(false);

  // Modal de Visualização de Imagem em Tamanho Real (Lightbox com suporte a galeria)
  const [modalZoomImagem, setModalZoomImagem] = useState(null); // { imagens: [], index: 0 }

  // Modal de Transferência de Tela entre Técnicos (somente Administrador)
  const [modalTransferir, setModalTransferir] = useState(null); // telaObj
  const [novoTecnicoId, setNovoTecnicoId] = useState("");
  const [motivoTransferencia, setMotivoTransferencia] = useState("");
  const [transferindo, setTransferindo] = useState(false);

  const tecnicosDisponiveis = useMemo(() => {
    return (usuarios || []).filter((u) => {
      const perfil = (u.perfil || "").trim().toLowerCase();
      if (perfil === "cliente") return false;
      return u.e_tecnico === true || perfil.includes("tecnico");
    });
  }, [usuarios]);

  // Lista para o filtro de técnicos: técnicos ativos da empresa + eventuais ex-técnicos
  // que ainda constam como autores de telas finalizadas (ex.: Diego), nunca empresas/clientes.
  const opcoesFiltroTecnicos = useMemo(() => {
    const nomes = new Map(); // lower -> { key, id?, nome }
    for (const u of tecnicosDisponiveis) {
      if (!u.nome) continue;
      nomes.set(u.nome.trim().toLowerCase(), { key: u.id, id: u.id, nome: u.nome.trim() });
    }
    const idsAtivos = new Set(tecnicosDisponiveis.map((u) => u.id));
    for (const t of telas || []) {
      for (const tb of t.tabelas || []) {
        if (tb.tecnico_id && idsAtivos.has(tb.tecnico_id)) continue;
        const nome = (tb.tecnico_nome || "").trim();
        if (!nome || nome.toLowerCase() === "sem técnico") continue;
        const lower = nome.toLowerCase();
        if (!nomes.has(lower)) {
          nomes.set(lower, { key: `hist_${lower}`, id: tb.tecnico_id || null, nome });
        }
      }
    }
    return Array.from(nomes.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [tecnicosDisponiveis, telas]);

  function abrirModalTransferir(telaObj, e) {
    if (e) e.stopPropagation();
    if (!isAdmin) return;
    setModalTransferir(telaObj);
    setNovoTecnicoId("");
    setMotivoTransferencia("");
  }

  async function confirmarTransferencia() {
    if (!modalTransferir || !novoTecnicoId) {
      alert("Selecione o novo técnico responsável pela tela.");
      return;
    }
    const novoTec = (usuarios || []).find((u) => u.id === novoTecnicoId);
    if (!novoTec) {
      alert("Técnico selecionado não encontrado.");
      return;
    }

    const nomeTela = modalTransferir.tela;
    const tecnicoAnterior = modalTransferir.tecnico || "Sem Técnico";

    if (
      modalTransferir.tecnicos_ids?.length === 1 &&
      modalTransferir.tecnicos_ids[0] === novoTec.id
    ) {
      alert(`A tela "${nomeTela}" já está atribuída para ${novoTec.nome}.`);
      return;
    }

    setTransferindo(true);
    try {
      const agora = new Date().toISOString();

      // 1. Atualiza todos os registros da tela em controle_api
      const idsControle = (modalTransferir.tabelas || []).map((tb) => tb.id).filter(Boolean);
      for (const cid of idsControle) {
        await apiPatch(`/rest/v1/controle_api?id=eq.${encodeURIComponent(cid)}`, {
          tecnico_id: novoTec.id,
          tecnico_nome: novoTec.nome,
          updated_at: agora
        });
      }

      // 2. Atualiza todos os cenários de QA desta tela (sem alterar updated_at para manter a data real dos testes)
      const cenariosDaTela = (cenarios || []).filter((c) => c.tela === nomeTela);
      if (cenariosDaTela.length > 0) {
        await apiPatch(`/rest/v1/qa_cenarios?tela=eq.${encodeURIComponent(nomeTela)}`, {
          tecnico_id: novoTec.id,
          tecnico_nome: novoTec.nome
        });
      }

      // 3. Notifica o novo técnico responsável
      try {
        const qtdErros = cenariosDaTela.filter((c) => c.status === "ERRO").length;
        const adminNome = user?.nome || user?.login || "Administrador";
        const sufixoErros =
          qtdErros > 0
            ? ` Atenção: há ${qtdErros} cenário(s) reprovado(s) aguardando correção.`
            : "";
        const sufixoMotivo = motivoTransferencia.trim()
          ? ` Motivo: ${motivoTransferencia.trim()}`
          : "";

        await criarNotificacao({
          titulo: `🔄 Tela Transferida para Você: ${nomeTela}`,
          mensagem: `${adminNome} transferiu a tela "${nomeTela}" (antes com ${tecnicoAnterior}) para você.${sufixoErros}${sufixoMotivo}`,
          tipo: "qa_transferido",
          destinatario_usuario_id: novoTec.id,
          dados_extras: {
            modulo: "qa",
            acao: "transferencia",
            tela: nomeTela,
            tecnico_anterior: tecnicoAnterior,
            tecnico_id: novoTec.id,
            tecnico_nome: novoTec.nome,
            transferido_por: adminNome,
            motivo: motivoTransferencia.trim() || null,
            erros_pendentes: qtdErros
          }
        });
      } catch (notifErr) {
        console.warn("[QA Testes] Aviso ao notificar transferência de tela:", notifErr);
      }

      setModalTransferir(null);
      setNovoTecnicoId("");
      setMotivoTransferencia("");
      await carregar();
    } catch (err) {
      alert("Erro ao transferir tela: " + (err?.message || String(err)));
    } finally {
      setTransferindo(false);
    }
  }

  // Escuta colar (Ctrl+V) global na tela quando o modal de erro estiver aberto
  useEffect(() => {
    if (!modalErro) return;

    const handleGlobalPaste = (e) => {
      const items = (e.clipboardData || window.clipboardData)?.items;
      if (items) {
        for (let item of items) {
          if (item.type && item.type.indexOf("image") === 0) {
            const file = item.getAsFile();
            processarImagem(file, (dataUrl) => {
              setImagensErro((prev) => [...prev, dataUrl]);
            });
            break;
          }
        }
      }
    };

    window.addEventListener("paste", handleGlobalPaste);
    return () => window.removeEventListener("paste", handleGlobalPaste);
  }, [modalErro]);

  async function colarDoClipboard() {
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imageTypes = item.types.filter((type) => type.startsWith("image/"));
          if (imageTypes.length > 0) {
            const blob = await item.getType(imageTypes[0]);
            processarImagem(blob, (dataUrl) => {
              setImagensErro((prev) => [...prev, dataUrl]);
            });
            return;
          }
        }
        alert("Nenhuma imagem encontrada na área de transferência. Tire o print (PrintScreen ou Win+Shift+S) e tente novamente.");
      } else {
        alert("Pressione Ctrl+V no teclado para colar o print.");
      }
    } catch (err) {
      alert("Para colar, basta pressionar Ctrl+V no teclado.");
    }
  }

  async function carregar() {
    try {
      setErro("");
      setLoading(true);

      const [dataTarefas, dataUsuarios, dataNotifsQa] = await Promise.all([
        apiGet(
          `/rest/v1/controle_api?select=id,tela,nome_tabela,tipo_tabela,nivel_api,modulo,tecnico_id,tecnico_nome,endpoints,data_fim_real,updated_at&status_api=eq.Finalizado&status_teste=eq.Finalizado&status_documentacao=eq.Finalizado`
        ),
        apiGet("/rest/v1/usuario?select=id,nome,login,perfil,e_tecnico,ativo&ativo=eq.true&order=nome.asc").catch(() => []),
        apiGet(
          "/rest/v1/notificacoes?tipo=in.(qa_corrigido,qa_reprovado,qa_aprovado)&select=tipo,created_at,dados_extras&order=created_at.desc&limit=500"
        ).catch(() => [])
      ]);

      // Buscar cenários de QA
      let dataCenarios = [];
      try {
        dataCenarios = await apiGet("/rest/v1/qa_cenarios?select=*&order=created_at.asc");
        setTableMissing(false);
      } catch (err) {
        console.warn("Tabela qa_cenarios ainda não existe no Supabase:", err);
        setTableMissing(true);
      }

      setUsuarios(dataUsuarios || []);
      setCenarios(dataCenarios || []);
      setNotifsQa(dataNotifsQa || []);

      const usuarioNomePorId = new Map(
        (dataUsuarios || []).map((u) => [u.id, u.nome])
      );

      // Cada tela finalizada (fora Arquitetura) é listada individualmente — nunca aglutina duas telas distintas como uma só
      const mapaTelas = {};
      for (const t of dataTarefas || []) {
        if ((t.tipo_tabela || "").trim().toLowerCase() === "arquitetura") continue;
        let nomeTela = (t.tela || "").trim() || (t.nome_tabela || "").trim();
        if (!nomeTela) continue;
        // Se outro registro distinto já usou o mesmo nome de tela, separa usando nome_tabela (evita contar 2 telas como 1)
        if (mapaTelas[nomeTela] && (t.nome_tabela || "").trim() && (t.nome_tabela || "").trim() !== nomeTela) {
          nomeTela = (t.nome_tabela || "").trim();
        }
        const nomeTecResolvido = (t.tecnico_id && usuarioNomePorId.get(t.tecnico_id)) || t.tecnico_nome;
        if (!mapaTelas[nomeTela]) {
          mapaTelas[nomeTela] = {
            tela: nomeTela,
            modulo: t.modulo || "Geral",
            tabelas: [],
            tecnico_id: t.tecnico_id,
            tecnico_nome: nomeTecResolvido,
            tecnicos: new Set(),
            tecnicos_ids: new Set(),
            endpoints: new Set(),
            data_fim_real: null
          };
        }

        mapaTelas[nomeTela].tabelas.push(t);
        if (nomeTecResolvido) mapaTelas[nomeTela].tecnicos.add(nomeTecResolvido);
        if (t.tecnico_id) mapaTelas[nomeTela].tecnicos_ids.add(t.tecnico_id);
        if (t.tecnico_id && !mapaTelas[nomeTela].tecnico_id) mapaTelas[nomeTela].tecnico_id = t.tecnico_id;
        if (nomeTecResolvido && !mapaTelas[nomeTela].tecnico_nome) mapaTelas[nomeTela].tecnico_nome = nomeTecResolvido;
        if (t.data_fim_real) {
          if (!mapaTelas[nomeTela].data_fim_real || toTimestampMs(t.data_fim_real) > toTimestampMs(mapaTelas[nomeTela].data_fim_real)) {
            mapaTelas[nomeTela].data_fim_real = t.data_fim_real;
          }
        }

        if (Array.isArray(t.endpoints)) {
          t.endpoints.forEach((ep) => ep && ep.trim() && mapaTelas[nomeTela].endpoints.add(ep.trim()));
        }
      }

      const listaAgrupada = Object.values(mapaTelas).map((item) => ({
        ...item,
        tecnico: Array.from(item.tecnicos).join(", ") || item.tecnico_nome || "Sem Técnico",
        tecnicos_ids: Array.from(item.tecnicos_ids),
        endpoints: Array.from(item.endpoints)
      }));

      setTelas(listaAgrupada);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  // Link direto vindo do sino de notificações: /dev/qa?tela=NOME[&cenario=ID]
  // Abre o DETALHE da tela em questão (e expande o cenário apontado), em vez de só a lista geral.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const nomeTelaParam = searchParams.get("tela");
    if (!nomeTelaParam || loading) return;

    const norm = (s) => String(s || "").trim().toLowerCase();
    const alvo = telas.find((t) => t.tela === nomeTelaParam) || telas.find((t) => norm(t.tela) === norm(nomeTelaParam));

    if (alvo) {
      setTelaExpandida(alvo.tela);
      const cenarioParam = searchParams.get("cenario");
      if (cenarioParam) {
        const c = (cenarios || []).find((x) => String(x.id) === cenarioParam);
        if (c) {
          setCenariosExpandidos((prev) => {
            const next = new Set(prev);
            next.add(c.id);
            return next;
          });
        }
      }
    } else {
      // Tela não está na lista (ex.: ainda não finalizada): deixa a lista já filtrada pelo nome
      setBuscaTela(nomeTelaParam);
    }
    // Limpa o parâmetro para não reabrir ao voltar para a lista
    setSearchParams({}, { replace: true });
  }, [searchParams, loading, telas, cenarios]);

  // Default: se o usuário logado for Técnico e tiver telas dele, já traz filtrado apenas as dele.
  // Se for QA e tiver homologações dele, traz filtrado apenas as dele.
  const [defaultFiltroAplicado, setDefaultFiltroAplicado] = useState(false);
  useEffect(() => {
    if (defaultFiltroAplicado) return;
    if (loading || !user) return;
    if (telas.length === 0) return;

    const isPerfilTecnico = (user.perfil || "").toLowerCase().includes("tecnico");

    if (isPerfilTecnico) {
      const temTelasMinhas = telas.some((t) => souOTecnicoDaTela(t));
      if (temTelasMinhas) {
        setApenasMinhasTelasTecnico(true);
      }
    } else {
      const nomeUsuario = (user.nome || user.login || "").trim().toLowerCase();
      const temHomologacaoMinha = (cenarios || []).some((c) => {
        if (c.qa_id && user.id && c.qa_id === user.id) return true;
        if (c.qa_nome && nomeUsuario && c.qa_nome.trim().toLowerCase() === nomeUsuario) return true;
        return false;
      });
      if (temHomologacaoMinha) {
        setApenasMinhasHomologacoes(true);
      }
    }

    setDefaultFiltroAplicado(true);
  }, [loading, telas, cenarios, user, defaultFiltroAplicado]);

  // Calcula datas de acompanhamento da tela:
  // - liberadoValidacao: último retorno para validação (qa_corrigido) ou 1ª liberação do Dev (data_fim_real)
  // - dataTestes: data mais recente em que o QA realizou testes na tela
  function obterDatasTela(telaObj, cenariosDaTela) {
    const norm = (s) => String(s || "").trim().toLowerCase();
    const chaveTela = norm(telaObj.tela);

    let ultimoRetornoValidacao = null;
    let ultimaNotifTeste = null;
    for (const n of notifsQa || []) {
      const telaNotif = norm(n?.dados_extras?.tela);
      if (!telaNotif || telaNotif !== chaveTela) continue;
      if (n.tipo === "qa_corrigido" && !ultimoRetornoValidacao) {
        ultimoRetornoValidacao = n.created_at;
      }
      if ((n.tipo === "qa_reprovado" || n.tipo === "qa_aprovado") && !ultimaNotifTeste) {
        ultimaNotifTeste = n.created_at;
      }
    }

    const liberacaoInicialDev = telaObj.data_fim_real || null;
    const liberadoValidacao = ultimoRetornoValidacao || liberacaoInicialDev;

    // Datas dos testes realizados nos cenários (prioriza cenários avaliados OK/ERRO; fallback para todos os cenários)
    const avaliados = (cenariosDaTela || []).filter((c) => c.status === "OK" || c.status === "ERRO");
    const baseCenarios = avaliados.length > 0 ? avaliados : (cenariosDaTela || []);

    let primeiroTeste = null;
    let ultimoTeste = ultimaNotifTeste;

    for (const c of cenariosDaTela || []) {
      const dtIni = c.created_at;
      if (dtIni && (!primeiroTeste || toTimestampMs(dtIni) < toTimestampMs(primeiroTeste))) {
        primeiroTeste = dtIni;
      }
    }

    for (const c of baseCenarios) {
      const dtFim = c.updated_at || c.created_at;
      if (dtFim && (!ultimoTeste || toTimestampMs(dtFim) > toTimestampMs(ultimoTeste))) {
        ultimoTeste = dtFim;
      }
    }

    return {
      liberacaoInicialDev,
      ultimoRetornoValidacao,
      liberadoValidacao,
      primeiroTeste,
      ultimoTeste
    };
  }

  // Calcular status consolidado de uma tela baseado nos seus cenários
  function calcularStatusTela(nomeTela) {
    const cenariosDaTela = (cenarios || []).filter((c) => c.tela === nomeTela);
    if (cenariosDaTela.length === 0) {
      return { status: "SEM_CENARIOS", label: "Sem Cenários", cor: "#6b7280", bg: "#f3f4f6", icon: HelpCircle };
    }

    const temErro = cenariosDaTela.some((c) => c.status === "ERRO");
    if (temErro) {
      return { status: "REPROVADO", label: "Reprovado", cor: "#dc2626", bg: "#fee2e2", icon: XCircle };
    }

    const todosOk = cenariosDaTela.every((c) => c.status === "OK");
    if (todosOk) {
      return { status: "APROVADO", label: "Aprovado (100% OK)", cor: "#16a34a", bg: "#dcfce7", icon: CheckCircle2 };
    }

    return { status: "PENDENTE", label: "Pendente / Em Teste", cor: "#2563eb", bg: "#dbeafe", icon: Clock };
  }

  // Verifica se o usuário logado é o técnico responsável pela tela (ou por alguma tabela da tela)
  function souOTecnicoDaTela(telaObj) {
    if (!user) return false;
    const userId = user.id;
    const userNome = (user.nome || user.login || "").trim().toLowerCase();

    // 1. Verificação por ID
    if (userId) {
      if (telaObj.tecnico_id === userId) return true;
      if (Array.isArray(telaObj.tecnicos_ids) && telaObj.tecnicos_ids.includes(userId)) return true;
      if (Array.isArray(telaObj.tabelas) && telaObj.tabelas.some((tb) => tb.tecnico_id === userId)) return true;
    }

    // 2. Verificação por Nome
    if (userNome) {
      if (telaObj.tecnico_nome && telaObj.tecnico_nome.trim().toLowerCase() === userNome) return true;
      if (telaObj.tecnico && telaObj.tecnico.toLowerCase().includes(userNome)) return true;
      if (Array.isArray(telaObj.tabelas) && telaObj.tabelas.some((tb) => tb.tecnico_nome && tb.tecnico_nome.trim().toLowerCase() === userNome)) return true;
    }

    return false;
  }

  // Verifica se o usuário logado é o QA que está homologando a tela
  // (algum cenário da tela possui o QA informado como o usuário atual)
  function souOQaDaTela(nomeTela) {
    if (!user) return false;
    const cenariosDaTela = (cenarios || []).filter((c) => c.tela === nomeTela);
    return cenariosDaTela.some((c) => {
      if (c.qa_id && user.id && c.qa_id === user.id) return true;
      const nomeUsuario = (user.nome || user.login || "").trim().toLowerCase();
      if (c.qa_nome && nomeUsuario && c.qa_nome.trim().toLowerCase() === nomeUsuario) return true;
      return false;
    });
  }

  // Estatísticas gerais
  const resumo = useMemo(() => {
    let aprovados = 0;
    let reprovados = 0;
    let pendentes = 0;
    let semCenarios = 0;

    for (const t of telas) {
      const { status } = calcularStatusTela(t.tela);
      if (status === "APROVADO") aprovados++;
      else if (status === "REPROVADO") reprovados++;
      else if (status === "PENDENTE") pendentes++;
      else semCenarios++;
    }

    return { total: telas.length, aprovados, reprovados, pendentes, semCenarios };
  }, [telas, cenarios]);

  // Opções únicas de módulo presentes nas telas carregadas
  const opcoesFiltroModulos = useMemo(() => {
    const mapa = new Map();
    for (const t of telas || []) {
      const m = (t.modulo || "").trim();
      if (!m) continue;
      const lower = m.toLowerCase();
      if (!mapa.has(lower)) mapa.set(lower, m);
    }
    return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [telas]);

  // Lista filtrada
  const telasFiltradas = useMemo(() => {
    const qTec = buscaTecnico.trim().toLowerCase();
    const tecSelecionado = buscaTecnico
      ? opcoesFiltroTecnicos.find((o) => o.nome.toLowerCase() === qTec)
      : null;
    const qMod = filtroModulo.trim().toLowerCase();

    return telas.filter((t) => {
      const matchTela = t.tela.toLowerCase().includes(buscaTela.toLowerCase());
      const matchTecnico = !buscaTecnico
        || (tecSelecionado?.id && (t.tecnicos_ids || []).includes(tecSelecionado.id))
        || (t.tecnico || "").toLowerCase().includes(qTec);
      const matchModulo = !qMod || (t.modulo || "").trim().toLowerCase() === qMod;
      const { status } = calcularStatusTela(t.tela);
      const matchStatus = filtroStatus === "TODOS" || status === filtroStatus;
      const matchQa = apenasMinhasHomologacoes ? souOQaDaTela(t.tela) : true;
      const matchMeuTecnico = apenasMinhasTelasTecnico ? souOTecnicoDaTela(t) : true;
      return matchTela && matchTecnico && matchModulo && matchStatus && matchQa && matchMeuTecnico;
    });
  }, [telas, cenarios, opcoesFiltroTecnicos, buscaTela, buscaTecnico, filtroModulo, filtroStatus, apenasMinhasHomologacoes, apenasMinhasTelasTecnico, user]);

  // Tela atualmente selecionada para a VISÃO DE DETALHE (separada da lista).
  // telaExpandida guarda o NOME da tela; aqui resolvemos o objeto completo.
  const telaSelecionadaObj = useMemo(
    () => (telaExpandida ? telas.find((t) => t.tela === telaExpandida) || null : null),
    [telaExpandida, telas]
  );

  // Ações de Cenário
  function abrirModalNovoCenario(t) {
    setModalCenario({
      tela: t.tela,
      cenarioId: null,
      tecnico_id: t.tecnico_id,
      tecnico_nome: t.tecnico_nome || t.tecnico
    });
    setTituloCenario("");
    setDescricaoCenario("");
  }

  function abrirModalEditarCenario(c) {
    setModalCenario({
      tela: c.tela,
      cenarioId: c.id,
      tecnico_id: c.tecnico_id,
      tecnico_nome: c.tecnico_nome
    });
    setTituloCenario(c.titulo || "");
    setDescricaoCenario(c.descricao || "");
  }

  const CENARIOS_CRUD_PADRAO = ["Incluir", "Alterar", "Excluir", "Consulta"];

  async function adicionarCenariosCrud(alvo) {
    if (!alvo?.tela || salvandoCrud || salvandoCenario) return;
    const existentes = new Set(
      (cenarios || [])
        .filter((c) => c.tela === alvo.tela)
        .map((c) => (c.titulo || "").trim().toLowerCase())
    );
    const faltantes = CENARIOS_CRUD_PADRAO.filter((nome) => !existentes.has(nome.toLowerCase()));

    if (faltantes.length === 0) {
      alert("Todos os cenários CRUD (Incluir, Alterar, Excluir e Consulta) já estão cadastrados nesta tela.");
      return;
    }

    setSalvandoCrud(true);
    try {
      for (const titulo of faltantes) {
        await apiPost("/rest/v1/qa_cenarios", {
          tela: alvo.tela,
          titulo,
          descricao: "",
          status: "PENDENTE",
          tecnico_id: alvo.tecnico_id || null,
          tecnico_nome: alvo.tecnico_nome || alvo.tecnico || null,
          qa_id: user?.id || null,
          qa_nome: user?.nome || user?.login || "QA"
        });
      }
      setModalCenario(null);
      await carregar();
    } catch (e) {
      alert("Erro ao adicionar cenários CRUD: " + (e.message || String(e)));
    } finally {
      setSalvandoCrud(false);
    }
  }

  async function salvarCenario() {
    if (!tituloCenario.trim()) {
      alert("Por favor, informe o título ou o que será testado.");
      return;
    }

    setSalvandoCenario(true);
    try {
      if (modalCenario.cenarioId) {
        // Editar
        await apiPatch(`/rest/v1/qa_cenarios?id=eq.${modalCenario.cenarioId}`, {
          titulo: tituloCenario.trim(),
          descricao: descricaoCenario.trim(),
          updated_at: new Date().toISOString()
        });
      } else {
        // Criar
        await apiPost("/rest/v1/qa_cenarios", {
          tela: modalCenario.tela,
          titulo: tituloCenario.trim(),
          descricao: descricaoCenario.trim(),
          status: "PENDENTE",
          tecnico_id: modalCenario.tecnico_id || null,
          tecnico_nome: modalCenario.tecnico_nome || null,
          qa_id: user?.id || null,
          qa_nome: user?.nome || user?.login || "QA"
        });
      }

      setModalCenario(null);
      await carregar();
    } catch (e) {
      alert("Erro ao salvar cenário: " + (e.message || String(e)));
    } finally {
      setSalvandoCenario(false);
    }
  }

  async function excluirCenario(id) {
    if (!window.confirm("Deseja realmente excluir este cenário de teste?")) return;
    try {
      await apiDelete(`/rest/v1/qa_cenarios?id=eq.${id}`);
      await carregar();
    } catch (e) {
      alert("Erro ao excluir cenário: " + (e.message || String(e)));
    }
  }

  async function mudarStatusCenario(cenario, novoStatus) {
    // Permite clicar em ERRO mesmo quando o cenário já está em ERRO, para editar/adicionar mais erros e prints
    if (novoStatus === "ERRO") {
      const imgsExistentes = getImagensCenario(cenario);
      setModalErro({ cenario, erroTexto: cenario.observacao_erro || "", imagens: imgsExistentes });
      setTextoErro(cenario.observacao_erro || "");
      setImagensErro(imgsExistentes);
      return;
    }

    if (cenario.status === novoStatus) return;

    try {
      await apiPatch(`/rest/v1/qa_cenarios?id=eq.${cenario.id}`, {
        status: novoStatus,
        qa_id: user?.id || null,
        qa_nome: user?.nome || user?.login || "QA",
        updated_at: new Date().toISOString()
      });

      // Se o status alterado foi "OK", verifica se com esta aprovação TODOS os cenários da tela ficaram "OK" (100% Aprovada!)
      if (novoStatus === "OK") {
        try {
          const nomeTela = cenario.tela;
          const cenariosDaTela = (cenarios || []).filter((c) => c.tela === nomeTela);
          const todosDemaisOk = cenariosDaTela.filter((c) => c.id !== cenario.id).every((c) => c.status === "OK");
          const todosAprovados = cenariosDaTela.length > 0 && todosDemaisOk;

          if (todosAprovados) {
            // Verifica se a tela já foi notificada como aprovada nesta rodada
            let jaNotificadoAprovado = false;
            try {
              const ultimas = await apiGet(
                `/rest/v1/notificacoes?dados_extras->>tela=eq.${encodeURIComponent(nomeTela)}&order=created_at.desc&limit=1`
              );
              if (ultimas?.[0]?.tipo === "qa_aprovado") {
                jaNotificadoAprovado = true;
              }
            } catch (errCheck) {
              console.warn("[QA Testes] Aviso ao checar última notificação:", errCheck);
            }

            if (!jaNotificadoAprovado) {
              const qaNome = user?.nome || user?.login || "QA";
              const qaId = user?.id || null;
              const telaObj = (telas || []).find((t) => t.tela === nomeTela);

              // Mapeia técnicos responsáveis por esta tela
              const tecnicosMap = new Map();
              const tecIdDireto = cenario.tecnico_id || telaObj?.tecnico_id;
              const tecNomeDireto = cenario.tecnico_nome || telaObj?.tecnico_nome || telaObj?.tecnico;
              if (tecIdDireto) {
                tecnicosMap.set(tecIdDireto, tecNomeDireto || "Técnico");
              }

              if (telaObj?.tabelas) {
                for (const tab of telaObj.tabelas) {
                  if (tab.tecnico_id) {
                    tecnicosMap.set(tab.tecnico_id, tab.tecnico_nome || tecNomeDireto || "Técnico");
                  }
                }
              }

              if (tecnicosMap.size === 0 && tecNomeDireto) {
                const cleanNome = tecNomeDireto.trim().toLowerCase();
                const tecUser = (usuarios || []).find((u) => {
                  const uNome = (u.nome || "").trim().toLowerCase();
                  const uLogin = (u.login || "").trim().toLowerCase();
                  return (
                    uNome === cleanNome ||
                    uLogin === cleanNome ||
                    uNome.startsWith(cleanNome) ||
                    cleanNome.startsWith(uNome) ||
                    uNome.includes(cleanNome)
                  );
                });
                if (tecUser) {
                  tecnicosMap.set(tecUser.id, tecUser.nome || tecNomeDireto);
                }
              }

              const titulo = `🎉 Tela Aprovada no QA: ${nomeTela}`;
              const mensagem = `A Tela "${nomeTela}" foi 100% aprovada nos testes de QA pelo validador "${qaNome}". Parabéns!`;

              if (tecnicosMap.size > 0) {
                for (const [tId, tNome] of tecnicosMap.entries()) {
                  await criarNotificacao({
                    titulo,
                    mensagem,
                    tipo: "qa_aprovado",
                    destinatario_usuario_id: tId,
                    dados_extras: {
                      modulo: "qa",
                      acao: "aprovacao",
                      tela: nomeTela,
                      total_cenarios: cenariosDaTela.length,
                      qa_id: qaId,
                      qa_nome: qaNome,
                      tecnico_id: tId,
                      tecnico_nome: tNome
                    }
                  });
                }
              } else {
                await criarNotificacao({
                  titulo,
                  mensagem,
                  tipo: "qa_aprovado",
                  destinatario_usuario_id: null,
                  dados_extras: {
                    modulo: "qa",
                    acao: "aprovacao",
                    tela: nomeTela,
                    total_cenarios: cenariosDaTela.length,
                    qa_id: qaId,
                    qa_nome: qaNome
                  }
                });
              }
            }
          }
        } catch (notifErr) {
          console.warn("[QA Testes] Erro ao disparar notificação de tela aprovada:", notifErr);
        }
      }

      await carregar();
    } catch (e) {
      alert("Erro ao atualizar status: " + (e.message || String(e)));
    }
  }

  async function confirmarErro() {
    if (!textoErro.trim()) {
      alert("Por favor, descreva o erro encontrado para que o técnico possa corrigir.");
      return;
    }

    setSalvandoErro(true);
    try {
      const payloadImagem =
        imagensErro.length === 0
          ? null
          : imagensErro.length === 1
          ? imagensErro[0]
          : JSON.stringify(imagensErro);

      await apiPatch(`/rest/v1/qa_cenarios?id=eq.${modalErro.cenario.id}`, {
        status: "ERRO",
        observacao_erro: textoErro.trim(),
        evidencia_imagem: payloadImagem,
        qa_id: user?.id || null,
        qa_nome: user?.nome || user?.login || "QA",
        updated_at: new Date().toISOString()
      });

      // =========================================================================
      // NOTIFICAÇÃO NO MANTRAN CLIENTES PARA O TÉCNICO RESPONSÁVEL DA TELA
      // =========================================================================
      try {
        const cenario = modalErro.cenario;
        const nomeTela = cenario.tela;
        const qaNome = user?.nome || user?.login || "QA";
        const qaId = user?.id || null;

        // Regra de negócio: A notificação de reprovação é POR TELA (e não por cenário individual).
        // Se a tela já possui uma notificação 'qa_reprovado' ativa (ou seja, já está reprovada e o técnico já foi avisado),
        // NÃO criamos outra notificação no painel do usuário. Apenas atualizamos a notificação existente com os detalhes adicionais.
        let jaNotificadoNestaRodada = false;
        try {
          const ultimasNotifs = await apiGet(
            `/rest/v1/notificacoes?dados_extras->>tela=eq.${encodeURIComponent(nomeTela)}&order=created_at.desc&limit=1`
          );
          const ultimaNotif = ultimasNotifs?.[0];
          if (ultimaNotif && ultimaNotif.tipo === "qa_reprovado") {
            jaNotificadoNestaRodada = true;

            // Atualiza a notificação existente da tela com o novo apontamento sem duplicar no painel
            try {
              const motivoAntigo = ultimaNotif.dados_extras?.motivo_erro || "";
              const prefixoCenario = `• [${cenario.titulo}]:`;
              const novoApontamento = `${prefixoCenario} ${textoErro.trim()}`;
              let motivoCombinado = novoApontamento;
              if (motivoAntigo) {
                const blocos = motivoAntigo.split(/\n\n+/);
                const idxBloco = blocos.findIndex((b) => b.trim().startsWith(prefixoCenario));
                if (idxBloco !== -1) {
                  blocos[idxBloco] = novoApontamento;
                  motivoCombinado = blocos.join("\n\n");
                } else {
                  motivoCombinado = `${motivoAntigo}\n\n${novoApontamento}`;
                }
              }

              await apiPatch(`/rest/v1/notificacoes?id=eq.${ultimaNotif.id}`, {
                dados_extras: {
                  ...ultimaNotif.dados_extras,
                  motivo_erro: motivoCombinado,
                  cenario_titulo: "Múltiplos cenários apontados"
                }
              });
            } catch (updErr) {
              console.warn("[QA Testes] Aviso ao atualizar dados da notificação existente da tela:", updErr);
            }
          }
        } catch (checkErr) {
          console.warn("[QA Testes] Erro ao checar última notificação:", checkErr);
        }

        if (jaNotificadoNestaRodada) {
          console.log(`[QA Testes] Tela "${nomeTela}" já possui notificação de reprovação ativa. Registro existente atualizado sem duplicar.`);
        } else {
          const telaObj = (telas || []).find((t) => t.tela === nomeTela);

          // Mapeia técnicos responsáveis por esta tela
          const tecnicosMap = new Map(); // id -> nome

          // 1. Técnico direto do cenário ou do objeto da tela
          const tecIdDireto = cenario.tecnico_id || telaObj?.tecnico_id;
          const tecNomeDireto = cenario.tecnico_nome || telaObj?.tecnico_nome || telaObj?.tecnico;
          if (tecIdDireto) {
            tecnicosMap.set(tecIdDireto, tecNomeDireto || "Técnico");
          }

          // 2. Outros técnicos das tabelas da mesma tela no controle_api
          if (telaObj?.tabelas) {
            for (const tab of telaObj.tabelas) {
              if (tab.tecnico_id) {
                tecnicosMap.set(tab.tecnico_id, tab.tecnico_nome || tecNomeDireto || "Técnico");
              }
            }
          }

          // 3. Fallback: se não tiver UUID mas tiver o nome, busca na lista de usuários do sistema
          if (tecnicosMap.size === 0 && tecNomeDireto) {
            const cleanNome = tecNomeDireto.trim().toLowerCase();
            const tecUser = (usuarios || []).find((u) => {
              const uNome = (u.nome || "").trim().toLowerCase();
              const uLogin = (u.login || "").trim().toLowerCase();
              return (
                uNome === cleanNome ||
                uLogin === cleanNome ||
                uNome.startsWith(cleanNome) ||
                cleanNome.startsWith(uNome) ||
                uNome.includes(cleanNome)
              );
            });
            if (tecUser) {
              tecnicosMap.set(tecUser.id, tecUser.nome || tecNomeDireto);
            }
          }

          const motivoFormatado = `• [${cenario.titulo}]: ${textoErro.trim()}`;

          // Envia notificação única da tela para cada técnico responsável
          if (tecnicosMap.size > 0) {
            for (const [tId, tNome] of tecnicosMap.entries()) {
              await criarNotificacao({
                titulo: `❌ Tela Reprovada no QA: ${nomeTela}`,
                mensagem: `A Tela "${nomeTela}" foi reprovada pelo usuário "${qaNome}".`,
                tipo: "qa_reprovado",
                destinatario_usuario_id: tId,
                dados_extras: {
                  modulo: "qa",
                  acao: "reprovacao",
                  tela: nomeTela,
                  cenario_id: cenario.id,
                  cenario_titulo: cenario.titulo,
                  motivo_erro: motivoFormatado,
                  qa_id: qaId,
                  qa_nome: qaNome,
                  tecnico_id: tId,
                  tecnico_nome: tNome
                }
              });
            }
          } else {
            // Sem técnico específico identificado: envia notificação geral da tela
            await criarNotificacao({
              titulo: `❌ Tela Reprovada no QA: ${nomeTela}`,
              mensagem: `A Tela "${nomeTela}" foi reprovada pelo usuário "${qaNome}".`,
              tipo: "qa_reprovado",
              destinatario_usuario_id: null,
              dados_extras: {
                modulo: "qa",
                acao: "reprovacao",
                tela: nomeTela,
                cenario_id: cenario.id,
                cenario_titulo: cenario.titulo,
                motivo_erro: motivoFormatado,
                qa_id: qaId,
                qa_nome: qaNome
              }
            });
          }
        }
      } catch (notifErr) {
        console.warn("Aviso ao enviar notificação de QA reprovado para Mantran Clientes:", notifErr);
      }

      setModalErro(null);
      setImagensErro([]);
      await carregar();
    } catch (e) {
      alert("Erro ao registrar erro: " + (e.message || String(e)));
    } finally {
      setSalvandoErro(false);
    }
  }

  function copiarSqlScript() {
    const sql = `-- EXECUTE ESTE SCRIPT NO SUPABASE SQL EDITOR
CREATE TABLE IF NOT EXISTS public.qa_cenarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tela TEXT NOT NULL,
    titulo TEXT NOT NULL,
    descricao TEXT,
    status TEXT NOT NULL DEFAULT 'PENDENTE',
    observacao_erro TEXT,
    observacao_correcao TEXT,
    tecnico_id UUID,
    tecnico_nome TEXT,
    qa_id UUID,
    qa_nome TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qa_cenarios_tela ON public.qa_cenarios(tela);
CREATE INDEX IF NOT EXISTS idx_qa_cenarios_tecnico_id ON public.qa_cenarios(tecnico_id);
CREATE INDEX IF NOT EXISTS idx_qa_cenarios_status ON public.qa_cenarios(status);

ALTER TABLE public.qa_cenarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon all on qa_cenarios" ON public.qa_cenarios;
CREATE POLICY "Allow anon all on qa_cenarios" ON public.qa_cenarios FOR ALL TO anon USING (true) WITH CHECK (true);

GRANT ALL ON TABLE public.qa_cenarios TO anon;
GRANT ALL ON TABLE public.qa_cenarios TO authenticated;
GRANT ALL ON TABLE public.qa_cenarios TO service_role;`;

    navigator.clipboard.writeText(sql);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 3000);
  }

  return (
    <AppShell 
      title="QA Testes" 
      subtitle="Processo de QA & Validação de Telas — Gestão de testes funcionais e homologação de regras de negócio"
      icon={FlaskConical}
    >
      <div style={styles.container}>

        {/* ALERTA SE TABELA ESTIVER AUSENTE */}
        {tableMissing && (
          <div style={styles.tableWarning}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <AlertTriangle size={24} color="#b45309" />
              <div>
                <strong style={{ color: "#92400e" }}>Tabela `qa_cenarios` não encontrada no Supabase.</strong>
                <div style={{ fontSize: 12, color: "#78350f" }}>
                  Para salvar e persistir os testes de QA, execute o script SQL de criação no SQL Editor do seu Supabase.
                </div>
              </div>
            </div>
            <button onClick={copiarSqlScript} style={styles.btnCopySql}>
              {copiedSql ? <Check size={16} color="#16a34a" /> : <Copy size={16} />}
              {copiedSql ? "Script Copiado!" : "Copiar Script SQL"}
            </button>
          </div>
        )}

        {loading && <div style={styles.loading}>Carregando telas e cenários de QA...</div>}
        {erro && <div style={styles.err}>{erro}</div>}

        {!loading && !telaSelecionadaObj && (
          <>
            {/* CARDS DE RESUMO */}
            <div style={styles.gridStats}>
              <div
                onClick={() => setFiltroStatus("TODOS")}
                title="Clique para ver todas as telas"
                style={{
                  ...styles.statCard,
                  borderLeft: "4px solid #6b7280",
                  cursor: "pointer",
                  borderColor: filtroStatus === "TODOS" ? "#6b7280" : "#e5e7eb",
                  boxShadow: filtroStatus === "TODOS" ? "0 0 0 2px #6b7280" : "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                  background: filtroStatus === "TODOS" ? "#f9fafb" : "#fff",
                  transition: "all 0.15s ease"
                }}
              >
                <div style={styles.statLabel}>Telas Finalizadas</div>
                <div style={styles.statValue}>{resumo.total}</div>
              </div>
              <div
                onClick={() => setFiltroStatus("APROVADO")}
                title="Clique para filtrar apenas Aprovadas"
                style={{
                  ...styles.statCard,
                  borderLeft: "4px solid #16a34a",
                  cursor: "pointer",
                  borderColor: filtroStatus === "APROVADO" ? "#16a34a" : "#e5e7eb",
                  boxShadow: filtroStatus === "APROVADO" ? "0 0 0 2px #16a34a" : "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                  background: filtroStatus === "APROVADO" ? "#f0fdf4" : "#fff",
                  transition: "all 0.15s ease"
                }}
              >
                <div style={styles.statLabel}>Aprovadas (100% OK)</div>
                <div style={{ ...styles.statValue, color: "#16a34a" }}>{resumo.aprovados}</div>
              </div>
              <div
                onClick={() => setFiltroStatus("REPROVADO")}
                title="Clique para filtrar apenas Reprovadas"
                style={{
                  ...styles.statCard,
                  borderLeft: "4px solid #dc2626",
                  cursor: "pointer",
                  borderColor: filtroStatus === "REPROVADO" ? "#dc2626" : "#e5e7eb",
                  boxShadow: filtroStatus === "REPROVADO" ? "0 0 0 2px #dc2626" : "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                  background: filtroStatus === "REPROVADO" ? "#fef2f2" : "#fff",
                  transition: "all 0.15s ease"
                }}
              >
                <div style={styles.statLabel}>Reprovadas (Com Erro)</div>
                <div style={{ ...styles.statValue, color: "#dc2626" }}>{resumo.reprovados}</div>
              </div>
              <div
                onClick={() => setFiltroStatus("PENDENTE")}
                title="Clique para filtrar apenas Em Teste / Pendentes"
                style={{
                  ...styles.statCard,
                  borderLeft: "4px solid #2563eb",
                  cursor: "pointer",
                  borderColor: filtroStatus === "PENDENTE" ? "#2563eb" : "#e5e7eb",
                  boxShadow: filtroStatus === "PENDENTE" ? "0 0 0 2px #2563eb" : "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                  background: filtroStatus === "PENDENTE" ? "#eff6ff" : "#fff",
                  transition: "all 0.15s ease"
                }}
              >
                <div style={styles.statLabel}>Em Teste / Pendentes</div>
                <div style={{ ...styles.statValue, color: "#2563eb" }}>{resumo.pendentes}</div>
              </div>
              <div
                onClick={() => {
                  setBuscaTela("");
                  setBuscaTecnico("");
                  setFiltroModulo("");
                  setApenasMinhasHomologacoes(false);
                  setApenasMinhasTelasTecnico(false);
                  setFiltroStatus("SEM_CENARIOS");
                }}
                title="Clique para limpar os filtros e ver todas as telas Sem Cenários"
                style={{
                  ...styles.statCard,
                  borderLeft: "4px solid #d97706",
                  cursor: "pointer",
                  borderColor: filtroStatus === "SEM_CENARIOS" ? "#d97706" : "#e5e7eb",
                  boxShadow: filtroStatus === "SEM_CENARIOS" ? "0 0 0 2px #d97706" : "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                  background: filtroStatus === "SEM_CENARIOS" ? "#fffbeb" : "#fff",
                  transition: "all 0.15s ease"
                }}
              >
                <div style={styles.statLabel}>Sem Cenários</div>
                <div style={{ ...styles.statValue, color: "#d97706" }}>{resumo.semCenarios}</div>
              </div>
            </div>

            {/* BARRA DE FILTROS */}
            <div style={styles.filterBar}>
              <div style={styles.filterGroup}>
                <Search size={16} color="#6b7280" />
                <input
                  placeholder="Buscar por Tela..."
                  value={buscaTela}
                  onChange={(e) => setBuscaTela(e.target.value)}
                  style={styles.inputSearch}
                />
              </div>

              <div style={styles.filterGroup}>
                <User size={16} color="#6b7280" />
                <select
                  value={buscaTecnico}
                  onChange={(e) => setBuscaTecnico(e.target.value)}
                  style={styles.selectFilter}
                >
                  <option value="">Todos os Técnicos</option>
                  {opcoesFiltroTecnicos.map((u) => (
                    <option key={u.key} value={u.nome}>
                      {u.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div style={styles.filterGroup}>
                <Layers size={16} color="#6b7280" />
                <select
                  value={filtroModulo}
                  onChange={(e) => setFiltroModulo(e.target.value)}
                  style={styles.selectFilter}
                >
                  <option value="">Todos os Módulos</option>
                  {opcoesFiltroModulos.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))}
                </select>
              </div>

              <div style={styles.filterGroup}>
                <ShieldCheck size={16} color="#6b7280" />
                <select
                  value={filtroStatus}
                  onChange={(e) => {
                    const novoStatus = e.target.value;
                    if (novoStatus === "SEM_CENARIOS") {
                      setBuscaTela("");
                      setBuscaTecnico("");
                      setFiltroModulo("");
                      setApenasMinhasHomologacoes(false);
                      setApenasMinhasTelasTecnico(false);
                    }
                    setFiltroStatus(novoStatus);
                  }}
                  style={styles.selectFilter}
                >
                  <option value="TODOS">Todos os Status</option>
                  <option value="APROVADO">Aprovado (100% OK)</option>
                  <option value="REPROVADO">Reprovado (Com Erro)</option>
                  <option value="PENDENTE">Pendente / Em Teste</option>
                  <option value="SEM_CENARIOS">Sem Cenários</option>
                </select>
              </div>

              {/* Botão de filtro: Apenas Minhas Telas (Técnico) */}
              <button
                onClick={() => {
                  setApenasMinhasTelasTecnico((v) => {
                    const proximo = !v;
                    if (proximo) setApenasMinhasHomologacoes(false);
                    return proximo;
                  });
                }}
                title={apenasMinhasTelasTecnico ? "Exibindo apenas telas onde você é o técnico (clique para ver todas)" : "Mostrar apenas as telas em que você é o técnico responsável"}
                style={{
                  ...styles.toggleQaBtn,
                  background: apenasMinhasTelasTecnico ? "#2563eb" : "#fff",
                  color: apenasMinhasTelasTecnico ? "#fff" : "#475569",
                  borderColor: apenasMinhasTelasTecnico ? "#2563eb" : "#cbd5e1"
                }}
              >
                <Code2 size={15} />
                {apenasMinhasTelasTecnico ? "Minhas Telas (Técnico)" : "Todas as Telas (Técnico)"}
              </button>

              {/* Botão de filtro: Apenas Minhas Homologações (QA) */}
              <button
                onClick={() => {
                  setApenasMinhasHomologacoes((v) => {
                    const proximo = !v;
                    if (proximo) setApenasMinhasTelasTecnico(false);
                    return proximo;
                  });
                }}
                title={apenasMinhasHomologacoes ? "Exibindo apenas telas onde você é o QA (clique para ver todas)" : "Mostrar apenas as telas em que você é o QA responsável"}
                style={{
                  ...styles.toggleQaBtn,
                  background: apenasMinhasHomologacoes ? "#dc2626" : "#fff",
                  color: apenasMinhasHomologacoes ? "#fff" : "#475569",
                  borderColor: apenasMinhasHomologacoes ? "#dc2626" : "#cbd5e1"
                }}
              >
                <ShieldCheck size={15} />
                {apenasMinhasHomologacoes ? "Minhas Homologações" : "Todas as Homologações"}
              </button>

              {(buscaTela || buscaTecnico || filtroModulo || filtroStatus !== "TODOS" || apenasMinhasHomologacoes || apenasMinhasTelasTecnico) && (
                <button
                  onClick={() => {
                    setBuscaTela("");
                    setBuscaTecnico("");
                    setFiltroModulo("");
                    setFiltroStatus("TODOS");
                    setApenasMinhasHomologacoes(false);
                    setApenasMinhasTelasTecnico(false);
                  }}
                  style={styles.clearBtn}
                >
                  Limpar Filtros
                </button>
              )}
            </div>

            {/* LISTAGEM DE TELAS */}
            <div style={styles.screenList}>
              {telasFiltradas.length === 0 ? (
                <div style={styles.empty}>Nenhuma tela encontrada para os filtros aplicados.</div>
              ) : (
                telasFiltradas.map((t) => {
                  const infoStatus = calcularStatusTela(t.tela);
                  const IconStatus = infoStatus.icon;
                  const cenariosDaTela = cenarios.filter((c) => c.tela === t.tela);
                  const isExpandido = telaExpandida === t.tela;

                  const totalCenarios = cenariosDaTela.length;
                  const totalOk = cenariosDaTela.filter((c) => c.status === "OK").length;
                  const totalErro = cenariosDaTela.filter((c) => c.status === "ERRO").length;
                  const totalPendente = cenariosDaTela.filter((c) => c.status === "PENDENTE").length;

                  const qasDaTela = Array.from(
                    new Set(
                      cenariosDaTela
                        .map((c) => c.qa_nome || usuarios.find((u) => u.id === c.qa_id)?.nome)
                        .filter(Boolean)
                    )
                  );
                  const qaResponsavel = qasDaTela.length > 0 ? qasDaTela.join(", ") : "Não iniciado";
                  const datasTela = obterDatasTela(t, cenariosDaTela);
                  const txtLiberado = formatarDataCurta(datasTela.liberadoValidacao);
                  const txtTestado = formatarDataCurta(datasTela.ultimoTeste);
                  const tipLiberado = [
                    datasTela.liberacaoInicialDev ? `1ª liberação (Dev): ${formatarDataCurta(datasTela.liberacaoInicialDev)}` : null,
                    datasTela.ultimoRetornoValidacao ? `Último retorno p/ validação: ${formatarDataCurta(datasTela.ultimoRetornoValidacao)}` : null
                  ].filter(Boolean).join(" • ");
                  const tipTestado = [
                    datasTela.primeiroTeste ? `1º teste: ${formatarDataCurta(datasTela.primeiroTeste)}` : null,
                    datasTela.ultimoTeste ? `Último teste: ${formatarDataCurta(datasTela.ultimoTeste)}` : null
                  ].filter(Boolean).join(" • ");

                  return (
                    <div key={t.tela} style={styles.screenCard}>
                      {/* CABEÇALHO DO CARD DA TELA — clique abre a VISÃO DE DETALHE */}
                      <div
                        style={styles.screenHeader}
                        onClick={() => setTelaExpandida(t.tela)}
                      >
                        <div style={{ flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <span style={styles.screenTitle}>{t.tela}</span>
                            <span style={styles.moduleTag}>{t.modulo}</span>
                            <div
                              style={{
                                ...styles.statusBadge,
                                background: infoStatus.bg,
                                color: infoStatus.cor,
                                borderColor: infoStatus.cor
                              }}
                            >
                              <IconStatus size={14} />
                              {infoStatus.label}
                            </div>
                          </div>
                          <div style={styles.screenMeta}>
                            <span>
                              👤 Desenvolvido por: <strong>{t.tecnico}</strong>
                            </span>
                            <span>•</span>
                            <span>
                              🛡️ QA: <strong>{qaResponsavel}</strong>
                            </span>
                            <span>•</span>
                            <span>
                              📋 Tabelas: <strong>{t.tabelas.length}</strong>
                            </span>
                            {t.endpoints.length > 0 && (
                              <>
                                <span>•</span>
                                <span>
                                  🔗 Endpoints: <strong>{t.endpoints.length}</strong>
                                </span>
                              </>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 4, fontSize: 11, color: "#64748b" }}>
                            <span title={tipLiberado || "Data em que a tela foi liberada para validação"}>
                              📅 Liberado p/ validação: <strong style={{ color: "#475569", fontWeight: 600 }}>{txtLiberado || "—"}</strong>
                            </span>
                            <span style={{ color: "#cbd5e1" }}>•</span>
                            <span title={tipTestado || "Data em que os testes de QA foram realizados"}>
                              🧪 Testes realizados: <strong style={{ color: "#475569", fontWeight: 600 }}>{txtTestado || "Não testado"}</strong>
                            </span>
                          </div>
                        </div>

                        {/* RESUMO DE CENÁRIOS E BOTÃO EXPANDIR */}
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={(e) => abrirModalTransferir(t, e)}
                              title="Transferir esta tela para outro técnico"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                padding: "6px 10px",
                                borderRadius: 8,
                                border: "1px solid #cbd5e1",
                                background: "#f8fafc",
                                color: "#334155",
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: "pointer",
                                whiteSpace: "nowrap"
                              }}
                            >
                              <ArrowRightLeft size={13} />
                              Transferir
                            </button>
                          )}
                          {totalCenarios > 0 && (
                            <div style={styles.countersBox}>
                              <span style={{ color: "#16a34a", fontWeight: 700 }}>{totalOk} OK</span>
                              <span style={{ color: "#6b7280" }}>•</span>
                              <span style={{ color: "#dc2626", fontWeight: 700 }}>{totalErro} Erro</span>
                              <span style={{ color: "#6b7280" }}>•</span>
                              <span style={{ color: "#2563eb", fontWeight: 700 }}>{totalPendente} Pend</span>
                            </div>
                          )}
                          <button style={styles.btnExpand} title="Abrir detalhes da tela">
                            <ChevronRight size={20} />
                          </button>
                        </div>
                      </div>

                      {/* (Removido) O conteúdo de cenários agora abre em visão de detalhe separada */}
                      {false && (
                        <div style={styles.screenBody}>
                          <div style={styles.bodyTopRow}>
                            <div>
                              <h3 style={styles.cenariosTitle}>
                                Cenários de Teste & Regras de Negócio ({totalCenarios})
                              </h3>
                              <p style={styles.cenariosSub}>
                                Cada cenário deve cobrir um caso de uso ou regra de negócio da tela.
                              </p>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => adicionarCenariosCrud(t)}
                                disabled={salvandoCrud}
                                title="Adicionar de uma vez: Incluir, Alterar, Excluir e Consulta"
                                style={{
                                  ...styles.btnAddCrud,
                                  opacity: salvandoCrud ? 0.6 : 1,
                                }}
                              >
                                <PlusCircle size={15} />
                                {salvandoCrud ? "Adicionando CRUD..." : "Adicionar CRUD"}
                              </button>
                              <button
                                onClick={() => abrirModalNovoCenario(t)}
                                style={styles.btnAddCenario}
                              >
                                <PlusCircle size={16} />
                                Adicionar Cenário de Teste
                              </button>
                            </div>
                          </div>

                          {cenariosDaTela.length === 0 ? (
                            <div style={styles.emptyCenarios}>
                              <HelpCircle size={32} color="#9ca3af" />
                              <div>Nenhum cenário de teste cadastrado para esta tela ainda.</div>
                              <button
                                onClick={() => abrirModalNovoCenario(t)}
                                style={styles.btnStartTesting}
                              >
                                ✍️ Definir o que será testado antes de Iniciar
                              </button>
                            </div>
                          ) : (
                            <div style={styles.cenariosList}>
                              {cenariosDaTela.map((c, idx) => {
                                const isOk = c.status === "OK";
                                const isErro = c.status === "ERRO";
                                const isPendente = c.status === "PENDENTE";

                                return (
                                  <div
                                    key={c.id}
                                    style={{
                                      ...styles.cenarioCard,
                                      borderLeft: isErro
                                        ? "4px solid #dc2626"
                                        : isOk
                                        ? "4px solid #16a34a"
                                        : "4px solid #2563eb"
                                    }}
                                  >
                                    <div style={styles.cenarioMain}>
                                      <div style={{ flex: 1 }}>
                                        <div style={styles.cenarioHeader}>
                                          <span style={styles.cenarioIndex}>#{idx + 1}</span>
                                          <strong style={styles.cenarioTitulo}>{c.titulo}</strong>
                                        </div>
                                        {c.descricao && (
                                          <div style={styles.cenarioDesc}>{c.descricao}</div>
                                        )}

                                        {/* EXIBIÇÃO DE ERRO APONTADO PELO QA */}
                                        {c.observacao_erro && (
                                          <div style={styles.erroBox}>
                                            <div style={styles.erroBoxTitle}>
                                              <AlertTriangle size={14} /> Detalhe do Erro Apontado pelo QA ({c.qa_nome || "QA"}):
                                            </div>
                                            <div style={styles.erroBoxContent}>{c.observacao_erro}</div>
                                            {/* PRINTS ANEXADOS */}
                                            {(() => {
                                              const cImgs = getImagensCenario(c);
                                              if (cImgs.length === 0) return null;
                                              return (
                                                <div style={styles.printPreviewWrap}>
                                                  <div style={styles.printHeader}>
                                                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                      <Camera size={13} color="#b91c1c" />
                                                      <span style={{ fontSize: 11, fontWeight: 700, color: "#991b1b" }}>
                                                        Prints / Evidências ({cImgs.length}):
                                                      </span>
                                                    </div>
                                                    <button
                                                      type="button"
                                                      style={styles.btnVerPrint}
                                                      onClick={() => setModalZoomImagem({ imagens: cImgs, index: 0 })}
                                                    >
                                                      <Maximize2 size={12} /> Ver em Tela Cheia
                                                    </button>
                                                  </div>
                                                  <div style={styles.galleryGrid}>
                                                    {cImgs.map((img, imgIdx) => (
                                                      <div
                                                        key={imgIdx}
                                                        style={styles.galleryItem}
                                                        onClick={() => setModalZoomImagem({ imagens: cImgs, index: imgIdx })}
                                                      >
                                                        <img
                                                          src={img}
                                                          alt={`Print ${imgIdx + 1}`}
                                                          style={styles.galleryThumb}
                                                          title={`Print #${imgIdx + 1} - Clique para ampliar`}
                                                        />
                                                        <span style={styles.galleryBadge}>#{imgIdx + 1}</span>
                                                      </div>
                                                    ))}
                                                  </div>
                                                </div>
                                              );
                                            })()}
                                          </div>
                                        )}

                                        {/* EXIBIÇÃO DE CORREÇÃO DO TÉCNICO */}
                                        {c.observacao_correcao && (
                                          <div style={styles.correcaoBox}>
                                            <div style={styles.correcaoBoxTitle}>
                                              <MessageSquare size={14} /> Retorno / Correção do Técnico ({c.tecnico_nome || "Técnico"}):
                                            </div>
                                            <div style={styles.correcaoBoxContent}>
                                              {c.observacao_correcao}
                                            </div>
                                          </div>
                                        )}
                                      </div>

                                      {/* BOTÕES DE STATUS E AÇÕES */}
                                      <div style={styles.cenarioActions}>
                                        <div style={styles.statusButtonsGroup}>
                                          <button
                                            onClick={() => mudarStatusCenario(c, "PENDENTE")}
                                            style={{
                                              ...styles.btnStatusOpt,
                                              background: isPendente ? "#dbeafe" : "#f3f4f6",
                                              color: isPendente ? "#1d4ed8" : "#4b5563",
                                              borderColor: isPendente ? "#93c5fd" : "#d1d5db",
                                              fontWeight: isPendente ? 800 : 500
                                            }}
                                          >
                                            <Clock size={14} /> PENDENTE
                                          </button>
                                          <button
                                            onClick={() => mudarStatusCenario(c, "OK")}
                                            style={{
                                              ...styles.btnStatusOpt,
                                              background: isOk ? "#dcfce7" : "#f3f4f6",
                                              color: isOk ? "#15803d" : "#4b5563",
                                              borderColor: isOk ? "#86efac" : "#d1d5db",
                                              fontWeight: isOk ? 800 : 500
                                            }}
                                          >
                                            <CheckCircle2 size={14} /> OK
                                          </button>
                                          <button
                                            onClick={() => mudarStatusCenario(c, "ERRO")}
                                            style={{
                                              ...styles.btnStatusOpt,
                                              background: isErro ? "#fee2e2" : "#f3f4f6",
                                              color: isErro ? "#b91c1c" : "#4b5563",
                                              borderColor: isErro ? "#fca5a5" : "#d1d5db",
                                              fontWeight: isErro ? 800 : 500
                                            }}
                                          >
                                            <XCircle size={14} /> ERRO
                                          </button>
                                        </div>

                                        <div style={{ display: "flex", gap: 6 }}>
                                          <button
                                            onClick={() => abrirModalEditarCenario(c)}
                                            style={styles.btnIconAction}
                                            title="Editar Cenário"
                                          >
                                            <Edit3 size={15} color="#4b5563" />
                                          </button>
                                          <button
                                            onClick={() => excluirCenario(c.id)}
                                            style={styles.btnIconActionDanger}
                                            title="Excluir Cenário"
                                          >
                                            <Trash2 size={15} color="#dc2626" />
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* ===================== VISÃO DE DETALHE (TELA SELECIONADA) ===================== */}
        {!loading && telaSelecionadaObj && (() => {
          const t = telaSelecionadaObj;
          const infoStatus = calcularStatusTela(t.tela);
          const IconStatus = infoStatus.icon;
          const cenariosDaTela = cenarios.filter((c) => c.tela === t.tela);
          const totalCenarios = cenariosDaTela.length;
          const totalOk = cenariosDaTela.filter((c) => c.status === "OK").length;
          const totalErro = cenariosDaTela.filter((c) => c.status === "ERRO").length;
          const totalPendente = cenariosDaTela.filter((c) => c.status === "PENDENTE").length;
          const datasTela = obterDatasTela(t, cenariosDaTela);
          const txtLiberado = formatarDataCurta(datasTela.liberadoValidacao);
          const txtTestado = formatarDataCurta(datasTela.ultimoTeste);
          const tipLiberado = [
            datasTela.liberacaoInicialDev ? `1ª liberação (Dev): ${formatarDataCurta(datasTela.liberacaoInicialDev)}` : null,
            datasTela.ultimoRetornoValidacao ? `Último retorno p/ validação: ${formatarDataCurta(datasTela.ultimoRetornoValidacao)}` : null
          ].filter(Boolean).join(" • ");
          const tipTestado = [
            datasTela.primeiroTeste ? `1º teste: ${formatarDataCurta(datasTela.primeiroTeste)}` : null,
            datasTela.ultimoTeste ? `Último teste: ${formatarDataCurta(datasTela.ultimoTeste)}` : null
          ].filter(Boolean).join(" • ");

          return (
            <div style={styles.detailWrap}>
              {/* Barra superior: voltar + título + status */}
              <div style={styles.detailTopBar}>
                <button style={styles.btnBackDetail} onClick={() => setTelaExpandida(null)}>
                  <ChevronLeft size={18} /> Voltar para a lista
                </button>
                <div style={styles.detailCounters}>
                  <span style={{ color: "#16a34a", fontWeight: 700 }}>{totalOk} OK</span>
                  <span style={{ color: "#6b7280" }}>•</span>
                  <span style={{ color: "#dc2626", fontWeight: 700 }}>{totalErro} Erro</span>
                  <span style={{ color: "#6b7280" }}>•</span>
                  <span style={{ color: "#2563eb", fontWeight: 700 }}>{totalPendente} Pend</span>
                </div>
              </div>

              {/* Cabeçalho da tela */}
              <div style={styles.detailHeaderCard}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={styles.screenTitle}>{t.tela}</span>
                    <span style={styles.moduleTag}>{t.modulo}</span>
                    <div style={{ ...styles.statusBadge, background: infoStatus.bg, color: infoStatus.cor, borderColor: infoStatus.cor }}>
                      <IconStatus size={14} />
                      {infoStatus.label}
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={(e) => abrirModalTransferir(t, e)}
                      title="Transferir esta tela de um desenvolvedor para outro técnico"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "7px 12px",
                        borderRadius: 8,
                        border: "1px solid #cbd5e1",
                        background: "#fff",
                        color: "#1e293b",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: "pointer",
                        boxShadow: "0 1px 2px rgba(0,0,0,0.04)"
                      }}
                    >
                      <ArrowRightLeft size={14} color="#2563eb" />
                      Transferir Técnico
                    </button>
                  )}
                </div>
                <div style={styles.screenMeta}>
                  <span>👤 Desenvolvido por: <strong>{t.tecnico}</strong></span>
                  <span>•</span>
                  <span>📋 Tabelas: <strong>{t.tabelas.length}</strong></span>
                  {t.endpoints.length > 0 && (
                    <>
                      <span>•</span>
                      <span>🔗 Endpoints: <strong>{t.endpoints.length}</strong></span>
                    </>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginTop: 6, fontSize: 11, color: "#64748b" }}>
                  <span title={tipLiberado || "Data em que a tela foi liberada para validação"}>
                    📅 Liberado p/ validação: <strong style={{ color: "#334155", fontWeight: 600 }}>{txtLiberado || "—"}</strong>
                    {datasTela.liberacaoInicialDev && datasTela.ultimoRetornoValidacao && (
                      <span style={{ color: "#94a3b8", marginLeft: 5 }}>
                        (1ª liberação: {formatarDataCurta(datasTela.liberacaoInicialDev)})
                      </span>
                    )}
                  </span>
                  <span style={{ color: "#cbd5e1" }}>•</span>
                  <span title={tipTestado || "Data em que os testes de QA foram realizados"}>
                    🧪 Testes realizados: <strong style={{ color: "#334155", fontWeight: 600 }}>{txtTestado || "Não testado"}</strong>
                  </span>
                </div>
              </div>

              {/* Corpo: cenários de teste */}
              <div style={styles.screenBody}>
                <div style={styles.bodyTopRow}>
                  <div>
                    <h3 style={styles.cenariosTitle}>
                      Cenários de Teste & Regras de Negócio ({totalCenarios})
                    </h3>
                    <p style={styles.cenariosSub}>
                      Cada cenário deve cobrir um caso de uso ou regra de negócio da tela.
                    </p>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => adicionarCenariosCrud(t)}
                      disabled={salvandoCrud}
                      title="Adicionar de uma vez: Incluir, Alterar, Excluir e Consulta"
                      style={{
                        ...styles.btnAddCrud,
                        opacity: salvandoCrud ? 0.6 : 1,
                      }}
                    >
                      <PlusCircle size={15} />
                      {salvandoCrud ? "Adicionando CRUD..." : "Adicionar CRUD"}
                    </button>
                    <button onClick={() => abrirModalNovoCenario(t)} style={styles.btnAddCenario}>
                      <PlusCircle size={16} />
                      Adicionar Cenário de Teste
                    </button>
                  </div>
                </div>

                {cenariosDaTela.length === 0 ? (
                  <div style={styles.emptyCenarios}>
                    <HelpCircle size={32} color="#9ca3af" />
                    <div>Nenhum cenário de teste cadastrado para esta tela ainda.</div>
                    <button onClick={() => abrirModalNovoCenario(t)} style={styles.btnStartTesting}>
                      ✍️ Definir o que será testado antes de Iniciar
                    </button>
                  </div>
                ) : (
                  <div style={styles.cenariosList}>
                    {[...cenariosDaTela]
                      .sort((a, b) => ordemStatusCenario(a.status) - ordemStatusCenario(b.status))
                      .map((c, idx) => {
                      const isOk = c.status === "OK";
                      const isErro = c.status === "ERRO";
                      const isPendente = c.status === "PENDENTE";
                      const expandido = cenariosExpandidos.has(c.id);
                      const temDetalhe = !!c.descricao || !!c.observacao_erro || !!c.observacao_correcao;
                      return (
                        <div
                          key={c.id}
                          style={{
                            ...styles.cenarioCard,
                            borderLeft: isErro ? "4px solid #dc2626" : isOk ? "4px solid #16a34a" : "4px solid #2563eb"
                          }}
                        >
                          <div style={styles.cenarioMain}>
                            <div style={{ flex: 1 }}>
                              <div
                                style={{ ...styles.cenarioHeader, cursor: "pointer" }}
                                onClick={() => toggleCenario(c.id)}
                                title={expandido ? "Recolher cenário" : "Expandir cenário"}
                              >
                                <span style={styles.cenarioIndex}>#{idx + 1}</span>
                                <strong style={styles.cenarioTitulo}>{c.titulo}</strong>
                                <span
                                  style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 8 }}
                                >
                                  {(c.updated_at || c.created_at) && (
                                    <span
                                      style={{ fontSize: 11, color: "#94a3b8", fontWeight: 500, whiteSpace: "nowrap" }}
                                      title={[
                                        c.created_at ? `Criado em: ${formatarDataCurta(c.created_at)}` : null,
                                        c.updated_at ? `Último teste/atualização: ${formatarDataCurta(c.updated_at)}` : null
                                      ].filter(Boolean).join(" • ")}
                                    >
                                      {formatarDataCurta(c.updated_at || c.created_at)}
                                    </span>
                                  )}
                                  {temDetalhe && (
                                    <span style={{ color: "#94a3b8", display: "inline-flex", alignItems: "center" }}>
                                      {expandido ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                    </span>
                                  )}
                                </span>
                              </div>

                              {expandido && (
                              <>
                              {c.descricao && <div style={styles.cenarioDesc}>{c.descricao}</div>}

                              {c.observacao_erro && (
                                <div style={styles.erroBox}>
                                  <div style={styles.erroBoxTitle}>
                                    <AlertTriangle size={14} /> Detalhe do Erro Apontado pelo QA ({c.qa_nome || "QA"}):
                                  </div>
                                  <div style={styles.erroBoxContent}>{c.observacao_erro}</div>
                                  {(() => {
                                    const cImgs = getImagensCenario(c);
                                    if (cImgs.length === 0) return null;
                                    return (
                                      <div style={styles.printPreviewWrap}>
                                        <div style={styles.printHeader}>
                                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                            <Camera size={13} color="#b91c1c" />
                                            <span style={{ fontSize: 11, fontWeight: 700, color: "#991b1b" }}>
                                              Prints / Evidências ({cImgs.length}):
                                            </span>
                                          </div>
                                          <button type="button" style={styles.btnVerPrint} onClick={() => setModalZoomImagem({ imagens: cImgs, index: 0 })}>
                                            <Maximize2 size={12} /> Ver em Tela Cheia
                                          </button>
                                        </div>
                                        <div style={styles.galleryGrid}>
                                          {cImgs.map((img, imgIdx) => (
                                            <div key={imgIdx} style={styles.galleryItem} onClick={() => setModalZoomImagem({ imagens: cImgs, index: imgIdx })}>
                                              <img src={img} alt={`Print ${imgIdx + 1}`} style={styles.galleryThumb} title={`Print #${imgIdx + 1} - Clique para ampliar`} />
                                              <span style={styles.galleryBadge}>#{imgIdx + 1}</span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              )}

                              {c.observacao_correcao && (
                                <div style={styles.correcaoBox}>
                                  <div style={styles.correcaoBoxTitle}>
                                    <MessageSquare size={14} /> Retorno / Correção do Técnico ({c.tecnico_nome || "Técnico"}):
                                    {c.status === "CORRIGIDO" && (
                                      <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, color: "#15803d", background: "#dcfce7", border: "1px solid #86efac", borderRadius: 6, padding: "1px 6px" }}>
                                        CORRIGIDO — revalide
                                      </span>
                                    )}
                                  </div>
                                  <div style={styles.correcaoBoxContent}>{c.observacao_correcao}</div>
                                  {(() => {
                                    const cImgs = getImagensCorrecaoLocal(c);
                                    if (cImgs.length === 0) return null;
                                    return (
                                      <div style={{ marginTop: 8 }}>
                                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                                          <span style={{ fontSize: 11, fontWeight: 700, color: "#166534", display: "flex", alignItems: "center", gap: 6 }}>
                                            <Camera size={13} /> Prints da Correção ({cImgs.length}):
                                          </span>
                                          <button type="button" style={styles.btnVerPrint} onClick={() => setModalZoomImagem({ imagens: cImgs, index: 0 })}>
                                            <Maximize2 size={12} /> Ver em Tela Cheia
                                          </button>
                                        </div>
                                        <div style={styles.galleryGrid}>
                                          {cImgs.map((img, imgIdx) => (
                                            <div key={imgIdx} style={styles.galleryItem} onClick={() => setModalZoomImagem({ imagens: cImgs, index: imgIdx })}>
                                              <img src={img} alt={`Correção ${imgIdx + 1}`} style={styles.galleryThumb} title={`Print #${imgIdx + 1} - Clique para ampliar`} />
                                              <span style={styles.galleryBadge}>#{imgIdx + 1}</span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              )}
                              </>
                              )}
                            </div>

                            <div style={styles.cenarioActions}>
                              <div style={styles.statusButtonsGroup}>
                                <button
                                  onClick={() => mudarStatusCenario(c, "PENDENTE")}
                                  style={{ ...styles.btnStatusOpt, background: isPendente ? "#dbeafe" : "#f3f4f6", color: isPendente ? "#1d4ed8" : "#4b5563", borderColor: isPendente ? "#93c5fd" : "#d1d5db", fontWeight: isPendente ? 800 : 500 }}
                                >
                                  <Clock size={14} /> PENDENTE
                                </button>
                                <button
                                  onClick={() => mudarStatusCenario(c, "OK")}
                                  style={{ ...styles.btnStatusOpt, background: isOk ? "#dcfce7" : "#f3f4f6", color: isOk ? "#15803d" : "#4b5563", borderColor: isOk ? "#86efac" : "#d1d5db", fontWeight: isOk ? 800 : 500 }}
                                >
                                  <CheckCircle2 size={14} /> OK
                                </button>
                                <button
                                  onClick={() => mudarStatusCenario(c, "ERRO")}
                                  title={isErro ? "Clique para editar ou adicionar mais erros/prints neste cenário" : "Apontar erro neste cenário"}
                                  style={{ ...styles.btnStatusOpt, background: isErro ? "#fee2e2" : "#f3f4f6", color: isErro ? "#b91c1c" : "#4b5563", borderColor: isErro ? "#fca5a5" : "#d1d5db", fontWeight: isErro ? 800 : 500 }}
                                >
                                  <XCircle size={14} /> ERRO
                                </button>
                              </div>
                              <div style={{ display: "flex", gap: 6 }}>
                                <button onClick={() => abrirModalEditarCenario(c)} style={styles.btnIconAction} title="Editar Cenário">
                                  <Edit3 size={15} color="#4b5563" />
                                </button>
                                <button onClick={() => excluirCenario(c.id)} style={styles.btnIconActionDanger} title="Excluir Cenário">
                                  <Trash2 size={15} color="#dc2626" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* MODAL ADICIONAR / EDITAR CENÁRIO */}
        {modalCenario && (
          <div style={styles.modalOverlay}>
            <div style={styles.modalCard}>
              <div style={styles.modalHeader}>
                <h3 style={styles.modalTitle}>
                  {modalCenario.cenarioId ? "Editar Cenário de Teste" : "Novo Cenário de Teste"}
                </h3>
                <span style={styles.modalSubHeader}>Tela: <strong>{modalCenario.tela}</strong></span>
              </div>

              <div style={styles.modalBody}>
                {!modalCenario.cenarioId && (
                  <div style={styles.crudShortcutBox}>
                    <div style={{ fontSize: 12, color: "#1e3a8a", fontWeight: 600 }}>
                      Cadastro rápido de tela padrão:
                    </div>
                    <button
                      type="button"
                      onClick={() => adicionarCenariosCrud(modalCenario)}
                      disabled={salvandoCrud || salvandoCenario}
                      style={{
                        ...styles.btnCrudModal,
                        opacity: salvandoCrud || salvandoCenario ? 0.6 : 1,
                      }}
                    >
                      <PlusCircle size={15} />
                      {salvandoCrud
                        ? "Adicionando CRUD..."
                        : "Adicionar CRUD completo (Incluir, Alterar, Excluir, Consulta)"}
                    </button>
                  </div>
                )}

                <div style={styles.fieldGroup}>
                  <label style={styles.label}>
                    O que será testado? (Título / Objetivo) <span style={{ color: "red" }}>*</span>
                  </label>
                  <input
                    style={styles.inputModal}
                    placeholder="Ex: Validar salvamento de cliente com CNPJ duplicado"
                    value={tituloCenario}
                    onChange={(e) => setTituloCenario(e.target.value)}
                    autoFocus
                  />
                </div>

                <div style={styles.fieldGroup}>
                  <label style={styles.label}>
                    Regra de Negócio / Detalhes do Teste (Opcional)
                  </label>
                  <textarea
                    style={styles.textareaModal}
                    placeholder="Ex: Passos: 1. Acessar tela; 2. Preencher formulário com CNPJ já cadastrado; 3. Clicar em Salvar. Resultado esperado: Deve exibir alerta de duplicidade impedindo a gravação."
                    value={descricaoCenario}
                    onChange={(e) => setDescricaoCenario(e.target.value)}
                    rows={4}
                  />
                </div>
              </div>

              <div style={styles.modalFooter}>
                <button
                  style={styles.btnModalCancel}
                  onClick={() => setModalCenario(null)}
                  disabled={salvandoCenario}
                >
                  Cancelar
                </button>
                <button
                  style={styles.btnModalSave}
                  onClick={salvarCenario}
                  disabled={salvandoCenario}
                >
                  {salvandoCenario ? "Salvando..." : "Salvar Cenário"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL REGISTRAR ERRO PELO QA */}
        {modalErro && (
          <div style={styles.modalOverlay}>
            <div style={{ ...styles.modalCard, maxWidth: 560 }}>
              <div style={{ ...styles.modalHeader, borderBottomColor: "#fee2e2" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#dc2626" }}>
                  <AlertTriangle size={20} />
                  <h3 style={{ ...styles.modalTitle, color: "#991b1b" }}>
                    Apontar Erro / Falha de QA
                  </h3>
                </div>
                <span style={styles.modalSubHeader}>
                  Cenário: <strong>{modalErro.cenario.titulo}</strong>
                </span>
              </div>

              <div style={styles.modalBody}>
                <p style={{ fontSize: 13, color: "#4b5563", margin: 0 }}>
                  Ao marcar como <strong>ERRO</strong>, esta tela será automaticamente marcada como{" "}
                  <strong style={{ color: "#dc2626" }}>Reprovada</strong> e retornará para a fila de{" "}
                  <strong>Minhas Tarefas</strong> do técnico responsável (
                  <strong>{modalErro.cenario.tecnico_nome || "Técnico"}</strong>).
                </p>

                <div style={styles.fieldGroup}>
                  <label style={styles.label}>
                    Descrição detalhada do erro encontrado: <span style={{ color: "red" }}>*</span>
                  </label>
                  <textarea
                    style={{ ...styles.textareaModal, borderColor: "#fca5a5" }}
                    placeholder="Ex: Ao clicar no botão Salvar com os campos obrigatórios preenchidos, a requisição retornou status 500 no endpoint /rest/v1/cliente e não gravou o registro. Dica: você pode colar um print aqui direto usando Ctrl+V!"
                    value={textoErro}
                    onChange={(e) => setTextoErro(e.target.value)}
                    rows={4}
                    autoFocus
                  />
                </div>

                {/* ANEXO DE PRINTS DO ERRO (MÚLTIPLOS) */}
                <div style={styles.fieldGroup}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label style={styles.label}>
                      📸 Prints / Evidências Visuais do Erro ({imagensErro.length} anexado{imagensErro.length === 1 ? "" : "s"})
                    </label>
                    {imagensErro.length > 0 && (
                      <span style={{ fontSize: 11, color: "#16a34a", fontWeight: 700 }}>
                        Dica: Pode colar mais com Ctrl+V!
                      </span>
                    )}
                  </div>
                  
                  {imagensErro.length > 0 && (
                    <div style={styles.multiPrintListWrap}>
                      {imagensErro.map((img, i) => (
                        <div key={i} style={styles.multiPrintItem}>
                          <div
                            style={styles.multiPrintThumbWrap}
                            onClick={() => setModalZoomImagem({ imagens: imagensErro, index: i })}
                            title="Clique para ver em tela cheia"
                          >
                            <img
                              src={img}
                              alt={`Print ${i + 1}`}
                              style={styles.multiPrintThumb}
                            />
                            <span style={styles.multiPrintBadge}>#{i + 1}</span>
                          </div>
                          <div style={styles.multiPrintInfo}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: "#1e293b", textAlign: "center" }}>
                              Print #{i + 1}
                            </div>
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                style={styles.btnVerPrintMini}
                                onClick={() => setModalZoomImagem({ imagens: imagensErro, index: i })}
                                title="Visualizar print em tamanho real"
                              >
                                <Maximize2 size={11} /> Ver
                              </button>
                              <button
                                type="button"
                                style={styles.btnRemoveImg}
                                onClick={() => setImagensErro((prev) => prev.filter((_, idx) => idx !== i))}
                                title="Excluir este print"
                              >
                                <X size={11} /> Excluir
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={styles.uploadContainer}>
                    <div style={styles.pasteHintBox}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 18 }}>💡</span>
                        <span style={{ fontSize: 12, color: "#374151" }}>
                          Pressione <strong>Ctrl + V</strong> a qualquer momento para colar um novo print!
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={colarDoClipboard}
                        style={styles.btnColarClipboard}
                      >
                        📋 Colar Novo Print (Ctrl+V)
                      </button>
                    </div>

                    <div style={styles.uploadArea}>
                      <input
                        type="file"
                        id="file-print-qa"
                        accept="image/*"
                        multiple
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          for (const file of files) {
                            processarImagem(file, (dataUrl) => {
                              setImagensErro((prev) => [...prev, dataUrl]);
                            });
                          }
                        }}
                      />
                      <label htmlFor="file-print-qa" style={styles.uploadBtnLabel}>
                        <Camera size={16} color="#6b7280" />
                        <span>Ou selecione imagens do computador (permite vários arquivos)</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <div style={styles.modalFooter}>
                <button
                  style={styles.btnModalCancel}
                  onClick={() => {
                    setModalErro(null);
                    setImagensErro([]);
                  }}
                  disabled={salvandoErro}
                >
                  Cancelar
                </button>
                <button
                  style={{ ...styles.btnModalSave, background: "#dc2626" }}
                  onClick={confirmarErro}
                  disabled={salvandoErro}
                >
                  {salvandoErro ? "Salvando..." : "Confirmar e Reprovar Tela"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL DE TRANSFERÊNCIA DE TÉCNICO (SOMENTE ADMINISTRADOR) */}
        {modalTransferir && isAdmin && (
          <div style={styles.modalOverlay} onClick={() => !transferindo && setModalTransferir(null)}>
            <div style={{ ...styles.modalCard, maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
              <div style={styles.modalHeader}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#1d4ed8" }}>
                  <ArrowRightLeft size={19} />
                  <h3 style={{ ...styles.modalTitle, margin: 0 }}>Transferir Tela para Outro Técnico</h3>
                </div>
                <span style={styles.modalSubHeader}>
                  Tela: <strong>{modalTransferir.tela}</strong> ({modalTransferir.modulo})
                </span>
              </div>

              <div style={styles.modalBody}>
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 8,
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    fontSize: 12,
                    color: "#475569",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4
                  }}
                >
                  <div>
                    👤 Técnico atual: <strong style={{ color: "#0f172a" }}>{modalTransferir.tecnico}</strong>
                  </div>
                  <div>
                    📋 Registros vinculados: <strong>{modalTransferir.tabelas?.length || 0} tabela(s)</strong> e{" "}
                    <strong>{(cenarios || []).filter((c) => c.tela === modalTransferir.tela).length} cenário(s) de QA</strong>
                  </div>
                </div>

                <div style={styles.fieldGroup}>
                  <label style={styles.label}>
                    Novo Técnico Responsável <span style={{ color: "red" }}>*</span>
                  </label>
                  <select
                    style={styles.inputModal}
                    value={novoTecnicoId}
                    onChange={(e) => setNovoTecnicoId(e.target.value)}
                    disabled={transferindo}
                    autoFocus
                  >
                    <option value="">Selecione o técnico...</option>
                    {tecnicosDisponiveis.map((u) => {
                      const ehAtual =
                        modalTransferir.tecnicos_ids?.length === 1 &&
                        modalTransferir.tecnicos_ids[0] === u.id;
                      return (
                        <option key={u.id} value={u.id} disabled={ehAtual}>
                          {u.nome}{ehAtual ? " (atual)" : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div style={styles.fieldGroup}>
                  <label style={styles.label}>Motivo / Observação (Opcional)</label>
                  <textarea
                    style={styles.textareaModal}
                    rows={3}
                    placeholder="Ex: Redistribuição de demandas, férias do desenvolvedor anterior..."
                    value={motivoTransferencia}
                    onChange={(e) => setMotivoTransferencia(e.target.value)}
                    disabled={transferindo}
                  />
                </div>

                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 8,
                    background: "#eff6ff",
                    border: "1px solid #bfdbfe",
                    fontSize: 12,
                    color: "#1e40af"
                  }}
                >
                  A tela passará imediatamente para a fila <strong>Minhas Tarefas</strong> e para os cenários de QA do novo técnico, que receberá uma notificação no sistema.
                </div>
              </div>

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  style={styles.btnModalCancel}
                  onClick={() => setModalTransferir(null)}
                  disabled={transferindo}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  style={{ ...styles.btnModalSave, background: "#2563eb", opacity: !novoTecnicoId || transferindo ? 0.6 : 1 }}
                  onClick={confirmarTransferencia}
                  disabled={!novoTecnicoId || transferindo}
                >
                  {transferindo ? "Transferindo..." : "Confirmar Transferência"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL DE LIGHTBOX / ZOOM DE IMAGEM COM NAVEGAÇÃO DE GALERIA */}
        {modalZoomImagem && (() => {
          const list = Array.isArray(modalZoomImagem.imagens)
            ? modalZoomImagem.imagens
            : typeof modalZoomImagem === "string"
            ? [modalZoomImagem]
            : [];
          const idx = typeof modalZoomImagem.index === "number" ? modalZoomImagem.index : 0;
          const currentImg = list[idx] || list[0];

          return (
            <div style={styles.lightboxOverlay} onClick={() => setModalZoomImagem(null)}>
              <div style={styles.lightboxContent} onClick={(e) => e.stopPropagation()}>
                <div style={styles.lightboxHeader}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", gap: 6 }}>
                    <ImageIcon size={16} /> Print / Evidência do Erro {list.length > 1 ? `(${idx + 1} de ${list.length})` : ""}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {list.length > 1 && (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          style={styles.btnLightboxNav}
                          disabled={idx === 0}
                          onClick={() => setModalZoomImagem({ imagens: list, index: Math.max(0, idx - 1) })}
                          title="Print Anterior"
                        >
                          <ChevronLeft size={18} color={idx === 0 ? "#64748b" : "#fff"} />
                        </button>
                        <button
                          style={styles.btnLightboxNav}
                          disabled={idx === list.length - 1}
                          onClick={() => setModalZoomImagem({ imagens: list, index: Math.min(list.length - 1, idx + 1) })}
                          title="Próximo Print"
                        >
                          <ChevronRight size={18} color={idx === list.length - 1 ? "#64748b" : "#fff"} />
                        </button>
                      </div>
                    )}
                    <button style={styles.btnLightboxClose} onClick={() => setModalZoomImagem(null)}>
                      <X size={20} color="#fff" />
                    </button>
                  </div>
                </div>
                <div style={styles.lightboxImgWrap}>
                  <img src={currentImg} alt={`Print ${idx + 1}`} style={styles.lightboxImage} />
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </AppShell>
  );
}

const styles = {
  container: {
    display: "flex",
    flexDirection: "column",
    gap: 16
  },
  headerTitleRow: {
    borderBottom: "1px solid #e5e7eb",
    paddingBottom: 12,
    marginBottom: 4
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 800,
    color: "#b91c1c",
    margin: 0,
    letterSpacing: "0.02em"
  },
  headerSubtitle: {
    fontSize: 13,
    color: "#6b7280",
    margin: "4px 0 0 0"
  },
  tableWarning: {
    background: "#fef3c7",
    border: "1px solid #fde68a",
    borderRadius: 10,
    padding: "12px 16px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap"
  },
  btnCopySql: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#fff",
    border: "1px solid #d97706",
    color: "#92400e",
    borderRadius: 8,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer"
  },
  loading: {
    textAlign: "center",
    padding: 30,
    color: "#6b7280"
  },
  err: {
    background: "#fee2e2",
    color: "#991b1b",
    padding: 12,
    borderRadius: 8,
    fontSize: 13
  },
  gridStats: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
    gap: 12
  },
  statCard: {
    background: "#fff",
    borderRadius: 16,
    border: "1px solid #e2e8f0",
    padding: "16px 20px",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },
  statLabel: {
    fontSize: 11,
    fontWeight: 700,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: "0.05em"
  },
  statValue: {
    fontSize: 26,
    fontWeight: 900,
    color: "#0f172a",
    marginTop: 4
  },
  filterBar: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: "14px 18px",
    display: "flex",
    gap: 12,
    alignItems: "center",
    flexWrap: "wrap",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },
  filterGroup: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    border: "1px solid #cbd5e1",
    borderRadius: 12,
    padding: "8px 12px",
    background: "#fff",
    flex: "1 1 200px",
    boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.02)"
  },
  inputSearch: {
    border: "none",
    outline: "none",
    width: "100%",
    fontSize: 13,
    color: "#1e293b"
  },
  selectFilter: {
    border: "none",
    outline: "none",
    width: "100%",
    fontSize: 13,
    color: "#1e293b",
    background: "transparent",
    cursor: "pointer",
    fontWeight: 500
  },
  clearBtn: {
    background: "#fff",
    border: "1px solid #cbd5e1",
    color: "#64748b",
    borderRadius: 12,
    padding: "8px 14px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.15s ease"
  },
  toggleQaBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    border: "1px solid #cbd5e1",
    borderRadius: 12,
    padding: "8px 16px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
    transition: "all 0.15s ease",
    boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.04)"
  },
  screenList: {
    display: "flex",
    flexDirection: "column",
    gap: 12
  },
  empty: {
    background: "#fff",
    padding: 30,
    borderRadius: 16,
    textAlign: "center",
    color: "#64748b",
    border: "1px solid #e2e8f0",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },
  screenCard: {
    background: "#fff",
    borderRadius: 16,
    border: "1px solid #e2e8f0",
    overflow: "hidden",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)",
    transition: "all 0.15s ease",
    cursor: "pointer"
  },
  // --- Visão de Detalhe (tela selecionada) ---
  detailWrap: {
    display: "flex",
    flexDirection: "column",
    gap: 14
  },
  detailTopBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap"
  },
  btnBackDetail: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: "#fff",
    border: "1px solid #cbd5e1",
    color: "#334155",
    fontWeight: 700,
    fontSize: 13,
    padding: "8px 14px",
    borderRadius: 10,
    cursor: "pointer"
  },
  detailCounters: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 13,
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 10,
    padding: "6px 12px"
  },
  detailHeaderCard: {
    background: "#fff",
    borderRadius: 16,
    border: "1px solid #e2e8f0",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)",
    padding: "16px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 8
  },
  screenHeader: {
    padding: "16px 20px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    cursor: "pointer",
    background: "#ffffff",
    transition: "background 0.2s"
  },
  screenTitle: {
    fontSize: 15,
    fontWeight: 800,
    color: "#0f172a"
  },
  moduleTag: {
    fontSize: 11,
    background: "#f1f5f9",
    color: "#475569",
    border: "1px solid #e2e8f0",
    padding: "2px 8px",
    borderRadius: 6,
    fontWeight: 600
  },
  statusBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontSize: 11,
    fontWeight: 700,
    padding: "3px 10px",
    borderRadius: 999,
    border: "1px solid"
  },
  screenMeta: {
    fontSize: 12,
    color: "#6b7280",
    marginTop: 4,
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    alignItems: "center"
  },
  countersBox: {
    fontSize: 12,
    background: "#f9fafb",
    border: "1px solid #e5e7eb",
    padding: "4px 10px",
    borderRadius: 8,
    display: "flex",
    gap: 6
  },
  btnExpand: {
    background: "transparent",
    border: "none",
    color: "#6b7280",
    cursor: "pointer",
    padding: 4,
    display: "flex",
    alignItems: "center"
  },
  screenBody: {
    borderTop: "1px solid #f1f5f9",
    padding: "16px 18px",
    background: "#fafafa"
  },
  bodyTopRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    flexWrap: "wrap",
    gap: 8
  },
  cenariosTitle: {
    fontSize: 14,
    fontWeight: 800,
    color: "#1e293b",
    margin: 0
  },
  cenariosSub: {
    fontSize: 12,
    color: "#64748b",
    margin: "2px 0 0 0"
  },
  btnAddCenario: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#b91c1c",
    color: "#fff",
    border: "none",
    borderRadius: 8,
    padding: "7px 14px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer"
  },
  btnAddCrud: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#eff6ff",
    color: "#1d4ed8",
    border: "1px solid #bfdbfe",
    borderRadius: 8,
    padding: "7px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer"
  },
  crudShortcutBox: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "12px 14px",
    borderRadius: 10,
    background: "#eff6ff",
    border: "1px solid #bfdbfe",
    marginBottom: 4,
  },
  btnCrudModal: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "9px 14px",
    borderRadius: 8,
    border: "none",
    background: "#2563eb",
    color: "#fff",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },
  emptyCenarios: {
    background: "#fff",
    border: "1px dashed #cbd5e1",
    borderRadius: 10,
    padding: "24px 16px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 10,
    color: "#64748b",
    fontSize: 13
  },
  btnStartTesting: {
    background: "#eff6ff",
    color: "#1d4ed8",
    border: "1px solid #bfdbfe",
    borderRadius: 8,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
    marginTop: 4
  },
  cenariosList: {
    display: "flex",
    flexDirection: "column",
    gap: 10
  },
  cenarioCard: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 8,
    padding: "12px 14px",
    boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.03)"
  },
  cenarioMain: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 14,
    flexWrap: "wrap"
  },
  cenarioHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 4
  },
  cenarioIndex: {
    fontSize: 11,
    fontWeight: 800,
    color: "#94a3b8",
    background: "#f1f5f9",
    padding: "2px 6px",
    borderRadius: 4
  },
  cenarioTitulo: {
    fontSize: 14,
    color: "#0f172a"
  },
  cenarioDesc: {
    fontSize: 12,
    color: "#475569",
    marginTop: 4,
    lineHeight: 1.4,
    whiteSpace: "pre-wrap"
  },
  erroBox: {
    marginTop: 8,
    background: "#fef2f2",
    border: "1px solid #fee2e2",
    borderRadius: 6,
    padding: "8px 10px"
  },
  erroBoxTitle: {
    fontSize: 11,
    fontWeight: 700,
    color: "#b91c1c",
    display: "flex",
    alignItems: "center",
    gap: 4
  },
  erroBoxContent: {
    fontSize: 12,
    color: "#991b1b",
    marginTop: 3,
    whiteSpace: "pre-wrap"
  },
  correcaoBox: {
    marginTop: 8,
    background: "#f0fdf4",
    border: "1px solid #dcfce7",
    borderRadius: 6,
    padding: "8px 10px"
  },
  correcaoBoxTitle: {
    fontSize: 11,
    fontWeight: 700,
    color: "#15803d",
    display: "flex",
    alignItems: "center",
    gap: 4
  },
  correcaoBoxContent: {
    fontSize: 12,
    color: "#166534",
    marginTop: 3,
    whiteSpace: "pre-wrap"
  },
  cenarioActions: {
    display: "flex",
    alignItems: "center",
    gap: 10
  },
  statusButtonsGroup: {
    display: "flex",
    border: "1px solid #e2e8f0",
    borderRadius: 8,
    overflow: "hidden"
  },
  btnStatusOpt: {
    border: "none",
    borderRight: "1px solid #e2e8f0",
    padding: "6px 10px",
    fontSize: 11,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 4,
    transition: "all 0.15s"
  },
  btnIconAction: {
    background: "#f8fafc",
    border: "1px solid #cbd5e1",
    borderRadius: 6,
    padding: 6,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center"
  },
  btnIconActionDanger: {
    background: "#fef2f2",
    border: "1px solid #fecaca",
    borderRadius: 6,
    padding: 6,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center"
  },
  /* MODAL */
  modalOverlay: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: "rgba(15, 23, 42, 0.45)",
    backdropFilter: "blur(4px)",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 9999,
    padding: 16
  },
  modalCard: {
    background: "#fff",
    borderRadius: 14,
    width: "100%",
    maxWidth: 580,
    maxHeight: "90vh",
    boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden"
  },
  modalHeader: {
    padding: "14px 20px",
    borderBottom: "1px solid #e2e8f0",
    flexShrink: 0
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: 800,
    color: "#0f172a",
    margin: 0
  },
  modalSubHeader: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 2,
    display: "block"
  },
  modalBody: {
    padding: "16px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 12,
    overflowY: "auto",
    maxHeight: "calc(90vh - 130px)"
  },
  fieldGroup: {
    display: "flex",
    flexDirection: "column",
    gap: 6
  },
  label: {
    fontSize: 12,
    fontWeight: 700,
    color: "#334155"
  },
  inputModal: {
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    outline: "none"
  },
  textareaModal: {
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    outline: "none",
    resize: "vertical"
  },
  modalFooter: {
    padding: "12px 20px",
    borderTop: "1px solid #f1f5f9",
    background: "#f8fafc",
    display: "flex",
    justifyContent: "flex-end",
    gap: 10,
    flexShrink: 0
  },
  btnModalCancel: {
    background: "#fff",
    border: "1px solid #cbd5e1",
    color: "#475569",
    borderRadius: 8,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer"
  },
  btnModalSave: {
    background: "#b91c1c",
    border: "none",
    color: "#fff",
    borderRadius: 8,
    padding: "8px 18px",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer"
  },

  /* ESTILOS DE PRINT / EVIDÊNCIA */
  printPreviewWrap: {
    marginTop: 8,
    padding: "8px 10px",
    background: "#fff",
    border: "1px solid #fecaca",
    borderRadius: 8,
    display: "flex",
    flexDirection: "column",
    gap: 6
  },
  printHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6
  },
  btnVerPrint: {
    background: "#fef2f2",
    border: "1px solid #fca5a5",
    color: "#b91c1c",
    borderRadius: 6,
    padding: "3px 8px",
    fontSize: 11,
    fontWeight: 700,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 4
  },
  galleryGrid: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4
  },
  galleryItem: {
    position: "relative",
    cursor: "pointer",
    borderRadius: 6,
    overflow: "hidden",
    border: "1px solid #fca5a5",
    background: "#f8fafc",
    lineHeight: 0
  },
  galleryThumb: {
    height: 70,
    width: 110,
    objectFit: "cover",
    cursor: "pointer"
  },
  galleryBadge: {
    position: "absolute",
    bottom: 4,
    right: 4,
    background: "rgba(15, 23, 42, 0.75)",
    color: "#fff",
    fontSize: 10,
    fontWeight: 700,
    padding: "1px 5px",
    borderRadius: 4
  },
  multiPrintListWrap: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))",
    gap: 10,
    maxHeight: 180,
    overflowY: "auto",
    padding: 8,
    background: "#f8fafc",
    borderRadius: 8,
    border: "1px solid #e2e8f0"
  },
  multiPrintItem: {
    display: "flex",
    flexDirection: "column",
    background: "#fff",
    border: "1px solid #cbd5e1",
    borderRadius: 8,
    overflow: "hidden",
    boxShadow: "0 1px 2px rgba(0,0,0,0.05)"
  },
  multiPrintThumbWrap: {
    position: "relative",
    width: "100%",
    height: 75,
    cursor: "pointer",
    background: "#0f172a",
    overflow: "hidden",
    lineHeight: 0
  },
  multiPrintThumb: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    cursor: "pointer"
  },
  multiPrintBadge: {
    position: "absolute",
    bottom: 4,
    right: 4,
    background: "rgba(15, 23, 42, 0.8)",
    color: "#fff",
    fontSize: 10,
    fontWeight: 700,
    padding: "1px 5px",
    borderRadius: 4
  },
  multiPrintInfo: {
    padding: "6px 8px",
    display: "flex",
    flexDirection: "column",
    gap: 4
  },
  btnVerPrintMini: {
    background: "#eff6ff",
    border: "1px solid #bfdbfe",
    color: "#1d4ed8",
    borderRadius: 6,
    padding: "3px 6px",
    fontSize: 10,
    fontWeight: 700,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 2,
    flex: 1,
    justifyContent: "center"
  },
  btnRemoveImg: {
    background: "#fee2e2",
    border: "1px solid #fca5a5",
    color: "#dc2626",
    borderRadius: 6,
    padding: "3px 6px",
    fontSize: 10,
    fontWeight: 700,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 2,
    flex: 1,
    justifyContent: "center"
  },
  uploadContainer: {
    display: "flex",
    flexDirection: "column",
    gap: 8
  },
  pasteHintBox: {
    background: "#fffbeb",
    border: "1px solid #fde68a",
    borderRadius: 8,
    padding: "8px 12px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8
  },
  btnColarClipboard: {
    background: "#b91c1c",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 4
  },
  uploadArea: {
    border: "2px dashed #cbd5e1",
    borderRadius: 8,
    padding: "10px",
    textAlign: "center",
    background: "#f8fafc",
    cursor: "pointer",
    transition: "all 0.2s"
  },
  uploadBtnLabel: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    color: "#475569",
    fontSize: 12,
    cursor: "pointer"
  },
  lightboxOverlay: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: "rgba(15, 23, 42, 0.85)",
    backdropFilter: "blur(6px)",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10000,
    padding: 20
  },
  lightboxContent: {
    maxWidth: "90vw",
    maxHeight: "90vh",
    display: "flex",
    flexDirection: "column",
    gap: 10
  },
  lightboxHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center"
  },
  btnLightboxNav: {
    background: "rgba(255, 255, 255, 0.2)",
    border: "none",
    borderRadius: 6,
    width: 32,
    height: 32,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer"
  },
  btnLightboxClose: {
    background: "rgba(255, 255, 255, 0.2)",
    border: "none",
    borderRadius: "50%",
    width: 32,
    height: 32,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer"
  },
  lightboxImgWrap: {
    overflow: "auto",
    maxHeight: "82vh",
    borderRadius: 8,
    border: "1px solid rgba(255, 255, 255, 0.2)",
    background: "#0f172a",
    display: "flex",
    justifyContent: "center"
  },
  lightboxImage: {
    maxWidth: "100%",
    maxHeight: "80vh",
    objectFit: "contain",
    borderRadius: 6
  }
};
