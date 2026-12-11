import * as React from "react";
import {
  Search,
  Plus,
  Upload,
  Save,
  Trash2,
  Loader2,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  PackageSearch,
  Calculator,
  RefreshCw,
  Pencil,
  ChevronDown,
  Scale,
  X,
  Store,
  Truck,
  FileSpreadsheet,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";
import { fmtMoneyBR, fmtPercentBR, maskPercentBR } from "@/lib/br-format";
import { produtoForm, type ProdutoRow } from "@/lib/forms/ProdutoForm";
import { resolverPreco, type PrecosProduto, type PrecoResolvido } from "@/lib/precoResolver";
import { useCadastro, FormRenderer, FichaHeader } from "@/components/form/FormKit";
import { ImportPrecosPanel } from "./ImportPrecosPanel";
import { ImportArquivoPanel } from "./ImportArquivoPanel";
import { DbGrid, type DbGridCol } from "./DbGrid";

/* ============================================================
   PriceTableWindow — o COCKPIT DE PREÇOS do V2.
   Não copia o grid bege do V1: reimagina a tela de preços na pele
   dark do V2, com a DbGrid ajustável e o preço LÍQUIDO resolvido
   em destaque. A ficha é a ProdutoForm (herança de forms).

   Design sob as leis do Impeccable (E:\Sistemas_ia\Impeccable):
   sem hero-métrica, sem side-stripe, sem gradient-text, cor
   restrita (neutros petróleo + acento pontual), ritmo espacial
   variado, motion ease-out. Os 3 preços têm identidade sóbria:
   promo/líquido = verde (dinheiro/voz da IRIS), especial = âmbar,
   bruto = neutro. Líquido = o resolvido, em peso.
   ============================================================ */

type Option = { value: string; label: string };
/** Linha de `GET /price-tables/:ind/grupos` — `grupo` é o código, ou 'sem' (produtos sem grupo). */
type GrupoOpt = {
  grupo: string;
  nome: string;
  itens: number;
  com_bruto: number;
  com_promo: number;
  com_especial: number;
};
type GridRow = Record<string, unknown> & { pro_id: string };

const num = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
/** Base do líquido (regra geral: promo é líquido absoluto; senão bruto→especial). */
function liquidoBase(r: GridRow): number {
  const promo = num(r.itab_precopromo);
  if (promo > 0) return promo;
  const bruto = num(r.itab_precobruto);
  return bruto > 0 ? bruto : num(r.itab_precoespecial);
}
/** Líquido com a CALCULADORA aplicada (simulação — igual ao calcNetPrice do V1):
    promo nunca desconta; senão aplica os descontos em cascata sobre a base. */
function liquidoCalc(r: GridRow, descontos: number[]): number {
  const promo = num(r.itab_precopromo);
  if (promo > 0) return promo;
  let base = liquidoBase(r);
  for (const d of descontos) if (d > 0) base *= 1 - d / 100;
  return base;
}
const money = (v: unknown) => {
  const f = fmtMoneyBR(v);
  return f ? `R$ ${f}` : "—";
};

export function PriceTableWindow() {
  const queryClient = useQueryClient();
  const [industria, setIndustria] = React.useState("");
  const [tabela, setTabela] = React.useState("");
  const [query, setQuery] = React.useState("");
  /* Escopo por grupo de produto: "" = tabela inteira · "<n>" = um grupo · "sem" = sem grupo.
     A MESMA chave filtra o grid e as ações em massa — o que se vê é o que a ação atinge. */
  const [grupo, setGrupo] = React.useState("");
  const [mode, setMode] = React.useState<"grid" | "ficha" | "import" | "arquivo">("grid");
  const [toast, setToast] = React.useState<string | null>(null);
  const [confirmDel, setConfirmDel] = React.useState(false);
  const firstFieldRef = React.useRef<HTMLInputElement>(null);
  const cad = useCadastro(produtoForm);

  /* Calculadora: 8 descontos que simulam o líquido ao vivo (não persiste). */
  const [calc, setCalc] = React.useState<string[]>(() => Array(8).fill(""));
  const calcNums = React.useMemo(() => calc.map((d) => num(d)), [calc]);
  const calcActive = calcNums.some((d) => d > 0);

  /* Inspetor de preço: abre pela coluna Líquido, expõe o resolver de 2 camadas. */
  const [inspRow, setInspRow] = React.useState<GridRow | null>(null);

  /* Ações da Tabela: menu + modal de ação (entrada ou confirmação). */
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [act, setAct] = React.useState<{ kind: string; campo?: string } | null>(null);
  const [actVal, setActVal] = React.useState("");
  const [actBusy, setActBusy] = React.useState(false);

  /* ---- opções: indústrias e tabelas (cascata) ---- */
  const { data: industrias } = useQuery({
    queryKey: ["precos", "industrias"],
    queryFn: async (): Promise<Option[]> => {
      const { data } = await api.get("/aux/industrias");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({
        value: String(r.value ?? r.for_codigo ?? ""),
        label: String(r.label ?? r.for_nomered ?? r.for_nome ?? ""),
      }));
    },
  });

  const { data: tabelas } = useQuery({
    queryKey: ["precos", "tabelas", industria],
    enabled: !!industria,
    queryFn: async (): Promise<Option[]> => {
      const { data } = await api.get(`/products/tables/${industria}`);
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => {
        const t = String(r.itab_tabela ?? r.value ?? r.label ?? r ?? "");
        return { value: t, label: t };
      });
    },
  });

  /* ---- grupos presentes na tabela (seletor + prévia de quantos itens têm cada nível de preço) ---- */
  const { data: grupos } = useQuery({
    queryKey: ["precos", "grupos", industria, tabela],
    enabled: !!industria && !!tabela,
    queryFn: async (): Promise<GrupoOpt[]> => {
      const { data } = await api.get(`/price-tables/${industria}/grupos`, { params: { tabela } });
      return (data?.data ?? []) as GrupoOpt[];
    },
  });
  const grupoSel = grupos?.find((g) => g.grupo === grupo);
  const grupoTxt = grupoSel ? ` · grupo ${grupoSel.nome}` : "";

  /* ---- grid: produtos com preço da tabela selecionada ---- */
  const gridKeyReady = !!industria && !!tabela;
  const { data: grid, isLoading } = useQuery({
    queryKey: ["precos", "grid", industria, tabela, query, grupo],
    enabled: gridKeyReady,
    queryFn: async () => {
      const { data } = await api.get(`/products/${industria}`, {
        params: { tabela, q: query || undefined, grupo: grupo || undefined, limit: 700, offset: 0 },
      });
      return {
        rows: ((data?.data ?? []) as GridRow[]).map((r) => ({ ...r, pro_id: String(r.pro_id) })),
        total: Number(data?.total ?? 0),
      };
    },
  });

  /* ---- DbGrid: larguras persistidas + ordenação ---- */
  const COLS: DbGridCol<GridRow>[] = React.useMemo(
    () => [
      { key: "pro_codprod", label: "Código", w: 130, mono: true },
      { key: "pro_nome", label: "Produto", w: 300 },
      {
        key: "itab_precobruto",
        label: "Bruto",
        w: 120,
        align: "right",
        sortVal: (r) => num(r.itab_precobruto),
        render: (r) => <span className="text-foreground/70">{money(r.itab_precobruto)}</span>,
      },
      {
        key: "itab_precopromo",
        label: "Promo",
        w: 120,
        align: "right",
        sortVal: (r) => num(r.itab_precopromo),
        render: (r) =>
          num(r.itab_precopromo) > 0 ? (
            <span className="text-iris">{money(r.itab_precopromo)}</span>
          ) : (
            <span className="text-foreground/30">—</span>
          ),
      },
      {
        key: "itab_precoespecial",
        label: "Especial",
        w: 120,
        align: "right",
        sortVal: (r) => num(r.itab_precoespecial),
        render: (r) =>
          num(r.itab_precoespecial) > 0 ? (
            <span className="text-attention">{money(r.itab_precoespecial)}</span>
          ) : (
            <span className="text-foreground/30">—</span>
          ),
      },
      {
        key: "liquido",
        label: calcActive ? "Líquido ✎" : "Líquido",
        w: 130,
        align: "right",
        sortVal: (r) => liquidoCalc(r, calcNums),
        render: (r) => (
          <span className="inline-flex items-center justify-end gap-1.5">
            <button
              type="button"
              title="Inspecionar preço (canal, menor-preço, descontos)"
              onClick={(e) => {
                e.stopPropagation();
                setInspRow(r);
              }}
              className="rounded p-0.5 text-foreground/40 opacity-0 transition group-hover:opacity-100 hover:bg-white/10 hover:text-sh-red"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden />
            </button>
            <span
              className={calcActive ? "font-semibold text-sh-red" : "font-semibold text-foreground"}
            >
              {money(liquidoCalc(r, calcNums))}
            </span>
          </span>
        ),
      },
      {
        key: "pro_embalagem",
        label: "Emb.",
        w: 70,
        align: "center",
        render: (r) => <span className="text-foreground/60">{String(r.pro_embalagem ?? "")}</span>,
      },
      {
        key: "itab_ipi",
        label: "IPI",
        w: 80,
        align: "right",
        sortVal: (r) => num(r.itab_ipi),
        render: (r) => {
          const f = fmtPercentBR(r.itab_ipi);
          return f ? (
            <span className="font-mono text-[12px] text-foreground/60">{f}%</span>
          ) : (
            <span className="text-foreground/30">—</span>
          );
        },
      },
      {
        key: "itab_st",
        label: "ST",
        w: 80,
        align: "right",
        sortVal: (r) => num(r.itab_st),
        render: (r) => {
          const f = fmtPercentBR(r.itab_st);
          return f ? (
            <span className="font-mono text-[12px] text-foreground/60">{f}%</span>
          ) : (
            <span className="text-foreground/30">—</span>
          );
        },
      },
      {
        key: "itab_status",
        label: "Status",
        w: 100,
        align: "center",
        render: (r) => {
          const on = r.itab_status !== false && r.itab_status !== "false";
          return (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wide ${
                on ? "bg-iris/15 text-iris" : "bg-white/[0.06] text-foreground/45"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${on ? "bg-iris" : "bg-foreground/30"}`}
                aria-hidden
              />
              {on ? "Ativo" : "Inativo"}
            </span>
          );
        },
      },
    ],
    [calcActive, calcNums],
  );

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---- abrir/criar/salvar ficha ---- */
  async function abrir(r: GridRow) {
    const row = await produtoForm.loadDetail(r.pro_id, tabela);
    cad.open(row);
    setMode("ficha");
  }
  function novo() {
    cad.novo();
    cad.patch({ industria, tabela } as Partial<ProdutoRow>);
    setMode("ficha");
    setTimeout(() => firstFieldRef.current?.focus(), 30);
  }
  async function salvar() {
    try {
      const res = await cad.salvar();
      if (!res.ok) {
        setToast("Revise os campos obrigatórios.");
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["precos", "grid"] });
      setToast("Produto salvo.");
      setMode("grid");
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setToast(resp?.data?.message || "Não foi possível salvar.");
    }
  }
  async function excluir() {
    try {
      await cad.excluir();
      await queryClient.invalidateQueries({ queryKey: ["precos", "grid"] });
      setMode("grid");
      setToast("Produto excluído.");
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setToast(resp?.data?.message || "Não foi possível excluir.");
    }
  }

  /* ---- Ações da Tabela (operações em MASSA — cada uma toca a tabela inteira) ----
     Endpoints do V1 (base /price-tables), confirmados no controller. */
  const total = grid?.total ?? 0;
  const qtxt = `${total} produto${total === 1 ? "" : "s"} de "${tabela}"`;
  /* Ações em massa respeitam o grupo escolhido (e a busca NÃO entra: ação atinge o grupo, não o texto digitado). */
  const nEscopo = grupoSel
    ? grupoSel.itens
    : grupos
      ? grupos.reduce((s, g) => s + g.itens, 0)
      : total;
  const qtxtEscopo = `${nEscopo} produto${nEscopo === 1 ? "" : "s"} ${
    grupoSel ? `do grupo ${grupoSel.nome} ` : ""
  }de "${tabela}"`;

  type ActMeta = {
    title: string;
    desc: string;
    input?: "text" | "percent";
    placeholder?: string;
    confirm: string;
    danger?: boolean;
  };
  function actMeta(a: { kind: string; campo?: string }): ActMeta {
    switch (a.kind) {
      case "rename":
        return {
          title: "Renomear tabela",
          desc: `O novo nome vale para os ${qtxt}.`,
          input: "text",
          placeholder: tabela,
          confirm: "Renomear",
        };
      case "ipi":
        return {
          title: "Atualizar IPI da tabela",
          desc: `Define o mesmo % de IPI nos ${qtxtEscopo}.`,
          input: "percent",
          confirm: "Aplicar IPI",
        };
      case "st":
        return {
          title: "Atualizar ST da tabela",
          desc: `Define o mesmo % de ST nos ${qtxtEscopo}.`,
          input: "percent",
          confirm: "Aplicar ST",
        };
      case "adjust":
        return {
          title: "Ajuste linear de preço",
          desc: `Multiplica bruto, promo e especial dos ${qtxtEscopo} por (1 + %). Use negativo para reduzir.`,
          input: "percent",
          confirm: "Reajustar",
        };
      case "clear":
        return {
          title: `Zerar preço ${a.campo}`,
          desc: `Zera o preço ${a.campo} dos ${qtxtEscopo} que têm esse preço. Não dá pra desfazer.`,
          confirm: `Zerar ${a.campo}`,
          danger: true,
        };
      case "deactivate":
        return {
          title: "Desativar tabela",
          desc: `Marca os ${qtxt} como inativos — somem do catálogo/pedido até reativar.`,
          confirm: "Desativar",
        };
      case "deactivate-expired":
        return {
          title: "Desativar tabelas vencidas",
          desc: "Desativa TODAS as tabelas (de todas as indústrias) cujo vencimento já passou.",
          confirm: "Desativar vencidas",
        };
      case "delete-table":
        return {
          title: "Excluir tabela de preço",
          desc: `Apaga DEFINITIVAMENTE a tabela "${tabela}" e o preço dos seus ${total} produtos (o produto no catálogo continua). Não dá pra desfazer.`,
          confirm: "Excluir tabela",
          danger: true,
        };
      default:
        return { title: "", desc: "", confirm: "" };
    }
  }

  async function doAction() {
    if (!act) return;
    const ind = industria;
    const p = { params: { tabela } };
    /* As 4 ações em massa de preço/imposto respeitam o grupo escolhido no seletor. */
    const pEscopo = { params: { tabela, grupo: grupo || undefined } };
    setActBusy(true);
    try {
      let okMsg = "Feito.";
      switch (act.kind) {
        case "rename":
          if (!actVal.trim()) {
            setToast("Informe o novo nome.");
            setActBusy(false);
            return;
          }
          await api.put(`/price-tables/rename/${ind}`, { novoNome: actVal.trim() }, p);
          setTabela(actVal.trim());
          okMsg = "Tabela renomeada.";
          break;
        case "ipi":
          await api.put(`/price-tables/update-ipi/${ind}`, { percentage: num(actVal) }, pEscopo);
          okMsg = `IPI atualizado${grupoTxt || " na tabela"}.`;
          break;
        case "st":
          await api.put(`/price-tables/update-st/${ind}`, { percentage: num(actVal) }, pEscopo);
          okMsg = `ST atualizado${grupoTxt || " na tabela"}.`;
          break;
        case "adjust":
          await api.put(`/price-tables/adjust-linear/${ind}`, { percentual: num(actVal) }, pEscopo);
          okMsg = `Preços reajustados${grupoTxt}.`;
          break;
        case "clear": {
          // O backend responde "zerado em N produto(s)" contando só quem TINHA o preço.
          const { data: r } = await api.put(`/price-tables/clear-preco/${ind}`, null, {
            params: { tabela, campo: act.campo, grupo: grupo || undefined },
          });
          okMsg = (r?.message as string | undefined) ?? `Preço ${act.campo} zerado.`;
          break;
        }
        case "deactivate":
          await api.patch(`/price-tables/${ind}/status`, { ativa: false }, p);
          okMsg = "Tabela desativada.";
          break;
        case "deactivate-expired":
          await api.post(`/price-tables/desativar-vencidas`, {});
          okMsg = "Tabelas vencidas desativadas.";
          break;
        case "delete-table":
          await api.delete(`/price-tables/${ind}`, p);
          setTabela("");
          okMsg = "Tabela excluída.";
          break;
      }
      await queryClient.invalidateQueries({ queryKey: ["precos"] });
      setToast(okMsg);
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setToast(resp?.data?.message || "Não foi possível concluir a ação.");
    } finally {
      setActBusy(false);
      setAct(null);
      setActVal("");
    }
  }

  function exportCsv() {
    const rowsCsv = (grid?.rows ?? []).map((r) => {
      const rr = r as Record<string, unknown>;
      return [
        rr.pro_codprod,
        `"${String(rr.pro_nome ?? "").replace(/"/g, '""')}"`,
        fmtMoneyBR(rr.itab_precobruto),
        fmtMoneyBR(rr.itab_precopromo),
        fmtMoneyBR(rr.itab_precoespecial),
        fmtMoneyBR(liquidoBase(r)),
        fmtPercentBR(rr.itab_ipi),
        fmtPercentBR(rr.itab_st),
      ].join(";");
    });
    const head = "Codigo;Produto;Bruto;Promo;Especial;Liquido;IPI;ST";
    const blob = new Blob(["﻿" + [head, ...rowsCsv].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${tabela || "tabela"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
  }

  const industriaLabel = industrias?.find((i) => i.value === industria)?.label ?? "";

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] text-foreground">
      {mode === "grid" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Banda hero — identidade dos cadastros (imagem + gradiente) */}
          <div className="relative shrink-0 overflow-hidden border-b border-white/10">
            <img
              src="/cadastros-hero/precos.webp"
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
            <div
              aria-hidden
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(to top, oklch(0.15 0.005 260) 4%, oklch(0.14 0.02 220 / 0.55) 55%, oklch(0.14 0.02 220 / 0.15) 100%)",
              }}
            />
            <div className="relative px-5 pb-3 pt-6">
              <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-foreground/60">
                <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
                Cadastros
              </div>
              <h1 className="mt-0.5 text-[23px] font-semibold leading-tight tracking-tight text-foreground">
                Tabela de Preços
              </h1>
              <p className="mt-0.5 text-[12.5px] text-foreground/65">
                O catálogo e os três preços — bruto, promocional, especial — com o líquido
                resolvido.
              </p>
            </div>
          </div>

          {/* Strip funcional — a ROTA indústria › tabela (sem hero-métrica) */}
          <div className="shrink-0 border-b border-white/10 bg-[oklch(0.155_0.02_220)] px-5 pb-3.5 pt-3">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="flex items-end gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] uppercase tracking-[0.16em] text-foreground/45">
                    Indústria
                  </span>
                  <select
                    value={industria}
                    onChange={(e) => {
                      setIndustria(e.target.value);
                      setTabela("");
                      setGrupo("");
                    }}
                    className="h-9 min-w-[190px] rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:border-iris focus:outline-none"
                  >
                    <option value="">Selecione…</option>
                    {industrias?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <ChevronRight className="mb-2 h-4 w-4 shrink-0 text-foreground/30" aria-hidden />
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] uppercase tracking-[0.16em] text-foreground/45">
                    Tabela de preço
                  </span>
                  <select
                    value={tabela}
                    onChange={(e) => {
                      setTabela(e.target.value);
                      setGrupo("");
                    }}
                    disabled={!industria}
                    className="h-9 min-w-[210px] rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:border-iris focus:outline-none disabled:opacity-40"
                  >
                    <option value="">{industria ? "Selecione…" : "—"}</option>
                    {tabelas?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] uppercase tracking-[0.16em] text-foreground/45">
                    Grupo
                  </span>
                  <select
                    value={grupo}
                    onChange={(e) => setGrupo(e.target.value)}
                    disabled={!gridKeyReady}
                    title="Recorta a lista E as ações em massa (IPI, ST, reajuste, zerar preço) a um grupo de produtos"
                    className="h-9 min-w-[170px] max-w-[260px] rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:border-iris focus:outline-none disabled:opacity-40"
                  >
                    <option value="">Todos os grupos</option>
                    {grupos?.map((g) => (
                      <option key={g.grupo} value={g.grupo}>
                        {g.nome} · {g.itens}
                        {g.com_promo > 0 ? ` (${g.com_promo} promo)` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/50"
                  aria-hidden
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar código, descrição ou conversão…"
                  disabled={!gridKeyReady}
                  className="h-9 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/45 focus:border-white/35 focus:outline-none disabled:opacity-40"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMode("arquivo")}
                  disabled={!industria}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold text-foreground/85 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden /> Importar arquivo
                </button>
                <button
                  type="button"
                  onClick={() => setMode("import")}
                  disabled={!industria}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold text-foreground/85 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <Upload className="h-4 w-4" aria-hidden /> Colar colunas
                </button>
                <button
                  type="button"
                  onClick={novo}
                  disabled={!gridKeyReady}
                  className="inline-flex h-9 items-center gap-2 rounded-md bg-sh-red px-4 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Novo produto
                </button>
              </div>
            </div>
            {gridKeyReady && (
              <div className="mt-2.5 flex items-center gap-2 font-mono text-[12px] text-foreground/50">
                <span className="text-foreground/70">{industriaLabel}</span>
                <span aria-hidden>·</span>
                <span className="text-foreground/70">{tabela}</span>
                <span aria-hidden>·</span>
                <span>
                  {isLoading
                    ? "carregando…"
                    : `${grid?.rows?.length ?? 0} de ${grid?.total ?? 0} produtos`}
                </span>
              </div>
            )}
          </div>

          {/* Toolbar da tabela — calculadora + ações (só com tabela escolhida) */}
          {gridKeyReady && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-white/10 bg-[oklch(0.145_0.02_220)] px-5 py-2.5">
              {/* Calculadora: 8 descontos que simulam o líquido ao vivo */}
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/45">
                  <Calculator className="h-3.5 w-3.5 text-foreground/40" aria-hidden />
                  Simular líquido
                </span>
                {calc.map((d, i) => (
                  <input
                    key={i}
                    value={d}
                    onChange={(e) =>
                      setCalc((c) => c.map((v, j) => (j === i ? maskPercentBR(e.target.value) : v)))
                    }
                    inputMode="numeric"
                    aria-label={`${i + 1}º desconto`}
                    placeholder={`${i + 1}º`}
                    className={`h-8 w-[52px] rounded-md border bg-white/[0.04] px-1.5 text-center font-mono text-[12px] focus:outline-none focus:ring-1 focus:ring-sh-red/60 ${
                      num(d) > 0
                        ? "border-sh-red/50 text-sh-red"
                        : "border-white/12 text-foreground/70"
                    }`}
                  />
                ))}
                {calcActive && (
                  <button
                    type="button"
                    onClick={() => setCalc(Array(8).fill(""))}
                    className="text-[12px] font-semibold text-foreground/55 hover:text-foreground"
                  >
                    limpar
                  </button>
                )}
              </div>

              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => queryClient.invalidateQueries({ queryKey: ["precos", "grid"] })}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.04] px-2.5 text-[12px] font-semibold text-foreground/80 hover:bg-white/[0.08]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Atualizar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAct({ kind: "rename" });
                    setActVal("");
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.04] px-2.5 text-[12px] font-semibold text-foreground/80 hover:bg-white/[0.08]"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden /> Renomear
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.04] px-2.5 text-[12px] font-semibold text-foreground/80 hover:bg-white/[0.08]"
                  >
                    Ações da tabela <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  {menuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setMenuOpen(false)}
                        aria-hidden
                      />
                      <div className="absolute right-0 z-50 mt-1.5 w-60 overflow-hidden rounded-lg border border-white/12 bg-[oklch(0.18_0.02_220)] py-1 shadow-2xl">
                        {[
                          { label: "Exportar para Excel (CSV)", run: exportCsv },
                          { label: "Atualizar % de IPI", run: () => setAct({ kind: "ipi" }) },
                          { label: "Atualizar % de ST", run: () => setAct({ kind: "st" }) },
                          {
                            label: "Ajuste linear de preço (%)",
                            run: () => setAct({ kind: "adjust" }),
                          },
                          { sep: true },
                          {
                            label: "Zerar preço bruto",
                            run: () => setAct({ kind: "clear", campo: "bruto" }),
                            danger: true,
                          },
                          {
                            label: "Zerar preço promo",
                            run: () => setAct({ kind: "clear", campo: "promo" }),
                            danger: true,
                          },
                          {
                            label: "Zerar preço especial",
                            run: () => setAct({ kind: "clear", campo: "especial" }),
                            danger: true,
                          },
                          { sep: true },
                          { label: "Desativar tabela", run: () => setAct({ kind: "deactivate" }) },
                          {
                            label: "Desativar tabelas vencidas…",
                            run: () => setAct({ kind: "deactivate-expired" }),
                          },
                          {
                            label: "Excluir tabela de preço",
                            run: () => setAct({ kind: "delete-table" }),
                            danger: true,
                          },
                        ].map((it, i) =>
                          "sep" in it ? (
                            <div key={i} className="my-1 h-px bg-white/10" />
                          ) : (
                            <button
                              key={i}
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                setActVal("");
                                it.run!();
                              }}
                              className={`block w-full px-3.5 py-2 text-left text-[12.5px] font-semibold hover:bg-white/[0.06] ${
                                it.danger ? "text-risk" : "text-foreground/85"
                              }`}
                            >
                              {it.label}
                            </button>
                          ),
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Grid ou vazio */}
          {!gridKeyReady ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
              <PackageSearch className="h-8 w-8 text-foreground/25" aria-hidden />
              <p className="max-w-sm text-[13px] leading-relaxed text-foreground/50">
                Escolha a indústria e a tabela de preço acima para ver o catálogo com os preços
                bruto, promocional, especial e o líquido resolvido.
              </p>
            </div>
          ) : (
            <DbGrid
              cols={COLS}
              rows={grid?.rows ?? []}
              rowKey={(r) => r.pro_id}
              storageKey="@RepOne:grid:precos"
              onRowClick={abrir}
              isLoading={isLoading}
              emptyText="Nenhum produto nesta tabela."
              resetKey={`${industria}|${tabela}|${query}`}
            />
          )}
        </div>
      ) : mode === "arquivo" ? (
        <ImportArquivoPanel
          industria={industria}
          industriaLabel={industriaLabel}
          tabelaInicial={tabela}
          onClose={() => setMode("grid")}
          onDone={(nome) => {
            setTabela(nome);
            queryClient.invalidateQueries({ queryKey: ["precos"] });
            setMode("grid");
          }}
        />
      ) : mode === "import" ? (
        <ImportPrecosPanel
          industria={industria}
          industriaLabel={industriaLabel}
          onClose={() => setMode("grid")}
          onDone={(nome) => {
            setTabela(nome);
            queryClient.invalidateQueries({ queryKey: ["precos"] });
            setMode("grid");
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <FichaHeader
            icon={PackageSearch}
            eyebrow={`${cad.isNew ? "Novo produto" : "Editando produto"} · ${tabela}`}
            title={cad.isNew ? "Novo produto" : produtoForm.displayName(cad.draft) || "—"}
            subtitle={cad.isNew ? industriaLabel : `${industriaLabel} · cód. ${cad.draft.codigo}`}
            dirty={cad.dirty}
            onBack={() => setMode("grid")}
          />
          <FormRenderer
            form={produtoForm}
            cad={cad}
            onSubmit={salvar}
            firstFieldRef={firstFieldRef}
          />
          <div className="flex items-center gap-3 border-t border-white/10 bg-[oklch(0.16_0.02_220)] px-5 py-3">
            <button
              type="button"
              onClick={() => !cad.isNew && setConfirmDel(true)}
              disabled={cad.isNew}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-risk/40 bg-risk/10 px-4 text-[14px] font-semibold text-risk hover:bg-risk/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden /> Excluir
            </button>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMode("grid")}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-4 text-[14px] font-semibold text-foreground hover:bg-white/[0.08]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={salvar}
                disabled={cad.saving}
                className="inline-flex min-h-11 items-center gap-2 rounded-md bg-sh-red px-5 text-[14px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                {cad.saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Save className="h-4 w-4" aria-hidden />
                )}
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      <div
        className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2"
        aria-live="polite"
      >
        {toast && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[oklch(0.20_0.02_220)] px-4 py-2.5 text-[14px] font-medium text-foreground shadow-2xl">
            <CheckCircle2 className="h-4 w-4 text-iris" aria-hidden />
            {toast}
          </div>
        )}
      </div>

      <AlertDialog open={confirmDel} onOpenChange={setConfirmDel}>
        <AlertDialogContent className="border-white/15 bg-[oklch(0.16_0.02_220)] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[17px]">
              Excluir "{produtoForm.displayName(cad.draft)}"?
            </AlertDialogTitle>
            <AlertDialogDescription className="flex items-start gap-2 text-[14px] text-foreground/80">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-risk" aria-hidden />O produto é
              excluído DEFINITIVAMENTE do catálogo, com seus preços em todas as tabelas. Se estiver
              em pedidos, o banco bloqueia a exclusão.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 border-white/15 bg-white/[0.04] text-[14px] font-semibold text-foreground hover:bg-white/[0.08]">
              Voltar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={excluir}
              className="min-h-11 bg-risk text-[14px] font-semibold text-white hover:bg-risk/90"
            >
              Sim, excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal das Ações da Tabela (entrada ou confirmação) */}
      <AlertDialog open={!!act} onOpenChange={(o) => !o && setAct(null)}>
        <AlertDialogContent className="border-white/15 bg-[oklch(0.16_0.02_220)] text-foreground">
          {act && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="text-[17px]">{actMeta(act).title}</AlertDialogTitle>
                <AlertDialogDescription
                  className={`flex items-start gap-2 text-[14px] ${
                    actMeta(act).danger ? "text-foreground/80" : "text-foreground/75"
                  }`}
                >
                  {actMeta(act).danger && (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-risk" aria-hidden />
                  )}
                  {actMeta(act).desc}
                </AlertDialogDescription>
              </AlertDialogHeader>
              {actMeta(act).input && (
                <div className="relative px-1">
                  <input
                    autoFocus
                    value={actVal}
                    onChange={(e) =>
                      setActVal(
                        actMeta(act).input === "percent"
                          ? maskPercentBR(e.target.value)
                          : e.target.value,
                      )
                    }
                    placeholder={actMeta(act).placeholder}
                    inputMode={actMeta(act).input === "percent" ? "numeric" : "text"}
                    className="h-11 w-full rounded-md border border-white/15 bg-white/[0.04] px-3 pr-8 text-[14px] text-foreground focus:border-iris focus:outline-none focus:ring-2 focus:ring-iris/40"
                  />
                  {actMeta(act).input === "percent" && (
                    <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-foreground/50">
                      %
                    </span>
                  )}
                </div>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel className="min-h-11 border-white/15 bg-white/[0.04] text-[14px] font-semibold text-foreground hover:bg-white/[0.08]">
                  Cancelar
                </AlertDialogCancel>
                <button
                  type="button"
                  onClick={doAction}
                  disabled={actBusy}
                  className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-semibold text-white disabled:opacity-60 ${
                    actMeta(act).danger
                      ? "bg-risk hover:bg-risk/90"
                      : "bg-sh-red hover:brightness-110"
                  }`}
                >
                  {actBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  {actMeta(act).confirm}
                </button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      {inspRow && (
        <PriceInspectorDrawer
          row={inspRow}
          calc={calc}
          setCalc={setCalc}
          industriaLabel={industriaLabel}
          tabela={tabela}
          onClose={() => setInspRow(null)}
        />
      )}
    </div>
  );
}

/* ── Inspetor de preço — expõe o resolver de 2 camadas (menor-preço × canal) ──
   Mostra os 3 preços da tabela, deixa simular a cascata do cliente e resolve
   os 3 cenários (varejo/distribuidor/menor-preço) lado a lado, com o "porquê". */
function SectionTitle({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mb-2 font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/50 ${className}`}
    >
      {children}
    </div>
  );
}

