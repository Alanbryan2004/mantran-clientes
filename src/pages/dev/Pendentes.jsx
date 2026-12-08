import { useEffect, useState } from "react";
import AppShell from "./components/AppShell";
import { apiGet, apiPatch, criarNotificacao } from "./services/api";
import { useAuth } from "./contexts/AuthContext";
import { ListFilter, UserPlus } from "lucide-react";

const TIPOS = ["Cadastro", "Documento", "Arquitetura"];
const NIVEIS = ["Facil", "Medio", "Dificil", "Senior"];

export default function Pendentes() {
  const { user } = useAuth();
  const isAdmin = (user?.perfil || "").trim().toLowerCase() === "administrador";

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");

  // técnicos disponíveis para atribuição (somente Administrador)
  const [tecnicos, setTecnicos] = useState([]);
  const [tecnicoSelecionadoPorRow, setTecnicoSelecionadoPorRow] = useState({});

  // filtros
  const [buscaNome, setBuscaNome] = useState("");
  const [tipo, setTipo] = useState("");
  const [nivel, setNivel] = useState("");
  const [minCampos, setMinCampos] = useState("");

  // ordenação
  const [orderBy, setOrderBy] = useState("qtd_campos");
  const [orderDir, setOrderDir] = useState("asc");

  // estado de salvamento por linha
  const [savingId, setSavingId] = useState(null);

  function montarQuery() {
    let q =
      `/rest/v1/controle_api` +
      `?select=id,tela,nome_tabela,tipo_tabela,nivel_api,qtd_campos,modulo,created_at` +
      `&tecnico_id=is.null`;

    if (buscaNome) q += `&nome_tabela=ilike.*${buscaNome}*`;
    if (tipo) q += `&tipo_tabela=eq.${tipo}`;
    if (nivel) q += `&nivel_api=eq.${nivel}`;
    if (minCampos) q += `&qtd_campos=gte.${minCampos}`;

    q += `&order=${orderBy}.${orderDir}`;

    return q;
  }

  async function carregar() {
    try {
      setErro("");
      setLoading(true);
      const data = await apiGet(montarQuery());
      setRows(data || []);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      try {
        const lista = await apiGet(
          "/rest/v1/usuario?select=id,nome,login,perfil,e_tecnico,ativo&ativo=eq.true&order=nome.asc"
        );
        const apenasTecnicos = (lista || []).filter((u) => {
          const perfil = (u.perfil || "").trim().toLowerCase();
          if (perfil === "cliente") return false;
          return u.e_tecnico === true || perfil.includes("tecnico");
        });
        setTecnicos(apenasTecnicos);
      } catch {
        setTecnicos([]);
      }
    })();
  }, [isAdmin]);

  useEffect(() => {
    const timer = setTimeout(() => {
      carregar();
    }, 400);
    return () => clearTimeout(timer);
  }, [buscaNome]);

  async function atribuirParaTecnico(row) {
    if (!isAdmin || !row || savingId) return;
    const tecnicoId = tecnicoSelecionadoPorRow[row.id];
    if (!tecnicoId) {
      alert("Selecione um técnico para atribuir esta tarefa.");
      return;
    }
    const tec = tecnicos.find((u) => u.id === tecnicoId);
    if (!tec) return;

    const nomeTela = (row.tela || "").trim() || (row.nome_tabela || "").trim();

    try {
      setSavingId(row.id);

      const res = await apiPatch(
        `/rest/v1/controle_api?id=eq.${row.id}&tecnico_id=is.null`,
        {
          tecnico_id: tec.id,
          tecnico_nome: tec.nome,
          tela: nomeTela,
          status_api: "Pendente",
        }
      );

      if (!res || res.length === 0) {
        alert("Essa tarefa já foi assumida ou atribuída a outro técnico.");
        carregar();
        return;
      }

      try {
        const adminNome = user?.nome || user?.login || "Administrador";
        await criarNotificacao({
          titulo: `📌 Nova Tarefa Atribuída: ${nomeTela}`,
          mensagem: `${adminNome} atribuiu a tela "${nomeTela}" para você.`,
          tipo: "tarefa_atribuida",
          destinatario_usuario_id: tec.id,
          dados_extras: {
            modulo: "dev",
            acao: "atribuicao",
            tela: nomeTela,
            controle_api_id: row.id,
            tecnico_id: tec.id,
            tecnico_nome: tec.nome,
            atribuido_por: adminNome,
          },
        });
      } catch {
        // notificação opcional
      }

      setTecnicoSelecionadoPorRow((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      carregar();
    } catch (e) {
      alert(e.message || String(e));
    } finally {
      setSavingId(null);
    }
  }

  async function assumirTarefa(row) {
    if (!row || savingId) return;
    const nomeTela = (row.tela || "").trim() || (row.nome_tabela || "").trim();

    try {
      setSavingId(row.id);

      const res = await apiPatch(
        `/rest/v1/controle_api?id=eq.${row.id}&tecnico_id=is.null`,
        {
          tecnico_id: user.id,
          tecnico_nome: user.nome,
          tela: nomeTela,
          status_api: "Trabalhando",
          data_inicio: new Date().toISOString(),
        }
      );

      if (!res || res.length === 0) {
        alert("Essa tarefa já foi assumida por outro técnico.");
        carregar();
        return;
      }

      carregar();
    } catch (e) {
      alert(e.message || String(e));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <AppShell 
      title="Telas Pendentes" 
      subtitle="Fila de desenvolvimento de APIs e telas aguardando atribuição de técnico"
      icon={ListFilter}
    >
      {/* FILTROS */}
      <div style={styles.filters}>
        <input
          placeholder="Buscar nome..."
          value={buscaNome}
          onChange={(e) => setBuscaNome(e.target.value)}
          style={styles.input}
        />

        <select value={tipo} onChange={(e) => setTipo(e.target.value)} style={styles.input}>
          <option value="">Tipo (Todos)</option>
          {TIPOS.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>

        <select value={nivel} onChange={(e) => setNivel(e.target.value)} style={styles.input}>
          <option value="">Nível (Todos)</option>
          {NIVEIS.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>

        <input
          placeholder="Campos mín"
          type="number"
          value={minCampos}
          onChange={(e) => setMinCampos(e.target.value)}
          style={styles.input}
        />

        <select value={orderBy} onChange={(e) => setOrderBy(e.target.value)} style={styles.input}>
          <option value="tipo_tabela">Ordenar por Tipo</option>
          <option value="nivel_api">Ordenar por Nível</option>
          <option value="qtd_campos">Ordenar por Campos</option>
        </select>

        <select value={orderDir} onChange={(e) => setOrderDir(e.target.value)} style={styles.input}>
          <option value="asc">Crescente</option>
          <option value="desc">Decrescente</option>
        </select>

        <button style={styles.filterBtn} onClick={carregar}>
          Aplicar
        </button>
      </div>

      {loading && <div>Carregando...</div>}
      {erro && <div style={styles.err}>{erro}</div>}

      {!loading && !erro && (
        <div style={styles.list}>
          {rows.length === 0 && (
            <div style={styles.empty}>Nenhuma tarefa pendente 🎉</div>
          )}

          {rows.map((r) => (
            <div key={r.id} style={styles.card}>
              <div style={styles.title}>{r.nome_tabela}</div>

              <div style={styles.meta}>
                <span>Tipo: {r.tipo_tabela}</span>
                <span>Nível: {r.nivel_api}</span>
                <span>Campos: {r.qtd_campos}</span>
                <span>Módulo: {r.modulo}</span>
              </div>

              <div style={styles.cardActions}>
                <button
                  style={{ ...styles.btn, opacity: savingId === r.id ? 0.65 : 1 }}
                  disabled={savingId !== null}
                  onClick={() => assumirTarefa(r)}
                >
                  {savingId === r.id ? "Salvando..." : "Assumir tarefa"}
                </button>

                {isAdmin && (
                  <div style={styles.assignBox}>
                    <select
                      value={tecnicoSelecionadoPorRow[r.id] || ""}
                      disabled={savingId !== null}
                      onChange={(e) =>
                        setTecnicoSelecionadoPorRow((prev) => ({
                          ...prev,
                          [r.id]: e.target.value,
                        }))
                      }
                      style={styles.assignSelect}
                    >
                      <option value="">Selecionar técnico...</option>
                      {tecnicos.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nome}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={savingId !== null || !tecnicoSelecionadoPorRow[r.id]}
                      onClick={() => atribuirParaTecnico(r)}
                      style={{
                        ...styles.assignBtn,
                        opacity: savingId !== null || !tecnicoSelecionadoPorRow[r.id] ? 0.55 : 1,
                        cursor: savingId !== null || !tecnicoSelecionadoPorRow[r.id] ? "not-allowed" : "pointer",
                      }}
                    >
                      <UserPlus size={14} />
                      <span>{savingId === r.id ? "Atribuindo..." : "Atribuir"}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}

const styles = {
  filters: {
    display: "flex",
    gap: 12,
    flexWrap: "wrap",
    marginBottom: 16,
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: "14px 18px",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },
  input: {
    padding: "8px 12px",
    borderRadius: 10,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    color: "#1e293b",
    background: "#fff"
  },
  filterBtn: {
    background: "#dc2626",
    color: "#fff",
    border: "none",
    borderRadius: 10,
    padding: "8px 18px",
    cursor: "pointer",
    fontWeight: 700,
    boxShadow: "0 1px 2px 0 rgba(0,0,0,0.05)"
  },
  list: { display: "grid", gap: 12 },
  card: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 18,
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },
  title: { fontSize: 16, fontWeight: 800, color: "#0f172a", marginBottom: 6 },
  meta: {
    display: "flex",
    gap: 14,
    fontSize: 12,
    color: "#64748b",
    flexWrap: "wrap",
    marginBottom: 12,
  },
  cardActions: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  assignBox: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
    paddingLeft: 10,
    borderLeft: "1px solid #e2e8f0",
  },
  assignSelect: {
    padding: "7px 11px",
    borderRadius: 10,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    color: "#1e293b",
    background: "#f8fafc",
    minWidth: 185,
  },
  assignBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: "#2563eb",
    color: "#fff",
    border: "none",
    borderRadius: 10,
    padding: "8px 14px",
    fontWeight: 700,
    fontSize: 13,
    boxShadow: "0 1px 2px 0 rgba(0,0,0,0.05)",
  },
  btn: {
    background: "#16a34a",
    color: "#fff",
    border: "none",
    borderRadius: 10,
    padding: "8px 16px",
    cursor: "pointer",
    fontWeight: 700,
    boxShadow: "0 1px 2px 0 rgba(0,0,0,0.05)"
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
  err: {
    background: "#fee2e2",
    color: "#991b1b",
    border: "1px solid #fecaca",
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
  },
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.4)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 50,
  },
  modal: {
    background: "#fff",
    borderRadius: 16,
    padding: 18,
    width: 420,
  },
  label: {
    display: "flex",
    flexDirection: "column",
    fontSize: 13,
    marginBottom: 12,
  },
  actions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: 10,
  },
  confirm: {
    background: "#2563eb",
    color: "#fff",
    border: "none",
    borderRadius: 8,
    padding: "6px 12px",
    cursor: "pointer",
  },
};
