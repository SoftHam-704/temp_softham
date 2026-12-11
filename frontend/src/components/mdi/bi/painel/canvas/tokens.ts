import type { FaixaDoKpi, Tone } from "../engine/types";

/**
 * Tokens da casca CANVAS. NÃO duplicam cores: cada um aponta para uma variável `--bi-*`, e essas apontam para os tokens do
 * tema base IRIS (F6, passo 6; ver `bi-painel.css` e docs/TEMA-BASE-IRIS.md), então mudar a paleta lá muda aqui. Servem a `style={{}}` e aos atributos SVG do Recharts (var() vale nos dois).
 *
 * REGRA DE COR (não negociável):
 *   queda   → vermelho   (--danger)
 *   alta    → esmeralda  (--ok)
 *   aviso   → âmbar      (--amber) — só aviso, nunca variação
 *   acento (--primary / --cyan; o teal do tema) → série principal e destaque. NUNCA significa queda.
 *   Os nomes `terracotta*` são herança do repone-bi (a cor era terracota até a F6); hoje valem o acento do tema. Use `acento`.
 */
export const T = {
  /* Superfícies */
  canvasBase: "var(--bi-canvas)",
  masterFrame: "var(--bi-frame)",
  painel: "var(--bi-panel)",
  card: "var(--bi-card)",
  cardAtivo: "var(--bi-card-active)",
  borda: "var(--bi-line)",

  /* Acentuações */
  acento: "var(--bi-primary)",
  acentoClaro: "var(--bi-cyan)",
  terracotta: "var(--bi-primary)",
  terracottaClaro: "var(--bi-cyan)",
  verdeClaro: "var(--bi-ok)",
  azulClaro: "var(--bi-sky)",
  ambarClaro: "var(--bi-amber)",
  vermelho: "var(--bi-destructive)",
  vermelhoClaro: "var(--bi-danger)",
  violeta: "var(--bi-violet)",

  /* Texto */
  branco: "var(--bi-foreground)",
  texto: "var(--bi-muted-foreground)",
  textoFraco: "var(--bi-soft-foreground)",

  /* Série comparativa (ano anterior) */
  serieAnterior: "var(--bi-steel)",
} as const;

/** Números de tabela e de gráfico: Inter com algarismos tabulares (o nome MONO é herança; ver `--bi-font-mono`). */
export const MONO = "var(--bi-font-mono)";
export const SANS = "var(--bi-font-sans)";
/** Dado técnico (código de produto): JetBrains Mono do tema. */
export const TECH = "var(--bi-font-tech)";
/** Títulos: Instrument Serif do tema nas palavras (só peso 400); números saem em Inter pela pilha `--font-display`. */
export const DISPLAY = "var(--bi-font-display)";

/** `cor` com `pct`% de opacidade, sobre o fundo (substitui os sufixos hexadecimais de alfa). */
export const mix = (cor: string, pct: number) => `color-mix(in oklab, ${cor} ${pct}%, transparent)`;

/** Fundo de um selo/aviso: a cor a 12% sobre a superfície. */
export const tinta = (cor: string) => mix(cor, 12);

/**
 * `Tone` do contrato real → cor desta casca. O motor escolhe o tom semântico; a paleta é decisão da interface.
 * `cyan` e `teal` são a série principal (terracota), como em `styles.css`.
 */
export const TONE: Record<Tone, string> = {
  cyan: "var(--bi-cyan)",
  teal: "var(--bi-teal)",
  amber: "var(--bi-amber)",
  ok: "var(--bi-ok)",
  violet: "var(--bi-violet)",
  orange: "var(--bi-orange)",
  danger: "var(--bi-danger)",
  muted: "var(--bi-steel)",
};

export type { Tone };

/** Faixa do KPI → cor: esmeralda, âmbar e vermelho. Terracota NUNCA é "ruim"; neutro é o texto esmaecido. */
export const COR_DA_FAIXA: Record<FaixaDoKpi["cor"], string> = {
  verde: "var(--bi-ok)",
  ambar: "var(--bi-amber)",
  vermelho: "var(--bi-danger)",
  neutro: "var(--bi-muted-foreground)",
};

/** Cor de uma variação: o sinal manda, não o gosto. */
export const corVariacao = (delta: number | null | undefined) => {
  if (delta === null || delta === undefined || delta === 0) return T.texto;
  return delta < 0 ? T.vermelhoClaro : T.verdeClaro;
};

/** Ranking de variação (F8a): alta verde e queda ≥ 10% vermelha; o resto (cinza) não tem entrada. Terracota nunca é "ruim". */
export const COR_DO_MOVIMENTO: Partial<Record<Tone, string>> = {
  ok: T.verdeClaro,
  danger: T.vermelhoClaro,
};