function PriceChip({
  label,
  v,
  tone,
  hint,
}: {
  label: string;
  v: number;
  tone: "neutral" | "iris" | "attention";
  hint?: string;
}) {
  const on = v > 0;
  const color = !on
    ? "text-foreground/30"
    : tone === "iris"
      ? "text-iris"
      : tone === "attention"
        ? "text-attention"
        : "text-foreground/85";
  return (
    <div className="rounded-md border border-white/10 bg-white/[0.02] px-2.5 py-2">
      <div className="text-[12px] uppercase tracking-wide text-foreground/45">{label}</div>
      <div className={`font-mono text-[13px] font-semibold ${color}`}>{on ? money(v) : "—"}</div>
      {hint && on && (
        <div className="mt-0.5 text-[12px] leading-tight text-foreground/40">{hint}</div>
      )}
    </div>
  );
}

function baseTone(label: string): string {
  if (label.startsWith("Promo")) return "text-iris";
  if (label.startsWith("Especial")) return "text-attention";
  return "text-foreground/75";
}

function CenarioCard({
  icon: Icon,
  titulo,
  sub,
  res,
  showCandidatos,
}: {
  icon: React.ElementType;
  titulo: string;
  sub: string;
  res: PrecoResolvido;
  showCandidatos?: boolean;
}) {
  return (
    <div className="rounded-lg border border-white/12 bg-white/[0.03] p-3">
      <div className="flex items-center gap-2.5">
        <div className="rounded-md bg-white/[0.05] p-1.5 text-foreground/70">
          <Icon className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-foreground">{titulo}</div>
          <div className="text-[12px] text-foreground/50">{sub}</div>
        </div>
        <div className="text-right">
          <div className="font-mono text-[17px] font-bold tabular-nums text-foreground">
            {money(res.preco)}
          </div>
          <div className={`text-[12px] font-semibold ${baseTone(res.baseLabel)}`}>
            base: {res.baseLabel}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {res.descontosAplicados.length > 0 ? (
          res.descontosAplicados.map((d, i) => (
            <span
              key={i}
              className="rounded bg-sh-red/12 px-1.5 py-0.5 font-mono text-[12px] text-sh-red"
            >
              −{d}%
            </span>
          ))
        ) : (
          <span className="text-[12px] text-foreground/40">sem desconto aplicado</span>
        )}
      </div>
      <p className="mt-1.5 text-[12px] leading-snug text-foreground/55">{res.motivo}</p>
      {showCandidatos && res.candidatos && (
        <div className="mt-2 space-y-1 rounded-md bg-[oklch(0.11_0.02_220)] p-2">
          {res.candidatos.map((c) => (
            <div
              key={c.label}
              className={`flex items-center justify-between text-[12px] ${
                c.venceu ? "font-semibold text-foreground" : "text-foreground/50"
              }`}
            >
              <span>
                {c.venceu ? "▸ " : ""}
                {c.label}
              </span>
              <span className="font-mono tabular-nums">{money(c.preco)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PriceInspectorDrawer({
  row,
  calc,
  setCalc,
  industriaLabel,
  tabela,
  onClose,
}: {
  row: GridRow;
  calc: string[];
  setCalc: React.Dispatch<React.SetStateAction<string[]>>;
  industriaLabel: string;
  tabela: string;
  onClose: () => void;
}) {
  const precos: PrecosProduto = {
    bruto: num(row.itab_precobruto),
    promo: num(row.itab_precopromo),
    especial: num(row.itab_precoespecial),
    descontoAdd: num(row.itab_descontoadd),
  };
  const descontos = calc.map((d) => num(d));
  const varejo = resolverPreco(precos, { canal: "varejo", descontos, menorPreco: false });
  const distrib = resolverPreco(precos, { canal: "distribuidor", descontos, menorPreco: false });

  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const codigo = String(row.pro_codprod ?? "");
  const nome = String(row.pro_nome ?? "");
  const temAdd = (precos.descontoAdd ?? 0) > 0;

  return (
    <div className="absolute inset-0 z-30 flex justify-end">
      <div
        className="absolute inset-0 bg-[oklch(0.08_0.02_220/0.55)]"
        onClick={onClose}
        aria-hidden
      />
      <div className="relative flex h-full w-full max-w-[440px] flex-col border-l border-white/12 bg-[oklch(0.16_0.02_220)] shadow-2xl">
        <div className="flex items-start gap-3 border-b border-white/10 px-5 py-4">
          <div className="mt-0.5 rounded-md bg-sh-red/12 p-2 text-sh-red">
            <Scale className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[12px] uppercase tracking-[0.16em] text-foreground/50">
              Inspetor de preço
            </div>
            <div className="truncate text-[15px] font-semibold text-foreground">{nome || "—"}</div>
            <div className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-foreground/55">
              <span className="font-mono">{codigo}</span>
              <span>·</span>
              <span className="truncate">{industriaLabel}</span>
              <span>·</span>
              <span className="truncate">{tabela}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-foreground/50 hover:bg-white/10 hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <SectionTitle>Preços da tabela</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            <PriceChip label="Bruto" v={precos.bruto} tone="neutral" />
            <PriceChip label="Promoção" v={precos.promo} tone="iris" hint="líquido, não desconta" />
            <PriceChip
              label="Especial"
              v={precos.especial}
              tone="attention"
              hint="aceita desconto"
            />
          </div>
          {temAdd && (
            <p className="mt-2 text-[12px] text-foreground/55">
              + desconto da tabela: <b className="text-foreground/80">{precos.descontoAdd}%</b>{" "}
              (entra na cascata)
            </p>
          )}

          <SectionTitle className="mt-5">Desconto do cliente (simulação)</SectionTitle>
          <div className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="relative">
                <input
                  value={calc[i] ?? ""}
                  onChange={(e) =>
                    setCalc((c) => {
                      const n = [...c];
                      n[i] = maskPercentBR(e.target.value);
                      return n;
                    })
                  }
                  placeholder="0,00"
                  inputMode="numeric"
                  className="h-9 w-full rounded-md border border-white/12 bg-white/[0.03] px-2 pr-5 text-right font-mono text-[12px] text-foreground focus:border-sh-red/50 focus:outline-none"
                />
                <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[12px] text-foreground/40">
                  %
                </span>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] text-foreground/45">
            Cascata multiplicativa (a mesma da calculadora do topo). A promoção nunca recebe
            desconto.
          </p>

          <SectionTitle className="mt-5">Resultado por cenário</SectionTitle>
          <div className="space-y-2.5">
            <CenarioCard icon={Store} titulo="Varejo" sub="cliente comum" res={varejo} />
            <CenarioCard
              icon={Truck}
              titulo="Distribuidor"
              sub="prioriza o especial"
              res={distrib}
            />
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-foreground/45">
            O <b className="text-foreground/70">canal</b> é atributo do cliente (vale p/ todas as
            indústrias). A política de <b className="text-foreground/70">menor-preço</b>{" "}
            (Riosulense) é resolvida na digitação do pedido, não aqui na tabela.
          </p>
        </div>
      </div>
    </div>
  );
}
