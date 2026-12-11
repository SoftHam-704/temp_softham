/**
 * PivotGrid — a GRADE do pivot, virtualizada em LINHAS e COLUNAS.
 *
 * Recebe o `ResultadoPivot` já organizado pelo `pivotize` (motor puro) e só DESENHA: nada aqui recalcula
 * agregado. Layout por posicionamento absoluto dentro de um único contêiner de rolagem:
 *   · cabeçalho `sticky top`; coluna de rótulos `sticky left`; coluna Total `sticky right`; linha Total `sticky bottom`;
 *   · só as linhas/colunas visíveis (+ overscan pequeno) existem no DOM — o nº de nós é função da JANELA, não do cubo.
 */
import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  TriangleAlert,
} from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { idDoCaminho, visiveis } from "@/lib/pivot/pivotize";
import type {
  Cabecalho,
  ColunaExtra,
  DefMedida,
  FormatoMedida,
  ResultadoPivot,
  SpecPivot,
} from "@/lib/pivot/tipos";

export interface PivotGridProps {
  resultado: ResultadoPivot;
  spec: SpecPivot;
  defs: Record<string, DefMedida>;
  rotuloDim?: (dimId: string) => string;
  colapsados: ReadonlySet<string>;
  onAlternarColapso: (id: string) => void;
  className?: string;
  /** Escala discreta POR COLUNA na medida indicada (só linhas folha). Padrão desligado. */
  mapaDeCalor?: { medida: string };
  /** Se informado, o cabeçalho de cada medida (quando há mais de uma) vira botão de ordenação. */
  onOrdenarMedida?: (medida: string) => void;
  /** Ordenação vigente (só para o indicador ↑↓ no cabeçalho). */
  ordenacao?: { medida: string; direcao: "asc" | "desc" } | null;
  /** Colunas derivadas (Curva ABC, Δ) fixas ao lado do rótulo; a grade só DESENHA o texto que vem pronto. */
  extras?: ColunaExtra[];
  /** Sombreia as células VAZIAS das linhas folha (o "gap": quem não compra o quê). Padrão desligado. */
  destacarVazios?: boolean;
  /** Detalhamento: devolve o texto da ação ("Ver os pedidos deste cliente") se a linha FOLHA desce, ou `null`. */
  acaoDaLinha?: (linha: Cabecalho) => string | null;
  onAcaoLinha?: (linha: Cabecalho) => void;
  /**
   * Formato próprio de uma célula de número (ADITIVO, desligado por padrão): devolve o texto, ou `null` para seguir o formato da
   * medida. Serve a regra "peças com fração só na linha de um PRODUTO" (E3b): quem decide é a janela, a grade só desenha.
   */
  formatarCelula?: (
    linha: Cabecalho,
    medida: string,
    valor: number | string | null,
  ) => string | null;
  /** Escala (`zoom`) aplicada por um ancestral — "letra maior". O arraste das colunas divide o deslocamento do mouse por ela. */
  escala?: number;
}

const CLASSE_DO_TOM: Record<"bom" | "ruim" | "forte" | "fraco", string> = {
  bom: "text-iris",
  ruim: "text-risk",
  forte: "font-semibold text-iris",
  fraco: "text-foreground/40",
};

const ALTURA_LINHA = 28;
const LARGURA_ROTULO_PADRAO = 240;
const LARGURA_MIN = 56;
const LARGURA_MAX = 520;
const CHAVE_LARGURAS = "repone.pivot.larguras";
/** Largura estimada de um texto em fonte mono de 12px (negrito incluso) + respiro das bordas. */
const larguraDoTexto = (t: string) => Math.ceil(t.length * 7.5) + 24;

function lerLarguras(): Record<string, number> {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_LARGURAS) ?? "{}") as Record<
      string,
      unknown
    >;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(bruto))
      if (typeof v === "number" && v >= LARGURA_MIN && v <= LARGURA_MAX) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** Alça de arrastar na borda direita de um cabeçalho. Duplo clique = ajustar ao conteúdo. */
