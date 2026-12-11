import * as React from "react";
import {
  Plus,
  ArrowLeftRight,
  Landmark,
  Trash2,
  Loader2,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  Wallet,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { maskMoneyBR } from "@/lib/br-format";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  ModalShell,
  ConfirmModal,
  Secao,
  inputCls,
  labelCls,
  brl,
  numBR,
  fmtDate,
  todayISO,
  firstOfMonthISO,
} from "./finUi";
import { DbGrid, type DbGridCol } from "./DbGrid";
import {
  FinRaiz,
  FinHero,
  FinTitulo,
  FinCard,
  FinPill,
  FinRotulo,
  FinCruz,
  FinVazio,
} from "./fin/FinKit";
import { acumularSaldo } from "./fin/finLogica";

/* ============================================================
   LivroCaixaWindow — o LEDGER central do financeiro (V1 100% fiel, pele
   dark). Contas (caixa/banco/pix) + lançamentos por período com SALDO
   ACUMULADO (ordem-dependente → DbGrid com TODAS as colunas sortable:false) +
   transferências (par C/D vinculado por id_transferencia) + teto de imposto.
   Grounding: livro-caixa.controller/routes + LivroCaixaPage V1.
   Endpoints (MASTER): /livro-caixa/{contas,config,lancamentos,transferencia}.
   ============================================================ */

type Conta = {
  id: number;
  conta_nome: string;
  conta_tipo: string;
  saldo_inicial: number;
  data_saldo_inicial: string;
  saldo_atual: number;
  ativo?: boolean;
};
type Lancamento = {
  id: number;
  data: string;
  historico: string;
  tipo: string; // C | D
  valor: number;
  documento?: string;
  origem?: string; // MA | CP | CR | TR
  plano_descricao?: string;
  centro_descricao?: string;
  id_transferencia?: number | null;
};
type Opt = { value: string; label: string };

const CONTA_TIPOS: Opt[] = [
  { value: "caixa", label: "Caixa" },
  { value: "banco", label: "Banco" },
  { value: "pix", label: "PIX" },
  { value: "outro", label: "Outro" },
];
const ORIGEM_LABEL: Record<string, string> = {
  MA: "Manual",
  CP: "Conta a pagar",
  CR: "Conta a receber",
  TR: "Transferência",
};

/** storageKey da grade do extrato (larguras redimensionáveis lembradas; nenhuma coluna ordena). */
const GRADE_LIVRO = chaveGrade("livro-caixa");

type LinhaCaixa = Lancamento & { saldo: number };

