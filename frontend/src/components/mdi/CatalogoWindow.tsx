import * as React from "react";
import {
  Search,
  Plus,
  RefreshCw,
  Trash2,
  Save,
  Loader2,
  PackageSearch,
  Download,
  AlertTriangle,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { catalogoForm, type CatalogoForm } from "@/lib/forms/CatalogoForm";
import type { ProdutoRow } from "@/lib/forms/ProdutoForm";
import { useCadastro, FormRenderer, FichaHeader } from "@/components/form/FormKit";
import { DbGrid, type DbGridCol } from "./DbGrid";

/* ============================================================
   CatalogoWindow — a rotina CATÁLOGO do V2 (mostra o cad_prod).
   Grounding (Rito): V1 CatalogoDigitalPage + products.controller
   (/products/catalog/:industria). Cadastro-MESTRE do produto, SEM
   preço — distinto do cockpit (que é por tabela de preço).

   Estranhezas do V1 ajustadas na entrada:
   • cód. normalizado divergente → MANTIDO em vermelho (sinal de
     qualidade do legado); recalculado com a regra oficial (UPPER,
     zero à esquerda conta, string — nunca inteiro).
   • origem (0/1/…) e ciclo (C/L) → rótulos claros no grid + select na ficha.
   • 7 colunas de linha de veículo com cor por linha (fiel ao V1 — Hamilton
     manteve o layout colunar; a "1 coluna de chips" foi revertida).
   • sem paginação + 9k linhas → grade virtualizada (DbGrid).
   • "excluir catálogo INTEIRO" → só superadmin, confirmação brutal.
   ============================================================ */

type Row = Record<string, unknown> & { pro_id: string };

/** Normalização oficial (corpus): UPPER + remove não-alfanuméricos. String —
    zero à esquerda CONTA (POL0567 ≠ POL567). Nunca cast pra inteiro. */
function normalizeCode(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
const truthy = (v: unknown) => v === true || v === "true" || v === "t";
const s = (r: Row, k: string) => (r[k] == null ? "" : String(r[k]));

/* 7 linhas de veículo = 7 colunas, com o hue de cada uma (fiel ao V1 —
   decisão de Hamilton, 2026-07-05: "7 colunas como no v1 com cores diferentes"). */
const LINHA_COLS: { k: string; label: string; color: string }[] = [
  { k: "pro_linhaleve", label: "Leve", color: "#059669" },
  { k: "pro_linhapesada", label: "Pesad", color: "#1D4ED8" },
  { k: "pro_linhaagricola", label: "Agríc", color: "#B45309" },
  { k: "pro_linhautilitarios", label: "Util", color: "#7C3AED" },
  { k: "pro_motocicletas", label: "Moto", color: "#DC2626" },
  { k: "pro_offroad", label: "Off", color: "#374151" },
  { k: "pro_linhaamarela", label: "Amar", color: "#CA8A04" },
];

function origemLabel(v: string): string {
  if (!v) return "—";
  if (v === "0") return "NAC";
  if (v === "1" || v === "2") return "IMP";
  return "MIX";
}

export function CatalogoWindow() {
  const queryClient = useQueryClient();
  const [industria, setIndustria] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [mode, setMode] = React.useState<"grid" | "ficha">("grid");
  const [toast, setToast] = React.useState<string | null>(null);
  const [confirmDel, setConfirmDel] = React.useState(false);
  const [confirmWipe, setConfirmWipe] = React.useState(false);
  const [wipeBusy, setWipeBusy] = React.useState(false);
  const firstFieldRef = React.useRef<HTMLInputElement>(null);
  const cad = useCadastro(catalogoForm as CatalogoForm);

  const isSuper = useAuthStore((s2) => s2.user?.role === "superadmin");

  const { data: industrias } = useQuery({
    queryKey: ["catalogo", "industrias"],
    queryFn: async (): Promise<{ value: string; label: string }[]> => {
      const { data } = await api.get("/aux/industrias");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({
        value: String(r.value ?? r.for_codigo ?? ""),
        label: String(r.label ?? r.for_nomered ?? r.for_nome ?? ""),
      }));
    },
  });

  const { data: catalog, isLoading } = useQuery({
    queryKey: ["catalogo", "lista", industria],
    enabled: !!industria,
    queryFn: async (): Promise<Row[]> => {
      const { data } = await api.get(`/products/catalog/${industria}`);
      return ((data?.data ?? []) as Row[]).map((r) => ({ ...r, pro_id: String(r.pro_id) }));
    },
  });

  const industriaLabel = industrias?.find((i) => i.value === industria)?.label ?? "";

  /* Busca client-side (fiel ao V1): código, nome, aplicação, normalizado, conversão. */
  const rows = React.useMemo(() => {
    const all = catalog ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((r) =>
      ["pro_codprod", "pro_nome", "pro_aplicacao", "pro_codigonormalizado", "pro_conversao"].some(
        (k) => s(r, k).toLowerCase().includes(q),
      ),
    );
  }, [catalog, query]);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const COLS: DbGridCol<Row>[] = React.useMemo(
    () => [
      { key: "pro_codprod", label: "Código", w: 130, mono: true },
      {
        key: "pro_codigonormalizado",
        label: "Cód. Normaliz.",
        w: 130,
        mono: true,
        render: (r) => {
          const stored = s(r, "pro_codigonormalizado");
          const recalc = normalizeCode(s(r, "pro_codprod"));
          const diverge = !!stored && !!recalc && stored !== recalc;
          return (
            <span
              className={diverge ? "text-sh-red" : "text-foreground/55"}
              title={diverge ? `Deveria ser: ${recalc}` : undefined}
            >
              {stored || "—"}
            </span>
          );
        },
      },
      {
        key: "pro_nome",
        label: "Descrição",
        w: 340,
        render: (r) => {
          const apl = s(r, "pro_aplicacao");
          return (
            <span className="flex flex-col leading-tight">
              <span className="truncate text-foreground/90">{s(r, "pro_nome") || "—"}</span>
              {apl && <span className="truncate text-[12px] text-foreground/45">{apl}</span>}
            </span>
          );
        },
      },
      { key: "pro_conversao", label: "Conversão", w: 150 },
      {
        key: "pro_peso",
        label: "Peso",
        w: 80,
        align: "right",
        sortVal: (r) => Number(s(r, "pro_peso")) || 0,
      },
      { key: "pro_embalagem", label: "Emb", w: 62, align: "center" },
      { key: "pro_grupo", label: "Grp", w: 58, align: "center" },
      {
        key: "pro_ciclo",
        label: "Ciclo",
        w: 96,
        align: "center",
        render: (r) =>
          s(r, "pro_ciclo") === "L" ? (
            <span className="rounded bg-attention/15 px-1.5 py-0.5 text-[12px] font-semibold uppercase tracking-wide text-attention">
              Lançam.
            </span>
          ) : (
            <span className="text-foreground/35">Corrente</span>
          ),
      },
      {
        key: "pro_origem",
        label: "Origem",
        w: 78,
        align: "center",
        render: (r) => (
          <span className="text-foreground/60">{origemLabel(s(r, "pro_origem"))}</span>
        ),
      },
      ...LINHA_COLS.map((l): DbGridCol<Row> => ({
        key: l.k,
        label: l.label,
        w: 54,
        align: "center",
        sortVal: (r) => (truthy(r[l.k]) ? 1 : 0),
        render: (r) =>
          truthy(r[l.k]) ? (
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: l.color }}
              title={l.label}
              aria-label={l.label}
            />
          ) : (
            <span className="text-foreground/15">·</span>
          ),
      })),
      {
        key: "pro_status",
        label: "Status",
        w: 96,
        align: "center",
        sortVal: (r) => (truthy(r.pro_status) ? 1 : 0),
        render: (r) => {
          const on = r.pro_status !== false && r.pro_status !== "false";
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
    [],
  );

  async function abrir(r: Row) {
    const row = await catalogoForm.loadCatalogDetail(r.pro_id);
    cad.open(row);
    setMode("ficha");
  }
  function novo() {
    cad.novo();
    cad.patch({ industria } as Partial<ProdutoRow>);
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
      await queryClient.invalidateQueries({ queryKey: ["catalogo", "lista"] });
      setToast("Produto salvo.");
      setMode("grid");
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setToast(resp?.data?.message || "Não foi possível salvar.");
    }
  }
  async function excluir() {
    try {
      await catalogoForm.remove(cad.draft.id);
      await queryClient.invalidateQueries({ queryKey: ["catalogo", "lista"] });
      setConfirmDel(false);
      setToast("Produto excluído.");
      setMode("grid");
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setConfirmDel(false);
      setToast(resp?.data?.message || "Produto em uso — não pode ser excluído.");
    }
  }
  async function wipeCatalog() {
    setWipeBusy(true);
    try {
      await api.delete(`/price-tables/catalog/${industria}`);
      await queryClient.invalidateQueries({ queryKey: ["catalogo", "lista"] });
      setConfirmWipe(false);
      setToast("Catálogo da indústria excluído.");
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setToast(resp?.data?.message || "Não foi possível excluir o catálogo.");
    } finally {
      setWipeBusy(false);
    }
  }

  function exportCsv() {
    const header = [
      "Código",
      "Cód. Normalizado",
      "Descrição",
      "Aplicação",
      "Conversão",
      "Peso",
      "Embalagem",
      "Grupo",
      "Ciclo",
      "Origem",
      "Status",
    ];
    const lines = rows.map((r) =>
      [
        s(r, "pro_codprod"),
        s(r, "pro_codigonormalizado"),
        s(r, "pro_nome"),
        s(r, "pro_aplicacao"),
        s(r, "pro_conversao"),
        s(r, "pro_peso"),
        s(r, "pro_embalagem"),
        s(r, "pro_grupo"),
        s(r, "pro_ciclo"),
        origemLabel(s(r, "pro_origem")),
        truthy(r.pro_status) ? "Ativo" : "Inativo",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(";"),
    );
    const csv = [header.join(";"), ...lines].join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `catalogo-${industriaLabel || industria}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] text-foreground">
      {mode === "grid" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Banda hero */}
          <div className="relative shrink-0 overflow-hidden border-b border-white/10">
            <img
              src="/cadastros-hero/pecas.webp"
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
                Catálogo de Produtos
              </h1>
              <p className="mt-0.5 text-[12.5px] text-foreground/65">
                O cadastro-mestre do produto — identidade, características e linhas de veículo, sem
                preço.
              </p>
            </div>
          </div>

          {/* Strip: indústria + busca + ações */}
          <div className="shrink-0 border-b border-white/10 bg-[oklch(0.155_0.02_220)] px-5 pb-3.5 pt-3">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <label className="flex flex-col gap-1">
                <span className="font-mono text-[12px] uppercase tracking-[0.16em] text-foreground/45">
                  Indústria
                </span>
                <select
                  value={industria}
                  onChange={(e) => setIndustria(e.target.value)}
                  className="h-9 min-w-[210px] rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:border-iris focus:outline-none"
                >
                  <option value="">Selecione…</option>
                  {industrias?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/50"
                  aria-hidden
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar código, descrição, aplicação…"
                  disabled={!industria}
                  className="h-9 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/40 focus:border-iris focus:outline-none disabled:opacity-40"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={novo}
                  disabled={!industria}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-sh-red px-3.5 text-[13px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Novo
                </button>
                <button
                  type="button"
                  onClick={() => queryClient.invalidateQueries({ queryKey: ["catalogo", "lista"] })}
                  disabled={!industria}
                  title="Atualizar"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] font-medium text-foreground/85 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={exportCsv}
                  disabled={!industria || rows.length === 0}
                  title="Exportar CSV"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] font-medium text-foreground/85 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <Download className="h-4 w-4" aria-hidden />
                </button>
                {isSuper && (
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(true)}
                    disabled={!industria || rows.length === 0}
                    title="Excluir catálogo inteiro da indústria (superadmin)"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-risk/40 bg-risk/10 px-3 text-[13px] font-semibold text-risk hover:bg-risk/20 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            </div>
            {industria && (
              <div className="mt-2 text-[12px] text-foreground/50">
                {industriaLabel} ·{" "}
                {isLoading
                  ? "carregando…"
                  : `${rows.length} produto${rows.length === 1 ? "" : "s"}`}
              </div>
            )}
          </div>

          {/* Grid ou vazio */}
          {!industria ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
              <PackageSearch className="h-8 w-8 text-foreground/25" aria-hidden />
              <p className="max-w-sm text-[13px] leading-relaxed text-foreground/50">
                Escolha a indústria acima para ver o catálogo de produtos (cad_prod) — código,
                identidade, características e linhas de veículo.
              </p>
            </div>
          ) : (
            <DbGrid
              cols={COLS}
              rows={rows}
              rowKey={(r) => r.pro_id}
              storageKey="@RepOne:grid:catalogo"
              onRowClick={abrir}
              isLoading={isLoading}
              emptyText="Nenhum produto no catálogo desta indústria."
              resetKey={`${industria}|${query}`}
            />
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <FichaHeader
            icon={PackageSearch}
            eyebrow={`${cad.isNew ? "Novo produto" : "Editando produto"} · Catálogo`}
            title={cad.isNew ? "Novo produto" : catalogoForm.displayName(cad.draft) || "—"}
            subtitle={cad.isNew ? industriaLabel : `${industriaLabel} · cód. ${cad.draft.codigo}`}
            dirty={cad.dirty}
            onBack={() => setMode("grid")}
          />
          <FormRenderer
            form={catalogoForm}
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

      {toast && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-md border border-white/15 bg-[oklch(0.18_0.02_220)] px-4 py-2 text-[13px] font-medium text-foreground shadow-lg">
          {toast}
        </div>
      )}

      {/* Confirmar exclusão de produto */}
      <AlertDialog open={confirmDel} onOpenChange={setConfirmDel}>
        <AlertDialogContent className="border-white/12 bg-[oklch(0.17_0.02_220)] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>{catalogoForm.deleteConfirm(cad.draft).title}</AlertDialogTitle>
            <AlertDialogDescription className="text-foreground/60">
              {catalogoForm.deleteConfirm(cad.draft).desc}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 border-white/15 bg-white/[0.04] text-[14px] font-semibold text-foreground hover:bg-white/[0.08]">
              Cancelar
            </AlertDialogCancel>
            <button
              type="button"
              onClick={excluir}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-risk px-5 text-[14px] font-semibold text-white hover:bg-risk/90"
            >
              {catalogoForm.deleteConfirm(cad.draft).action}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmar exclusão do CATÁLOGO INTEIRO (nuclear, superadmin) */}
      <AlertDialog open={confirmWipe} onOpenChange={setConfirmWipe}>
        <AlertDialogContent className="border-risk/30 bg-[oklch(0.17_0.02_220)] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-risk">
              <AlertTriangle className="h-5 w-5" aria-hidden />
              Excluir TODO o catálogo de {industriaLabel}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-foreground/70">
              Isto apaga <b className="text-foreground">todos os produtos</b> desta indústria{" "}
              <b className="text-foreground">e todas as suas tabelas de preço</b> — de uma vez. Ação
              irreversível. Só faça se for reimportar o catálogo do zero.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 border-white/15 bg-white/[0.04] text-[14px] font-semibold text-foreground hover:bg-white/[0.08]">
              Cancelar
            </AlertDialogCancel>
            <button
              type="button"
              onClick={wipeCatalog}
              disabled={wipeBusy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-risk px-5 text-[14px] font-semibold text-white hover:bg-risk/90 disabled:opacity-60"
            >
              {wipeBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Sim, apagar tudo
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
