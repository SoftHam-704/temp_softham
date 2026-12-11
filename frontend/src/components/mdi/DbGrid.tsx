import * as React from "react";
import { ArrowUp, ArrowDown } from "lucide-react";
import {
  indiceNavegacao,
  lerLarguras,
  ordenar,
  proximoSort,
  scrollParaLinha,
  type SortState,
  type TeclaNav,
} from "@/lib/dbGridCore";

/* ============================================================
   DbGrid — grade ajustável reutilizável (espírito Delphi):
   • larguras por coluna redimensionáveis (alça de 8px) e PERSISTIDAS
     por `storageKey` no localStorage;
   • ordenação por clique no cabeçalho (asc → desc → off, seta vermelha);
   • virtualização manual (só as linhas visíveis + folga entram no DOM —
     janela de 9k linhas rola lisa, sem dependência).
   Fonte única: o cockpit de preços, o catálogo, o livro caixa e Clientes
   usam a MESMA grade. Padrão e regras de evolução: docs/DBGRID-PADRAO.md.

   EVOLUÇÃO ADITIVA: todo recurso abaixo da linha "opt-in" é prop opcional,
   desligada por padrão — quem não passa a prop vê EXATAMENTE a grade de
   sempre. Nunca mude o padrão de uma prop existente; acrescente outra.
   ============================================================ */

export type DbGridCol<T> = {
  key: string;
  label: string;
  w: number;
  align?: "right" | "center";
  /** Render customizado da célula. Sem ele, mostra o valor cru (ou "—"). */
  render?: (r: T) => React.ReactNode;
  /** Valor usado na ordenação (número ordena numérico; senão localeCompare pt-BR). */
  sortVal?: (r: T) => string | number;
  /** Aplica fonte monoespaçada na célula (ex.: código). */
  mono?: boolean;
  /* ---- opt-in ---- */
  /** Dígitos de largura igual numa coluna alinhada à esquerda (a direita já é tabular). */
  tabular?: boolean;
  /** Direção do PRIMEIRO clique no cabeçalho (padrão 1 = crescente). -1 = decrescente → crescente → off. */
  firstDir?: 1 | -1;
  /** Coluna elástica: sem largura fixa até o usuário redimensionar (ocupa o que sobra; `w` vira o mínimo). */
  flex?: boolean;
  /** Largura em % da grade até o usuário redimensionar (aí vira px e é lembrada): cresce com a janela sem tomar
   *  tudo o que sobra, como a `flex`. `w` entra no mínimo da tabela; use um % que dê pelo menos `w` no piso. */
  wPct?: number;
  /** false = cabeçalho sem clique de ordenação (ex.: coluna de ações). Padrão true. */
  sortable?: boolean;
  /** Algo ao lado do rótulo do cabeçalho, FORA do botão de ordenar (ex.: o ⓘ com a explicação da coluna). */
  headerExtra?: React.ReactNode;
  /** A célula QUEBRA o texto entre palavras em vez de cortar com reticências (identificador que não pode sumir: cliente,
   *  vendedor, indústria). Sem `overflow` escondido e sem partir palavra: se não couber em 2 linhas a linha cresce, e a
   *  palavra maior que a coluna transborda (um detector de `scrollWidth` a pega) — dê largura e `rowHeight` para 2. */
  quebra?: boolean;
  /** Rodapé FIXO da coluna (ex.: total). Se NENHUMA coluna tiver, não existe rodapé. Como é uma linha da própria
   *  tabela, acompanha as larguras efetivas — também as redimensionadas pelo usuário. */
  footer?: React.ReactNode;
};

const ROW_H = 38;
const OVERSCAN = 12;