export function LivroCaixaWindow() {
  const queryClient = useQueryClient();
  const [contaId, setContaId] = React.useState<number | null>(null);
  const [de, setDe] = React.useState(firstOfMonthISO());
  const [ate, setAte] = React.useState(todayISO());
  const [modal, setModal] = React.useState<"novo" | "transfer" | "contas" | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);
  const [delId, setDelId] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const { data: contas } = useQuery({
    queryKey: ["caixa", "contas"],
    queryFn: async (): Promise<Conta[]> => {
      const { data } = await api.get("/livro-caixa/contas");
      return (data?.data ?? data ?? []) as Conta[];
    },
  });

  React.useEffect(() => {
    if (contaId == null && contas && contas.length > 0) setContaId(contas[0].id);
  }, [contas, contaId]);

  const { data: config } = useQuery({
    queryKey: ["caixa", "config"],
    queryFn: async () => {
      const { data } = await api.get("/livro-caixa/config");
      return (data?.data ?? data ?? {}) as {
        teto_com_imposto_mensal?: number;
        acumulado_mes?: number;
      };
    },
  });

  const { data: extrato, isLoading } = useQuery({
    queryKey: ["caixa", "lancamentos", contaId, de, ate],
    enabled: contaId != null,
    queryFn: async () => {
      const { data } = await api.get("/livro-caixa/lancamentos", {
        params: { conta_id: contaId, de, ate },
      });
      const resp = (data?.data ?? data) as
        { saldo_anterior?: number; lancamentos?: Lancamento[] } | Lancamento[];
      const saldoAnterior = Array.isArray(resp) ? 0 : Number(resp?.saldo_anterior ?? 0);
      const lancamentos = (Array.isArray(resp) ? resp : (resp?.lancamentos ?? [])) as Lancamento[];
      return { saldoAnterior, lancamentos };
    },
  });

  const saldoAnterior = extrato?.saldoAnterior ?? 0;
  const lancs = React.useMemo(() => extrato?.lancamentos ?? [], [extrato]);
  const entradas = lancs.filter((l) => l.tipo === "C").reduce((a, l) => a + Number(l.valor), 0);
  const saidas = lancs.filter((l) => l.tipo === "D").reduce((a, l) => a + Number(l.valor), 0);
  const saldoFinal = saldoAnterior + entradas - saidas;
  const totalGeral = (contas ?? []).reduce((a, c) => a + Number(c.saldo_atual), 0);

  /* saldo acumulado por linha (ordem-dependente) */
  const rows: LinhaCaixa[] = React.useMemo(
    () => acumularSaldo(saldoAnterior, lancs),
    [saldoAnterior, lancs],
  );

  const teto = Number(config?.teto_com_imposto_mensal ?? 0);
  const acumulado = Number(config?.acumulado_mes ?? 0);
  const tetoPct = teto > 0 ? Math.min(100, (acumulado / teto) * 100) : 0;

  async function excluirLancamento(id: number) {
    try {
      await api.delete(`/livro-caixa/lancamentos/${id}`);
      await queryClient.invalidateQueries({ queryKey: ["caixa"] });
      setToast("Lançamento excluído.");
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível excluir.");
    } finally {
      setDelId(null);
    }
  }

  const contaSel = contas?.find((c) => c.id === contaId);

  const colunas = React.useMemo<DbGridCol<LinhaCaixa>[]>(
    () => [
      {
        key: "data",
        label: "Data",
        w: 104,
        sortable: false,
        render: (l) => <span className="fin-num fin-t2 text-[12.5px]">{fmtDate(l.data)}</span>,
      },
      {
        key: "historico",
        label: "Histórico",
        w: 260,
        flex: true,
        sortable: false,
        render: (l) => (
          <span title={l.historico}>
            <span className="fin-neutro">{l.historico || "—"}</span>
            {l.documento && <span className="fin-muted ml-2 text-[12px]">doc {l.documento}</span>}
          </span>
        ),
      },
      {
        key: "origem",
        label: "Origem",
        w: 170,
        sortable: false,
        render: (l) => (
          <span className="fin-selo">{ORIGEM_LABEL[l.origem ?? "MA"] ?? l.origem ?? "Manual"}</span>
        ),
      },
      {
        key: "plano",
        label: "Plano / Centro",
        w: 180,
        sortable: false,
        render: (l) => (
          <span className="fin-t2 text-[12.5px]">
            {[l.plano_descricao, l.centro_descricao].filter(Boolean).join(" · ") || "—"}
          </span>
        ),
      },
      {
        key: "entrada",
        label: "Entrada",
        w: 124,
        align: "right",
        sortable: false,
        render: (l) => (
          <span className="fin-num fin-ok">{l.tipo === "C" ? brl(Number(l.valor)) : ""}</span>
        ),
      },
      {
        key: "saida",
        label: "Saída",
        w: 124,
        align: "right",
        sortable: false,
        render: (l) => (
          <span className="fin-num fin-risco">{l.tipo === "D" ? brl(Number(l.valor)) : ""}</span>
        ),
      },
      {
        key: "saldo",
        label: "Saldo",
        w: 134,
        align: "right",
        sortable: false,
        render: (l) => (
          <span className={`fin-num font-semibold ${l.saldo < 0 ? "fin-risco" : "fin-neutro"}`}>
            {brl(l.saldo)}
          </span>
        ),
      },
      {
        key: "__excluir",
        label: "",
        w: 56,
        sortable: false,
        render: (l) => (
          <button
            type="button"
            onClick={() => setDelId(l.id)}
            aria-label={l.origem === "TR" ? "Excluir transferência" : "Excluir lançamento"}
            title={l.origem === "TR" ? "Excluir transferência (os dois lados)" : "Excluir"}
            className="fin-btn-icone opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        ),
      },
    ],
    [],
  );

  const kpis = [
    { l: "Saldo anterior", v: saldoAnterior, c: "fin-t2" },
    { l: "Entradas", v: entradas, c: "fin-ok" },
    { l: "Saídas", v: saidas, c: "fin-risco" },
    { l: "Saldo final", v: saldoFinal, c: saldoFinal < 0 ? "fin-risco" : "fin-neutro" },
  ];
  const semConta = contaId == null;
  const vazio = !semConta && !isLoading && rows.length === 0;

  return (
    <FinRaiz className="fin-janela text-foreground">
      {/* Cabeçalho compacto + ações */}
      <FinHero compacto>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="fin-icone">
              <BookOpen className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <FinTitulo as="h1" teal texto="Livro *Caixa*" className="text-[22px]" />
              <p className="fin-t2 mt-0.5 flex items-center gap-2 text-[12px]">
                <FinCruz tipo="traco" /> Conta corrente de caixa e bancos — o ledger de onde saem
                DRE e fluxo.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setModal("novo")}
              disabled={!contas?.length}
              className="fin-btn fin-btn--cheio"
            >
              <Plus className="h-4 w-4" aria-hidden /> Lançamento
            </button>
            <button
              type="button"
              onClick={() => setModal("transfer")}
              disabled={(contas?.length ?? 0) < 2}
              title={
                (contas?.length ?? 0) < 2 ? "Precisa de 2+ contas" : "Transferência entre contas"
              }
              className="fin-btn"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden /> Transferência
            </button>
            <button type="button" onClick={() => setModal("contas")} className="fin-btn">
              <Landmark className="h-4 w-4" aria-hidden /> Contas
            </button>
          </div>
        </div>
      </FinHero>

      {/* Período e contas */}
      <div className="fin-barra flex flex-wrap items-end gap-x-3 gap-y-2">
        <div className="w-[136px]">
          <span className={labelCls}>De</span>
          <input
            type="date"
            value={de}
            onChange={(e) => setDe(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="w-[136px]">
          <span className={labelCls}>Até</span>
          <input
            type="date"
            value={ate}
            onChange={(e) => setAte(e.target.value)}
            className={inputCls}
          />
        </div>
        <div
          role="group"
          aria-label="Conta"
          className="flex flex-1 flex-wrap items-center gap-1.5 pb-1"
        >
          {(contas ?? []).map((c) => (
            <FinPill key={c.id} compacta ativa={contaId === c.id} onClick={() => setContaId(c.id)}>
              <Wallet className="h-3.5 w-3.5" aria-hidden />
              {c.conta_nome}
              <span className="fin-num font-normal">{brl(c.saldo_atual)}</span>
            </FinPill>
          ))}
        </div>
        {contas && contas.length > 0 && (
          <div className="fin-t2 pb-1.5 text-[12.5px]">
            Total geral:{" "}
            <b className={`fin-num ${totalGeral < 0 ? "fin-risco" : "fin-ok"}`}>
              {brl(totalGeral)}
            </b>
          </div>
        )}
      </div>

      {/* Resumo do período + teto */}
      <div className="fin-barra">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {kpis.map((k) => (
            <FinCard key={k.l} className="fin-kpi">
              <FinRotulo>{k.l}</FinRotulo>
              <div className={`fin-kpi__v ${k.c}`}>{brl(k.v)}</div>
            </FinCard>
          ))}
        </div>
        {teto > 0 && (
          <div className="mt-2 flex items-center gap-3">
            <div className="fin-t2 flex items-center gap-1.5 text-[12px]">
              <AlertTriangle
                className={`h-3.5 w-3.5 ${acumulado > teto ? "fin-risco" : "fin-aviso"}`}
                aria-hidden
              />
              Teto de imposto do mês
            </div>
            <div
              className="relative h-2 flex-1 overflow-hidden rounded-full bg-[color:var(--fin-borda)]"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(tetoPct)}
              aria-label="Teto de imposto do mês"
            >
              <div
                className={`absolute inset-y-0 left-0 rounded-full ${acumulado > teto ? "bg-[color:var(--fin-risco)]" : "bg-[color:var(--fin-aviso)]"}`}
                style={{ width: `${tetoPct}%` }}
              />
            </div>
            <div className="fin-num fin-t2 text-[12px]">
              {brl(acumulado)} / {brl(teto)}
            </div>
          </div>
        )}
      </div>

      {/* Extrato — DbGrid padrão, SEM ordenação (o saldo acumulado depende da ordem das linhas) */}
      <div className="fin-grade fin-folga-dock relative flex min-h-0 flex-1 flex-col">
        {semConta ? (
          <FinVazio
            className="m-6"
            titulo="Cadastre uma conta de caixa/banco para começar."
            texto="Use o botão Contas no topo."
          />
        ) : (
          <>
            {isLoading && <p className="fin-t2 p-8 text-center text-[13px]">carregando…</p>}
            <DbGrid<LinhaCaixa>
              cols={colunas}
              rows={rows}
              rowKey={(l) => String(l.id)}
              storageKey={GRADE_LIVRO}
              isLoading={isLoading}
              emptyText=""
              resetKey={`${contaId}|${de}|${ate}`}
              rowHeight={40}
              keyboardNav
              ariaLabel="Extrato do Livro Caixa"
              headerClassName="fin-grade__cab"
            />
            {vazio && (
              <FinVazio
                className="absolute inset-x-6 top-16"
                titulo={`Sem lançamentos no período para ${contaSel?.conta_nome ?? "a conta"}.`}
                texto="Ajuste as datas para ver outros lançamentos."
              />
            )}
          </>
        )}
      </div>

      {modal === "novo" && (
        <NovoLancamentoModal
          contas={contas ?? []}
          contaIdInicial={contaId ?? undefined}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            queryClient.invalidateQueries({ queryKey: ["caixa"] });
            setToast("Lançamento registrado.");
          }}
        />
      )}
      {modal === "transfer" && (
        <TransferenciaModal
          contas={contas ?? []}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            queryClient.invalidateQueries({ queryKey: ["caixa"] });
            setToast("Transferência registrada.");
          }}
        />
      )}
      {modal === "contas" && (
        <ContasModal
          contas={contas ?? []}
          onClose={() => setModal(null)}
          onChanged={() => queryClient.invalidateQueries({ queryKey: ["caixa"] })}
        />
      )}

      {delId != null && (
        <ConfirmModal
          title="Excluir lançamento?"
          desc="O lançamento é removido do livro caixa. Se for uma transferência, os dois lados são apagados. Baixas de contas (CP/CR) devem ser estornadas na própria conta, não aqui."
          onCancel={() => setDelId(null)}
          onConfirm={() => excluirLancamento(delId)}
        />
      )}

      <div className="pointer-events-none absolute bottom-14 left-1/2 z-50 -translate-x-1/2">
        {toast && (
          <div className="fin-toast" role="status">
            <CheckCircle2 className="fin-ok h-4 w-4" aria-hidden />
            {toast}
          </div>
        )}
      </div>
    </FinRaiz>
  );
}

