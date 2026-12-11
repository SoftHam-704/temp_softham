import * as React from "react";
import { Upload, ChevronLeft, Loader2, CheckCircle2, AlertTriangle, Info } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { dividirColuna } from "@/lib/splitColunas";

/* ============================================================
   ImportPrecosPanel — importação de tabela de preços (modo "colar
   colunas"). Cola cada coluna do Excel num campo; o backend V1
   (`/price-tables/import`) faz a mágica: normaliza código, dedup
   por normalizado, USE <código>, deriva linhas, inativa por descrição.

   REGRA "EM BRANCO PRESERVA" (Hamilton, 2026-07-05): reimportar só
   sobrescreve as colunas enviadas; o que ficar de fora é mantido.
   Único campo obrigatório = CÓDIGO.
   ============================================================ */

type FieldDef = { key: string; label: string; req?: boolean; wide?: boolean; hint?: string };
const TABS: { id: string; label: string; fields: FieldDef[] }[] = [
  {
    id: "principais",
    label: "Dados principais",
    fields: [
      { key: "codigo", label: "Código", req: true },
      { key: "complemento", label: "Complemento" },
      { key: "linha", label: "Marca / linha" },
      {
        key: "nome",
        label: "Nome do produto",
        wide: true,
        hint: "Em branco no reimport = preserva o atual.",
      },
      {
        key: "precobruto",
        label: "Preço bruto",
        hint: "Aceita 45,90 · 1.234,56 · 45.90 · R$. Em branco preserva.",
      },
      {
        key: "precopromo",
        label: "Preço promoção",
        hint: "Preço de campanha. Vazio se não houver.",
      },
      { key: "precoespecial", label: "Preço especial", hint: "Preço para canal distribuidor." },
    ],
  },
  {
    id: "detalhes",
    label: "Detalhes do produto",
    fields: [
      { key: "aplicacao", label: "Aplicação", wide: true },
      { key: "grupo", label: "Grupo" },
      { key: "grupodesconto", label: "Grupo de desconto" },
      { key: "embalagem", label: "Embalagem" },
      { key: "peso", label: "Peso" },
      { key: "prepeso", label: "Preço/peso" },
      { key: "ipi", label: "IPI %" },
      { key: "st", label: "ST %" },
    ],
  },
  {
    id: "codigos",
    label: "Códigos e classificações",
    fields: [
      { key: "codigooriginal", label: "Código original" },
      { key: "codbarras", label: "Código de barras" },
      { key: "descontoadd", label: "Desconto ADD %" },
      { key: "ncm", label: "NCM" },
      { key: "curva", label: "Curva" },
      { key: "categoria", label: "Categoria" },
      { key: "conversao", label: "Conversão" },
      { key: "ciclo", label: "Ciclo (C/L)" },
      { key: "origem", label: "Origem (0/1)" },
    ],
  },
];
const ALL_FIELDS = TABS.flatMap((t) => t.fields);

/** Divide o texto colado em linhas (remove só as vazias do fim). Célula do Excel com aspa + quebra
    de linha continua sendo UMA linha (`dividirColuna`) — senão a coluna desalinha das outras. */
function splitLines(text: string): string[] {
  return dividirColuna(text ?? "").linhas;
}

/* Campos numéricos: normaliza o valor colado pro formato que o backend entende
   (ponto decimal). Aceita R$, milhar com ponto e decimal com vírgula (BR real). */
const NUM_FIELDS = new Set([
  "precobruto",
  "precopromo",
  "precoespecial",
  "prepeso",
  "ipi",
  "st",
  "descontoadd",
]);
function normalizeNumber(v: string): string {
  let s = v.trim().replace(/r\$/i, "").replace(/\s/g, "");
  if (!s) return "";
  // "1.234,56" → "1234.56" · "45,90" → "45.90" · "1234.56" fica igual
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return s;
}

type Resumo = {
  total?: number;
  produtosNovos?: number;
  produtosAtualizados?: number;
  duplicatas?: unknown[];
  detalhesErros?: unknown[];
};

