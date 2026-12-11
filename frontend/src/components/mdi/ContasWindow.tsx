import * as React from "react";
import {
  Search,
  Plus,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Trash2,
  Undo2,
  Receipt,
  FileText,
  Layers,
  ListPlus,
  CheckCheck,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { maskMoneyBR } from "@/lib/br-format";
import {
  ModalShell,
  ConfirmModal,
  ParcelasEditor,
  Secao,
  type Parcela,
  inputCls,
  labelCls,
  brl,
  numBR,
  fmtDate,
  todayISO,
  firstOfMonthISO,
} from "./finUi";
import { DbGrid, type DbGridCol } from "./DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  FinRaiz,
  FinHero,
  FinTitulo,
  FinCard,
  FinPill,
  FinRotulo,
  FinCruz,
  FinVazio,
  FinInfo,
} from "./fin/FinKit";
import {
  DICA_SALDO_EM_ABERTO,
  hojeLocalISO,
  mensagemDoErro,
  saldoAbertoDaConta,
  saldoVencidoDaConta,
  tomDoSelo,
  totaisDaLista,
} from "./fin/finLogica";
import { RelatorioContasModal } from "./fin/FinRelatorioContas";
import { LoteContaModal } from "./fin/FinLoteConta";
import { LoteContasModal } from "./fin/FinLoteContas";
import { BaixaLoteModal } from "./fin/FinBaixaLoteGaveta";
import {
  alternarUma,
  alternarVisiveis,
  contaElegivel,
  estadoDosVisiveis,
  manterElegiveis,
} from "./fin/finBaixaLote";
import type { StatusRel } from "./fin/finRelatorio";
import { analisarBaixa, saldoDaParcela, valorSugeridoComDesconto } from "./fin/finBaixa";

/* ============================================================
   ContasWindow — o NÚCLEO do financeiro (Contas a Pagar/Receber), 100%
   fiel ao V1 na pele dark. CP e CR são espelhos → um só componente
   parametrizado por `modo`. Cadastro com ParcelasEditor, baixa
   (parcial/integral, juros/desconto, split fiscal no pagar), extrato
   conta-corrente, estorno, cancelar parcelas abertas.
   Backend: /financeiro/contas-{pagar,receber}/* (GERENCIA+).
   ============================================================ */

type Modo = "pagar" | "receber";
type Row = Record<string, unknown> & { id: number };
type Opt = { value: string; label: string };

type Cfg = {
  titulo: string;
  sub: string;
  base: string;
  favLabel: string;
  favEndpoint: string;
  favNomeField: string; // fornecedor_nome | cliente_nome
  favIdField: string; // id_fornecedor | id_cliente
  favQueryParam: string; // idFornecedor | idCliente
  verbo: string; // Pagamento | Recebimento
  verboAcao: string; // Pagar | Receber
  valorBaixaField: string; // valor_pago | valor_recebido
  dataBaixaField: string; // data_pagamento | data_recebimento
  valorAcumField: string; // valor_pago | valor_recebido (na conta)
  quitadoVencField: string; // pago_periodo_venc | recebido_periodo_venc (parcelas que vencem no período)
  quitadoBaixaField: string; // pago_periodo | recebido_periodo (baixas com data no período)
  statusQuitado: string; // PAGO | RECEBIDO
  filtrarPorQuitado: string; // pagamento | recebimento
  temSplitFiscal: boolean;
  temCancelarAbertas: boolean;
};

const CFG: Record<Modo, Cfg> = {
  pagar: {
    titulo: "Contas a Pagar",
    sub: "compromissos financeiros e fornecedores",
    base: "/financeiro/contas-pagar",
    favLabel: "Fornecedor",
    favEndpoint: "/financeiro/fin-fornecedores",
    favNomeField: "fornecedor_nome",
    favIdField: "id_fornecedor",
    favQueryParam: "idFornecedor",
    verbo: "Pagamento",
    verboAcao: "Pagar",
    valorBaixaField: "valor_pago",
    dataBaixaField: "data_pagamento",
    valorAcumField: "valor_pago",
    quitadoVencField: "pago_periodo_venc",
    quitadoBaixaField: "pago_periodo",
    statusQuitado: "PAGO",
    filtrarPorQuitado: "pagamento",
    temSplitFiscal: true,
    temCancelarAbertas: true,
  },
  receber: {
    titulo: "Contas a Receber",
    sub: "receitas e clientes",
    base: "/financeiro/contas-receber",
    favLabel: "Cliente",
    favEndpoint: "/financeiro/fin-clientes",
    favNomeField: "cliente_nome",
    favIdField: "id_cliente",
    favQueryParam: "idCliente",
    verbo: "Recebimento",
    verboAcao: "Receber",
    valorBaixaField: "valor_recebido",
    dataBaixaField: "data_recebimento",
    valorAcumField: "valor_recebido",
    quitadoVencField: "recebido_periodo_venc",
    quitadoBaixaField: "recebido_periodo",
    statusQuitado: "RECEBIDO",
    filtrarPorQuitado: "recebimento",
    temSplitFiscal: false,
    temCancelarAbertas: false,
  },
};

const s = (r: Record<string, unknown>, k: string) => (r[k] == null ? "" : String(r[k]));
const n = (r: Record<string, unknown>, k: string) => Number(r[k]) || 0;

/** Selo de situação (identidade do Financeiro): aberto neutro · vence hoje âmbar · vencido vermelho · pago/recebido teal.
 *  O texto diz a situação; a cor é complemento. `venc` (opcional) habilita "Vence hoje" (só apresentação). */
function statusBadge(status: string, cfg: Cfg, venc?: string) {
  const tom = tomDoSelo(status, cfg.statusQuitado, venc, hojeLocalISO());
  const rotulo = {
    aberto: "Em aberto",
    hoje: "Vence hoje",
    vencido: "Vencido",
    quitado: cfg.statusQuitado === "PAGO" ? "Pago" : "Recebido",
    cancelado: "Cancelado",
  }[tom];
  return <span className={`fin-selo fin-selo--${tom}`}>{rotulo}</span>;
}