/* ————————————————— Selects auxiliares ————————————————— */
function usePlanoCentro() {
  const { data: planos } = useQuery({
    queryKey: ["caixa", "planos"],
    queryFn: async (): Promise<Opt[]> => {
      const { data } = await api.get("/financeiro/plano-contas");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({
        value: String(r.id),
        label: `${r.codigo ?? ""} — ${r.descricao ?? ""}`,
      }));
    },
  });
  const { data: centros } = useQuery({
    queryKey: ["caixa", "centros"],
    queryFn: async (): Promise<Opt[]> => {
      const { data } = await api.get("/financeiro/centro-custo");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({ value: String(r.id), label: String(r.descricao ?? "") }));
    },
  });
  return { planos: planos ?? [], centros: centros ?? [] };
}

/* ————————————————— Novo Lançamento ————————————————— */
function NovoLancamentoModal({
  contas,
  contaIdInicial,
  onClose,
  onSaved,
}: {
  contas: Conta[];
  contaIdInicial?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { planos, centros } = usePlanoCentro();
  const [tipo, setTipo] = React.useState<"C" | "D">("D");
  const [contaId, setContaId] = React.useState(String(contaIdInicial ?? contas[0]?.id ?? ""));
  const [data, setData] = React.useState(todayISO());
  const [valor, setValor] = React.useState("");
  const [historico, setHistorico] = React.useState("");
  const [plano, setPlano] = React.useState("");
  const [centro, setCentro] = React.useState("");
  const [documento, setDocumento] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function salvar() {
    setErr(null);
    if (!contaId) return setErr("Escolha a conta.");
    if (!historico.trim()) return setErr("Informe o histórico.");
    if (numBR(valor) <= 0) return setErr("Informe um valor maior que zero.");
    setBusy(true);
    try {
      await api.post("/livro-caixa/lancamentos", {
        conta_id: Number(contaId),
        data,
        tipo,
        valor: numBR(valor),
        historico: historico.trim(),
        id_plano_contas: plano ? Number(plano) : null,
        id_centro_custo: centro ? Number(centro) : null,
        documento: documento || null,
      });
      onSaved();
    } catch (e) {
      const resp = (e as { response?: { data?: { error?: string } } })?.response;
      setErr(resp?.data?.error || "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell gaveta title="Novo lançamento" onClose={onClose}>
      <Secao className="mb-2.5">Lançamento</Secao>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        <div role="group" aria-label="Tipo do lançamento" className="col-span-2 flex gap-2">
          {(["C", "D"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tipo === t}
              onClick={() => setTipo(t)}
              className={`fin-btn flex-1 ${
                tipo === t ? (t === "C" ? "fin-btn--cheio" : "fin-btn--risco") : ""
              }`}
            >
              {t === "C" ? "Crédito (entrada)" : "Débito (saída)"}
            </button>
          ))}
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Conta</span>
          <select value={contaId} onChange={(e) => setContaId(e.target.value)} className={inputCls}>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.conta_nome}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Data</span>
          <input
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Valor</span>
          <input
            value={valor}
            onChange={(e) => setValor(maskMoneyBR(e.target.value))}
            inputMode="numeric"
            placeholder="0,00"
            className={`${inputCls} fin-num text-right`}
          />
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Histórico</span>
          <input
            value={historico}
            onChange={(e) => setHistorico(e.target.value)}
            placeholder="Descrição do lançamento"
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Plano de contas</span>
          <select value={plano} onChange={(e) => setPlano(e.target.value)} className={inputCls}>
            <option value="">— Opcional —</option>
            {planos.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Centro de custo</span>
          <select value={centro} onChange={(e) => setCentro(e.target.value)} className={inputCls}>
            <option value="">— Opcional —</option>
            {centros.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Documento</span>
          <input
            value={documento}
            onChange={(e) => setDocumento(e.target.value)}
            placeholder="Opcional"
            className={inputCls}
          />
        </div>
      </div>
      {err && (
        <p className="fin-erro mt-3" role="alert">
          <AlertTriangle className="h-4 w-4" aria-hidden /> {err}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="fin-btn">
          Cancelar
        </button>
        <button type="button" onClick={salvar} disabled={busy} className="fin-btn fin-btn--cheio">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Salvar
        </button>
      </div>
    </ModalShell>
  );
}

/* ————————————————— Transferência ————————————————— */
function TransferenciaModal({
  contas,
  onClose,
  onSaved,
}: {
  contas: Conta[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [origem, setOrigem] = React.useState(String(contas[0]?.id ?? ""));
  const [destino, setDestino] = React.useState(String(contas[1]?.id ?? ""));
  const [valor, setValor] = React.useState("");
  const [data, setData] = React.useState(todayISO());
  const [historico, setHistorico] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function salvar() {
    setErr(null);
    if (!origem || !destino) return setErr("Escolha as contas.");
    if (origem === destino) return setErr("Origem e destino devem ser diferentes.");
    if (numBR(valor) <= 0) return setErr("Informe um valor maior que zero.");
    setBusy(true);
    try {
      await api.post("/livro-caixa/transferencia", {
        conta_origem: Number(origem),
        conta_destino: Number(destino),
        valor: numBR(valor),
        data,
        historico: historico.trim() || "Transferência entre contas",
      });
      onSaved();
    } catch (e) {
      const resp = (e as { response?: { data?: { error?: string } } })?.response;
      setErr(resp?.data?.error || "Não foi possível transferir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell gaveta title="Transferência entre contas" onClose={onClose}>
      <Secao className="mb-2.5">Transferência</Secao>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        <div>
          <span className={labelCls}>De (origem)</span>
          <select value={origem} onChange={(e) => setOrigem(e.target.value)} className={inputCls}>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.conta_nome}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Para (destino)</span>
          <select value={destino} onChange={(e) => setDestino(e.target.value)} className={inputCls}>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.conta_nome}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Valor</span>
          <input
            value={valor}
            onChange={(e) => setValor(maskMoneyBR(e.target.value))}
            inputMode="numeric"
            placeholder="0,00"
            className={`${inputCls} fin-num text-right`}
          />
        </div>
        <div>
          <span className={labelCls}>Data</span>
          <input
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Histórico</span>
          <input
            value={historico}
            onChange={(e) => setHistorico(e.target.value)}
            placeholder="Transferência entre contas"
            className={inputCls}
          />
        </div>
      </div>
      {err && (
        <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-risk">
          <AlertTriangle className="h-4 w-4" aria-hidden /> {err}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="fin-btn">
          Cancelar
        </button>
        <button type="button" onClick={salvar} disabled={busy} className="fin-btn fin-btn--cheio">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Transferir
        </button>
      </div>
    </ModalShell>
  );
}

/* ————————————————— Contas (CRUD) ————————————————— */
function ContasModal({
  contas,
  onClose,
  onChanged,
}: {
  contas: Conta[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [nome, setNome] = React.useState("");
  const [tipo, setTipo] = React.useState("caixa");
  const [saldoIni, setSaldoIni] = React.useState("");
  const [dataIni, setDataIni] = React.useState(todayISO());
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function criar() {
    setErr(null);
    if (!nome.trim()) return setErr("Informe o nome da conta.");
    setBusy(true);
    try {
      await api.post("/livro-caixa/contas", {
        conta_nome: nome.trim(),
        conta_tipo: tipo,
        saldo_inicial: numBR(saldoIni),
        data_saldo_inicial: dataIni,
      });
      setNome("");
      setSaldoIni("");
      onChanged();
    } catch (e) {
      const resp = (e as { response?: { data?: { error?: string } } })?.response;
      setErr(resp?.data?.error || "Não foi possível criar a conta.");
    } finally {
      setBusy(false);
    }
  }
  async function excluir(id: number) {
    try {
      await api.delete(`/livro-caixa/contas/${id}`);
      onChanged();
    } catch (e) {
      const resp = (e as { response?: { data?: { error?: string } } })?.response;
      setErr(resp?.data?.error || "Não foi possível excluir (pode ter lançamentos).");
    }
  }

  return (
    <ModalShell gaveta wide title="Contas de caixa e bancos" onClose={onClose}>
      <Secao className="mb-2.5">Contas cadastradas</Secao>
      <div className="space-y-1.5">
        {contas.length === 0 && <FinVazio titulo="Nenhuma conta cadastrada ainda." />}
        {contas.map((c) => (
          <div key={c.id} className="fin-subcard flex items-center gap-3 !py-2">
            <Wallet className="fin-muted h-4 w-4" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-medium">{c.conta_nome}</div>
              <div className="fin-muted text-[12px] uppercase tracking-wide">
                {CONTA_TIPOS.find((t) => t.value === c.conta_tipo)?.label ?? c.conta_tipo} · inicial{" "}
                {brl(c.saldo_inicial)} em {fmtDate(c.data_saldo_inicial)}
              </div>
            </div>
            <div className="fin-num fin-t2 text-[13px]">{brl(c.saldo_atual)}</div>
            <button
              type="button"
              onClick={() => excluir(c.id)}
              title="Excluir conta"
              className="fin-btn-icone"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </div>

      <Secao className="mb-2.5 mt-4">Nova conta</Secao>
      <div className="fin-subcard">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <div className="col-span-2">
            <span className={labelCls}>Nome</span>
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Caixa geral, Banco Itaú…"
              className={inputCls}
            />
          </div>
          <div>
            <span className={labelCls}>Tipo</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={inputCls}>
              {CONTA_TIPOS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className={labelCls}>Saldo inicial</span>
            <input
              value={saldoIni}
              onChange={(e) => setSaldoIni(maskMoneyBR(e.target.value))}
              inputMode="numeric"
              placeholder="0,00"
              className={`${inputCls} fin-num text-right`}
            />
          </div>
          <div>
            <span className={labelCls}>Data do saldo</span>
            <input
              type="date"
              value={dataIni}
              onChange={(e) => setDataIni(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="col-span-2 flex justify-end">
            <button
              type="button"
              onClick={criar}
              disabled={busy}
              className="fin-btn fin-btn--cheio"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Plus className="h-4 w-4" aria-hidden />
              )}
              Adicionar conta
            </button>
          </div>
        </div>
        {err && (
          <p className="fin-erro mt-2" role="alert">
            <AlertTriangle className="h-4 w-4" aria-hidden /> {err}
          </p>
        )}
      </div>
    </ModalShell>
  );
}
