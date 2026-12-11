import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, RefreshCw, Search } from "lucide-react";
import type { FiltroGlobal } from "../../filtros/tipos";
import { norm } from "../../engine/format";
import { chaveDoFiltro } from "../../rotinas/entrada";
import {
  classificarSkus,
  MEDIDAS_DA_CURVA,
  ROTULO_DA_MEDIDA,
  paretoDaCurva,
  rotuloDoSku,
  textoDoInfoDaCurva,
  tituloDaCurvaSku,
  type CurvaDeSkus,
  type CurvaSkuCarregada,
  type MedidaDaCurva,
  type RespostaCurvaSku,
  type SkuNaCurva,
} from "../../rotinas/curva-sku";
import type { ClasseAbc } from "../../rotinas/calculos";
import { CartaoDoPainel } from "../components/PainelBase";
import type { ExplicacaoDoCartao } from "../components/InfoCartao";
import { seloDaAplicacao } from "../filtros/selo";
import { brl, num, pct } from "../formato";
import { useMetrica } from "../metrica";
import { useCarga, type Resultado } from "../penetracao/useCarga";
import { medidaDaChave, seloDaGrade } from "./medidaDaChave";
import type { Servicos } from "../servicos";
import { MONO, SANS, T, TECH, mix } from "../tokens";
import { WidgetView } from "../widgets/WidgetView";

/* ───────────────────────────────────────────────────────────────────────────
 * Curva ABC de PRODUTOS: o gráfico das 30 primeiras colunas e o GRID com TODOS os SKUs do recorte (classe A/B/C pela regra de
 * Pareto, medida à escolha: Valor ou Quantidade). O servidor manda cada SKU com as duas medidas; a chave Valor/Quantidade
 * reordena, reacumula e reclassifica tudo no navegador com `classificarSkus` (a MESMA função que a conferência do servidor
 * usa). O grid é virtualizado (só as linhas visíveis existem no DOM), então 6 mil linhas não pesam.
 * ─────────────────────────────────────────────────────────────────────────── */

const ALTURA_DA_LINHA = 28;
/** Largura de um caractere do código (mono 13px semibold, medida). */
const PX_POR_CARACTERE = 8;
/** Teto do campo do código: acima dele, só aquela linha cede mais espaço ao código (a coluna do produto absorve). */
const TETO_DO_CODIGO = 16;
const SOBRA_DE_LINHAS = 8;
const SEM_FONTE = "A fonte de dados não está configurada neste servidor.";
const COR_DA_CLASSE: Record<ClasseAbc, string> = {
  A: T.terracotta,
  B: T.azulClaro,
  C: T.serieAnterior,
};

type Coluna =
  "posicao" | "codigo" | "produto" | "industria" | "medida" | "pct" | "acumulado" | "classe";
interface Ordem {
  col: Coluna;
  dir: 1 | -1;
}
type Aba = "todas" | ClasseAbc;

const NOME_DA_COLUNA: Record<Coluna, string> = {
  posicao: "Pos.",
  codigo: "Código",
  produto: "Produto",
  industria: "Indústria",
  medida: "",
  pct: "% total",
  acumulado: "% acumulado",
  classe: "Classe",
};
const ALINHA_A_DIREITA: ReadonlySet<Coluna> = new Set(["posicao", "medida", "pct", "acumulado"]);
const pt = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** Comparação de uma coluna: texto em pt-BR, número crescente; desempate pela posição na curva (ordem estável e previsível). */
function comparar({ col, dir }: Ordem) {
  const chave = (l: SkuNaCurva): string | number =>
    col === "posicao"
      ? l.posicao
      : col === "codigo"
        ? l.codigo
        : col === "produto"
          ? l.produto
          : col === "industria"
            ? l.industria
            : col === "medida"
              ? l.medida
              : col === "pct"
                ? l.pct
                : col === "acumulado"
                  ? l.acumulado
                  : l.classe;
  return (a: SkuNaCurva, b: SkuNaCurva) => {
    const x = chave(a);
    const y = chave(b);
    const c = typeof x === "number" ? x - (y as number) : pt.compare(x, y as string);
    return dir * c || a.posicao - b.posicao;
  };
}

/* ───────────────────────────── peças ───────────────────────────── */

