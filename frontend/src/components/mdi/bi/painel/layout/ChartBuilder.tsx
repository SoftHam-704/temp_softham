import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Sparkles, Star, TriangleAlert, X } from "lucide-react";
import type { Ym } from "../data/load";
import { ym } from "../data/load";
import { monthLabel } from "../engine/format";
import type { Resposta } from "../engine/types";
import {
  DIMENSOES,
  MEDIDAS,
  ROTULO_TIPO,
  type ChartKind,
  type DimId,
  type MeasureId,
} from "../chart/catalog";
import type { ChartResult } from "../chart/run";
import type { FonteDeDados, OpcoesDeFiltro } from "../chart/fonte";
import { validar, type ChartSpec } from "../chart/spec";
import {
  especDasRespostas,
  extrairEntidades,
  type ContextoDoDado,
  type Interpretacao,
} from "../chart/interpretar";
import { MENSAGEM_DE_FALHA } from "../chart/mensagens";
import { postar } from "../api/cliente";
import type { ResultadoDaPergunta } from "../chart/conversa";
import { respostaDoGrafico } from "../chart/resposta";
import { criarSalvo, type GraficoSalvo } from "../chart/salvos";
import { paraWidgets, tituloDe } from "../chart/toWidget";
import { PECA_EM_PORTUGUES } from "../config";
import { InfoCartao } from "../canvas/components/InfoCartao";
import { PADRAO_POR_TIPO, TIPOS, montarSpec, periodoPadrao } from "./construtor";
import { descreverGrafico } from "./descricao";

const WidgetGrid = lazy(() => import("../widgets/Widgets"));

const GRUPOS = ["Quando", "O quê", "Quem", "Onde"] as const;
const CAMPO =
  "h-9 w-full rounded-lg border border-[color:var(--bi-line)] bg-[color:color-mix(in_oklab,var(--bi-background)_60%,transparent)] px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_oklab,var(--bi-cyan)_60%,transparent)]";
/** Dois seletores lado a lado; um sozinho na linha ocupa a linha toda. */
const PAR = "grid grid-cols-2 gap-2 [&>*:only-child]:col-span-2";
const ROTULO =
  "mb-1 block text-[12px] font-semibold uppercase tracking-wider text-[color:var(--bi-muted-foreground)]";

type PropsDoConstrutor = {
  fonte: FonteDeDados;
  ctx: ContextoDoDado;
  opcoes: OpcoesDeFiltro;
  onAdicionar: (r: Resposta) => void;
  onClose: () => void;
  /** Abre já montado (um gráfico salvo, com o período resolvido para hoje). */
  inicial?: { spec: ChartSpec; id?: string; nome?: string };
  /** Guarda em "Meus gráficos"; devolve o nome do gráfico antigo descartado para abrir espaço, se houve. */
  onSalvar?: (g: GraficoSalvo) => string | undefined;
};