/** Situação da lista → situação do relatório (que só conhece Todas/Em aberto/Vencidas/Quitadas; "Cancelada" não existe nas parcelas). */
function situacaoParaRelatorio(status: string, quitado: string): StatusRel {
  if (status === "ABERTO" || status === "VENCIDO") return status;
  if (status === quitado) return "QUITADO";
  return "";
}

function useAux(cfg: Cfg) {
  const { data: favs } = useQuery({
    queryKey: ["contas", cfg.base, "favs"],
    queryFn: async (): Promise<Opt[]> => {
      const { data } = await api.get(cfg.favEndpoint);
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({
        value: s(r, "id"),
        label: s(r, "nome_fantasia") || s(r, "nome_razao"),
      }));
    },
  });
  const { data: planos } = useQuery({
    queryKey: ["contas", "planos"],
    queryFn: async (): Promise<Opt[]> => {
      const { data } = await api.get("/financeiro/plano-contas");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({
        value: s(r, "id"),
        label: `${s(r, "codigo")} — ${s(r, "descricao")}`,
      }));
    },
  });
  const { data: centros } = useQuery({
    queryKey: ["contas", "centros"],
    queryFn: async (): Promise<Opt[]> => {
      const { data } = await api.get("/financeiro/centro-custo");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({ value: s(r, "id"), label: s(r, "descricao") }));
    },
  });
  return { favs: favs ?? [], planos: planos ?? [], centros: centros ?? [] };
}

