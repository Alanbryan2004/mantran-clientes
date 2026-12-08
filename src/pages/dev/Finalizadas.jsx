import { useEffect, useMemo, useState } from "react";
import AppShell from "./components/AppShell";
import { apiGet, apiPatch, criarNotificacao } from "./services/api";
import { useAuth } from "./contexts/AuthContext";
import { CheckCircle2, ArrowRightLeft } from "lucide-react";

export default function Finalizadas() {
  const { user } = useAuth();
  const isAdmin = (user?.perfil || "").trim().toLowerCase() === "administrador";

  const [telas, setTelas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");

  const [usuarios, setUsuarios] = useState([]);
  const [buscaTela, setBuscaTela] = useState("");
  const [buscaTecnico, setBuscaTecnico] = useState("");

  // Estados para edição de endpoints
  const [editingTable, setEditingTable] = useState(null);
  const [tempEndpoints, setTempEndpoints] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  // Estados para transferência de técnico (somente Administrador)
  const [modalTransferir, setModalTransferir] = useState(null);
  const [novoTecnicoId, setNovoTecnicoId] = useState("");
  const [motivoTransferencia, setMotivoTransferencia] = useState("");
  const [transferindo, setTransferindo] = useState(false);

  async function carregar() {
    try {
      setErro("");
      setLoading(true);

      let listaUsuarios = [];
      try {
        listaUsuarios = await apiGet("/rest/v1/usuario?select=id,nome,login,perfil,e_tecnico,ativo&ativo=eq.true&order=nome.asc");
      } catch {
        listaUsuarios = await apiGet("/rest/v1/usuario?select=id,nome,login,perfil,ativo&ativo=eq.true&order=nome.asc");
      }

      const [tarefas, horas] = await Promise.all([
        apiGet(
          `/rest/v1/controle_api` +
            `?select=id,tela,nome_tabela,tecnico_id,tecnico_nome,endpoints` +
            `&status_api=eq.Finalizado` +
            `&status_teste=eq.Finalizado` +
            `&status_documentacao=eq.Finalizado`
        ),
        apiGet(
          `/rest/v1/apontamento_tempo` +
            `?select=controle_api_id,inicio,fim` +
            `&fim=not.is.null`
        ),
      ]);

      const apenasTecnicos = (listaUsuarios || []).filter((u) => {
        if (typeof u.e_tecnico === "boolean") {
          return u.e_tecnico;
        }
        if (u.perfil === "Tecnico") return true;
        if (u.perfil === "Administrador" && ["alan", "gabriel", "daniel", "guilherme"].includes((u.login || "").toLowerCase())) {
          return true;
        }
        return false;
      });

      setUsuarios(apenasTecnicos);

      const usuarioNomePorId = new Map(
        (listaUsuarios || []).map((u) => [u.id, u.nome])
      );

      const mapa = {};

      for (const t of tarefas || []) {
        const nomeTela = (t.tela || "").trim() || (t.nome_tabela || "").trim() || "Sem Nome";
        if (!mapa[nomeTela]) {
          mapa[nomeTela] = {
            tela: nomeTela,
            tabelas: [],
            horas: 0,
            tecnicos: new Set(),
            tecnicos_ids: new Set(),
            endpoints: new Set(),
          };
        }

        mapa[nomeTela].tabelas.push({
          id: t.id,
          nome_tabela: t.nome_tabela,
          endpoints: t.endpoints || []
        });

        const nomeTecResolvido = (t.tecnico_id && usuarioNomePorId.get(t.tecnico_id)) || t.tecnico_nome;
        if (nomeTecResolvido) {
          mapa[nomeTela].tecnicos.add(nomeTecResolvido);
        }
        if (t.tecnico_id) {
          mapa[nomeTela].tecnicos_ids.add(t.tecnico_id);
        }

        if (t.endpoints && Array.isArray(t.endpoints)) {
          for (const ep of t.endpoints) {
            if (ep && ep.trim()) {
              mapa[nomeTela].endpoints.add(ep.trim());
            }
          }
        }

        const horasTabela = (horas || []).filter(
          (h) => h.controle_api_id === t.id
        );

        for (const h of horasTabela) {
          const inicio = new Date(h.inicio);
          const fim = new Date(h.fim);
          mapa[nomeTela].horas += (fim - inicio) / 36e5;
        }
      }

      const lista = Object.values(mapa).map(item => ({
        ...item,
        tecnico: Array.from(item.tecnicos).join(", ") || "Sem Técnico",
        tecnicos_ids: Array.from(item.tecnicos_ids),
        endpoints: Array.from(item.endpoints),
      }));
      setTelas(lista);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  function abrirModalTransferir(telaObj) {
    if (!isAdmin) return;
    setModalTransferir(telaObj);
    setNovoTecnicoId("");
    setMotivoTransferencia("");
  }

  async function confirmarTransferencia() {
    if (!modalTransferir || !novoTecnicoId) {
      alert("Selecione o novo técnico responsável.");
      return;
    }
    const novoTec = (usuarios || []).find((u) => u.id === novoTecnicoId);
    if (!novoTec) return;

    const nomeTela = modalTransferir.tela;
    const tecnicoAnterior = modalTransferir.tecnico || "Sem Técnico";

    setTransferindo(true);
    try {
      const agora = new Date().toISOString();
      for (const tb of modalTransferir.tabelas || []) {
        await apiPatch(`/rest/v1/controle_api?id=eq.${encodeURIComponent(tb.id)}`, {
          tecnico_id: novoTec.id,
          tecnico_nome: novoTec.nome,
          updated_at: agora
        });
      }

      // Atualiza também os cenários de QA vinculados (sem alterar updated_at)
      await apiPatch(`/rest/v1/qa_cenarios?tela=eq.${encodeURIComponent(nomeTela)}`, {
        tecnico_id: novoTec.id,
        tecnico_nome: novoTec.nome
      }).catch(() => {});

      try {
        const adminNome = user?.nome || user?.login || "Administrador";
        const sufixoMotivo = motivoTransferencia.trim() ? ` Motivo: ${motivoTransferencia.trim()}` : "";
        await criarNotificacao({
          titulo: `🔄 Tela Transferida para Você: ${nomeTela}`,
          mensagem: `${adminNome} transferiu a tela "${nomeTela}" (antes com ${tecnicoAnterior}) para você.${sufixoMotivo}`,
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
            motivo: motivoTransferencia.trim() || null
          }
        });
      } catch {}

      setModalTransferir(null);
      await carregar();
    } catch (e) {
      alert("Erro ao transferir tela: " + (e?.message || String(e)));
    } finally {
      setTransferindo(false);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  const telasFiltradas = useMemo(() => {
    const qTela = buscaTela.trim().toLowerCase();
    const qTec = buscaTecnico.trim().toLowerCase();
    const usuarioSelecionado = buscaTecnico
      ? usuarios.find((u) => (u.nome || "").toLowerCase() === qTec)
      : null;

    return telas.filter((t) => {
      const matchTela = !qTela
        || (t.tela || "").toLowerCase().includes(qTela)
        || (t.tabelas || []).some((tb) => (tb.nome_tabela || "").toLowerCase().includes(qTela));

      const matchTecnico = !buscaTecnico
        || (usuarioSelecionado && (t.tecnicos_ids || []).includes(usuarioSelecionado.id))
        || (t.tecnico || "").toLowerCase().includes(qTec);

      return matchTela && matchTecnico;
    });
  }, [telas, usuarios, buscaTela, buscaTecnico]);

  const mediaHorasFiltradas = useMemo(() => {
    const total = telasFiltradas.reduce((s, t) => s + t.horas, 0);
    return telasFiltradas.length ? total / telasFiltradas.length : 0;
  }, [telasFiltradas]);

  // Funções para controle do Modal de Edição de Endpoints
  function abrirModalEdicao(tb) {
    setEditingTable(tb);
    setTempEndpoints(tb.endpoints ? [...tb.endpoints] : []);
  }

  function fecharModalEdicao() {
    setEditingTable(null);
    setTempEndpoints([]);
  }

  function adicionarNovoEndpoint() {
    setTempEndpoints([...tempEndpoints, ""]);
  }

  function atualizarEndpointTemporario(index, valor) {
    const novos = [...tempEndpoints];
    novos[index] = valor;
    setTempEndpoints(novos);
  }

  function removerEndpointTemporario(index) {
    const novos = tempEndpoints.filter((_, i) => i !== index);
    setTempEndpoints(novos);
  }

  async function salvarAlteracoesEndpoints() {
    if (!editingTable) return;
    setIsSaving(true);
    try {
      const filtrados = tempEndpoints.map(ep => ep.trim()).filter(Boolean);
      await apiPatch(`/rest/v1/controle_api?id=eq.${editingTable.id}`, {
        endpoints: filtrados
      });
      fecharModalEdicao();
      await carregar();
    } catch (e) {
      setErro("Erro ao salvar endpoints: " + (e.message || String(e)));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <AppShell 
      title="Telas Finalizadas" 
      subtitle="Histórico de desenvolvimento, endpoints e métricas de telas entregues"
      icon={CheckCircle2}
    >
      {loading && <div>Carregando...</div>}
      {erro && <div style={styles.err}>{erro}</div>}

      {!loading && !erro && (
        <>
          {/* 🔍 FILTROS */}
          <div style={styles.filterBar}>
            <input
              placeholder="🔍 Filtrar por Nome da Tela..."
              value={buscaTela}
              onChange={(e) => setBuscaTela(e.target.value)}
              style={styles.filterInput}
            />

            <select
              value={buscaTecnico}
              onChange={(e) => setBuscaTecnico(e.target.value)}
              style={styles.filterSelect}
            >
              <option value="">👤 Todos os Técnicos</option>
              {usuarios.map((u) => (
                <option key={u.id} value={u.nome}>
                  {u.nome}
                </option>
              ))}
            </select>

            {(buscaTela || buscaTecnico) && (
              <button
                onClick={() => {
                  setBuscaTela("");
                  setBuscaTecnico("");
                }}
                style={styles.clearBtn}
              >
                Limpar Filtros
              </button>
            )}
          </div>

          {/* 🔢 CARDS TOPO */}
          <div style={styles.grid}>
            <Card
              title="Total de Telas Finalizadas"
              value={telasFiltradas.length}
            />
            <Card
              title="Média de Horas por Tela"
              value={formatarHHMM(mediaHorasFiltradas)}
            />
          </div>

          {/* 🔴 FIELDSETS POR TELA */}
          <div style={styles.wrapper}>
            {telasFiltradas.map((t) => (
              <fieldset key={t.tela} style={styles.fieldset}>
                <legend style={styles.legend}>{t.tela}</legend>

                <div style={styles.innerCard}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <span>⏱️ Horas totais: <strong>{formatarHHMM(t.horas)}</strong></span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span>👤 Finalizado por: <strong>{t.tecnico}</strong></span>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => abrirModalTransferir(t)}
                          title="Transferir esta tela para outro técnico"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "4px 9px",
                            borderRadius: 7,
                            border: "1px solid #cbd5e1",
                            background: "#fff",
                            color: "#1e293b",
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: "pointer"
                          }}
                        >
                          <ArrowRightLeft size={12} color="#2563eb" />
                          Transferir
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <ul style={styles.ul}>
                  {t.tabelas.map((tb) => (
                    <li key={tb.id} style={styles.tableLi}>
                      <div style={styles.tableNameRow}>
                        <span style={styles.tableName}>🔹 {tb.nome_tabela}</span>
                        <button
                          style={styles.editBtn}
                          onClick={() => abrirModalEdicao(tb)}
                          title="Editar ou Adicionar Endpoints para esta tabela"
                        >
                          ✏️ Editar Endpoints
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                {t.endpoints && t.endpoints.length > 0 && (
                  <div style={styles.endpointsContainer}>
                    <div style={styles.endpointsTitle}>🔗 Resumo Geral de Endpoints da Tela:</div>
                    <div style={styles.endpointsList}>
                      {t.endpoints.map((ep, i) => (
                        <span key={i} style={styles.endpointTagGlobal}>
                          {ep}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </fieldset>
            ))}

            {telasFiltradas.length === 0 && (
              <div style={styles.empty}>
                Nenhuma tela finalizada encontrada com estes filtros
              </div>
            )}
          </div>
        </>
      )}

      {/* MODAL DE TRANSFERÊNCIA DE TÉCNICO (SOMENTE ADMINISTRADOR) */}
      {modalTransferir && isAdmin && (
        <div style={styles.modalOverlay} onClick={() => !transferindo && setModalTransferir(null)}>
          <div style={{ ...styles.modalContent, maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={{ ...styles.modalTitle, display: "flex", alignItems: "center", gap: 8 }}>
                <ArrowRightLeft size={18} color="#2563eb" />
                Transferir Tela: <span style={styles.modalTableHighlight}>{modalTransferir.tela}</span>
              </h3>
              <button style={styles.modalCloseBtn} onClick={() => !transferindo && setModalTransferir(null)}>✖</button>
            </div>
            <div style={styles.modalBody}>
              <div style={{ fontSize: 12, color: "#475569", marginBottom: 12 }}>
                👤 Técnico atual: <strong style={{ color: "#0f172a" }}>{modalTransferir.tecnico}</strong> • 📋 {modalTransferir.tabelas?.length || 0} tabela(s)
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#334155", marginBottom: 5 }}>
                  Novo Técnico Responsável *
                </label>
                <select
                  value={novoTecnicoId}
                  onChange={(e) => setNovoTecnicoId(e.target.value)}
                  disabled={transferindo}
                  style={{ width: "100%", padding: "9px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
                >
                  <option value="">Selecione o técnico...</option>
                  {usuarios.map((u) => {
                    const ehAtual = modalTransferir.tecnicos_ids?.length === 1 && modalTransferir.tecnicos_ids[0] === u.id;
                    return (
                      <option key={u.id} value={u.id} disabled={ehAtual}>
                        {u.nome}{ehAtual ? " (atual)" : ""}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#334155", marginBottom: 5 }}>
                  Motivo / Observação (Opcional)
                </label>
                <textarea
                  rows={3}
                  value={motivoTransferencia}
                  onChange={(e) => setMotivoTransferencia(e.target.value)}
                  disabled={transferindo}
                  placeholder="Ex: Redistribuição de demandas, férias..."
                  style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, resize: "vertical" }}
                />
              </div>
            </div>
            <div style={styles.modalFooter}>
              <button style={styles.cancelBtn} onClick={() => setModalTransferir(null)} disabled={transferindo}>
                Cancelar
              </button>
              <button
                style={{ ...styles.saveBtn, background: "#2563eb", opacity: !novoTecnicoId || transferindo ? 0.6 : 1 }}
                onClick={confirmarTransferencia}
                disabled={!novoTecnicoId || transferindo}
              >
                {transferindo ? "Transferindo..." : "Confirmar Transferência"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🔮 MODAL DE EDIÇÃO DE ENDPOINTS */}
      {editingTable && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                Editar Endpoints: <span style={styles.modalTableHighlight}>{editingTable.nome_tabela}</span>
              </h3>
              <button style={styles.modalCloseBtn} onClick={fecharModalEdicao}>✖</button>
            </div>
            
            <div style={styles.modalBody}>
              <div style={styles.modalSubtitle}>
                Adicione, altere ou remova as rotas de API desenvolvidas para esta tabela. As modificações serão salvas diretamente no banco de dados.
              </div>
              
              <div style={styles.modalEndpointsList}>
                {tempEndpoints.map((ep, i) => (
                  <div key={i} style={styles.modalEndpointRow}>
                    <input
                      style={styles.modalEndpointInput}
                      value={ep}
                      placeholder="Ex: /rest/v1/nome_tabela..."
                      onChange={(e) => atualizarEndpointTemporario(i, e.target.value)}
                    />
                    <button
                      style={styles.modalBtnRemove}
                      onClick={() => removerEndpointTemporario(i)}
                      title="Remover"
                    >
                      ✖
                    </button>
                  </div>
                ))}
                
                {tempEndpoints.length === 0 && (
                  <div style={styles.modalEmpty}>Nenhum endpoint adicionado para esta tabela.</div>
                )}
              </div>

              <button style={styles.modalBtnAdd} onClick={adicionarNovoEndpoint}>
                ➕ Adicionar Endpoint
              </button>
            </div>

            <div style={styles.modalFooter}>
              <button 
                style={styles.modalBtnCancel} 
                onClick={fecharModalEdicao}
                disabled={isSaving}
              >
                Cancelar
              </button>
              <button 
                style={styles.modalBtnSave} 
                onClick={salvarAlteracoesEndpoints}
                disabled={isSaving}
              >
                {isSaving ? "Salvando..." : "Salvar Alterações"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function formatarHHMM(horasDecimais) {
  const h = Math.floor(horasDecimais);
  const m = Math.round((horasDecimais - h) * 60);
  return `${h}h ${m}m`;
}

function Card({ title, value }) {
  return (
    <div style={styles.card}>
      <div style={styles.cardTitle}>{title}</div>
      <div style={styles.cardValue}>{value}</div>
    </div>
  );
}

const styles = {
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 16,
    marginBottom: 24,
  },

  card: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: "16px 20px",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },
  cardTitle: { fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" },
  cardValue: { fontSize: 26, fontWeight: 900, color: "#0f172a", marginTop: 4 },

  wrapper: {
    display: "flex",
    flexDirection: "column",
    gap: 20,
  },

  fieldset: {
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: "18px 20px",
    background: "#fff",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },

  legend: {
    padding: "0 8px",
    fontWeight: 800,
    color: "#dc2626",
    fontSize: 15,
  },

  innerCard: {
    background: "#fef2f2",
    border: "1px solid #fecaca",
    borderRadius: 10,
    padding: "10px 12px",
    marginBottom: 10,
    fontSize: 13,
  },

  ul: {
    paddingLeft: 0,
    listStyleType: "none",
    fontSize: 13,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },

  tableLi: {
    background: "#f9fafb",
    border: "1px solid #f3f4f6",
    borderRadius: 10,
    padding: "8px 12px",
  },

  tableNameRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },

  tableName: {
    fontSize: 14,
    fontWeight: 700,
    color: "#1f2937",
  },

  editBtn: {
    background: "#eff6ff",
    color: "#2563eb",
    border: "1px solid #bfdbfe",
    borderRadius: 8,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.2s ease",
  },

  tableEndpointsList: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },

  noEndpoints: {
    fontSize: 12,
    color: "#9ca3af",
    fontStyle: "italic",
    marginTop: 4,
  },

  empty: {
    padding: 20,
    textAlign: "center",
    color: "#6b7280",
  },

  err: {
    background: "#fee2e2",
    color: "#991b1b",
    border: "1px solid #fecaca",
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
  },

  endpointsContainer: {
    marginTop: 16,
    paddingTop: 14,
    borderTop: "1px dashed #e5e7eb",
  },

  endpointsTitle: {
    fontSize: 12,
    fontWeight: 700,
    color: "#6b7280",
    marginBottom: 8,
  },

  endpointsList: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
  },

  endpointTag: {
    background: "#e0f2fe",
    color: "#0369a1",
    padding: "4px 8px",
    borderRadius: 6,
    fontSize: 12,
    fontFamily: "monospace",
    border: "1px solid #bae6fd",
  },

  endpointTagGlobal: {
    background: "#f3f4f6",
    color: "#4b5563",
    padding: "4px 8px",
    borderRadius: 6,
    fontSize: 11,
    fontFamily: "monospace",
    border: "1px solid #e5e7eb",
  },

  filterBar: {
    display: "flex",
    gap: 12,
    marginBottom: 20,
    background: "#fff",
    padding: "14px 18px",
    borderRadius: 16,
    border: "1px solid #e2e8f0",
    alignItems: "center",
    flexWrap: "wrap",
    boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)"
  },

  filterInput: {
    flex: 1,
    minWidth: 200,
    padding: "8px 14px",
    borderRadius: 12,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    color: "#1e293b",
    outline: "none",
    transition: "border-color 0.2s",
  },

  filterSelect: {
    minWidth: 200,
    padding: "8px 14px",
    borderRadius: 12,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    color: "#1e293b",
    background: "#fff",
    outline: "none",
    cursor: "pointer",
    fontWeight: 500
  },

  clearBtn: {
    padding: "8px 16px",
    borderRadius: 12,
    border: "1px solid #cbd5e1",
    background: "#fff",
    color: "#64748b",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "background 0.2s",
  },

  /* 🔮 MODAL STYLES */
  modalOverlay: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: "rgba(15, 23, 42, 0.4)", // Slate escuro transparente
    backdropFilter: "blur(8px)", // Efeito desfoque
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 9999,
  },

  modalContent: {
    background: "#ffffff",
    width: "100%",
    maxWidth: 550,
    borderRadius: 16,
    boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)",
    display: "flex",
    flexDirection: "column",
    maxHeight: "85vh",
    overflow: "hidden",
    animation: "modalFadeIn 0.3s ease-out",
  },

  modalHeader: {
    padding: "16px 20px",
    borderBottom: "1px solid #f1f5f9",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },

  modalTitle: {
    fontSize: 16,
    fontWeight: 800,
    color: "#0f172a",
    margin: 0,
  },

  modalTableHighlight: {
    color: "#2563eb",
  },

  modalCloseBtn: {
    background: "none",
    border: "none",
    fontSize: 16,
    color: "#64748b",
    cursor: "pointer",
    padding: 4,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "50%",
    width: 28,
    height: 28,
    transition: "all 0.2s",
    ":hover": {
      background: "#f1f5f9",
      color: "#0f172a",
    }
  },

  modalBody: {
    padding: "20px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },

  modalSubtitle: {
    fontSize: 13,
    color: "#475569",
    lineHeight: 1.5,
  },

  modalEndpointsList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    maxHeight: 250,
    overflowY: "auto",
    paddingRight: 4,
  },

  modalEndpointRow: {
    display: "flex",
    gap: 8,
    alignItems: "center",
  },

  modalEndpointInput: {
    flex: 1,
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    fontSize: 13,
    outline: "none",
    transition: "border-color 0.2s",
    fontFamily: "monospace",
    ":focus": {
      borderColor: "#2563eb",
    }
  },

  modalBtnRemove: {
    background: "#fef2f2",
    color: "#ef4444",
    border: "1px solid #fee2e2",
    borderRadius: 8,
    padding: "10px 12px",
    cursor: "pointer",
    fontSize: 12,
    fontWeight: "bold",
    transition: "all 0.2s",
    ":hover": {
      background: "#fee2e2",
    }
  },

  modalEmpty: {
    fontSize: 13,
    color: "#94a3b8",
    textAlign: "center",
    padding: "20px 0",
    fontStyle: "italic",
  },

  modalBtnAdd: {
    alignSelf: "flex-start",
    background: "#ffffff",
    color: "#0f172a",
    border: "1px solid #cbd5e1",
    borderRadius: 8,
    padding: "8px 14px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 6,
    transition: "all 0.2s",
    ":hover": {
      background: "#f8fafc",
      borderColor: "#94a3b8",
    }
  },

  modalFooter: {
    padding: "16px 20px",
    borderTop: "1px solid #f1f5f9",
    display: "flex",
    justifyContent: "flex-end",
    gap: 12,
    background: "#f8fafc",
  },

  modalBtnCancel: {
    background: "#ffffff",
    color: "#475569",
    border: "1px solid #cbd5e1",
    borderRadius: 8,
    padding: "10px 16px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.2s",
  },

  modalBtnSave: {
    background: "#2563eb",
    color: "#ffffff",
    border: "none",
    borderRadius: 8,
    padding: "10px 18px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.2s",
  },
};