function Construtor({
  fonte,
  ctx: intervalo,
  opcoes,
  onAdicionar,
  onClose,
  inicial,
  onSalvar,
}: PropsDoConstrutor) {
  const meses = useMemo(
    () =>
      intervalo
        ? Array.from({ length: intervalo.max - intervalo.min + 1 }, (_, i) => intervalo.min + i)
        : ([] as Ym[]),
    [intervalo],
  );
  const ultimo = intervalo.max;

  const ini = inicial?.spec;
  const [kind, setKind] = useState<ChartKind>(ini?.kind ?? "line");
  const [dims, setDims] = useState<DimId[]>(ini?.dims ?? ["mes"]);
  const [measures, setMeasures] = useState<MeasureId[]>(ini?.measures ?? ["faturamento"]);
  const [de, setDe] = useState<Ym>(ini?.filtros.de ?? Math.max(meses[0] ?? ultimo, ultimo - 11));
  const [ate, setAte] = useState<Ym>(ini?.filtros.ate ?? ultimo);
  const [industria, setIndustria] = useState(ini?.filtros.industria?.[0] ?? "");
  const [cliente, setCliente] = useState(
    ini?.filtros.cliente?.[0] != null ? String(ini.filtros.cliente[0]) : "",
  );
  const [top, setTop] = useState(ini?.top != null ? String(ini.top) : "");
  const [comparar, setComparar] = useState(ini?.comparar === "ano_anterior");
  const [nomeSalvo, setNomeSalvo] = useState(inicial?.nome ?? "");
  const [avisoSalvo, setAvisoSalvo] = useState("");
  // Enquanto o usuário não mexeu no período, ele segue o PADRÃO: o mês corrente (Hamilton, 21/10/2026) — exceto quando o
  // tempo está no eixo (evolução precisa de vários meses).
  const [periodoTocado, setPeriodoTocado] = useState(inicial != null);
  const aplicarPeriodoPadrao = (ds: DimId[]) => {
    if (periodoTocado) return;
    const [a, b] = periodoPadrao(ds, meses[0], ultimo);
    setDe(a);
    setAte(b);
  };
  const [frase, setFrase] = useState("");
  const [pensando, setPensando] = useState(false);
  const [interp, setInterp] = useState<Interpretacao | null>(null);
  const [erroJev, setErroJev] = useState("");
  const [verTabela, setVerTabela] = useState(false);

  useEffect(() => {
    // Esc fecha o construtor, mas não quando é o Esc que fecha o ⓘ aberto por cima dele.
    const h = (e: KeyboardEvent) =>
      e.key === "Escape" &&
      !document.querySelector('[data-info-cartao][aria-expanded="true"]') &&
      onClose();
    // captura: roda antes de o ⓘ se fechar sozinho com o mesmo Esc
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [onClose]);

  const trocarTipo = (k: ChartKind) => {
    setKind(k);
    setDims(PADRAO_POR_TIPO[k].dims);
    aplicarPeriodoPadrao(PADRAO_POR_TIPO[k].dims);
    setMeasures(PADRAO_POR_TIPO[k].measures);
    setTop("");
    if (k !== "line" && k !== "bar") setComparar(false);
  };

  const spec: ChartSpec = useMemo(
    () => montarSpec({ kind, dims, measures, de, ate, industria, cliente, top, comparar }),
    [kind, dims, measures, de, ate, industria, cliente, top, comparar],
  );
  const v = useMemo(() => validar(spec), [spec]);
  // O resultado vem da fonte (banco do RepOne ou planilha) de forma assíncrona; o anterior fica na tela, esmaecido,
  // até o novo chegar (sem a tela pular).
  const [r, setR] = useState<ChartResult | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erroExec, setErroExec] = useState("");
  useEffect(() => {
    if (!v.ok) {
      setR(null);
      setErroExec("");
      setCarregando(false);
      return;
    }
    let vivo = true;
    setCarregando(true);
    const t = window.setTimeout(() => {
      fonte
        .executar(spec)
        .then((res) => {
          if (!vivo) return;
          setR(res);
          setErroExec("");
        })
        .catch((e: unknown) => {
          if (!vivo) return;
          setR(null);
          setErroExec(e instanceof Error ? e.message : "Não consegui montar esse gráfico agora.");
        })
        .finally(() => vivo && setCarregando(false));
    }, 120);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [v.ok, spec, fonte]);
  const w = useMemo(() => (r ? paraWidgets(r) : null), [r]);
  const pronto = !!r && !carregando;

  const clientes = opcoes.clientes;

  const setDim = (i: number, valor: string) => {
    const novo = [...dims];
    if (!valor) novo.splice(i, 1);
    else novo[i] = valor as DimId;
    const limpo = novo.filter(Boolean);
    setDims(limpo);
    aplicarPeriodoPadrao(limpo);
  };
  const setMedida = (i: number, valor: string) =>
    setMeasures((atual) => {
      const novo = [...atual];
      if (!valor) novo.splice(i, 1);
      else novo[i] = valor as MeasureId;
      return novo.filter(Boolean);
    });

  /** Passa a especificação entendida para os seletores — é o usuário quem confere e confirma. */
  const aplicarSpec = (s: ChartSpec) => {
    setKind(s.kind);
    setDims(s.dims);
    setMeasures(s.measures);
    setDe(s.filtros.de ?? de);
    setAte(s.filtros.ate ?? ate);
    setIndustria(s.filtros.industria?.[0] ?? "");
    setCliente(s.filtros.cliente?.[0] != null ? String(s.filtros.cliente[0]) : "");
    setTop(s.top != null ? String(s.top) : "");
    setComparar(s.comparar === "ano_anterior");
    setVerTabela(false);
  };

  const entender = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (pensando || frase.trim().length < 3) return;
    setPensando(true);
    setErroJev("");
    setInterp(null);
    try {
      const ent = extrairEntidades(
        { industrias: opcoes.industrias, clients: opcoes.clientes },
        frase,
      );
      const res = await postar<ResultadoDaPergunta>("/conversa/pergunta", {
        frase: ent.fraseParaEnvio,
      });
      if (!res.ok) {
        setErroJev(
          MENSAGEM_DE_FALHA[res.classe] ?? "Não consegui entender agora. Use os seletores.",
        );
        return;
      }
      const i = especDasRespostas(res.answers, ent, intervalo);
      if (i.recusa) {
        setErroJev(i.recusa);
        return;
      }
      const extra: string[] = [];
      if (i.spec.filtros.industria && i.spec.filtros.industria.length > 1)
        extra.push(
          "Você citou mais de uma indústria; os seletores aceitam uma por vez, usei a primeira.",
        );
      if (i.spec.filtros.cliente && i.spec.filtros.cliente.length > 1)
        extra.push(
          "Você citou mais de um cliente; os seletores aceitam um por vez, usei o primeiro.",
        );
      aplicarSpec(i.spec);
      setInterp({ ...i, duvidas: [...i.duvidas, ...extra] });
    } catch {
      setErroJev("Não consegui falar com o serviço de perguntas agora. Use os seletores.");
    } finally {
      setPensando(false);
    }
  };

  const adicionar = () => {
    if (!r || !w || !pronto) return;
    onAdicionar(respostaDoGrafico(r, w));
    onClose();
  };

  const salvarNosMeus = () => {
    if (!r || !w || !onSalvar || !pronto) return;
    const g = criarSalvo(nomeSalvo.trim() || tituloDe(r), spec, ultimo, Date.now(), inicial?.id);
    const descartado = onSalvar(g);
    setAvisoSalvo(
      descartado
        ? `Salvo. Para abrir espaço, saiu "${descartado}" (o mais antigo que não estava fixado).`
        : "Salvo em Meus gráficos.",
    );
  };

  const opcoesDim = (excluir: DimId[]) =>
    GRUPOS.map((g) => (
      <optgroup key={g} label={g}>
        {Object.values(DIMENSOES)
          .filter((x) => x.grupo === g && !excluir.includes(x.id))
          .map((x) => (
            <option key={x.id} value={x.id}>
              {x.rotulo}
            </option>
          ))}
      </optgroup>
    ));
  const exigeSegundaMedida = kind === "scatter";
  const permiteSegundaMedida =
    kind === "line" || kind === "bar" || kind === "table" || kind === "kpi";

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-[color:color-mix(in_oklab,var(--bi-background)_70%,transparent)] backdrop-blur-sm"
      role="dialog"
      aria-modal
      aria-label="Montar gráfico"
      onClick={onClose}
    >
      <div
        className="glass-card rise flex h-[640px] max-h-[94vh] w-[1180px] max-w-[96vw] flex-col rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold">Montar gráfico</h2>
              <InfoCartao
                titulo="Montar gráfico"
                alinhar="start"
                explicacao={{ dicionarioId: "pergunta.grafico_livre" }}
              />
            </div>
            <p className="text-sm text-[color:var(--bi-muted-foreground)]">
              Escolha o que mostrar. Só vendas (P/F); o que não combina é recusado com o motivo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-[color:var(--bi-muted-foreground)] hover:bg-white/5"
          >
            <X className="size-5" />
          </button>
        </div>

        {PECA_EM_PORTUGUES ? (
          <form onSubmit={entender} className="mb-3 flex items-center gap-2">
            <label className="relative flex-1">
              <Sparkles className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[color:var(--bi-cyan)]" />
              <input
                aria-label="Peça em português"
                className={`${CAMPO} pl-9`}
                placeholder="Peça em português: vendas da Amortex por mês, comparando com o ano passado"
                maxLength={300}
                value={frase}
                onChange={(e) => setFrase(e.target.value)}
              />
            </label>
            <button
              type="submit"
              disabled={pensando || frase.trim().length < 3}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[color:var(--bi-primary)] px-4 text-sm font-semibold text-[color:var(--bi-primary-foreground)] hover:brightness-110 disabled:opacity-40"
            >
              {pensando ? <Loader2 className="size-4 animate-spin" /> : null} Entender
            </button>
          </form>
        ) : null}
        {erroJev ? (
          <p
            className="mb-3 flex items-center gap-2 rounded-xl border border-[color:color-mix(in_oklab,var(--bi-amber)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-amber)_10%,transparent)] p-2.5 text-[13px]"
            role="alert"
          >
            <TriangleAlert className="size-4 shrink-0 text-[color:var(--bi-amber)]" /> {erroJev}
          </p>
        ) : null}
        {interp ? (
          <div
            className="mb-3 rounded-xl border border-[color:color-mix(in_oklab,var(--bi-cyan)_30%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-cyan)_5%,transparent)] p-2.5 text-[13px]"
            role="status"
          >
            <p>
              <b>Entendi:</b> {interp.entendi.join(" · ")}.{" "}
              <span className="text-[color:var(--bi-muted-foreground)]">
                Confira nos seletores e ajuste se não for isso.
              </span>
            </p>
            {interp.duvidas.length ? (
              <ul className="mt-1 list-disc pl-5 text-[color:var(--bi-muted-foreground)]">
                {interp.duvidas.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de gráfico">
          {TIPOS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => trocarTipo(k)}
              className={`h-8 rounded-lg border px-3 text-[13px] font-medium ${
                kind === k
                  ? "border-[color:color-mix(in_oklab,var(--bi-cyan)_60%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-cyan)_15%,transparent)] text-[color:var(--bi-cyan)]"
                  : "border-[color:var(--bi-line)] bg-[color:color-mix(in_oklab,var(--bi-background)_40%,transparent)] text-[color:var(--bi-muted-foreground)] hover:text-[color:var(--bi-foreground)]"
              }`}
            >
              {ROTULO_TIPO[k]}
            </button>
          ))}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[372px_1fr] gap-4">
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
            {/* Seletores em pares (duas colunas): todas as opções cabem na altura mínima sem rolar. */}
            <div className={PAR}>
              <label>
                <span className={ROTULO}>
                  {kind === "heatmap" || kind === "stacked" ? "Eixo / linhas" : "Por"}
                </span>
                <select
                  className={CAMPO}
                  value={dims[0] ?? ""}
                  onChange={(e) => setDim(0, e.target.value)}
                >
                  <option value="">— nenhuma —</option>
                  {opcoesDim(dims.slice(1))}
                </select>
              </label>
              {dims.length >= 1 &&
              kind !== "hbar" &&
              kind !== "donut" &&
              kind !== "pareto" &&
              kind !== "scatter" ? (
                <label>
                  <span className={ROTULO}>
                    {kind === "heatmap"
                      ? "Colunas"
                      : kind === "table"
                        ? "Depois por"
                        : "Camadas / séries"}
                  </span>
                  <select
                    className={CAMPO}
                    value={dims[1] ?? ""}
                    onChange={(e) => setDim(1, e.target.value)}
                  >
                    <option value="">— nenhuma —</option>
                    {opcoesDim(dims.slice(0, 1))}
                  </select>
                </label>
              ) : null}
            </div>

            <div className={PAR}>
              <label>
                <span className={ROTULO}>{exigeSegundaMedida ? "Medida (eixo X)" : "Medida"}</span>
                <select
                  className={CAMPO}
                  value={measures[0] ?? ""}
                  onChange={(e) => setMedida(0, e.target.value)}
                >
                  {Object.values(MEDIDAS).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              {(permiteSegundaMedida || exigeSegundaMedida) && dims.length <= 1 ? (
                <label>
                  <span className={ROTULO}>
                    {exigeSegundaMedida ? "Medida (eixo Y)" : "Segunda medida"}
                  </span>
                  <select
                    className={CAMPO}
                    value={measures[1] ?? ""}
                    onChange={(e) => setMedida(1, e.target.value)}
                  >
                    {!exigeSegundaMedida && <option value="">— nenhuma —</option>}
                    {Object.values(MEDIDAS)
                      .filter((m) => m.id !== measures[0])
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.rotulo}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}
            </div>

            <div className={PAR}>
              <label>
                <span className={ROTULO}>De</span>
                <select
                  className={CAMPO}
                  value={de}
                  onChange={(e) => {
                    setPeriodoTocado(true);
                    setDe(Number(e.target.value));
                  }}
                >
                  {meses.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={ROTULO}>Até</span>
                <select
                  className={CAMPO}
                  value={ate}
                  onChange={(e) => {
                    setPeriodoTocado(true);
                    setAte(Number(e.target.value));
                  }}
                >
                  {meses.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={PAR}>
              <label>
                <span className={ROTULO}>Só da indústria</span>
                <select
                  className={CAMPO}
                  value={industria}
                  onChange={(e) => setIndustria(e.target.value)}
                >
                  <option value="">Todas</option>
                  {opcoes.industrias.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={ROTULO}>Só do cliente</span>
                <select
                  className={CAMPO}
                  value={cliente}
                  onChange={(e) => setCliente(e.target.value)}
                >
                  <option value="">Todos</option>
                  {clientes.map((c) => (
                    <option key={c.cod} value={c.cod}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={`${PAR} items-end`}>
              <label>
                <span className={ROTULO}>Mostrar os maiores</span>
                <input
                  className={CAMPO}
                  type="number"
                  min={1}
                  placeholder="padrão"
                  value={top}
                  onChange={(e) => setTop(e.target.value)}
                />
              </label>
              <label className="flex h-9 items-center gap-2 text-[13px] leading-tight">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-[var(--bi-cyan)]"
                  checked={comparar}
                  onChange={(e) => setComparar(e.target.checked)}
                />
                Comparar com ano anterior
              </label>
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            {!v.ok ? (
              <div
                className="rounded-xl border border-[color:color-mix(in_oklab,var(--bi-amber)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-amber)_10%,transparent)] p-4 text-sm"
                role="alert"
              >
                <p className="mb-2 flex items-center gap-2 font-semibold text-[color:var(--bi-amber)]">
                  <TriangleAlert className="size-4" /> Essa combinação não funciona
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  {v.erros.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
                {v.sugestoes.length ? (
                  <p className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[color:var(--bi-muted-foreground)]">
                      Com essas escolhas serve:
                    </span>
                    {v.sugestoes.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setKind(k)}
                        className="rounded-lg border border-[color:var(--bi-line)] px-2 py-0.5 text-[12px] hover:border-[color:color-mix(in_oklab,var(--bi-cyan)_60%,transparent)]"
                      >
                        {ROTULO_TIPO[k]}
                      </button>
                    ))}
                  </p>
                ) : null}
              </div>
            ) : erroExec ? (
              <div
                className="rounded-xl border border-[color:color-mix(in_oklab,var(--bi-amber)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-amber)_10%,transparent)] p-4 text-sm"
                role="alert"
              >
                <p className="flex items-center gap-2 font-semibold text-[color:var(--bi-amber)]">
                  <TriangleAlert className="size-4" /> Não consegui montar esse gráfico
                </p>
                <p className="mt-2">{erroExec}</p>
              </div>
            ) : !r || !w ? (
              <div
                className="h-40 animate-pulse rounded-2xl bg-[color:var(--bi-glass)]"
                aria-busy="true"
              />
            ) : (
              <>
                <div
                  className={`relative min-h-0 flex-1 overflow-y-auto transition-opacity ${carregando ? "opacity-50" : ""}`}
                  aria-busy={carregando}
                >
                  {carregando ? (
                    <Loader2
                      className="absolute right-2 top-2 z-10 size-4 animate-spin text-[color:var(--bi-cyan)]"
                      aria-label="Atualizando"
                    />
                  ) : null}
                  <Suspense
                    fallback={
                      <div className="h-40 animate-pulse rounded-2xl bg-[color:var(--bi-glass)]" />
                    }
                  >
                    {r.vazio ? (
                      <p className="rounded-xl border border-[color:var(--bi-line)] p-4 text-sm text-[color:var(--bi-muted-foreground)]">
                        Nenhuma venda neste recorte. Confira o período e os filtros.
                      </p>
                    ) : (
                      <WidgetGrid widgets={[verTabela ? w.tabela : w.grafico]} />
                    )}
                  </Suspense>
                </div>
                <div className="mt-2 space-y-1 text-[12px] text-[color:var(--bi-muted-foreground)]">
                  {r.avisos.map((a) => (
                    <p key={a}>• {a}</p>
                  ))}
                  <p className="num">{r.fonte}</p>
                  <p>
                    {descreverGrafico(spec, {
                      ultimo,
                      ...(cliente
                        ? { nomeCliente: clientes.find((c) => String(c.cod) === cliente)?.nome }
                        : {}),
                    })}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-[color:var(--bi-line)] pt-3">
          <button
            type="button"
            disabled={!pronto || r.vazio || kind === "table"}
            onClick={() => setVerTabela((x) => !x)}
            className="rounded-lg border border-[color:var(--bi-line)] px-3 py-1.5 text-sm disabled:opacity-40"
          >
            {verTabela ? "Ver o gráfico" : "Ver a tabela por trás"}
          </button>
          {onSalvar ? (
            <div className="flex items-center gap-2">
              <input
                aria-label="Nome do gráfico"
                className={`${CAMPO} w-56`}
                placeholder={r ? tituloDe(r) : "Nome para salvar"}
                maxLength={80}
                value={nomeSalvo}
                onChange={(e) => {
                  setNomeSalvo(e.target.value);
                  setAvisoSalvo("");
                }}
              />
              <button
                type="button"
                disabled={!pronto || r.vazio}
                onClick={salvarNosMeus}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[color:var(--bi-line)] px-3 text-sm disabled:opacity-40"
              >
                <Star className="size-4" /> {inicial?.id ? "Atualizar" : "Salvar"}
              </button>
              {avisoSalvo ? (
                <span
                  className={`text-[12px] text-[color:var(--bi-muted-foreground)] ${avisoSalvo.length > 32 ? "max-w-[320px]" : "whitespace-nowrap"}`}
                  role="status"
                >
                  {avisoSalvo}
                </span>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            disabled={!pronto || r.vazio}
            onClick={adicionar}
            className="inline-flex items-center gap-2 rounded-xl bg-[color:var(--bi-primary)] px-4 py-2 text-sm font-semibold text-[color:var(--bi-primary-foreground)] hover:brightness-110 disabled:opacity-40"
          >
            <Plus className="size-4" /> Adicionar à conversa
          </button>
        </div>
      </div>
    </div>
  );
}

/** A porta: espera a fonte de dados responder (banco ou planilha) antes de montar o construtor. */
export default function ChartBuilder(
  props: Omit<PropsDoConstrutor, "ctx" | "opcoes"> & { fonte: FonteDeDados },
) {
  const { fonte, onClose } = props;
  if (fonte.ctx && fonte.opcoes)
    return <Construtor {...props} ctx={fonte.ctx} opcoes={fonte.opcoes} />;
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-[color:color-mix(in_oklab,var(--bi-background)_70%,transparent)] backdrop-blur-sm"
      role="dialog"
      aria-modal
      aria-label="Montar gráfico"
      onClick={onClose}
    >
      <div
        className="glass-card rise flex h-40 w-[460px] max-w-[96vw] flex-col items-center justify-center gap-2 rounded-2xl p-5 text-center text-sm"
        onClick={(e) => e.stopPropagation()}
      >
        {fonte.estado === "erro" ? (
          <>
            <TriangleAlert className="size-5 text-[color:var(--bi-amber)]" />
            <p role="alert">{fonte.erro ?? "A fonte de dados não está disponível."}</p>
          </>
        ) : (
          <>
            <Loader2 className="size-5 animate-spin text-[color:var(--bi-cyan)]" />
            <p>Abrindo a fonte de dados…</p>
          </>
        )}
      </div>
    </div>
  );
}