function ContasWindow({ modo }: { modo: Modo }) {
  const cfg = CFG[modo];
  const queryClient = useQueryClient();
  const [de, setDe] = React.useState(firstOfMonthISO());
  const [ate, setAte] = React.useState(todayISO());
  const [status, setStatus] = React.useState("");
  const [favId, setFavId] = React.useState("");
  const [centroId, setCentroId] = React.useState("");
  const [filtrarPor, setFiltrarPor] = React.useState("vencimento");
  const [query, setQuery] = React.useState("");
  const [nova, setNova] = React.useState(false);
  const [detalheId, setDetalheId] = React.useState<number | null>(null);
  const [delId, setDelId] = React.useState<number | null>(null);
  const [relatorio, setRelatorio] = React.useState(false);
  const [lote, setLote] = React.useState(false);
  const [loteContas, setLoteContas] = React.useState(false);
  const [baixaLote, setBaixaLote] = React.useState(false);
  /* FIN item 3: contas marcadas na lista para a BAIXA EM LOTE (ids; só as elegíveis) */
  const [selecionadas, setSelecionadas] = React.useState<Set<number>>(new Set());
  const [toast, setToast] = React.useState<string | null>(null);

  const { favs, planos, centros } = useAux(cfg);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const queryKey = ["contas", cfg.base, "list", de, ate, status, favId, centroId, filtrarPor];
  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: async (): Promise<Row[]> => {
      const params: Record<string, unknown> = { dataInicio: de, dataFim: ate, filtrarPor };
      if (status) params.status = status;
      if (favId) params[cfg.favQueryParam] = favId;
      if (centroId) params.idCentroCusto = centroId;
      const { data } = await api.get(cfg.base, { params });
      return ((data?.data ?? data ?? []) as Row[]).map((r) => ({ ...r, id: Number(r.id) }));
    },
  });

  const rows = React.useMemo(() => {
    const all = data ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (r) =>
        s(r, "descricao").toLowerCase().includes(q) ||
        s(r, cfg.favNomeField).toLowerCase().includes(q),
    );
  }, [data, query, cfg.favNomeField]);

  /* seleção da baixa em lote: elegível = aberta, com saldo, não cancelada; a lista recarrega e a seleção se poda sozinha */
  const elegiveisTodos = React.useMemo(
    () =>
      (data ?? [])
        .filter((r) => contaElegivel(r, cfg.statusQuitado, cfg.valorAcumField))
        .map((r) => r.id),
    [data, cfg.statusQuitado, cfg.valorAcumField],
  );
  const elegiveisVisiveis = React.useMemo(
    () =>
      rows.filter((r) => contaElegivel(r, cfg.statusQuitado, cfg.valorAcumField)).map((r) => r.id),
    [rows, cfg.statusQuitado, cfg.valorAcumField],
  );
  React.useEffect(() => {
    if (data) setSelecionadas((sel) => (sel.size ? manterElegiveis(sel, elegiveisTodos) : sel));
  }, [data, elegiveisTodos]);
  const estadoVisiveis = estadoDosVisiveis(selecionadas, elegiveisVisiveis);
  const contasMarcadas = React.useMemo(
    () => (data ?? []).filter((r) => selecionadas.has(r.id)),
    [data, selecionadas],
  );

  /* CARTÕES: o servidor manda os valores do período por conta e a tela só soma (finLogica.totaisDaLista).
     Vencimento = só as parcelas que vencem no período; pagamento/recebimento = só as baixas com data no período.
     O saldo segue o critério único do servidor (saldo-aberto.ts). */
  const porVencimento = filtrarPor === "vencimento";
  const totais = totaisDaLista(rows, porVencimento ? "vencimento" : "baixa", {
    acumConta: cfg.valorAcumField,
    quitadoVenc: cfg.quitadoVencField,
    quitadoBaixa: cfg.quitadoBaixaField,
  });
  const abrevQuitado = cfg.statusQuitado === "PAGO" ? "Pago" : "Receb.";
  const quitadoPalavra = cfg.statusQuitado === "PAGO" ? "Pago" : "Recebido";

  const hoje = hojeLocalISO();
  /* números: Inter tabular (`fin-num`) — a DbGrid põe mono nas células alinhadas à direita; o span desfaz */
  const cols = React.useMemo<DbGridCol<Row>[]>(
    () => [
      {
        key: "__sel",
        label: "",
        w: 44,
        align: "center",
        sortable: false,
        headerExtra: (
          <input
            type="checkbox"
            aria-label="Selecionar visíveis (baixa em lote)"
            title="Selecionar visíveis (só contas abertas, com saldo)"
            checked={estadoVisiveis === "todos"}
            ref={(el) => {
              if (el) el.indeterminate = estadoVisiveis === "alguns";
            }}
            disabled={elegiveisVisiveis.length === 0}
            onChange={() => setSelecionadas((sel) => alternarVisiveis(sel, elegiveisVisiveis))}
            className="h-4 w-4 accent-[color:var(--fin-acao)]"
          />
        ),
        render: (r) =>
          contaElegivel(r, cfg.statusQuitado, cfg.valorAcumField) ? (
            <input
              type="checkbox"
              aria-label={`Selecionar ${s(r, "descricao")} para baixa em lote`}
              checked={selecionadas.has(r.id)}
              onClick={(e) => e.stopPropagation()}
              onChange={() => setSelecionadas((sel) => alternarUma(sel, r.id))}
              className="h-4 w-4 accent-[color:var(--fin-acao)]"
            />
          ) : null,
      },
      {
        key: "descricao",
        label: "Descrição",
        w: 176,
        flex: true,
        sortVal: (r) => s(r, "descricao"),
        render: (r) => (
          <span title={s(r, "descricao")}>
            <span className="fin-neutro">{s(r, "descricao") || "—"}</span>
            {s(r, "centro_custo_descricao") && (
              <span className="fin-muted ml-2 text-[12px]">{s(r, "centro_custo_descricao")}</span>
            )}
          </span>
        ),
      },
      {
        key: "fav",
        label: cfg.favLabel,
        w: 150,
        sortVal: (r) => s(r, cfg.favNomeField),
        render: (r) => <span className="fin-t2">{s(r, cfg.favNomeField) || "—"}</span>,
      },
      {
        key: "doc",
        label: "Doc",
        w: 90,
        sortVal: (r) => s(r, "numero_documento"),
        render: (r) => <span className="fin-num fin-t2">{s(r, "numero_documento") || "—"}</span>,
      },
      /* A linha mostra a CONTA INTEIRA (valor e saldo) e, entre os dois, a parte DO PERÍODO — o que os cartões somam:
         vencimento = valor das parcelas que vencem no período; pagamento/recebimento = o que foi baixado no período.
         Em 1366×768 não cabem 4 colunas de valor com rótulo inteiro: o já pago da conta inteira fica na dica da célula
         "Valor da conta" e no detalhe da conta. */
      {
        key: "valor",
        label: "Valor da conta",
        w: 142,
        align: "right",
        sortVal: (r) => n(r, "valor_total"),
        render: (r) => (
          <span
            className="fin-num fin-neutro"
            title={`${quitadoPalavra} na conta inteira: ${brl(n(r, cfg.valorAcumField))}`}
          >
            {brl(n(r, "valor_total"))}
          </span>
        ),
      },
      porVencimento
        ? {
            key: "periodo",
            label: "Vence no período",
            w: 158,
            align: "right",
            sortVal: (r) => n(r, "total_periodo"),
            render: (r) => <span className="fin-num fin-neutro">{brl(n(r, "total_periodo"))}</span>,
          }
        : {
            key: "periodo",
            label: `${abrevQuitado} no período`,
            w: 158,
            align: "right",
            sortVal: (r) => n(r, cfg.quitadoBaixaField),
            render: (r) => (
              <span className="fin-num fin-ok">{brl(n(r, cfg.quitadoBaixaField))}</span>
            ),
          },
      {
        key: "saldo",
        label: "Saldo da conta",
        w: 144,
        align: "right",
        sortVal: (r) => saldoAbertoDaConta(r, cfg.valorAcumField),
        render: (r) => {
          const saldo = saldoAbertoDaConta(r, cfg.valorAcumField);
          const vencida = s(r, "status") === "VENCIDO" || saldoVencidoDaConta(r) > 0.001;
          const tom = saldo <= 0.001 ? "fin-muted" : vencida ? "fin-risco" : "fin-aviso";
          return <span className={`fin-num font-semibold ${tom}`}>{brl(saldo)}</span>;
        },
      },
      {
        key: "venc",
        label: "Vencimento",
        w: 112,
        align: "center",
        sortVal: (r) => s(r, "data_vencimento"),
        render: (r) => {
          const t = tomDoSelo(s(r, "status"), cfg.statusQuitado, s(r, "data_vencimento"), hoje);
          const cor = t === "vencido" ? "fin-risco" : t === "hoje" ? "fin-aviso" : "fin-t2";
          return (
            <span className={`fin-num text-[12.5px] ${cor}`}>
              {fmtDate(s(r, "data_vencimento"))}
            </span>
          );
        },
      },
      {
        key: "status",
        label: "Situação",
        w: 126,
        align: "center",
        sortVal: (r) => s(r, "status"),
        render: (r) => statusBadge(s(r, "status"), cfg, s(r, "data_vencimento")),
      },
      {
        key: "__excluir",
        label: "",
        w: 48,
        sortable: false,
        render: (r) => (
          <button
            type="button"
            aria-label="Excluir conta"
            onClick={(e) => {
              e.stopPropagation();
              setDelId(r.id);
            }}
            className="fin-btn-icone opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        ),
      },
    ],
    [
      cfg,
      hoje,
      selecionadas,
      estadoVisiveis,
      elegiveisVisiveis,
      porVencimento,
      abrevQuitado,
      quitadoPalavra,
    ],
  );

  async function excluir(id: number) {
    try {
      await api.delete(`${cfg.base}/${id}`);
      await queryClient.invalidateQueries({ queryKey: ["contas"] });
      setToast("Conta excluída.");
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível excluir.");
    } finally {
      setDelId(null);
    }
  }

  const HeadIcon = modo === "pagar" ? ArrowUpCircle : ArrowDownCircle;
  const situacoes: { v: string; l: string }[] = [
    { v: "", l: "Todas" },
    { v: "ABERTO", l: "Em aberto" },
    { v: cfg.statusQuitado, l: cfg.statusQuitado === "PAGO" ? "Pagas" : "Recebidas" },
    { v: "VENCIDO", l: "Vencidas" },
    { v: "CANCELADO", l: "Canceladas" },
  ];
  const verboPassado = cfg.statusQuitado === "PAGO" ? "pago" : "recebido";
  const kpis = porVencimento
    ? [
        {
          l: "Total no período",
          v: totais.total,
          c: "fin-neutro",
          dica: "Soma só das parcelas que vencem no período e dos filtros escolhidos — não o valor das contas inteiras (uma conta pode ter parcelas em outros meses).",
        },
        {
          l: quitadoPalavra,
          v: totais.quitado,
          c: "fin-ok",
          dica: `O que já foi ${verboPassado} das parcelas que vencem no período (estornos descontados). Parcelas de outros meses não entram.`,
        },
        {
          l: "Saldo em aberto",
          v: totais.saldo,
          c: "fin-aviso",
          dica: `${DICA_SALDO_EM_ABERTO} Aqui: só das parcelas que vencem no período.`,
        },
      ]
    : [
        {
          l: "Valor das contas",
          v: totais.total,
          c: "fin-neutro",
          dica: `Valor total (conta inteira) das contas que tiveram ${cfg.verbo.toLowerCase()} no período.`,
        },
        {
          l: quitadoPalavra,
          v: totais.quitado,
          c: "fin-ok",
          dica: `Soma dos ${cfg.verbo.toLowerCase()}s com data no período (estornos descontados), de qualquer parcela.`,
        },
        {
          l: "Saldo em aberto",
          v: totais.saldo,
          c: "fin-aviso",
          dica: `${DICA_SALDO_EM_ABERTO} Aqui: o que ainda falta dessas contas inteiras.`,
        },
      ];
  const vazio = !isLoading && rows.length === 0;

  return (
    <FinRaiz className="fin-janela text-foreground">
      {/* Cabeçalho compacto (≤ 72px): título em caixa alta + ação */}
      <FinHero compacto>
        <div className="flex items-center justify-between gap-3 px-5 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="fin-icone">
              <HeadIcon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <FinTitulo
                as="h1"
                teal
                texto={modo === "pagar" ? "Contas a *Pagar*" : "Contas a *Receber*"}
                className="text-[22px]"
              />
              <p className="fin-t2 mt-0.5 flex items-center gap-2 text-[12px]">
                <FinCruz tipo="traco" /> {cfg.sub}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => setRelatorio(true)} className="fin-btn">
              <FileText className="h-4 w-4" aria-hidden /> Relatório
            </button>
            <button type="button" onClick={() => setLote(true)} className="fin-btn">
              <Layers className="h-4 w-4" aria-hidden /> Lançamento em lote
            </button>
            <button type="button" onClick={() => setLoteContas(true)} className="fin-btn">
              <ListPlus className="h-4 w-4" aria-hidden /> Várias contas
            </button>
            <button type="button" onClick={() => setNova(true)} className="fin-btn fin-btn--cheio">
              <Plus className="h-4 w-4" aria-hidden /> Nova conta
            </button>
          </div>
        </div>
      </FinHero>

      {/* Filtros */}
      <div className="fin-barra flex flex-wrap items-end gap-2 !pb-1.5">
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
        <div className="w-[190px]">
          <span className={labelCls}>{cfg.favLabel}</span>
          <select value={favId} onChange={(e) => setFavId(e.target.value)} className={inputCls}>
            <option value="">Todos</option>
            {favs.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="w-[170px]">
          <span className={labelCls}>Centro</span>
          <select
            value={centroId}
            onChange={(e) => setCentroId(e.target.value)}
            className={inputCls}
          >
            <option value="">Todos</option>
            {centros.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="relative min-w-[160px] flex-1">
          <Search
            className="fin-muted pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
            aria-hidden
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Descrição ou ${cfg.favLabel.toLowerCase()}…`}
            aria-label={`Buscar por descrição ou ${cfg.favLabel.toLowerCase()}`}
            className={`${inputCls} pl-9`}
          />
        </div>
      </div>

      {/* Situação, base do período e totais */}
      <div className="fin-barra flex flex-wrap items-center gap-x-3 gap-y-2 !pt-1.5">
        <div role="group" aria-label="Situação" className="flex flex-wrap gap-1.5">
          {situacoes.map((o) => (
            <FinPill
              key={o.v || "todas"}
              compacta
              ativa={status === o.v}
              onClick={() => setStatus(o.v)}
            >
              {o.l}
            </FinPill>
          ))}
        </div>
        <span className="fin-sep-v" aria-hidden />
        <div role="group" aria-label="Período por" className="flex gap-1.5">
          {[
            { v: "vencimento", l: "Vencimento" },
            { v: cfg.filtrarPorQuitado, l: cfg.verbo },
          ].map((t) => (
            <FinPill
              key={t.v}
              compacta
              ativa={filtrarPor === t.v}
              onClick={() => setFiltrarPor(t.v)}
            >
              {t.l}
            </FinPill>
          ))}
        </div>
        {selecionadas.size > 0 && (
          <>
            <span className="fin-sep-v" aria-hidden />
            <div className="flex items-center gap-1.5" data-selecao>
              <button
                type="button"
                onClick={() => setBaixaLote(true)}
                className="fin-btn fin-btn--cheio"
              >
                <CheckCheck className="h-4 w-4" aria-hidden /> Baixar selecionadas (
                {selecionadas.size})
              </button>
              <button type="button" onClick={() => setSelecionadas(new Set())} className="fin-btn">
                Limpar
              </button>
            </div>
          </>
        )}
        <div className="ml-auto flex gap-2">
          {kpis.map((k) => (
            <FinCard key={k.l} className="fin-kpi">
              <FinRotulo>
                {k.l}
                {"dica" in k && k.dica && <FinInfo texto={k.dica} abre="dir" />}
              </FinRotulo>
              <div className={`fin-kpi__v ${k.c}`}>{brl(k.v)}</div>
            </FinCard>
          ))}
        </div>
      </div>

      {/* Lista — DbGrid padrão (ordena no clique, larguras lembradas, setas + Enter abrem o detalhe) */}
      <div className="fin-grade fin-folga-dock relative flex min-h-0 flex-1 flex-col">
        {isLoading && <p className="fin-t2 p-8 text-center text-[13px]">carregando…</p>}
        <DbGrid<Row>
          cols={cols}
          rows={rows}
          rowKey={(r) => String(r.id)}
          storageKey={chaveGrade(`contas-${modo}`)}
          isLoading={isLoading}
          emptyText=""
          resetKey={`${query}|${status}|${de}|${ate}`}
          rowHeight={40}
          onRowClick={(r) => setDetalheId(r.id)}
          selectedKey={detalheId != null ? String(detalheId) : null}
          rowClassName={(r) =>
            s(r, "status") === "VENCIDO"
              ? "fin-linha--vencida"
              : s(r, "status") === "CANCELADO"
                ? "fin-linha--esmaecida"
                : ""
          }
          keyboardNav
          ariaLabel={cfg.titulo}
          headerClassName="fin-grade__cab"
        />
        {vazio && (
          <FinVazio
            className="absolute inset-x-6 top-16"
            titulo="Nenhuma conta no período."
            texto="Ajuste as datas ou a situação para ver outras contas."
          />
        )}
      </div>

      {relatorio && (
        <RelatorioContasModal
          modo={modo}
          inicial={{
            de,
            ate,
            status: situacaoParaRelatorio(status, cfg.statusQuitado),
            favId,
            centroId,
          }}
          favs={favs}
          centros={centros}
          onClose={() => setRelatorio(false)}
        />
      )}
      {lote && (
        <LoteContaModal
          modo={modo}
          cfg={{
            base: cfg.base,
            favLabel: cfg.favLabel,
            favIdField: cfg.favIdField,
            verboAcao: cfg.verboAcao,
            tipoPlano: modo === "pagar" ? "D" : "R",
          }}
          favs={favs}
          centros={centros}
          onClose={() => setLote(false)}
          onSaved={({ n, totalCentavos }) => {
            setLote(false);
            queryClient.invalidateQueries({ queryKey: ["contas"] });
            setToast(
              `Lote gravado: ${n} parcela${n === 1 ? "" : "s"} · ${brl(totalCentavos / 100)}.`,
            );
          }}
        />
      )}
      {loteContas && (
        <LoteContasModal
          modo={modo}
          cfg={{
            base: cfg.base,
            favLabel: cfg.favLabel,
            favIdField: cfg.favIdField,
            verboAcao: cfg.verboAcao,
            tipoPlano: modo === "pagar" ? "D" : "R",
          }}
          favs={favs}
          onClose={() => setLoteContas(false)}
          onSaved={({ n, totalCentavos }) => {
            setLoteContas(false);
            queryClient.invalidateQueries({ queryKey: ["contas"] });
            setToast(
              `Lote gravado: ${n} conta${n === 1 ? "" : "s"} · ${brl(totalCentavos / 100)}.`,
            );
          }}
        />
      )}
      {baixaLote && (
        <BaixaLoteModal
          modo={modo}
          cfg={{
            base: cfg.base,
            campoQuitado: cfg.valorBaixaField,
            favNomeField: cfg.favNomeField,
            verbo: cfg.verbo,
            verboAcao: cfg.verboAcao,
          }}
          contas={contasMarcadas}
          de={de}
          ate={ate}
          onClose={() => setBaixaLote(false)}
          onSaved={({ n, totalCentavos }) => {
            setBaixaLote(false);
            setSelecionadas(new Set());
            queryClient.invalidateQueries({ queryKey: ["contas"] });
            setToast(
              `${n} parcela${n === 1 ? "" : "s"} ${modo === "pagar" ? "paga" : "recebida"}${n === 1 ? "" : "s"} · ${brl(totalCentavos / 100)}.`,
            );
          }}
        />
      )}
      {nova && (
        <NovaContaModal
          cfg={cfg}
          favs={favs}
          planos={planos}
          centros={centros}
          onClose={() => setNova(false)}
          onSaved={() => {
            setNova(false);
            queryClient.invalidateQueries({ queryKey: ["contas"] });
            setToast("Conta criada.");
          }}
        />
      )}
      {detalheId != null && (
        <DetalhesModal
          cfg={cfg}
          contaId={detalheId}
          onClose={() => setDetalheId(null)}
          onChanged={() => queryClient.invalidateQueries({ queryKey: ["contas"] })}
          toast={setToast}
        />
      )}
      {delId != null && (
        <ConfirmModal
          title="Excluir esta conta?"
          desc="A conta é apagada DEFINITIVAMENTE, junto com as parcelas e os lançamentos de caixa vinculados. Se houver pagamentos, considere estornar antes."
          onCancel={() => setDelId(null)}
          onConfirm={() => excluir(delId)}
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

/* ————————————————— Nova Conta (+ ParcelasEditor) ————————————————— */
function NovaContaModal({
  cfg,
  favs,
  planos,
  centros,
  onClose,
  onSaved,
}: {
  cfg: Cfg;
  favs: Opt[];
  planos: Opt[];
  centros: Opt[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [descricao, setDescricao] = React.useState("");
  const [valorTotal, setValorTotal] = React.useState("");
  const [documento, setDocumento] = React.useState("");
  const [emissao, setEmissao] = React.useState(todayISO());
  const [favId, setFavId] = React.useState("");
  const [plano, setPlano] = React.useState("");
  const [centro, setCentro] = React.useState("");
  const [obs, setObs] = React.useState("");
  const [parcelas, setParcelas] = React.useState<Parcela[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const total = numBR(valorTotal);

  async function salvar() {
    setErr(null);
    if (!descricao.trim()) return setErr("Informe a descrição.");
    if (total <= 0) return setErr("Informe o valor total.");
    const parc =
      parcelas.length > 0
        ? parcelas
        : [{ numero_parcela: 1, data_vencimento: emissao, valor: total }];
    setBusy(true);
    try {
      await api.post(cfg.base, {
        descricao: descricao.trim(),
        valor_total: total,
        numero_documento: documento || null,
        data_emissao: emissao,
        data_vencimento: parc[0].data_vencimento,
        [cfg.favIdField]: favId ? Number(favId) : null,
        id_plano_contas: plano ? Number(plano) : null,
        id_centro_custo: centro ? Number(centro) : null,
        observacoes: obs || null,
        parcelas: parc,
      });
      onSaved();
    } catch (e) {
      // 400 do servidor (validação): mostra a frase dele; a gaveta e tudo que foi digitado ficam como estão
      setErr(mensagemDoErro(e, "Não foi possível salvar."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell gaveta wide title={`Nova conta a ${cfg.verboAcao.toLowerCase()}`} onClose={onClose}>
      <Secao className="mb-2.5">Identificação</Secao>
      <div className="grid grid-cols-6 gap-x-3 gap-y-2.5">
        <div className="col-span-6">
          <span className={labelCls}>Descrição</span>
          <input
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Valor total</span>
          <input
            value={valorTotal}
            onChange={(e) => setValorTotal(maskMoneyBR(e.target.value))}
            inputMode="numeric"
            placeholder="0,00"
            className={`${inputCls} fin-num text-right`}
          />
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Nº documento</span>
          <input
            value={documento}
            onChange={(e) => setDocumento(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Emissão</span>
          <input
            type="date"
            value={emissao}
            onChange={(e) => setEmissao(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      <Secao className="mb-2.5 mt-3.5">Classificação</Secao>
      <div className="grid grid-cols-6 gap-x-3 gap-y-2.5">
        <div className="col-span-3">
          <span className={labelCls}>{cfg.favLabel}</span>
          <select value={favId} onChange={(e) => setFavId(e.target.value)} className={inputCls}>
            <option value="">— Opcional —</option>
            {favs.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-3">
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
        <div className="col-span-3">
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
        <div className="col-span-3">
          <span className={labelCls}>Observações</span>
          <input value={obs} onChange={(e) => setObs(e.target.value)} className={inputCls} />
        </div>
      </div>

      <div className="mt-3.5">
        <ParcelasEditor total={total} value={parcelas} onChange={setParcelas} />
        <p className="fin-muted mt-1 text-[12px]">
          Sem parcelas geradas = 1 parcela única no valor total, vencendo na emissão.
        </p>
      </div>

      {err && (
        <p className="fin-erro mt-3" role="alert">
          <AlertTriangle className="h-4 w-4" aria-hidden /> {err}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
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

/* ————————————————— Detalhes (parcelas + extrato + estorno + cancelar) ————————————————— */
function DetalhesModal({
  cfg,
  contaId,
  onClose,
  onChanged,
  toast,
}: {
  cfg: Cfg;
  contaId: number;
  onClose: () => void;
  onChanged: () => void;
  toast: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const [baixaParcela, setBaixaParcela] = React.useState<Record<string, unknown> | null>(null);
  const [estornarId, setEstornarId] = React.useState<number | null>(null);
  const [cancelarAbertas, setCancelarAbertas] = React.useState(false);

  const detKey = ["contas", cfg.base, "detalhe", contaId];
  const { data: conta } = useQuery({
    queryKey: detKey,
    queryFn: async () => {
      const { data } = await api.get(`${cfg.base}/${contaId}`);
      return (data?.data ?? data) as Record<string, unknown>;
    },
  });
  const { data: extrato } = useQuery({
    queryKey: [...detKey, "extrato"],
    queryFn: async () => {
      const { data } = await api.get(`${cfg.base}/${contaId}/extrato`);
      return (data?.data ?? data ?? []) as Record<string, unknown>[];
    },
  });

  const parcelas = ((conta?.parcelas ?? []) as Record<string, unknown>[]) ?? [];
  const abertas = parcelas.filter(
    (p) => s(p, "status") === "ABERTO" || s(p, "status") === "VENCIDO",
  );
  const temPaga = parcelas.some((p) => s(p, "status") === cfg.statusQuitado);

  function refresh() {
    queryClient.invalidateQueries({ queryKey: detKey });
    onChanged();
  }

  async function estornar(idBaixa: number) {
    try {
      await api.post(`${cfg.base}/baixa/${idBaixa}/estornar`);
      refresh();
      toast(`${cfg.verbo} estornado.`);
    } catch (e) {
      // o servidor responde { message } (ex.: 400 "Esta baixa já foi estornada.")
      toast(mensagemDoErro(e, "Não foi possível estornar."));
    } finally {
      setEstornarId(null);
    }
  }
  async function doCancelarAbertas() {
    try {
      await api.post(`${cfg.base}/${contaId}/cancelar-abertas`);
      refresh();
      toast("Parcelas em aberto canceladas.");
    } catch (e) {
      const resp = (e as { response?: { data?: { error?: string } } })?.response;
      toast(resp?.data?.error || "Não foi possível cancelar.");
    } finally {
      setCancelarAbertas(false);
    }
  }

  return (
    <>
      <ModalShell
        gaveta
        wide
        title={s(conta ?? {}, "descricao") || "Detalhes da conta"}
        onClose={onClose}
      >
        {!conta ? (
          <p className="fin-t2 py-8 text-center text-[13px]">carregando…</p>
        ) : (
          <>
            {/* Cabeçalho */}
            <div className="fin-subcard grid grid-cols-2 gap-3 text-[12.5px] sm:grid-cols-4">
              <div>
                <FinRotulo>{cfg.favLabel}</FinRotulo>
                <div className="fin-neutro mt-0.5">{s(conta, cfg.favNomeField) || "—"}</div>
              </div>
              <div>
                <FinRotulo>Valor total</FinRotulo>
                <div className="fin-num fin-neutro mt-0.5">{brl(n(conta, "valor_total"))}</div>
              </div>
              <div>
                <FinRotulo>{cfg.statusQuitado === "PAGO" ? "Pago" : "Recebido"}</FinRotulo>
                <div className="fin-num fin-ok mt-0.5">{brl(n(conta, cfg.valorAcumField))}</div>
              </div>
              <div>
                <FinRotulo>Situação</FinRotulo>
                <div className="mt-0.5">
                  {statusBadge(s(conta, "status"), cfg, s(conta, "data_vencimento"))}
                </div>
              </div>
            </div>

            {/* Parcelas */}
            <div className="mt-4">
              <Secao className="mb-1.5">
                <span className="flex-1">Parcelas</span>
                {cfg.temCancelarAbertas && temPaga && abertas.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCancelarAbertas(true)}
                    className="fin-btn fin-btn--mini normal-case tracking-normal"
                  >
                    Cancelar {abertas.length} parcela{abertas.length === 1 ? "" : "s"} em aberto
                  </button>
                )}
              </Secao>
              <div className="fin-subtab-caixa">
                <table className="fin-subtab">
                  <thead>
                    <tr>
                      <th className="text-left">#</th>
                      <th className="text-left">Vencimento</th>
                      <th className="text-right">Valor</th>
                      <th className="text-right">
                        {cfg.statusQuitado === "PAGO" ? "Pago" : "Receb."}
                      </th>
                      <th className="text-center">Situação</th>
                      <th className="text-right" />
                    </tr>
                  </thead>
                  <tbody>
                    {parcelas.map((p) => {
                      const aberta = s(p, "status") === "ABERTO" || s(p, "status") === "VENCIDO";
                      return (
                        <tr key={s(p, "id")}>
                          <td className="fin-num fin-t2">{s(p, "numero_parcela")}</td>
                          <td className="fin-num fin-t2">{fmtDate(s(p, "data_vencimento"))}</td>
                          <td className="fin-num text-right">{brl(n(p, "valor"))}</td>
                          <td className="fin-num fin-ok text-right">
                            {brl(n(p, cfg.valorBaixaField))}
                          </td>
                          <td className="text-center">
                            {statusBadge(s(p, "status"), cfg, s(p, "data_vencimento"))}
                          </td>
                          <td className="text-right">
                            {aberta && (
                              <button
                                type="button"
                                onClick={() => setBaixaParcela(p)}
                                className="fin-btn fin-btn--cheio fin-btn--mini"
                              >
                                {cfg.verboAcao}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Extrato */}
            <div className="mt-4">
              <Secao icon={<Receipt className="h-3.5 w-3.5" aria-hidden />} className="mb-1.5">
                Extrato de {cfg.verbo.toLowerCase()}s
              </Secao>
              {(extrato ?? []).length === 0 ? (
                <FinVazio titulo={`Nenhum ${cfg.verbo.toLowerCase()} registrado ainda.`} />
              ) : (
                <div className="fin-subtab-caixa">
                  <table className="fin-subtab">
                    <thead>
                      <tr>
                        <th className="text-left">Data</th>
                        <th className="text-left">Parcela</th>
                        <th className="text-left">Tipo</th>
                        <th className="text-left">Caixa</th>
                        <th className="text-right">Valor</th>
                        <th className="text-right" />
                      </tr>
                    </thead>
                    <tbody>
                      {(extrato ?? []).map((mv) => {
                        const isBaixa = s(mv, "tipo") === "BAIXA";
                        return (
                          <tr key={s(mv, "id")}>
                            <td className="fin-num fin-t2">{fmtDate(s(mv, "data"))}</td>
                            <td className="fin-num fin-t2">{s(mv, "numero_parcela")}</td>
                            <td>
                              <span
                                className={`fin-selo ${isBaixa ? "fin-selo--quitado" : "fin-selo--hoje"}`}
                              >
                                {isBaixa ? cfg.verbo : "Estorno"}
                              </span>
                            </td>
                            <td className="fin-t2 whitespace-nowrap">
                              {s(mv, "caixa_nome") || "—"}
                            </td>
                            <td className="fin-num text-right">
                              {brl(n(mv, cfg.valorBaixaField))}
                            </td>
                            <td className="text-right">
                              {isBaixa && (
                                <button
                                  type="button"
                                  onClick={() => setEstornarId(Number(mv.id))}
                                  title="Estornar"
                                  className="fin-btn fin-btn--aviso fin-btn--mini"
                                >
                                  <Undo2 className="h-3 w-3" aria-hidden /> Estornar
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </ModalShell>

      {baixaParcela && conta && (
        <BaixaModal
          cfg={cfg}
          contaId={contaId}
          parcela={baixaParcela}
          onClose={() => setBaixaParcela(null)}
          onSaved={() => {
            setBaixaParcela(null);
            refresh();
            toast(`${cfg.verbo} registrado.`);
          }}
        />
      )}
      {estornarId != null && (
        <ConfirmModal
          title={`Estornar este ${cfg.verbo.toLowerCase()}?`}
          desc="O movimento é revertido (cria um estorno espelho) e o valor volta ao caixa. A parcela reabre. Não apaga o histórico."
          confirmLabel="Estornar"
          danger={false}
          onCancel={() => setEstornarId(null)}
          onConfirm={() => estornar(estornarId)}
        />
      )}
      {cancelarAbertas && (
        <ConfirmModal
          title="Cancelar as parcelas em aberto?"
          desc="Só as parcelas SEM movimento são canceladas; as já quitadas e seu histórico ficam intactos. O valor total da conta é reduzido ao que sobrar."
          confirmLabel="Cancelar parcelas"
          onCancel={() => setCancelarAbertas(false)}
          onConfirm={doCancelarAbertas}
        />
      )}
    </>
  );
}

/* ————————————————— Baixa (pagamento/recebimento) ————————————————— */
function BaixaModal({
  cfg,
  contaId,
  parcela,
  onClose,
  onSaved,
}: {
  cfg: Cfg;
  contaId: number;
  parcela: Record<string, unknown>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { data: contasCaixa } = useQuery({
    queryKey: ["contas", "caixaContas"],
    queryFn: async (): Promise<Opt[]> => {
      const { data } = await api.get("/livro-caixa/contas");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({ value: s(r, "id"), label: s(r, "conta_nome") }));
    },
  });

  const valorParcela = n(parcela, "valor");
  // saldo em aberto pelo critério único do servidor (desconta os descontos das baixas anteriores)
  const saldoCent = saldoDaParcela(parcela, cfg.valorBaixaField);
  const saldoParcela = saldoCent / 100;

  const [data, setData] = React.useState(todayISO());
  const [contaCaixa, setContaCaixa] = React.useState("");
  const [valor, setValor] = React.useState(
    saldoParcela ? maskMoneyBR(String(Math.round(saldoParcela * 100))) : "",
  );
  const [juros, setJuros] = React.useState("");
  const [desconto, setDesconto] = React.useState("");
  const [comImposto, setComImposto] = React.useState("");
  const [obs, setObs] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // trava SÍNCRONA contra clique duplo / Enter repetido (V1 4fa2317): o estado `busy` só vale no próximo render
  const enviando = React.useRef(false);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!contaCaixa && contasCaixa && contasCaixa.length > 0) setContaCaixa(contasCaixa[0].value);
  }, [contasCaixa, contaCaixa]);

  const vBaixa = numBR(valor);
  const cents = (v: string) => Math.round(numBR(v) * 100);
  const analise = analisarBaixa({
    saldo: saldoCent,
    valor: cents(valor),
    juros: cents(juros),
    desconto: cents(desconto),
    temCaixa: !!contaCaixa,
    rotulo: cfg.statusQuitado === "PAGO" ? "pago" : "recebido",
    fmt: (c) => brl(c / 100),
  });
  const saldoDepois = analise.saldoDepois / 100;
  const quita = analise.quita;

  /* Digitou o desconto → sugere o valor = saldo − desconto (V1 b82e907); a pessoa ainda pode ajustar o valor. */
  function mudarDesconto(v: string) {
    const d = maskMoneyBR(v);
    setDesconto(d);
    setValor(maskMoneyBR(String(valorSugeridoComDesconto(saldoCent, Math.round(numBR(d) * 100)))));
  }

  async function salvar() {
    if (enviando.current || busy) return;
    setErr(null);
    // excesso já tem o aviso fixo logo acima: não repete a frase
    if (analise.erro) return setErr(analise.excede ? null : analise.erro);
    enviando.current = true;
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        id_parcela: Number(parcela.id),
        [cfg.dataBaixaField]: data,
        [cfg.valorBaixaField]: vBaixa,
        juros: numBR(juros),
        desconto: numBR(desconto),
        observacoes: obs || null,
        id_conta_caixa: contaCaixa ? Number(contaCaixa) : null,
      };
      if (cfg.temSplitFiscal) {
        const ci = numBR(comImposto);
        body.valor_com_imposto = ci;
        body.valor_sem_imposto = Math.max(0, vBaixa - ci);
      }
      await api.post(`${cfg.base}/${contaId}/baixa`, body);
      onSaved();
    } catch (e) {
      setErr(mensagemDoErro(e, "Não foi possível baixar."));
    } finally {
      enviando.current = false;
      setBusy(false);
    }
  }

  return (
    <ModalShell
      gaveta
      title={`${cfg.verbo} — parcela ${s(parcela, "numero_parcela")}`}
      onClose={onClose}
    >
      <div className="fin-subcard mb-3 text-[12.5px]">
        <div className="flex justify-between">
          <span className="fin-t2">Valor da parcela</span>
          <span className="fin-num">{brl(valorParcela)}</span>
        </div>
        <div className="flex justify-between">
          <span className="fin-t2">Saldo a {cfg.verboAcao.toLowerCase()}</span>
          <span className="fin-num fin-aviso font-semibold">{brl(saldoParcela)}</span>
        </div>
      </div>
      <Secao className="mb-2.5">{cfg.verbo}</Secao>
      <div className="grid grid-cols-4 gap-x-3 gap-y-2.5">
        <div className="col-span-2">
          <span className={labelCls}>Data</span>
          <input
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Conta de caixa</span>
          <select
            value={contaCaixa}
            onChange={(e) => setContaCaixa(e.target.value)}
            className={inputCls}
          >
            {(contasCaixa ?? []).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2">
          <span className={labelCls}>Valor</span>
          <input
            value={valor}
            onChange={(e) => setValor(maskMoneyBR(e.target.value))}
            inputMode="numeric"
            className={`${inputCls} fin-num text-right`}
          />
        </div>
        <div>
          <span className={labelCls}>Juros</span>
          <input
            value={juros}
            onChange={(e) => setJuros(maskMoneyBR(e.target.value))}
            inputMode="numeric"
            placeholder="0,00"
            className={`${inputCls} fin-num text-right`}
          />
        </div>
        <div>
          <span className={labelCls}>Desconto</span>
          <input
            value={desconto}
            onChange={(e) => mudarDesconto(e.target.value)}
            inputMode="numeric"
            placeholder="0,00"
            className={`${inputCls} fin-num text-right`}
          />
        </div>
        {cfg.temSplitFiscal && (
          <div className="col-span-2">
            <span className={labelCls}>Parte c/ imposto</span>
            <input
              value={comImposto}
              onChange={(e) => setComImposto(maskMoneyBR(e.target.value))}
              inputMode="numeric"
              placeholder="0,00"
              className={`${inputCls} fin-num text-right`}
            />
          </div>
        )}
        <div className={cfg.temSplitFiscal ? "col-span-2" : "col-span-4"}>
          <span className={labelCls}>Observações</span>
          <input value={obs} onChange={(e) => setObs(e.target.value)} className={inputCls} />
        </div>
      </div>

      {analise.excede ? (
        <p className="fin-erro mt-2.5" role="alert">
          <AlertTriangle className="h-4 w-4" aria-hidden /> Passou do saldo: valor + desconto excede{" "}
          {brl(saldoParcela)}. O desconto já abate o saldo — reduza o valor.
        </p>
      ) : (
        <p className={`mt-2.5 text-[12.5px] ${quita ? "fin-ok" : "fin-aviso"}`}>
          {analise.soDesconto
            ? `Só desconto — ${quita ? "quita a parcela" : `restam ${brl(Math.max(0, saldoDepois))} em aberto`} sem mexer no caixa.`
            : quita
              ? "Quita a parcela."
              : `${cfg.verbo} parcial — restam ${brl(Math.max(0, saldoDepois))} em aberto.`}
        </p>
      )}

      {err && (
        <p className="fin-erro mt-2" role="alert">
          <AlertTriangle className="h-4 w-4" aria-hidden /> {err}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="fin-btn">
          Cancelar
        </button>
        <button type="button" onClick={salvar} disabled={busy} className="fin-btn fin-btn--cheio">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Confirmar{" "}
          {cfg.verbo.toLowerCase()}
        </button>
      </div>
    </ModalShell>
  );
}

export function ContasPagarWindow() {
  return <ContasWindow modo="pagar" />;
}
export function ContasReceberWindow() {
  return <ContasWindow modo="receber" />;
}
