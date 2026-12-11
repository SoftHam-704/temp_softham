import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  FileSpreadsheet,
  Info,
  Loader2,
  RefreshCw,
  Upload,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { DbGrid, type DbGridCol } from "./DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  EXTENSOES_ACEITAS,
  ROTULO_SITUACAO,
  contagemDoFiltro,
  filtrarPrevia,
  lerArquivoDePrecos,
  type ArquivoLido,
  type CampoNum,
  type FiltroPrevia,
  type LinhaPrevia,
  type Previa,
} from "@/lib/arquivoPrecos";

/* ============================================================
   ImportArquivoPanel — Tabela de Preços: ENVIAR ARQUIVO + PRÉVIA ANTES DE GRAVAR (Onda 2, 2.7).
   Escolhe o arquivo (.xlsx/.csv/.txt) → o servidor devolve a prévia (nada é gravado) → o REP confere em grade,
   filtra (alterados/novos/erros…) → confirma → grava a MESMA prévia (previaId; se a tabela mudou no meio, 409).
   REGRA "EM BRANCO PRESERVA": célula vazia (e 0) não toca no valor atual — a prévia mostra o que fica como está.
   A tela NÃO calcula nada: tudo que aparece veio do servidor.
   ============================================================ */

const GRADE_PREVIA = chaveGrade("precos-previa-arquivo");

type Linha = LinhaPrevia & { chave: string } & Record<string, unknown>;

const brl = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** hoje → depois, no formato da célula; só mostra a seta quando mudou. */
function Mudanca({
  atual,
  depois,
  pct,
}: {
  atual: number | null;
  depois: number | null;
  pct?: boolean;
}) {
  const f = (n: number | null) => (n === null ? "—" : `${brl(n)}${pct ? "%" : ""}`);
  if (depois === null && atual === null) return <span className="text-foreground/30">—</span>;
  if (atual === depois) return <span className="text-foreground/70">{f(depois)}</span>;
  return (
    <span className="text-foreground">
      <span className="text-foreground/45 line-through decoration-foreground/30">{f(atual)}</span>{" "}
      <span className="font-semibold text-iris">{f(depois)}</span>
    </span>
  );
}

const COR_SITUACAO: Record<string, string> = {
  alterado: "bg-attention/15 text-attention",
  produto_novo: "bg-iris/15 text-iris",
  novo_na_tabela: "bg-iris/15 text-iris",
  igual: "bg-white/[0.06] text-foreground/60",
  nao_encontrado: "bg-white/[0.08] text-foreground/70",
  repetido: "bg-white/[0.08] text-foreground/70",
  erro: "bg-risk/15 text-risk",
};

const FILTROS: { id: FiltroPrevia; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "alterados", label: "Alterados" },
  { id: "novos", label: "Novos" },
  { id: "erros", label: "Erros" },
  { id: "ignorados", label: "Ignorados" },
  { id: "iguais", label: "Iguais" },
];