const SeloDaClasse: React.FC<{ classe: ClasseAbc }> = ({ classe }) => (
  <span
    data-classe={classe}
    className="inline-flex h-5 w-7 items-center justify-center rounded text-[13px] leading-none font-bold"
    style={{ background: mix(COR_DA_CLASSE[classe], 20), color: COR_DA_CLASSE[classe] }}
    aria-label={`Classe ${classe}`}
  >
    {classe}
  </span>
);

/** Chave segmentada Valor | Quantidade (grupo de rádio: setas movem a escolha). */
const ChaveDeMedida: React.FC<{ medida: MedidaDaCurva; onTrocar: (m: MedidaDaCurva) => void }> = ({
  medida,
  onTrocar,
}) => {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const mover = (i: number) => {
    const alvo = MEDIDAS_DA_CURVA[(i + MEDIDAS_DA_CURVA.length) % MEDIDAS_DA_CURVA.length]!;
    onTrocar(alvo);
    refs.current[MEDIDAS_DA_CURVA.indexOf(alvo)]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label="Medida da curva"
      data-chave-medida
      className="flex h-7 shrink-0 items-center rounded-md border p-0.5"
      style={{ borderColor: T.borda }}
    >
      {MEDIDAS_DA_CURVA.map((m, i) => {
        const ativa = m === medida;
        return (
          <button
            key={m}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={ativa}
            tabIndex={ativa ? 0 : -1}
            data-medida={m}
            onClick={() => onTrocar(m)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                mover(i + 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                mover(i - 1);
              }
            }}
            className="h-full cursor-pointer rounded px-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
            style={{
              background: ativa ? T.cardAtivo : "transparent",
              color: ativa ? T.branco : T.textoFraco,
              fontWeight: ativa ? 700 : 500,
            }}
          >
            {ROTULO_DA_MEDIDA[m]}
          </button>
        );
      })}
    </div>
  );
};

/** Filtro rápido Todas | A | B | C, já com os totais da classe (SKUs, % dos SKUs, % do total da medida). */
const FiltroDeClasses: React.FC<{
  curva: CurvaDeSkus;
  aba: Aba;
  onTrocar: (a: Aba) => void;
}> = ({ curva, aba, onTrocar }) => {
  const opcoes: Array<{ id: Aba; rotulo: string; linha1: string; linha2: string }> = [
    { id: "todas", rotulo: "Todas", linha1: "Todas", linha2: `${num(curva.n)} SKUs` },
    ...curva.classes.map((c) => ({
      id: c.cls as Aba,
      rotulo: `Classe ${c.cls}`,
      linha1: `${num(c.itens)} SKUs`,
      linha2: `${pct(c.pctItens, 0)} dos SKUs · ${pct(c.pctValor, 0)} do total`,
    })),
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Filtrar por classe"
      data-filtro-classes
      className="flex shrink-0 gap-1.5"
    >
      {opcoes.map((o) => {
        const ativa = o.id === aba;
        const cls = o.id === "todas" ? null : o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={ativa}
            data-aba-classe={o.id}
            title={`${o.rotulo}: ${o.linha1}${o.id === "todas" ? "" : ` · ${o.linha2}`}`}
            onClick={() => onTrocar(o.id)}
            className="flex min-w-0 cursor-pointer flex-col items-start rounded-md border px-2 py-0.5 text-left transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
            style={{
              borderColor: ativa ? (cls ? COR_DA_CLASSE[cls] : T.texto) : T.borda,
              background: ativa ? mix(cls ? COR_DA_CLASSE[cls] : T.branco, 10) : "transparent",
            }}
          >
            <span
              className="flex items-center gap-1.5 text-[13px] leading-[17px] font-semibold whitespace-nowrap"
              style={{ color: T.branco }}
            >
              {cls ? <SeloDaClasse classe={cls} /> : null}
              {o.linha1}
            </span>
            <span
              className="text-[13px] leading-[17px] whitespace-nowrap"
              style={{ color: T.textoFraco }}
            >
              {o.linha2}
            </span>
          </button>
        );
      })}
    </div>
  );
};

const Calculando: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Calculando a curva de produtos"
    data-estado="carregando"
    className="space-y-2 px-1 py-1"
  >
    <p className="text-[13px]" style={{ color: T.textoFraco }}>
      calculando…
    </p>
    {Array.from({ length: 6 }, (_, i) => (
      <div
        key={i}
        className="h-5 animate-pulse rounded motion-reduce:animate-none"
        style={{ background: T.borda, width: `${100 - (i % 3) * 8}%` }}
      />
    ))}
  </div>
);

