import * as React from "react";
import { Info } from "lucide-react";
import "./fin-raiz.css";
import { partirTitulo, pontosDoGlobo, pontosMeioTom } from "./finLogica";

/* ============================================================
   FinKit — componentes base da identidade do Financeiro (aditivos).
   Estilo em fin-raiz.css (tokens --fin-* escopados em `.fin-raiz`); docs/TEMA-FINANCEIRO.md.
   Todo componente precisa estar DENTRO de um <FinRaiz>.
   ============================================================ */

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** Escopo da identidade. Envolve a janela inteira (hoje o Dashboard; fases 3 e 4: as demais). `papel` = modo claro. */
export function FinRaiz({
  papel,
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { papel?: boolean }) {
  return (
    <div {...rest} className={cx("fin-raiz", papel && "fin-papel", className)}>
      {children}
    </div>
  );
}

/** Cartão escuro: borda de 1px, raio 14px. `papel` = bloco branco de contraste. `as="button"` para cartão clicável. */
export function FinCard({
  papel,
  sobe,
  className,
  as = "div",
  children,
  ...rest
}: React.HTMLAttributes<HTMLElement> & {
  papel?: boolean;
  /** entrada suave (opacity+transform, 320ms) */
  sobe?: boolean;
  as?: "div" | "section" | "button";
  type?: "button";
}) {
  const Tag = as as React.ElementType;
  return (
    <Tag
      {...rest}
      className={cx("fin-card", papel && "fin-papel", sobe && "fin-card--sobe", className)}
    >
      {children}
    </Tag>
  );
}

/** Pílula: contorno claro sobre escuro; `ativa` (aria-pressed) ou `cheia` = preenchida em teal; `petroleo` = preenchida petróleo. */
export function FinPill({
  ativa,
  cheia,
  petroleo,
  compacta,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  ativa?: boolean;
  cheia?: boolean;
  petroleo?: boolean;
  compacta?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      aria-pressed={ativa === undefined ? undefined : ativa}
      className={cx(
        "fin-pill",
        cheia && "fin-pill--cheia",
        petroleo && "fin-pill--petroleo",
        compacta && "fin-pill--compacta",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Micro-rótulo: caixa alta, espaçado, 12px. */
export function FinRotulo({ className, children, ...rest }: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...rest} className={cx("fin-rotulo", className)}>
      {children}
    </span>
  );
}

/** ⓘ com a frase de produto de um número (ex.: saldo em aberto). Foca por teclado, abre no hover/foco; o texto também
 *  vai no `aria-label` (leitor de tela). `abre` = para onde a dica se estende a partir do ícone. */
export function FinInfo({
  texto,
  abre = "dir",
  aberto,
}: {
  texto: string;
  abre?: "dir" | "esq";
  /** só para prova/captura: mantém a dica aberta */
  aberto?: boolean;
}) {
  return (
    <span
      className={cx("fin-info", abre === "dir" ? "fin-info--dir" : "fin-info--esq")}
      tabIndex={0}
      role="note"
      aria-label={texto}
      data-aberto={aberto ? "true" : undefined}
    >
      <Info className="h-3.5 w-3.5" aria-hidden />
      <span className="fin-info__dica" aria-hidden>
        {texto}
      </span>
    </span>
  );
}

/** Título em CAIXA ALTA com a palavra-chave em negrito: `"Em aberto por *centro de custo*"`. */
export function FinTitulo({
  texto,
  as: Tag = "h2",
  teal,
  className,
  ...rest
}: Omit<React.HTMLAttributes<HTMLHeadingElement>, "children"> & {
  texto: string;
  as?: "h1" | "h2" | "h3" | "span";
  /** palavra-chave em névoa teal (hero) */
  teal?: boolean;
}) {
  return (
    <Tag {...rest} className={cx("fin-titulo", teal && "fin-titulo--teal", className)}>
      {partirTitulo(texto).map((p, i) => (p.forte ? <b key={i}>{p.texto}</b> : p.texto))}
    </Tag>
  );
}

/** Cruz fina "+" e traço curto "—" sob legendas. */
export function FinCruz({
  tipo = "cruz",
  className,
}: {
  tipo?: "cruz" | "traco";
  className?: string;
}) {
  return tipo === "cruz" ? (
    <span className={cx("fin-cruz", className)} aria-hidden>
      +
    </span>
  ) : (
    <span className={cx("fin-traco", className)} aria-hidden />
  );
}

/* ————————————————— texturas (SVG estático, sem imagem) ————————————————— */

/** Grade de pontos (dot-matrix) com uma cruz "+" a cada 4 pontos; a máscara que a desvanece está no CSS. */
export function FinPontos({ className }: { className?: string }) {
  const id = React.useId().replace(/:/g, "");
  return (
    <svg className={className} width="100%" height="100%" aria-hidden focusable="false">
      <defs>
        <pattern id={`${id}-p`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.9" fill="var(--fin-prata)" />
        </pattern>
        <pattern id={`${id}-c`} width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M26 20v12M20 26h12" stroke="var(--fin-nevoa)" strokeWidth="1" fill="none" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id}-p)`} />
      <rect width="100%" height="100%" fill={`url(#${id}-c)`} />
    </svg>
  );
}

/** Meio-tom (halftone) em degradê: pontos crescem de cima para baixo. */
export function FinMeioTom({
  colunas = 22,
  linhas = 7,
  passo = 8,
  className,
}: {
  colunas?: number;
  linhas?: number;
  passo?: number;
  className?: string;
}) {
  const pts = React.useMemo(
    () => pontosMeioTom(colunas, linhas, passo, passo * 0.46),
    [colunas, linhas, passo],
  );
  return (
    <svg
      className={className}
      viewBox={`0 0 ${colunas * passo + passo} ${linhas * passo}`}
      preserveAspectRatio="xMidYMax slice"
      width="100%"
      height="100%"
      aria-hidden
      focusable="false"
    >
      {pts.map((p, i) => (
        <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill="var(--fin-nevoa)" />
      ))}
    </svg>
  );
}

/** Globo de pontos com anéis de órbita. ESTÁTICO; os anéis só giram com <html data-efeitos="on"> (classe fin-anim-orbit). */
export function FinGlobo({ className }: { className?: string }) {
  const pts = React.useMemo(() => pontosDoGlobo(420), []);
  return (
    <svg
      className={className}
      viewBox="-1.5 -1.5 3 3"
      width="100%"
      height="100%"
      aria-hidden
      focusable="false"
    >
      <circle r="1.04" fill="var(--fin-preto)" opacity="0.55" />
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="var(--fin-nevoa)" opacity={p.o} />
      ))}
      <g className="fin-anim-orbit" fill="none" strokeWidth="0.012">
        <ellipse
          rx="1.38"
          ry="0.42"
          transform="rotate(-22)"
          stroke="var(--fin-teal-vivo)"
          opacity="0.8"
        />
        <ellipse
          rx="1.22"
          ry="0.3"
          transform="rotate(18)"
          stroke="var(--fin-nevoa)"
          opacity="0.55"
        />
        <ellipse
          rx="1.12"
          ry="1.12"
          stroke="var(--fin-prata)"
          opacity="0.3"
          strokeDasharray="0.02 0.05"
        />
        <circle cx="1.31" cy="-0.5" r="0.035" fill="var(--fin-teal-vivo)" stroke="none" />
      </g>
    </svg>
  );
}

/** Cabeçalho com textura: degradê névoa→petróleo, pontos+cruz à esquerda, meio-tom embaixo, globo à direita, fio de luz.
 *  `compacto` (telas densas, altura ~64px): só pontos discretos e o fio de luz; sem globo nem meio-tom. */
export function FinHero({
  className,
  compacto,
  children,
}: {
  className?: string;
  compacto?: boolean;
  children: React.ReactNode;
}) {
  return (
    <header className={cx("fin-hero", compacto && "fin-hero--compacto", className)}>
      <FinPontos className="fin-hero__tex fin-hero__tex--pontos" />
      {!compacto && <FinMeioTom className="fin-hero__tex fin-hero__tex--meio-tom" />}
      {!compacto && <FinGlobo className="fin-hero__tex fin-hero__tex--globo" />}
      <div className="fin-hero__feixe" aria-hidden />
      <div className="fin-hero__conteudo">{children}</div>
    </header>
  );
}

/** Estado vazio com textura (grade de pontos e cruz). */
export function FinVazio({
  titulo,
  texto,
  className,
}: {
  titulo: string;
  texto?: string;
  className?: string;
}) {
  return (
    <div className={cx("fin-vazio", className)}>
      <FinCruz />
      <div className="text-[13px] font-semibold">{titulo}</div>
      {texto && <div className="fin-t2 text-[12px]">{texto}</div>}
    </div>
  );
}