function colunasDa(): DbGridCol<Linha>[] {
  const preco = (key: string, label: string, campo: CampoNum, w: number): DbGridCol<Linha> => ({
    key,
    label,
    w,
    align: "right",
    tabular: true,
    sortable: false,
    render: (r) => <Mudanca atual={r.atual?.[campo] ?? null} depois={r.depois?.[campo] ?? null} />,
  });
  return [
    { key: "linha", label: "Linha", w: 64, align: "right", mono: true, sortVal: (r) => r.linha },
    { key: "codigo", label: "Código", w: 100, mono: true },
    {
      key: "descricao",
      label: "Produto",
      w: 100,
      flex: true,
      render: (r) => <span className="text-foreground/80">{r.descricao ?? "—"}</span>,
    },
    {
      key: "situacao",
      label: "Situação",
      w: 145,
      sortVal: (r) => ROTULO_SITUACAO[r.situacao],
      render: (r) => (
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[12px] font-semibold ${COR_SITUACAO[r.situacao] ?? ""}`}
        >
          {ROTULO_SITUACAO[r.situacao]}
        </span>
      ),
    },
    preco("bruto", "Bruto", "precobruto", 125),
    preco("promo", "Promoção", "precopromo", 100),
    preco("especial", "Especial", "precoespecial", 100),
    {
      key: "ipist",
      label: "IPI · ST",
      w: 120,
      align: "right",
      tabular: true,
      sortable: false,
      render: (r) =>
        r.depois?.ipi == null && r.depois?.st == null ? (
          <span className="text-foreground/30">—</span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <Mudanca atual={r.atual?.ipi ?? null} depois={r.depois?.ipi ?? null} pct />
            <span className="text-foreground/30">·</span>
            <Mudanca atual={r.atual?.st ?? null} depois={r.depois?.st ?? null} pct />
          </span>
        ),
    },
    {
      key: "obs",
      label: "Motivo · fica como está (em branco)",
      w: 240,
      flex: true,
      sortable: false,
      render: (r) => {
        const txt = r.motivo
          ? r.motivo
          : r.preservados.length
            ? `Fica como está: ${r.preservados.join(", ")}`
            : "";
        return txt ? (
          <span className={r.situacao === "erro" ? "text-risk" : "text-foreground/65"} title={txt}>
            {txt}
          </span>
        ) : (
          <span className="text-foreground/30">—</span>
        );
      },
    },
  ];
}

type Resultado = {
  alterados: number;
  produtosNovos: number;
  novosNaTabela: number;
  gravadas: number;
  inativados?: number;
  reativados?: number;
};

export function ImportArquivoPanel({
  industria,
  industriaLabel,
  tabelaInicial,
  onClose,
  onDone,
}: {
  industria: string;
  industriaLabel: string;
  tabelaInicial?: string;
  onClose: () => void;
  onDone: (nomeTabela: string) => void;
}) {
  const [tabela, setTabela] = React.useState(tabelaInicial ?? "");
  const [novaTabela, setNovaTabela] = React.useState("");
  const [modoNova, setModoNova] = React.useState(false);
  const [dataTabela, setDataTabela] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [validade, setValidade] = React.useState("");
  /* a indústria manda a tabela só com os itens ATIVOS: o que não vier fica inativo (RBO REP, 01/12/2026) */
  const [soAtivos, setSoAtivos] = React.useState(false);
  const [arquivo, setArquivo] = React.useState<ArquivoLido | null>(null);
  const [previa, setPrevia] = React.useState<Previa | null>(null);
  const [filtro, setFiltro] = React.useState<FiltroPrevia>("todos");
  const [busy, setBusy] = React.useState<null | "previa" | "gravar">(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [desatualizada, setDesatualizada] = React.useState(false);
  const [confirmando, setConfirmando] = React.useState(false);
  const [resultado, setResultado] = React.useState<Resultado | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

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

  const nomeTabela = (modoNova ? novaTabela : tabela).trim();
  const cols = React.useMemo(colunasDa, []);

  /* A prévia pertence ao par (arquivo, tabela): mudou a tabela → a prévia vista deixa de valer. */
  React.useEffect(() => {
    setPrevia(null);
    setConfirmando(false);
    setDesatualizada(false);
  }, [nomeTabela, soAtivos]);

  const mensagemDe = (err: unknown, padrao: string) =>
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message || padrao;

  async function pedirPrevia(a: ArquivoLido | null = arquivo) {
    if (!a || !nomeTabela) return;
    setErro(null);
    setDesatualizada(false);
    setConfirmando(false);
    setBusy("previa");
    try {
      const { data } = await api.post("/price-tables/importar-arquivo/previa", {
        industria: Number(industria),
        tabela: nomeTabela,
        texto: a.texto,
        soAtivos,
      });
      const p = data.data as Previa;
      setPrevia(p);
      setFiltro(p.totais.erros > 0 && p.totais.gravaveis === 0 ? "erros" : "todos");
    } catch (err) {
      setPrevia(null);
      setErro(mensagemDe(err, "Não foi possível montar a prévia. Nada foi gravado."));
    } finally {
      setBusy(null);
    }
  }

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErro(null);
    setPrevia(null);
    setArquivo(null);
    try {
      const lido = await lerArquivoDePrecos(f);
      setArquivo(lido);
      if (nomeTabela) await pedirPrevia(lido);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível ler o arquivo.");
    }
  }

  async function gravar() {
    if (!arquivo || !previa) return;
    setErro(null);
    setBusy("gravar");
    try {
      const { data } = await api.post("/price-tables/importar-arquivo/gravar", {
        industria: Number(industria),
        tabela: nomeTabela,
        texto: arquivo.texto,
        previaId: previa.previaId,
        dataTabela,
        dataVencimento: validade || null,
        soAtivos,
      });
      setResultado(data.data as Resultado);
    } catch (err) {
      const resp = (err as { response?: { status?: number; data?: { message?: string } } })
        ?.response;
      if (resp?.status === 409) setDesatualizada(true);
      setErro(resp?.data?.message || "Não foi possível gravar. Nada foi gravado.");
    } finally {
      setBusy(null);
      setConfirmando(false);
    }
  }

  const linhas = React.useMemo<Linha[]>(
    () =>
      previa
        ? (filtrarPrevia(previa.linhas, filtro).map((l) => ({
            ...l,
            chave: String(l.linha),
          })) as unknown as Linha[])
        : [],
    [previa, filtro],
  );

  if (resultado) {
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
            { n: resultado.alterados, l: "Alterados" },
            { n: resultado.produtosNovos, l: "Produtos novos" },
            { n: resultado.novosNaTabela, l: "Novos na tabela" },
            ...(resultado.inativados !== undefined
              ? [
                  { n: resultado.inativados, l: "Inativados" },
                  { n: resultado.reativados ?? 0, l: "Reativados" },
                ]
              : []),
          ].map((s) => (
            <div key={s.l} className="rounded-lg border border-white/12 bg-white/[0.03] px-6 py-4">
              <div className="font-mono text-[26px] font-semibold text-foreground">{s.n}</div>
              <div className="mt-0.5 text-[12px] uppercase tracking-wider text-foreground/55">
                {s.l}
              </div>
            </div>
          ))}
        </div>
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

  const t = previa?.totais;
  const efeitoAtivos = previa?.soAtivos;
  const temEfeitoAtivos = !!efeitoAtivos && efeitoAtivos.aInativar + efeitoAtivos.aReativar > 0;
  const podeGravar =
    !!previa &&
    !!t &&
    (t.gravaveis > 0 || temEfeitoAtivos) &&
    previa.erros.length === 0 &&
    !desatualizada;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Configuração */}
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
            <span className="font-mono text-[12px] uppercase tracking-[0.1em] text-foreground/55">
              Indústria
            </span>
            <span className="flex h-9 items-center rounded-md border border-white/10 bg-white/[0.02] px-3 text-[13.5px] font-semibold text-foreground/80">
              {industriaLabel}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.1em] text-foreground/55">
              Tabela
            </span>
            {modoNova ? (
              <input
                autoFocus
                value={novaTabela}
                onChange={(e) => setNovaTabela(e.target.value)}
                maxLength={60}
                placeholder="Nome da nova tabela"
                className="h-9 min-w-[210px] rounded-md border border-sh-red/50 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:outline-none"
              />
            ) : (
              <select
                value={tabela}
                onChange={(e) => setTabela(e.target.value)}
                aria-label="Tabela de preço"
                className="h-9 min-w-[210px] rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13.5px] font-semibold text-foreground focus:border-iris focus:outline-none"
              >
                <option value="">Selecione…</option>
                {tabelas?.map((x) => (
                  <option key={x.value} value={x.value}>
                    {x.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          <button
            type="button"
            onClick={() => setModoNova((v) => !v)}
            className="h-9 text-[12.5px] font-semibold text-sh-red hover:brightness-110"
          >
            {modoNova ? "escolher existente" : "+ nova tabela"}
          </button>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.1em] text-foreground/55">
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
            <span className="font-mono text-[12px] uppercase tracking-[0.1em] text-foreground/55">
              Validade
            </span>
            <input
              type="date"
              value={validade}
              onChange={(e) => setValidade(e.target.value)}
              className="h-9 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground focus:border-iris focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[12px] uppercase tracking-[0.1em] text-foreground/55">
              Itens que não vieram no arquivo
            </span>
            <div
              role="group"
              aria-label="O que fazer com os itens da indústria que não vieram no arquivo"
              className="inline-flex h-9 overflow-hidden rounded-md border border-white/15"
            >
              {[
                {
                  v: false,
                  t: "Manter como estão",
                  d: "Só grava o que veio no arquivo; o resto do catálogo da indústria não é tocado.",
                },
                {
                  v: true,
                  t: "Inativar antes",
                  d: "A indústria manda só os itens ATIVOS: o que não vier no arquivo fica inativo e o que vier volta a ficar ativo (vale para a indústria toda).",
                },
              ].map((o) => (
                <button
                  key={o.t}
                  type="button"
                  title={o.d}
                  aria-pressed={soAtivos === o.v}
                  onClick={() => setSoAtivos(o.v)}
                  className={`px-3 text-[13px] font-semibold ${
                    soAtivos === o.v
                      ? o.v
                        ? "bg-attention/20 text-attention"
                        : "bg-iris/15 text-foreground"
                      : "bg-white/[0.03] text-foreground/60 hover:bg-white/[0.07]"
                  }`}
                >
                  {o.t}
                </button>
              ))}
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept={EXTENSOES_ACEITAS.join(",")}
            onChange={escolher}
            className="hidden"
            aria-label="Arquivo de preços"
            data-testid="arquivo-precos"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!nomeTabela}
            title={nomeTabela ? "Escolher o arquivo" : "Escolha ou nomeie a tabela primeiro"}
            className="ml-auto inline-flex h-9 items-center gap-2 rounded-md border border-white/20 bg-white/[0.06] px-4 text-[13px] font-semibold text-foreground hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden />
            {arquivo ? "Trocar arquivo" : "Escolher arquivo"}
          </button>
          {arquivo && (
            <button
              type="button"
              onClick={() => pedirPrevia()}
              disabled={busy !== null || !nomeTabela}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold text-foreground/85 hover:bg-white/[0.08] disabled:opacity-40"
            >
              <RefreshCw
                className={`h-4 w-4 ${busy === "previa" ? "animate-spin" : ""}`}
                aria-hidden
              />{" "}
              Refazer prévia
            </button>
          )}
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-foreground/60">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Aceita .xlsx, .csv, .txt (primeira linha com os nomes das colunas; só o <b>Código</b> é
          obrigatório). Nada é gravado até você conferir a prévia e confirmar. Célula em branco (ou
          0) preserva o valor atual.
        </p>
      </div>

      {/* Estado / erros */}
      <div className="flex min-h-0 flex-1 flex-col">
        {erro && (
          <div
            role="alert"
            className={`mx-5 mt-3 flex items-start gap-2 rounded-md border px-4 py-2.5 text-[13px] ${
              desatualizada
                ? "border-attention/40 bg-attention/10 text-attention"
                : "border-risk/40 bg-risk/10 text-risk"
            }`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{erro}</span>
            {desatualizada && (
              <button
                type="button"
                onClick={() => pedirPrevia()}
                className="ml-auto shrink-0 rounded border border-attention/50 px-2.5 py-0.5 text-[12px] font-semibold hover:bg-attention/15"
              >
                Refazer prévia
              </button>
            )}
          </div>
        )}

        {busy === "previa" && (
          <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-foreground/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo o arquivo e comparando
            com a tabela…
          </div>
        )}

        {!previa && busy !== "previa" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
            <Upload className="h-8 w-8 text-foreground/25" aria-hidden />
            <p className="max-w-md text-[13px] leading-relaxed text-foreground/55">
              {nomeTabela
                ? "Escolha o arquivo da tabela de preços. Você verá o que muda, o que é novo e o que tem erro antes de gravar qualquer coisa."
                : "Escolha (ou nomeie) a tabela de preço acima e depois o arquivo."}
            </p>
          </div>
        )}

        {previa && previa.erros.length > 0 && (
          <div className="m-5 rounded-md border border-risk/40 bg-risk/10 px-4 py-3 text-[13px] text-risk">
            {previa.erros.map((m) => (
              <p key={m}>{m}</p>
            ))}
          </div>
        )}

        {previa && previa.erros.length === 0 && t && (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-5 py-2.5">
              {FILTROS.map((f) => {
                const n = contagemDoFiltro(t, f.id);
                const ativo = filtro === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFiltro(f.id)}
                    aria-pressed={ativo}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[12.5px] font-semibold ${
                      ativo
                        ? "border-iris/60 bg-iris/15 text-foreground"
                        : "border-white/12 bg-white/[0.03] text-foreground/65 hover:bg-white/[0.07]"
                    }`}
                  >
                    {f.label}
                    <span className="font-mono text-[12px] text-foreground/60">{n}</span>
                  </button>
                );
              })}
              <span className="ml-2 truncate text-[12px] text-foreground/55">
                {arquivo?.nome}
                {!previa.tabelaExiste && " · tabela nova"}
              </span>
              <div className="ml-auto flex items-center gap-2">
                {confirmando ? (
                  <>
                    <span className="text-[13px] text-foreground/80">
                      Gravar {t.gravaveis} linha{t.gravaveis === 1 ? "" : "s"} em{" "}
                      <b>{nomeTabela}</b>
                      {efeitoAtivos && (
                        <>
                          {" "}
                          e <b className="text-attention">inativar {efeitoAtivos.aInativar}</b>{" "}
                          {efeitoAtivos.aInativar === 1 ? "item" : "itens"} que não estão no arquivo
                          {efeitoAtivos.aReativar > 0 && ` (reativar ${efeitoAtivos.aReativar})`}
                        </>
                      )}
                      ?
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmando(false)}
                      disabled={busy !== null}
                      className="h-9 rounded-md border border-white/15 px-3 text-[12.5px] font-semibold text-foreground/80 hover:bg-white/[0.06]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={gravar}
                      disabled={busy !== null}
                      className="inline-flex h-9 items-center gap-2 rounded-md bg-sh-red px-5 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
                    >
                      {busy === "gravar" && (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      )}
                      Confirmar e gravar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmando(true)}
                    disabled={!podeGravar || busy !== null}
                    className="inline-flex h-9 items-center gap-2 rounded-md bg-sh-red px-5 text-[13px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Gravar{" "}
                    {t.gravaveis > 0 ? `${t.gravaveis} linha${t.gravaveis === 1 ? "" : "s"}` : ""}
                    {efeitoAtivos && efeitoAtivos.aInativar > 0
                      ? ` · inativar ${efeitoAtivos.aInativar}`
                      : ""}
                  </button>
                )}
              </div>
            </div>
            {previa.avisos.length > 0 && (
              <p className="shrink-0 px-5 pt-2 text-[12px] text-attention">
                {previa.avisos.join(" ")}
              </p>
            )}
            <div className="min-h-0 flex-1 p-3">
              <DbGrid<Linha>
                cols={cols}
                rows={linhas}
                rowKey={(r) => r.chave}
                storageKey={GRADE_PREVIA}
                headerClassName="bg-[var(--mdi-titulo)] text-[12px] uppercase tracking-wider text-foreground/65"
                emptyText="Nenhuma linha neste filtro."
                resetKey={`${previa.previaId}|${filtro}`}
                ariaLabel="Prévia da importação"
                keyboardNav
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