export function DbGrid<T extends Record<string, unknown>>({
  cols,
  rows,
  rowKey,
  storageKey,
  onRowClick,
  isLoading,
  emptyText = "Nada para mostrar.",
  resetKey,
  rowHeight = ROW_H,
  selectedKey,
  onRowDoubleClick,
  rowClassName,
  keyboardNav,
  ariaLabel,
  headerClassName,
  resetWidthOnDoubleClick,
  footerClassName,
  ordemInicial,
  rolarParaSelecionada,
}: {
  cols: DbGridCol<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  storageKey: string;
  onRowClick?: (r: T) => void;
  isLoading?: boolean;
  emptyText?: React.ReactNode;
  /** Ao mudar, rola a grade de volta ao topo (troca de filtro/contexto). */
  resetKey?: string | number;
  /* ---- opt-in (evolução aditiva; ver docs/DBGRID-PADRAO.md) ---- */
  /** Altura fixa da linha em px (a virtualização depende dela). Padrão 38; células de duas linhas pedem ~52. */
  rowHeight?: number;
  /** Linha selecionada (destaque teal + aria-selected). null/undefined = nenhuma. */
  selectedKey?: string | null;
  onRowDoubleClick?: (r: T) => void;
  /** Classes extras por linha. */
  rowClassName?: (r: T) => string;
  /** Teclado: a grade vira um único ponto de foco; setas/Home/End/PgUp/PgDn movem o cursor e Enter/Espaço
   *  acionam `onRowClick`. */
  keyboardNav?: boolean;
  /** Nome acessível da grade (use com keyboardNav). */
  ariaLabel?: string;
  /** Duplo clique na alça de uma coluna a devolve à largura padrão (`w`) e grava. */
  resetWidthOnDoubleClick?: boolean;
  /** Troca o visual do cabeçalho (fundo/tamanho/cor do texto) — ex.: tema base IRIS, 12px. */
  headerClassName?: string;
  /** Classes da linha de rodapé (só vale com `footer` em alguma coluna). */
  footerClassName?: string;
  /** A ordem em que as linhas JÁ chegam (ex.: o servidor manda do maior para o menor). Enquanto ninguém ordenou pelo
   *  cabeçalho, essa coluna mostra uma seta discreta com a direção e `aria-sort` — a ordem fica visível. */
  ordemInicial?: { key: string; dir: 1 | -1 };
  /** Quando `selectedKey` chega de FORA (uma âncora que leva até a linha), rola a grade até ela. Desligado por padrão. */
  rolarParaSelecionada?: boolean;
}) {
  const [widths, setWidths] = React.useState<Record<string, number>>(() => {
    const base = Object.fromEntries(
      cols.filter((c) => !c.flex && c.wPct == null).map((c) => [c.key, c.w]),
    );
    try {
      return lerLarguras(base, localStorage.getItem(storageKey));
    } catch {
      return base;
    }
  });
  const [sort, setSort] = React.useState<SortState>(null);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const headRef = React.useRef<HTMLTableSectionElement>(null);
  const [scrollTop, setScrollTop] = React.useState(0);
  const [viewH, setViewH] = React.useState(560);
  const [cursorKey, setCursorKey] = React.useState<string | null>(null);

  /** Largura da coluna, ou undefined para a elástica (ou em %) ainda não redimensionada. */
  const larg = (c: DbGridCol<T>): number | undefined =>
    c.flex || c.wPct != null ? widths[c.key] : (widths[c.key] ?? c.w);
  /** O estilo de largura da célula: px (fixa ou redimensionada), % (`wPct`) ou nada (elástica). */
  const estiloLarg = (c: DbGridCol<T>): React.CSSProperties | undefined => {
    const w = larg(c);
    if (w != null) return { width: w };
    return c.wPct != null ? { width: `${c.wPct}%` } : undefined;
  };

  function startResize(e: React.MouseEvent, c: DbGridCol<T>) {
    e.preventDefault();
    e.stopPropagation();
    const key = c.key;
    const startX = e.clientX;
    const medida = (e.currentTarget as HTMLElement).parentElement?.offsetWidth;
    const startW = c.flex || c.wPct != null ? (widths[key] ?? medida ?? c.w) : (widths[key] ?? 140);
    const onMove = (ev: MouseEvent) =>
      setWidths((w) => ({ ...w, [key]: Math.max(60, startW + ev.clientX - startX) }));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      setWidths((w) => {
        try {
          localStorage.setItem(storageKey, JSON.stringify(w));
        } catch {
          /* sem storage (janela privada/cota): a largura vale só nesta sessão */
        }
        return w;
      });
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }
  function resetLargura(c: DbGridCol<T>) {
    setWidths((w) => {
      const next = { ...w };
      if (c.flex || c.wPct != null) delete next[c.key];
      else next[c.key] = c.w;
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* sem storage: vale só nesta sessão */
      }
      return next;
    });
  }
  function toggleSort(key: string) {
    const firstDir = cols.find((c) => c.key === key)?.firstDir ?? 1;
    setSort((s) => proximoSort(s, key, firstDir));
  }

  const sorted = React.useMemo(() => {
    if (!sort) return rows;
    const col = cols.find((c) => c.key === sort.key);
    const val = col?.sortVal ?? ((r: T) => String(r[sort.key] ?? ""));
    return ordenar(rows, val, sort.dir);
  }, [rows, sort, cols]);

  const tableMinW = React.useMemo(
    () => cols.reduce((a, c) => a + (larg(c) ?? c.w), 44),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cols, widths],
  );

  React.useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [resetKey]);

  /* a altura visível acompanha o redimensionamento da janela (antes só mudava ao rolar) */
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* o cursor segue a seleção feita de fora (clique, Raio-X) */
  React.useEffect(() => {
    if (selectedKey) setCursorKey(selectedKey);
  }, [selectedKey]);

  const totalRows = sorted.length;
  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const endIdx = Math.min(totalRows, startIdx + Math.ceil(viewH / rowHeight) + OVERSCAN * 2);
  const visibleRows = sorted.slice(startIdx, endIdx);
  const topPad = startIdx * rowHeight;
  const botPad = Math.max(0, (totalRows - endIdx) * rowHeight);

  /* opt-in: a linha selecionada de fora entra na área visível (a virtualização acompanha pelo scrollTop) */
  React.useEffect(() => {
    if (!rolarParaSelecionada || !selectedKey) return;
    const el = scrollRef.current;
    const idx = sorted.findIndex((r) => rowKey(r) === selectedKey);
    if (!el || idx < 0) return;
    const headH = headRef.current?.offsetHeight ?? 0;
    const alvo = scrollParaLinha(idx, rowHeight, headH, el.scrollTop, el.clientHeight);
    if (alvo !== el.scrollTop) {
      el.scrollTop = alvo;
      setScrollTop(alvo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolarParaSelecionada, selectedKey, sorted, rowHeight]);

  const cursorIdx = cursorKey ? sorted.findIndex((r) => rowKey(r) === cursorKey) : -1;
  const idLinha = (k: string) => `${storageKey}-r-${k}`;

  function onKeyDown(e: React.KeyboardEvent) {
    // só o foco na própria grade navega: botões/campos dentro das células ficam com o Enter/Espaço deles
    if (!keyboardNav || e.target !== e.currentTarget) return;
    const el = scrollRef.current;
    if (e.key === "Enter" || e.key === " ") {
      const r = cursorIdx >= 0 ? sorted[cursorIdx] : undefined;
      if (r && onRowClick) {
        e.preventDefault();
        onRowClick(r);
      }
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp"].includes(e.key)) return;
    e.preventDefault();
    const headH = headRef.current?.offsetHeight ?? 0;
    const pagina = Math.max(1, Math.floor(((el?.clientHeight ?? viewH) - headH) / rowHeight) - 1);
    const prox = indiceNavegacao(cursorIdx, totalRows, e.key as TeclaNav, pagina);
    if (prox < 0) return;
    setCursorKey(rowKey(sorted[prox]));
    if (el) {
      const alvo = scrollParaLinha(prox, rowHeight, headH, el.scrollTop, el.clientHeight);
      if (alvo !== el.scrollTop) {
        el.scrollTop = alvo;
        setScrollTop(alvo);
      }
    }
  }

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        setScrollTop(e.currentTarget.scrollTop);
        setViewH(e.currentTarget.clientHeight);
      }}
      className="min-h-0 flex-1 overflow-auto"
    >
      <table
        className={`w-full text-[13px] ${keyboardNav ? "outline-none" : ""}`}
        style={{ tableLayout: "fixed", minWidth: tableMinW }}
        {...(keyboardNav
          ? {
              role: "grid",
              tabIndex: 0,
              onKeyDown,
              onFocus: () => {
                if (cursorIdx < 0 && totalRows > 0) setCursorKey(rowKey(sorted[0]));
              },
              "aria-label": ariaLabel,
              "aria-rowcount": totalRows,
              "aria-activedescendant":
                cursorIdx >= 0 ? idLinha(rowKey(sorted[cursorIdx])) : undefined,
            }
          : {})}
      >
        <thead
          ref={headRef}
          className={
            headerClassName
              ? `sticky top-0 z-10 ${headerClassName}`
              : "sticky top-0 z-10 bg-[oklch(0.17_0.02_220)] text-[10.5px] uppercase tracking-wider text-foreground/55"
          }
        >
          <tr>
            {cols.map((c) => {
              const active = sort?.key === c.key;
              /* a ordem de chegada (opt-in): só enquanto ninguém ordenou pelo cabeçalho */
              const deOrigem = !sort && ordemInicial?.key === c.key ? ordemInicial.dir : null;
              const dirAria = active ? sort!.dir : deOrigem;
              return (
                <th
                  key={c.key}
                  style={estiloLarg(c)}
                  aria-sort={
                    dirAria != null ? (dirAria === 1 ? "ascending" : "descending") : undefined
                  }
                  className={`relative px-3 py-2.5 font-semibold ${
                    c.align === "right"
                      ? "text-right"
                      : c.align === "center"
                        ? "text-center"
                        : "text-left"
                  }`}
                >
                  {c.sortable === false ? (
                    <span className="block truncate uppercase tracking-wider">{c.label}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={`inline-flex max-w-full items-center gap-1 uppercase tracking-wider hover:text-foreground ${
                        c.align === "right" ? "flex-row-reverse" : ""
                      } ${active ? "text-foreground" : ""}`}
                    >
                      <span className="truncate">{c.label}</span>
                      {active &&
                        (sort!.dir === 1 ? (
                          <ArrowUp className="h-3 w-3 shrink-0 text-sh-red" aria-hidden />
                        ) : (
                          <ArrowDown className="h-3 w-3 shrink-0 text-sh-red" aria-hidden />
                        ))}
                      {deOrigem != null &&
                        (deOrigem === 1 ? (
                          <ArrowUp
                            data-ordem-inicial="asc"
                            className="h-3 w-3 shrink-0 opacity-60"
                            aria-hidden
                          />
                        ) : (
                          <ArrowDown
                            data-ordem-inicial="desc"
                            className="h-3 w-3 shrink-0 opacity-60"
                            aria-hidden
                          />
                        ))}
                    </button>
                  )}
                  {c.headerExtra}
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    onMouseDown={(e) => startResize(e, c)}
                    onDoubleClick={resetWidthOnDoubleClick ? () => resetLargura(c) : undefined}
                    className="absolute bottom-1.5 right-0 top-1.5 w-2 cursor-col-resize rounded-sm hover:bg-sh-red/40"
                  />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {!isLoading && totalRows === 0 && (
            <tr>
              <td colSpan={cols.length} className="p-8 text-center text-[13px] text-foreground/50">
                {emptyText}
              </td>
            </tr>
          )}
          {topPad > 0 && (
            <tr aria-hidden style={{ height: topPad }}>
              <td colSpan={cols.length} />
            </tr>
          )}
          {visibleRows.map((r, i) => {
            const k = rowKey(r);
            const selecionada = selectedKey != null && k === selectedKey;
            const sobCursor = keyboardNav && k === cursorKey;
            return (
              <tr
                key={k}
                id={keyboardNav ? idLinha(k) : undefined}
                aria-selected={selectedKey !== undefined ? selecionada : undefined}
                aria-rowindex={keyboardNav ? startIdx + i + 1 : undefined}
                onClick={
                  onRowClick || keyboardNav
                    ? () => {
                        if (keyboardNav) setCursorKey(k);
                        onRowClick?.(r);
                      }
                    : undefined
                }
                onDoubleClick={onRowDoubleClick ? () => onRowDoubleClick(r) : undefined}
                style={{ height: rowHeight }}
                className={`group border-t border-hair transition-colors ${
                  selecionada
                    ? "bg-iris/[0.10] shadow-[inset_3px_0_0_var(--iris)]"
                    : "hover:bg-white/[0.04]"
                } ${sobCursor && !selecionada ? "bg-white/[0.07]" : ""} ${
                  onRowClick ? "cursor-pointer" : ""
                } ${rowClassName ? rowClassName(r) : ""}`}
              >
                {cols.map((c) => {
                  return (
                    <td
                      key={c.key}
                      style={estiloLarg(c)}
                      className={`${c.quebra ? "whitespace-normal" : "truncate"} px-3 py-2 ${c.mono ? "font-mono text-[12px] text-foreground/80" : ""} ${
                        c.tabular ? "tabular-nums" : ""
                      } ${
                        c.align === "right"
                          ? "text-right font-mono tabular-nums"
                          : c.align === "center"
                            ? "text-center"
                            : ""
                      }`}
                      title={c.render ? undefined : String(r[c.key] ?? "")}
                    >
                      {c.render ? c.render(r) : String(r[c.key] ?? "") || "—"}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {botPad > 0 && (
            <tr aria-hidden style={{ height: botPad }}>
              <td colSpan={cols.length} />
            </tr>
          )}
        </tbody>
        {cols.some((c) => c.footer != null) && (
          <tfoot
            className={`sticky bottom-0 z-10 ${footerClassName ?? "bg-[oklch(0.17_0.02_220)]"}`}
          >
            <tr>
              {cols.map((c) => (
                <td
                  key={c.key}
                  className={`truncate px-3 py-2 font-semibold ${
                    c.align === "right"
                      ? "text-right tabular-nums"
                      : c.align === "center"
                        ? "text-center"
                        : ""
                  }`}
                >
                  {c.footer}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