const ErroIsolado: React.FC<{ erro: string; onTentarDeNovo: () => void }> = ({
  erro,
  onTentarDeNovo,
}) => (
  <div role="alert" data-estado="erro" className="flex flex-wrap items-center gap-3 px-1 py-2">
    <p className="min-w-0 flex-1 text-[13.5px] leading-snug" style={{ color: T.texto }}>
      {erro} Nenhum número foi exibido para não mostrar dado incompleto.
    </p>
    <button
      type="button"
      onClick={onTentarDeNovo}
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[13.5px] font-semibold transition-colors hover:bg-[var(--bi-card-active)]"
      style={{ borderColor: T.borda, color: T.texto }}
    >
      <RefreshCw size={14} aria-hidden="true" />
      Tentar de novo
    </button>
  </div>
);

/* ───────────────────────────── a tabela virtualizada ───────────────────────────── */

const TabelaDeSkus: React.FC<{
  linhas: SkuNaCurva[];
  medida: MedidaDaCurva;
  ordem: Ordem;
  onOrdenar: (c: Coluna) => void;
  /** Caracteres do campo do código (o do maior código, até o teto): o grid reserva este espaço em todas as linhas. */
  caracteresDoCodigo: number;
  /** Muda quando a lista muda de assunto (medida, classe, busca): a rolagem volta ao topo. */
  reinicio: string;
}> = ({ linhas, medida, ordem, onOrdenar, caracteresDoCodigo, reinicio }) => {
  const corpo = useRef<HTMLDivElement>(null);
  const [topo, setTopo] = useState(0);
  const [alto, setAlto] = useState(0);
  useEffect(() => {
    const el = corpo.current;
    if (!el) return;
    const ler = () => setAlto(el.clientHeight);
    ler();
    const ro = new ResizeObserver(ler);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (corpo.current) corpo.current.scrollTop = 0;
    setTopo(0);
  }, [reinicio]);

  const visiveis = Math.ceil((alto || 400) / ALTURA_DA_LINHA) + SOBRA_DE_LINHAS * 2;
  const primeira = Math.max(0, Math.floor(topo / ALTURA_DA_LINHA) - SOBRA_DE_LINHAS);
  const fatia = linhas.slice(primeira, primeira + visiveis);
  const colunasDe = (caracteres: number) =>
    `46px ${Math.ceil(caracteres * PX_POR_CARACTERE)}px minmax(0, 1fr) 90px 98px 62px 98px 50px`;
  const COLUNAS = colunasDe(caracteresDoCodigo);
  const cols: Coluna[] = [
    "posicao",
    "codigo",
    "produto",
    "industria",
    "medida",
    "pct",
    "acumulado",
    "classe",
  ];
  const nomeDe = (c: Coluna) => (c === "medida" ? ROTULO_DA_MEDIDA[medida] : NOME_DA_COLUNA[c]);

  return (
    <div
      role="table"
      aria-label="Classificação ABC dos SKUs"
      aria-rowcount={linhas.length + 1}
      className="flex h-full min-h-0 flex-col"
      data-grid-skus
    >
      <div role="rowgroup" className="shrink-0">
        <div
          role="row"
          className="grid items-center gap-x-1.5 border-b px-1"
          style={{ gridTemplateColumns: COLUNAS, borderColor: T.borda, height: 26 }}
        >
          {cols.map((c) => {
            const ativa = ordem.col === c;
            return (
              <div
                key={c}
                role="columnheader"
                aria-sort={ativa ? (ordem.dir === 1 ? "ascending" : "descending") : "none"}
                className={`min-w-0 ${ALINHA_A_DIREITA.has(c) ? "text-right" : ""}`}
              >
                <button
                  type="button"
                  data-ordenar={c}
                  onClick={() => onOrdenar(c)}
                  title={`Ordenar por ${c === "posicao" ? "posição" : nomeDe(c)}`}
                  aria-label={`${c === "posicao" ? "Posição" : nomeDe(c)}`}
                  className={`inline-flex max-w-full cursor-pointer items-center gap-0.5 rounded text-[13px] font-semibold whitespace-nowrap transition-colors hover:text-[var(--bi-foreground)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none`}
                  style={{ color: ativa ? T.branco : T.textoFraco }}
                >
                  <span className="truncate">{nomeDe(c)}</span>
                  {ativa &&
                    (ordem.dir === 1 ? (
                      <ArrowUp size={12} aria-hidden />
                    ) : (
                      <ArrowDown size={12} aria-hidden />
                    ))}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <div
        ref={corpo}
        role="rowgroup"
        tabIndex={0}
        aria-label="Linhas da curva"
        data-grid-corpo
        onScroll={(e) => setTopo((e.target as HTMLDivElement).scrollTop)}
        className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--bi-cyan)]"
      >
        {linhas.length === 0 ? (
          <p
            data-estado="vazio"
            className="px-1 py-6 text-center text-[13.5px]"
            style={{ color: T.textoFraco }}
          >
            Nenhum SKU com esse filtro ou busca.
          </p>
        ) : (
          <div style={{ height: linhas.length * ALTURA_DA_LINHA, position: "relative" }}>
            {fatia.map((l, k) => {
              const i = primeira + k;
              return (
                <div
                  key={l.chave}
                  role="row"
                  aria-rowindex={i + 2}
                  data-sku-linha={l.codigo}
                  className="absolute right-0 left-0 grid items-center gap-x-1.5 border-b px-1 hover:bg-[var(--bi-card-active)]"
                  style={{
                    gridTemplateColumns:
                      l.codigo.length > caracteresDoCodigo ? colunasDe(l.codigo.length) : COLUNAS,
                    top: i * ALTURA_DA_LINHA,
                    height: ALTURA_DA_LINHA,
                    borderColor: mix(T.borda, 55),
                  }}
                >
                  <span
                    role="cell"
                    className="text-right text-[13px] tabular-nums"
                    style={{
                      fontFamily: MONO,
                      color: l.posicao === 1 ? T.terracottaClaro : T.textoFraco,
                    }}
                  >
                    {l.posicao}
                  </span>
                  <span
                    role="cell"
                    data-parte="codigo"
                    className="text-[13px] font-semibold whitespace-nowrap"
                    style={{ fontFamily: TECH, color: T.branco }}
                  >
                    {l.codigo || "(sem código)"}
                  </span>
                  <span
                    role="cell"
                    data-parte="nome"
                    title={rotuloDoSku(l)}
                    className="min-w-0 truncate text-[13px]"
                    style={{ fontFamily: SANS, color: T.texto }}
                  >
                    {l.produto || "—"}
                  </span>
                  <span role="cell" className="min-w-0">
                    <span
                      data-parte="industria"
                      title={l.industria}
                      className="block max-w-full truncate rounded-[3px] px-1 text-[12px] leading-[16px] font-semibold uppercase"
                      style={{
                        background: mix(T.azulClaro, 16),
                        color: T.azulClaro,
                        width: "fit-content",
                      }}
                    >
                      {l.industria}
                    </span>
                  </span>
                  <span
                    role="cell"
                    className="text-right text-[13px] font-semibold whitespace-nowrap tabular-nums"
                    style={{ fontFamily: MONO, color: T.branco }}
                  >
                    {medida === "valor" ? brl(l.medida) : num(l.medida)}
                  </span>
                  <span
                    role="cell"
                    className="text-right text-[13px] whitespace-nowrap tabular-nums"
                    style={{ fontFamily: MONO, color: T.textoFraco }}
                  >
                    {pct(l.pct, 2)}
                  </span>
                  <span
                    role="cell"
                    className="text-right text-[13px] whitespace-nowrap tabular-nums"
                    style={{ fontFamily: MONO, color: T.textoFraco }}
                  >
                    {pct(l.acumulado, 1)}
                  </span>
                  <span role="cell" className="flex justify-end">
                    <SeloDaClasse classe={l.classe} />
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* ───────────────────────────── a seção (gráfico + grid) ───────────────────────────── */

const resultadoDe = (r: RespostaCurvaSku): Resultado<CurvaSkuCarregada> => {
  if (!r.dadosReais) return { ok: false, erro: SEM_FONTE };
  return r.ok ? { ok: true, dado: r.curva } : { ok: false, erro: r.erro };
};

export const SecaoDeSkus: React.FC<{
  servicos: Servicos;
  filtro: FiltroGlobal;
  /** O gráfico que a rotina já devolve (valor): serve enquanto o grid carrega ou se ele falhar. */
  graficoDaRotina: React.ReactNode;
  /** A fonte do cartão da rotina ("Fonte: …"), repetida no ⓘ. */
  evidencia?: string;
  /** O menu ⋯ do cartão do gráfico (pedir variação etc.). */
  onPedirVariacao: (assunto: string) => void;
  idDoGrafico: string;
}> = ({ servicos, filtro, graficoDaRotina, evidencia, onPedirVariacao, idDoGrafico }) => {
  const chave = chaveDoFiltro(filtro);
  const { estado, tentarDeNovo } = useCarga<CurvaSkuCarregada>(chave, async () =>
    resultadoDe(await servicos.curvaSku!(filtro)),
  );
  const { metrica } = useMetrica();
  const [medida, setMedida] = useState<MedidaDaCurva>(medidaDaChave(metrica));
  // trocar a chave global reposiciona a grade na medida da chave (o seletor próprio segue valendo depois disso)
  useEffect(() => setMedida(medidaDaChave(metrica)), [metrica]);
  const seloDaMetrica = seloDaGrade(metrica, medida);
  const [aba, setAba] = useState<Aba>("todas");
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>({ col: "posicao", dir: 1 });
  const buscaAdiada = useDeferredValue(busca);

  const dado = estado.estado === "pronto" ? estado.dado : null;
  const velho = estado.estado === "pronto" && estado.chave !== chave;
  const curva = useMemo(() => (dado ? classificarSkus(dado.skus, medida) : null), [dado, medida]);

  const visiveis = useMemo(() => {
    if (!curva) return [];
    const q = norm(buscaAdiada.trim());
    let ls = curva.linhas;
    if (aba !== "todas") ls = ls.filter((l) => l.classe === aba);
    if (q) ls = ls.filter((l) => norm(`${l.codigo} ${l.produto} ${l.industria}`).includes(q));
    return ordem.col === "posicao" && ordem.dir === 1 ? ls : [...ls].sort(comparar(ordem));
  }, [curva, aba, buscaAdiada, ordem]);

  const caracteresDoCodigo = useMemo(
    () =>
      Math.min(
        TETO_DO_CODIGO,
        (dado?.skus ?? []).reduce((m, s) => Math.max(m, s.codigo.length), 6),
      ),
    [dado],
  );

  const ordenar = (col: Coluna) =>
    setOrdem((o) => {
      if (o.col === col) return { col, dir: o.dir === 1 ? -1 : 1 };
      // Texto começa A→Z; medida, % e posição de baixo para cima começam pelo maior (posição pelo 1º).
      return {
        col,
        dir:
          col === "codigo" ||
          col === "produto" ||
          col === "industria" ||
          col === "classe" ||
          col === "posicao"
            ? 1
            : -1,
      };
    });
  const trocarMedida = (m: MedidaDaCurva) => {
    setMedida(m);
    // A ordem por coluna de MEDIDA continua valendo; as demais voltam à ordem da curva para não confundir a nova posição.
    setOrdem((o) => (o.col === "medida" ? o : { col: "posicao", dir: 1 }));
  };

  const falhou = dado && !dado.conferencia.ok ? dado.conferencia.falhas : null;
  const explicacao: ExplicacaoDoCartao | null =
    curva && dado
      ? {
          apoio: textoDoInfoDaCurva(curva, dado.rotuloPeriodo),
          ...(evidencia ? { evidencia } : {}),
          selo: seloDaAplicacao(dado.aplicacao, filtro),
          dicionarioId: "curva_abc.produto",
        }
      : null;
  const reinicio = `${medida}|${aba}|${buscaAdiada}|${ordem.col}|${ordem.dir}|${chave}`;

  /* O gráfico: o desta curva (na medida escolhida) quando o dado chegou; senão o da rotina (valor). */
  const grafico =
    curva && dado ? (
      <CartaoDoPainel
        id={idDoGrafico}
        tipo="pareto"
        titulo={tituloDaCurvaSku(curva)}
        subtitulo={`Curva ABC de produtos (SKU = indústria + código) · por ${ROTULO_DA_MEDIDA[medida].toLowerCase()}`}
        tituloDoInfo="Curva ABC de produtos"
        seloDaMetrica={seloDaMetrica}
        explicacao={{
          apoio: [
            `Os 30 primeiros SKUs da curva, na medida escolhida (${ROTULO_DA_MEDIDA[medida].toLowerCase()}). A lista completa, com a classe de cada SKU, está no grid ao lado.`,
          ],
          ...(evidencia ? { evidencia } : {}),
          selo: seloDaAplicacao(dado.aplicacao, filtro),
          dicionarioId: "curva_abc.produto",
        }}
        menu={{ onPedirVariacao: () => onPedirVariacao("Curva ABC de produtos") }}
        tituloEmDuasLinhas
        className="min-h-0"
      >
        <div className="h-full overflow-hidden" style={{ opacity: velho ? 0.5 : 1 }}>
          <WidgetView w={paretoDaCurva(curva)} resumoNoInfo compacto />
        </div>
      </CartaoDoPainel>
    ) : (
      graficoDaRotina
    );

  return (
    <div
      className="grid min-h-0 gap-3"
      style={{
        // Pesa mais que a linha dos Paretos de cima: é onde mora a lista longa.
        flex: "1.5 1 0%",
        gridTemplateRows: "minmax(0, 1fr)",
        gridTemplateColumns: "minmax(0, 0.8fr) minmax(0, 2.2fr)",
      }}
    >
      {grafico}
      <CartaoDoPainel
        tipo="grid-skus"
        regiao="Classificação ABC dos SKUs"
        titulo="Classificação dos SKUs"
        subtitulo={
          curva
            ? `${visiveis.length === curva.n ? "" : `${num(visiveis.length)} de `}${num(curva.n)} SKUs · ${dado?.rotuloPeriodo ?? ""}`
            : "Código, produto, indústria, medida, % acumulado e classe"
        }
        tituloDoInfo="Classificação dos SKUs"
        seloDaMetrica={seloDaMetrica}
        explicacao={explicacao ?? {}}
        extra={
          <div className="flex shrink-0 items-center gap-1.5">
            {falhou && (
              <span
                data-selo-conferencia
                title={falhou.join(" · ")}
                className="h-5 shrink-0 rounded px-1.5 text-[12px] leading-5 font-semibold"
                style={{ background: mix(T.ambarClaro, 18), color: T.ambarClaro }}
              >
                Conferir
              </span>
            )}
            {curva && (
              <label className="relative flex items-center">
                <Search
                  size={13}
                  aria-hidden
                  className="pointer-events-none absolute left-2"
                  style={{ color: T.textoFraco }}
                />
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setBusca("");
                  }}
                  placeholder="Buscar SKU"
                  aria-label="Buscar SKU por código, produto ou indústria"
                  data-busca-sku
                  className="h-7 w-[148px] rounded-md border bg-transparent pr-2 pl-7 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]"
                  style={{ borderColor: T.borda, color: T.branco }}
                />
              </label>
            )}
            <ChaveDeMedida medida={medida} onTrocar={trocarMedida} />
          </div>
        }
        menu={{ onPedirVariacao: () => onPedirVariacao("Classificação dos SKUs") }}
        className="min-h-0"
        {...(falhou
          ? {
              rodape: (
                <ul data-aviso-conferencia className="space-y-0.5">
                  {falhou.map((f) => (
                    <li
                      key={f}
                      className="text-[13px] leading-snug"
                      style={{ color: T.ambarClaro }}
                    >
                      {f}
                    </li>
                  ))}
                </ul>
              ),
            }
          : {})}
      >
        {estado.estado === "carregando" && <Calculando />}
        {estado.estado === "erro" && (
          <ErroIsolado erro={estado.erro} onTentarDeNovo={tentarDeNovo} />
        )}
        {curva && dado && (
          <div
            className="flex h-full min-h-0 flex-col gap-1.5 transition-opacity duration-200 motion-reduce:transition-none"
            style={{ opacity: velho ? 0.5 : 1 }}
            aria-busy={velho}
            data-curva-sku-pronta
          >
            {curva.n === 0 ? (
              <p
                data-estado="vazio"
                className="px-1 py-6 text-center text-[13.5px]"
                style={{ color: T.textoFraco }}
              >
                {dado.avisos[0] ?? "Sem dados."}
              </p>
            ) : (
              <>
                <FiltroDeClasses curva={curva} aba={aba} onTrocar={setAba} />
                <div className="min-h-0 flex-1">
                  <TabelaDeSkus
                    linhas={visiveis}
                    medida={medida}
                    ordem={ordem}
                    onOrdenar={ordenar}
                    caracteresDoCodigo={caracteresDoCodigo}
                    reinicio={reinicio}
                  />
                </div>
                <p className="sr-only" aria-live="polite">
                  {num(visiveis.length)} SKUs na lista
                </p>
              </>
            )}
          </div>
        )}
      </CartaoDoPainel>
    </div>
  );
};