function Alca({
  onArrastar,
  onAjustar,
  larguraAtual,
  rotulo,
  escala = 1,
}: {
  onArrastar: (largura: number) => void;
  onAjustar: () => void;
  larguraAtual: number;
  rotulo: string;
  escala?: number;
}) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Ajustar a largura: ${rotulo}`}
      title="Arraste para ajustar a largura · duplo clique ajusta ao conteúdo"
      className="absolute right-0 top-0 z-10 h-full w-[7px] cursor-col-resize touch-none select-none hover:bg-iris/40 active:bg-iris/60"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const alvo = e.currentTarget;
        alvo.setPointerCapture(e.pointerId);
        const x0 = e.clientX;
        const w0 = larguraAtual;
        const mover = (ev: PointerEvent) =>
          onArrastar(Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, w0 + (ev.clientX - x0) / escala)));
        const soltar = () => {
          alvo.removeEventListener("pointermove", mover);
          alvo.removeEventListener("pointerup", soltar);
          alvo.removeEventListener("pointercancel", soltar);
        };
        alvo.addEventListener("pointermove", mover);
        alvo.addEventListener("pointerup", soltar);
        alvo.addEventListener("pointercancel", soltar);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onAjustar();
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
const OVERSCAN_LINHAS = 4;
const OVERSCAN_COLUNAS = 2;
const LARGURA_POR_FORMATO: Record<FormatoMedida, number> = {
  moeda: 136,
  inteiro: 88,
  decimal: 112,
  percentual: 84,
  data: 100,
};

/* ── formatação (pt-BR, sem `new Date()`: a ISO "YYYY-MM-DD" é só reordenada) ─────────────────── */
const fmtMoeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmtInteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const fmtDecimal = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const fmtPercentual = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatarValor(v: number | string | null | undefined, f: FormatoMedida): string {
  if (v === null || v === undefined || v === "") return "—";
  if (f === "data") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
  }
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "—";
  if (f === "moeda") return fmtMoeda.format(n);
  if (f === "inteiro") return fmtInteiro.format(n);
  if (f === "percentual") return fmtPercentual.format(n); // valor em FRAÇÃO (0,15 = 15,0%)
  return fmtDecimal.format(n);
}

interface ColunaFolha {
  cab: Cabecalho;
  medida: string;
  def: DefMedida;
  inicio: number;
  largura: number;
}

/** Fundo da escala discreta (5 faixas); verde IRIS só como pontuação, em alfa baixo. */
function fundoCalor(v: number, max: number): string | undefined {
  if (!(max > 0) || !(v > 0)) return undefined;
  const faixa = Math.min(5, Math.max(1, Math.ceil((v / max) * 5)));
  return `oklch(0.73 0.1 155 / ${faixa * 0.07})`;
}

export function PivotGrid({
  resultado,
  spec,
  defs,
  rotuloDim,
  colapsados,
  onAlternarColapso,
  className,
  mapaDeCalor,
  onOrdenarMedida,
  ordenacao,
  extras,
  destacarVazios,
  acaoDaLinha,
  onAcaoLinha,
  formatarCelula,
  escala = 1,
}: PivotGridProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  /* Larguras que o usuário escolheu: `m:<medida>` (miolo), `t:<medida>` (coluna Total), `rotulo` (1ª coluna). */
  const [largs, setLargs] = React.useState<Record<string, number>>(lerLarguras);
  React.useEffect(() => {
    try {
      localStorage.setItem(CHAVE_LARGURAS, JSON.stringify(largs));
    } catch {
      /* sem armazenamento: a escolha vale só nesta sessão */
    }
  }, [largs]);
  const definirLargura = (chave: string, w: number | null) =>
    setLargs((a) => {
      const n = { ...a };
      if (w === null) delete n[chave];
      else n[chave] = Math.round(w);
      return n;
    });
  const LARGURA_ROTULO = largs.rotulo ?? LARGURA_ROTULO_PADRAO;
  const colsExtra = extras ?? [];
  const larguraExtras = colsExtra.reduce((s, e) => s + e.largura, 0);
  const M = spec.medidas.length;
  const C = spec.colunas.length;
  const multiMedida = M > 1;
  const niveisCab = Math.max(C, 1);
  const linhasCab = niveisCab + (multiMedida ? 1 : 0);
  const alturaCab = linhasCab * ALTURA_LINHA;

  const todasLinhas = React.useMemo(
    () => visiveis(resultado.linhas, colapsados),
    [resultado.linhas, colapsados],
  );
  const linhaTotal = React.useMemo(
    () => todasLinhas.find((l) => l.tipo === "total") ?? null,
    [todasLinhas],
  );
  const linhas = React.useMemo(() => todasLinhas.filter((l) => l.tipo !== "total"), [todasLinhas]);

  /* Maior valor de cada medida no Total (coluna e linha): o padrão da coluna Total é caber o número inteiro. */
  const ajusteTotal = React.useMemo(() => {
    const out: Record<string, number> = {};
    const cabTotal = resultado.colunas.find((c) => c.tipo === "total");
    for (const id of spec.medidas) {
      const def = defs[id];
      let max = 0;
      const ver = (v: unknown) => {
        if (typeof v === "number" && Math.abs(v) > max) max = Math.abs(v);
      };
      if (cabTotal) for (const l of todasLinhas) ver(resultado.celula(l.id, cabTotal.id)?.[id]);
      out[id] = larguraDoTexto(formatarValor(max, def.formato));
    }
    return out;
  }, [resultado, spec.medidas, defs, todasLinhas]);

  /** Largura que cabe o maior valor da medida (miolo ou Total), para o duplo clique. */
  const ajustarAoConteudo = (id: string, total: boolean) => {
    const def = defs[id];
    let max = 0;
    for (const l of todasLinhas)
      for (const c of resultado.colunas) {
        if (total ? c.tipo !== "total" : c.tipo !== "folha") continue;
        const v = resultado.celula(l.id, c.id)?.[id];
        if (typeof v === "number" && Math.abs(v) > max) max = Math.abs(v);
      }
    const cab = def.rotulo ? larguraDoTexto(def.rotulo) - 10 : 0;
    definirLargura(
      `${total ? "t" : "m"}:${id}`,
      Math.min(
        LARGURA_MAX,
        Math.max(LARGURA_MIN, larguraDoTexto(formatarValor(max, def.formato)), cab),
      ),
    );
  };

  const { folhas, colTotal, larguraMeio, larguraTotal } = React.useMemo(() => {
    const folhas: ColunaFolha[] = [];
    const sub: ColunaFolha[] = [];
    let x = 0;
    let xt = 0;
    let totalCab: Cabecalho | null = null;
    for (const cab of resultado.colunas) {
      if (cab.tipo === "subtotal") continue;
      for (const id of spec.medidas) {
        const def = defs[id];
        const base = LARGURA_POR_FORMATO[def.formato];
        const largura =
          cab.tipo === "total"
            ? (largs[`t:${id}`] ?? Math.max(base, ajusteTotal[id] ?? 0))
            : (largs[`m:${id}`] ?? base);
        if (cab.tipo === "total") {
          totalCab = cab;
          sub.push({ cab, medida: id, def, inicio: xt, largura });
          xt += largura;
        } else {
          folhas.push({ cab, medida: id, def, inicio: x, largura });
          x += largura;
        }
      }
    }
    return {
      folhas,
      colTotal: totalCab ? sub : [],
      larguraMeio: x,
      larguraTotal: xt,
    };
  }, [resultado.colunas, spec.medidas, defs, largs, ajusteTotal]);

  const virtLinhas = useVirtualizer({
    count: linhas.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ALTURA_LINHA,
    overscan: OVERSCAN_LINHAS,
    scrollMargin: alturaCab,
  });
  const virtCols = useVirtualizer({
    horizontal: true,
    count: folhas.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => folhas[i]?.largura ?? 96,
    overscan: OVERSCAN_COLUNAS * M,
    scrollMargin: LARGURA_ROTULO + larguraExtras,
  });
  // as larguras mudam com as medidas: força remedição
  React.useEffect(() => {
    virtCols.measure();
  }, [folhas, virtCols]);

  const itensLinhas = virtLinhas.getVirtualItems();
  const itensCols = virtCols.getVirtualItems();
  const px0 = itensCols.length ? folhas[itensCols[0].index].inicio : 0;
  const px1 = itensCols.length
    ? folhas[itensCols[itensCols.length - 1].index].inicio +
      folhas[itensCols[itensCols.length - 1].index].largura
    : 0;

  /* Mapa de calor: máximo por coluna (cabeçalho), só linhas folha — calculado sob demanda. */
  const maxPorColuna = React.useMemo(() => {
    if (!mapaDeCalor) return null;
    const mapa = new Map<string, number>();
    const medida = mapaDeCalor.medida;
    for (const col of resultado.colunas) {
      if (col.tipo !== "folha") continue;
      let max = 0;
      for (const l of linhas) {
        if (l.tipo !== "folha") continue;
        const v = resultado.celula(l.id, col.id)?.[medida];
        if (typeof v === "number" && v > max) max = v;
      }
      mapa.set(col.id, max);
    }
    return mapa;
  }, [mapaDeCalor, resultado, linhas]);

  /* Rótulo de exibição de cada membro de coluna (a chave pode ser um código; o texto vem do servidor). */
  const rotuloColuna = React.useMemo(
    () => new Map(resultado.colunas.map((c) => [c.id, c.rotulo])),
    [resultado.colunas],
  );

  /* Grupos do cabeçalho multinível: por nível, folhas consecutivas que compartilham o prefixo. */
  const gruposCab = React.useMemo(() => {
    const out: Array<Array<{ id: string; rotulo: string; inicio: number; largura: number }>> = [];
    for (let nivel = 1; nivel <= niveisCab; nivel++) {
      const grupos: Array<{ id: string; rotulo: string; inicio: number; largura: number }> = [];
      for (const f of folhas) {
        if (C === 0) break;
        const cab = f.cab;
        const prefixo = cab.caminho.slice(0, nivel);
        const id = nivel === cab.caminho.length ? cab.id : `${nivel}|${JSON.stringify(prefixo)}`;
        const ult = grupos[grupos.length - 1];
        if (ult && ult.id === id) ult.largura += f.largura;
        else
          grupos.push({
            id,
            rotulo:
              rotuloColuna.get(idDoCaminho(prefixo)) ??
              (prefixo[nivel - 1] === null || prefixo[nivel - 1] === ""
                ? "(vazio)"
                : String(prefixo[nivel - 1])),
            inicio: f.inicio,
            largura: f.largura,
          });
      }
      out.push(grupos);
    }
    return out;
  }, [folhas, niveisCab, C, rotuloColuna]);

  const rotuloCanto = spec.linhas.map((d) => (rotuloDim ? rotuloDim(d) : d)).join(" › ");
  const totalLargura = LARGURA_ROTULO + larguraExtras + larguraMeio + larguraTotal;
  const nColsAria = folhas.length + colTotal.length + colsExtra.length + 1;

  const celulaNumero = (
    linha: Cabecalho,
    f: ColunaFolha,
    estilo: React.CSSProperties,
    colIdx: number,
    key: string | number,
  ) => {
    const v = resultado.celula(linha.id, f.cab.id)?.[f.medida] ?? null;
    let style = estilo;
    if (
      maxPorColuna &&
      mapaDeCalor?.medida === f.medida &&
      linha.tipo === "folha" &&
      typeof v === "number"
    ) {
      const bg = fundoCalor(v, maxPorColuna.get(f.cab.id) ?? 0);
      if (bg) style = { ...estilo, backgroundColor: bg };
    }
    // gap: folha × coluna folha sem venda. "—" continua escrito (não depende só da cor).
    if (destacarVazios && v === null && linha.tipo === "folha" && f.cab.tipo === "folha")
      style = { ...style, backgroundColor: "oklch(0.76 0.15 60 / 0.10)" };
    return (
      <div
        key={key}
        role="gridcell"
        aria-colindex={colIdx}
        className={`absolute top-0 truncate px-2 text-right font-mono text-[12px] leading-[28px] tabular-nums ${
          v === null ? "text-foreground/30" : ""
        }`}
        style={style}
      >
        {formatarCelula?.(linha, f.medida, v) ?? formatarValor(v, f.def.formato)}
      </div>
    );
  };

  const celulaTotalCol = (linha: Cabecalho, f: ColunaFolha, colIdx: number) => {
    const v = resultado.celula(linha.id, f.cab.id)?.[f.medida] ?? null;
    return (
      <div
        key={f.medida}
        role="gridcell"
        aria-colindex={colIdx}
        className={`truncate bg-iris/[0.09] px-2 text-right font-mono text-[12px] font-semibold leading-[28px] tabular-nums ${
          v === null ? "text-foreground/30" : ""
        }`}
        style={{ width: f.largura }}
      >
        {formatarCelula?.(linha, f.medida, v) ?? formatarValor(v, f.def.formato)}
      </div>
    );
  };

  /** Uma linha completa (rótulo sticky + miolo virtualizado + total sticky). */
  const renderLinha = (linha: Cabecalho, topo: number | null, ariaIdx: number) => {
    const destaque = linha.tipo === "subtotal" || linha.tipo === "total";
    const fechado = colapsados.has(linha.id);
    const bgLinha =
      linha.tipo === "total"
        ? "bg-[oklch(0.25_0.012_250)]"
        : linha.tipo === "subtotal"
          ? "bg-[oklch(0.225_0.01_250)]"
          : "bg-[oklch(0.19_0.008_250)]";
    return (
      <div
        key={linha.id}
        role="row"
        aria-rowindex={ariaIdx}
        className={`flex border-t border-hair ${bgLinha} ${destaque ? "font-semibold" : ""} ${
          topo === null
            ? "sticky bottom-0 z-20 border-t-2 border-t-[oklch(1_0_0/18%)]"
            : "absolute left-0"
        }`}
        style={{
          height: ALTURA_LINHA,
          width: totalLargura,
          ...(topo === null ? {} : { top: topo }),
        }}
      >
        <div
          role="rowheader"
          aria-colindex={1}
          className={`sticky left-0 z-10 flex shrink-0 items-center gap-1 overflow-hidden border-r border-hair pr-2 text-[12.5px] ${bgLinha}`}
          style={{ width: LARGURA_ROTULO, paddingLeft: 8 + Math.max(0, linha.nivel - 1) * 14 }}
        >
          {linha.tipo === "subtotal" ? (
            <button
              type="button"
              aria-expanded={!fechado}
              aria-label={`${fechado ? "Expandir" : "Recolher"} ${linha.rotulo}`}
              onClick={() => onAlternarColapso(linha.id)}
              className="-ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-foreground/60 hover:bg-white/10 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
            >
              {fechado ? (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              )}
            </button>
          ) : null}
          <span
            className="min-w-0 flex-1 truncate"
            title={linha.rotulo}
            onDoubleClick={() => {
              if (linha.tipo === "folha" && acaoDaLinha?.(linha)) onAcaoLinha?.(linha);
            }}
          >
            {linha.rotulo}
          </span>
          {linha.tipo === "folha" && onAcaoLinha && acaoDaLinha?.(linha) ? (
            <button
              type="button"
              onClick={() => onAcaoLinha(linha)}
              title={acaoDaLinha(linha) ?? undefined}
              aria-label={`${acaoDaLinha(linha)}: ${linha.rotulo}`}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-foreground/45 hover:bg-white/10 hover:text-iris focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
            >
              <ChevronsRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        {colsExtra.length > 0 ? (
          <div
            className={`sticky z-10 flex shrink-0 border-r border-hair ${bgLinha}`}
            style={{ left: LARGURA_ROTULO, width: larguraExtras }}
          >
            {colsExtra.map((e, i) => {
              const texto = e.valores.get(linha.id);
              const tom = e.tom?.get(linha.id);
              return (
                <div
                  key={e.id}
                  role="gridcell"
                  aria-colindex={i + 2}
                  className={`truncate px-2 text-right font-mono text-[12px] leading-[28px] tabular-nums ${
                    texto === undefined ? "text-foreground/30" : tom ? CLASSE_DO_TOM[tom] : ""
                  }`}
                  style={{ width: e.largura }}
                >
                  {texto ?? ""}
                </div>
              );
            })}
          </div>
        ) : null}
        <div className="relative shrink-0" style={{ width: larguraMeio, height: ALTURA_LINHA }}>
          {itensCols.map((vc) => {
            const f = folhas[vc.index];
            return celulaNumero(
              linha,
              f,
              { left: f.inicio, width: f.largura, height: ALTURA_LINHA },
              vc.index + 2 + colsExtra.length,
              vc.index,
            );
          })}
        </div>
        {colTotal.length > 0 ? (
          <div
            className={`sticky right-0 z-10 flex shrink-0 border-l-2 border-iris/50 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.7)] ${bgLinha}`}
            style={{ width: larguraTotal }}
          >
            {colTotal.map((f, i) =>
              celulaTotalCol(linha, f, folhas.length + 2 + colsExtra.length + i),
            )}
          </div>
        ) : null}
      </div>
    );
  };

  const nome = (id: string) => defs[id]?.rotulo ?? id;
  /** Rótulo da medida; quando ordenável, vira botão com o indicador da direção vigente. */
  const cabMedida = (id: string) => {
    if (!onOrdenarMedida) return nome(id);
    const ativa = ordenacao?.medida === id;
    return (
      <button
        type="button"
        onClick={() => onOrdenarMedida(id)}
        aria-label={`Ordenar linhas por ${nome(id)}`}
        className="inline-flex max-w-full items-center justify-end gap-1 rounded px-0.5 uppercase hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
      >
        <span className="truncate">{nome(id)}</span>
        {ativa ? (
          ordenacao?.direcao === "desc" ? (
            <ArrowDown className="h-3 w-3 shrink-0 text-iris" aria-hidden />
          ) : (
            <ArrowUp className="h-3 w-3 shrink-0 text-iris" aria-hidden />
          )
        ) : null}
      </button>
    );
  };

  return (
    <div className={`flex min-h-0 flex-col ${className ?? ""}`}>
      {resultado.avisos.length > 0 ? (
        <div
          role="status"
          className="flex shrink-0 items-start gap-2 border-b border-[oklch(0.76_0.15_60/40%)] bg-[oklch(0.76_0.15_60/10%)] px-3 py-1.5 text-[12px] text-[oklch(0.86_0.1_70)]"
        >
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <ul className="min-w-0">
            {resultado.avisos.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div
        ref={scrollRef}
        role="grid"
        tabIndex={0}
        aria-label="Tabela dinâmica"
        aria-rowcount={linhas.length + (linhaTotal ? 1 : 0) + linhasCab}
        aria-colcount={nColsAria}
        className="min-h-0 flex-1 overflow-auto bg-[oklch(0.19_0.008_250)] text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-iris"
      >
        <div style={{ width: totalLargura, minWidth: "100%" }}>
          {/* CABEÇALHO */}
          <div
            role="rowgroup"
            className="sticky top-0 z-30 flex bg-[oklch(0.17_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60"
            style={{ height: alturaCab, width: totalLargura }}
          >
            <div
              role="columnheader"
              className="sticky left-0 z-10 flex shrink-0 items-end border-b border-r border-hair bg-[oklch(0.17_0.02_220)] px-2 pb-1.5 font-semibold"
              style={{ width: LARGURA_ROTULO }}
            >
              <span className="truncate">{rotuloCanto || "Linhas"}</span>
              <Alca
                escala={escala}
                rotulo="coluna de nomes"
                larguraAtual={LARGURA_ROTULO}
                onArrastar={(w) => definirLargura("rotulo", w)}
                onAjustar={() => definirLargura("rotulo", null)}
              />
            </div>
            {colsExtra.length > 0 ? (
              <div
                className="sticky z-10 flex shrink-0 items-end border-b border-r border-hair bg-[oklch(0.17_0.02_220)] pb-1.5 font-semibold"
                style={{ left: LARGURA_ROTULO, width: larguraExtras, height: alturaCab }}
              >
                {colsExtra.map((e) => (
                  <div
                    key={e.id}
                    role="columnheader"
                    className="truncate px-2 text-right"
                    style={{ width: e.largura }}
                    title={e.rotulo}
                  >
                    {e.rotulo}
                  </div>
                ))}
              </div>
            ) : null}
            <div className="relative shrink-0" style={{ width: larguraMeio, height: alturaCab }}>
              {gruposCab.map((grupos, nivel) =>
                grupos
                  .filter((g) => g.inicio + g.largura >= px0 && g.inicio <= px1)
                  .map((g) => (
                    <div
                      key={`${nivel}|${g.id}`}
                      role="columnheader"
                      className="absolute truncate border-b border-l border-hair px-2 text-center font-semibold leading-[27px]"
                      style={{
                        left: g.inicio,
                        width: g.largura,
                        top: nivel * ALTURA_LINHA,
                        height: ALTURA_LINHA,
                      }}
                      title={g.rotulo}
                    >
                      {g.rotulo}
                      {!multiMedida && nivel === niveisCab - 1 ? (
                        <Alca
                          escala={escala}
                          rotulo={defs[spec.medidas[0]]?.rotulo ?? ""}
                          larguraAtual={folhas[0]?.largura ?? 96}
                          onArrastar={(w) => definirLargura(`m:${spec.medidas[0]}`, w)}
                          onAjustar={() => ajustarAoConteudo(spec.medidas[0], false)}
                        />
                      ) : null}
                    </div>
                  )),
              )}
              {multiMedida
                ? itensCols.map((vc) => {
                    const f = folhas[vc.index];
                    return (
                      <div
                        key={`m|${vc.index}`}
                        role="columnheader"
                        className="absolute truncate border-b border-l border-hair px-2 text-right leading-[27px] text-foreground/50"
                        style={{
                          left: f.inicio,
                          width: f.largura,
                          top: niveisCab * ALTURA_LINHA,
                          height: ALTURA_LINHA,
                        }}
                      >
                        {cabMedida(f.medida)}
                        <Alca
                          escala={escala}
                          rotulo={defs[f.medida]?.rotulo ?? ""}
                          larguraAtual={f.largura}
                          onArrastar={(w) => definirLargura(`m:${f.medida}`, w)}
                          onAjustar={() => ajustarAoConteudo(f.medida, false)}
                        />
                      </div>
                    );
                  })
                : null}
            </div>
            {colTotal.length > 0 ? (
              <div
                className="sticky right-0 z-10 shrink-0 border-l-2 border-iris/50 bg-[oklch(0.2_0.02_220)] shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.7)]"
                style={{ width: larguraTotal, height: alturaCab }}
              >
                <div
                  role="columnheader"
                  className="relative truncate border-b border-hair bg-iris/[0.12] px-2 text-center font-semibold uppercase tracking-wider leading-[27px] text-iris"
                  style={{
                    height: niveisCab * ALTURA_LINHA,
                    lineHeight: `${niveisCab * ALTURA_LINHA - 1}px`,
                  }}
                >
                  Total
                  {!multiMedida && colTotal[0] ? (
                    <Alca
                      escala={escala}
                      rotulo="Total"
                      larguraAtual={colTotal[0].largura}
                      onArrastar={(w) => definirLargura(`t:${colTotal[0].medida}`, w)}
                      onAjustar={() => ajustarAoConteudo(colTotal[0].medida, true)}
                    />
                  ) : null}
                </div>
                {multiMedida ? (
                  <div className="flex" style={{ height: ALTURA_LINHA }}>
                    {colTotal.map((f) => (
                      <div
                        key={f.medida}
                        role="columnheader"
                        className="relative truncate px-2 text-right leading-[27px] text-foreground/50"
                        style={{ width: f.largura }}
                      >
                        {cabMedida(f.medida)}
                        <Alca
                          escala={escala}
                          rotulo={`Total · ${defs[f.medida]?.rotulo ?? ""}`}
                          larguraAtual={f.largura}
                          onArrastar={(w) => definirLargura(`t:${f.medida}`, w)}
                          onAjustar={() => ajustarAoConteudo(f.medida, true)}
                        />
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* CORPO (virtualizado) */}
          <div
            role="rowgroup"
            className="relative"
            style={{ height: virtLinhas.getTotalSize(), width: totalLargura }}
          >
            {itensLinhas.map((vr) =>
              renderLinha(linhas[vr.index], vr.start - alturaCab, vr.index + linhasCab + 1),
            )}
          </div>

          {/* TOTAL GERAL fixo no rodapé */}
          {linhaTotal ? renderLinha(linhaTotal, null, linhas.length + linhasCab + 1) : null}
        </div>
      </div>
    </div>
  );
}