export function ImportPrecosPanel({
  industria,
  industriaLabel,
  onClose,
  onDone,
}: {
  industria: string;
  industriaLabel: string;
  onClose: () => void;
  onDone: (nomeTabela: string) => void;
}) {
  const [tab, setTab] = React.useState("principais");
  const [cols, setCols] = React.useState<Record<string, string>>({});
  const [tabela, setTabela] = React.useState("");
  const [novaTabela, setNovaTabela] = React.useState("");
  const [modoNova, setModoNova] = React.useState(false);
  const [dataTabela, setDataTabela] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [validade, setValidade] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [resumo, setResumo] = React.useState<Resumo | null>(null);

  // MESMA chave/forma do cockpit (Option[] {value,label}) — compartilha o cache.
  const { data: tabelas } = useQuery({
    queryKey: ["precos", "tabelas", industria],
    enabled: !!industria,
    queryFn: async (): Promise<{ value: string; label: string }[]> => {
      const { data } = await api.get(`/products/tables/${industria}`);
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => {
        const t = String(r.itab_tabela ?? r.value ?? r.label ?? "");
        return { value: t, label: t };
      });
    },
  });

  const nomeTabela = modoNova ? novaTabela.trim() : tabela;

  /* contagem de linhas por campo + validação (colunas preenchidas devem ter o mesmo nº) */
  const counts = React.useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of ALL_FIELDS) c[f.key] = splitLines(cols[f.key] ?? "").length;
    return c;
  }, [cols]);
  const filled = ALL_FIELDS.filter((f) => counts[f.key] > 0);
  const rowCount = counts.codigo ?? 0;
  const mismatch = filled.filter((f) => counts[f.key] !== rowCount).map((f) => f.label);
  // Único obrigatório = CÓDIGO (regra "em branco preserva"). Nome/preço em branco
  // no reimport são preservados pelo backend. Só travamos se as colunas enviadas
  // tiverem contagem de linhas divergente.
  const podeImportar = !!nomeTabela && rowCount > 0 && mismatch.length === 0;

  async function importar() {
    setErro(null);
    if (mismatch.length) {
      setErro(
        `Todas as colunas preenchidas precisam ter ${rowCount} linhas. Diferentes: ${mismatch.join(", ")}.`,
      );
      return;
    }
    const linhas: Record<string, string[]> = {};
    for (const f of filled) linhas[f.key] = splitLines(cols[f.key]);
    const produtos: Record<string, unknown>[] = [];
    for (let i = 0; i < rowCount; i++) {
      const codigo = (linhas.codigo?.[i] ?? "").trim();
      if (!codigo) continue; // linha sem código é ignorada
      const p: Record<string, unknown> = { idx: i + 1 };
      for (const f of filled) {
        let v = (linhas[f.key]?.[i] ?? "").trim();
        if (NUM_FIELDS.has(f.key)) v = normalizeNumber(v);
        if (v !== "") p[f.key === "nome" ? "descricao" : f.key] = v;
      }
      produtos.push(p);
    }
    if (produtos.length === 0) {
      setErro("Nenhuma linha com código válido.");
      return;
    }
    // TRAVA anti-preço-zero: preço bruto colado mas vazio/não-numérico em TODAS as linhas
    if (
      filled.some((f) => f.key === "precobruto") &&
      !produtos.some((p) => Number(p.precobruto) > 0)
    ) {
      setErro(
        "A coluna de PREÇO BRUTO está vazia ou não-numérica em todas as linhas — nada seria gravado com preço. Confira o que foi colado (use ponto ou vírgula decimal, sem texto).",
      );
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post("/price-tables/import", {
        industria: Number(industria),
        nomeTabela,
        dataTabela,
        dataVencimento: validade || null,
        produtos,
        grupoDesconto: null,
      });
      setResumo((data?.resumo ?? data) as Resumo);
    } catch (err) {
      const resp = (err as { response?: { data?: { message?: string } } })?.response;
      setErro(resp?.data?.message || "Não foi possível importar. Confira os dados.");
    } finally {
      setBusy(false);
    }
  }

  /* ---- tela de resultado ---- */
  if (resumo) {
    const dup = resumo.duplicatas?.length ?? 0;
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-10 text-center">
        <CheckCircle2 className="h-12 w-12 text-iris" aria-hidden />
        <div>
          <h2 className="text-[22px] font-semibold text-foreground">Importação concluída</h2>
          <p className="mt-1 text-[13px] text-foreground/60">
            Tabela <span className="font-semibold text-foreground/80">{nomeTabela}</span> ·{" "}
            {industriaLabel}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {[
            { n: resumo.total ?? 0, l: "Linhas" },
            { n: resumo.produtosNovos ?? 0, l: "Novos" },
            { n: resumo.produtosAtualizados ?? 0, l: "Atualizados" },
          ].map((s) => (
            <div key={s.l} className="rounded-lg border border-white/12 bg-white/[0.03] px-6 py-4">
              <div className="font-mono text-[26px] font-semibold text-foreground">{s.n}</div>
              <div className="mt-0.5 text-[12px] uppercase tracking-wider text-foreground/50">
                {s.l}
              </div>
            </div>
          ))}
        </div>
        {dup > 0 && (
          <p className="flex items-center gap-1.5 text-[12.5px] text-attention">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {dup} código{dup === 1 ? "" : "s"} repetido{dup === 1 ? "" : "s"} na planilha — mantida
            a última ocorrência de cada.
          </p>
        )}
        <button
          type="button"
          onClick={() => onDone(nomeTabela)}
          className="inline-flex h-11 items-center gap-2 rounded-md bg-sh-red px-6 text-[14px] font-semibold text-white hover:brightness-110"
        >
          Ver a tabela
        </button>
      </div>
    );
  }

  const tabFields = TABS.find((t) => t.id === tab)!.fields;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Config */}
      <div className="shrink-0 border-b border-white/10 bg-[oklch(0.155_0.02_220)] px-5 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-medium text-foreground/85 hover:bg-white/[0.08]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden /> Voltar
          </button>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.14em] text-foreground/45">
              Indústria
            </span>
            <span className="flex h-9 items-center rounded-md border border-white/10 bg-white/[0.02] px-3 text-[13.5px] font-semibold text-foreground/80">
              {industriaLabel}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.14em] text-foreground/45">
              Tabela
            </span>
            {modoNova ? (
              <input
                autoFocus
                value={novaTabela}
                onChange={(e) => setNovaTabela(e.target.value)}
                placeholder="Nome da nova tabela"
                className="h-9 min-w-[210px] rounded-md border border-sh-red/50 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:outline-none"
              />
            ) : (
              <select
                value={tabela}
                onChange={(e) => setTabela(e.target.value)}
                className="h-9 min-w-[210px] rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:border-iris focus:outline-none"
              >
                <option value="">Selecione…</option>
                {tabelas?.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          <button
            type="button"
            onClick={() => setModoNova((v) => !v)}
            className="h-9 text-[12px] font-semibold text-sh-red hover:brightness-110"
          >
            {modoNova ? "escolher existente" : "+ nova tabela"}
          </button>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.14em] text-foreground/45">
              Data tabela
            </span>
            <input
              type="date"
              value={dataTabela}
              onChange={(e) => setDataTabela(e.target.value)}
              className="h-9 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground focus:border-iris focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.14em] text-foreground/45">
              Validade
            </span>
            <input
              type="date"
              value={validade}
              onChange={(e) => setValidade(e.target.value)}
              className="h-9 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground focus:border-iris focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={importar}
            disabled={!podeImportar || busy}
            className="ml-auto inline-flex h-9 items-center gap-2 rounded-md bg-sh-red px-5 text-[13px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="h-4 w-4" aria-hidden />
            )}
            Importar {rowCount > 0 ? `${rowCount} linha${rowCount === 1 ? "" : "s"}` : ""}
          </button>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-foreground/50">
          <Info className="h-3.5 w-3.5" aria-hidden />
          Cole cada coluna do Excel no campo certo. Reimportar só mexe no que você enviar — o que
          ficar de fora é preservado. Só o código é obrigatório.
        </p>
      </div>

      {/* Abas de campos */}
      <div className="flex shrink-0 gap-1 border-b border-white/10 bg-[oklch(0.145_0.02_220)] px-5 pt-2">
        {TABS.map((t) => {
          const n = t.fields.reduce((a, f) => a + (counts[f.key] > 0 ? 1 : 0), 0);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`relative rounded-t-md px-3.5 py-2 text-[12.5px] font-semibold ${
                tab === t.id
                  ? "bg-[oklch(0.14_0.02_220)] text-foreground"
                  : "text-foreground/55 hover:text-foreground/80"
              }`}
            >
              {t.label}
              {n > 0 && (
                <span className="ml-1.5 rounded-full bg-iris/15 px-1.5 py-0.5 font-mono text-[12px] text-iris">
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Campos (textareas) */}
      <div className="min-h-0 flex-1 overflow-auto p-5">
        {erro && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-risk/40 bg-risk/10 px-4 py-2.5 text-[13px] text-risk">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {erro}
          </div>
        )}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {tabFields.map((f) => (
            <div key={f.key} className={f.wide ? "col-span-2 lg:col-span-3" : ""}>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[12px] font-semibold uppercase tracking-wide text-foreground/70">
                  {f.label}
                  {f.req && <span className="ml-1 text-sh-red">*</span>}
                </label>
                <span
                  className={`font-mono text-[12px] ${
                    counts[f.key] > 0 && counts[f.key] !== rowCount && rowCount > 0
                      ? "text-attention"
                      : "text-foreground/40"
                  }`}
                >
                  {counts[f.key]} linhas
                </span>
              </div>
              {f.hint && <p className="mb-1 text-[12px] text-foreground/45">{f.hint}</p>}
              <textarea
                value={cols[f.key] ?? ""}
                onChange={(e) => setCols((c) => ({ ...c, [f.key]: e.target.value }))}
                placeholder="Cole aqui…"
                spellCheck={false}
                className={`w-full resize-y rounded-md border bg-white/[0.03] px-3 py-2 font-mono text-[12px] text-foreground/90 placeholder:text-foreground/35 focus:outline-none focus:ring-1 focus:ring-sh-red/50 ${
                  f.wide ? "min-h-[90px]" : "min-h-[130px]"
                } ${
                  counts[f.key] > 0 && counts[f.key] !== rowCount && rowCount > 0
                    ? "border-attention/50"
                    : "border-white/12"
                }`}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
