/* ══════════════════════════════════════════════════════════════════════════
   GEOMETRIA DA JANELA — adotada do cockpit do Clínicas (Hamilton, 2026-08-05:
   *"dê uma olhadinha como ajustamos automaticamente o tamanho dos MDI lá no
   sistema Clínicas"*), com os números MEDIDOS aqui.

   O que veio de lá (`Clinicas/apps/web/src/workspace.ts`, `geometriaJanela`):
   a área útil é o viewport MENOS o chrome real, e a janela nunca ultrapassa
   essa área menos um respiro. Nada de número mágico.

   🔴 O QUE ISSO CONSERTA (medido em 2026-08-05, no piso oficial 1366×768 —
   Hamilton: *"o limite de tolerância será 1366×768; quem tiver tela menor vai
   comprar uma nova"*):

   ① **`vh - 160` desperdiçava 81px.** O chrome real, medido no navegador, é
      **header 49px + taskbar 30px = 79px**. Reservávamos 160 — mais que o
      dobro. Numa tela de 768 isso é **10,5% da altura jogada fora**, e é
      justamente onde ela mais falta.

   ② **A cascata podia empurrar janela pra fora.** O passo era
      `(n % 8) * 28` somado a um `y` que já era `Math.max(96, …)` — até 196px
      de deslocamento, sem nenhum teto contra a borda inferior. Agora a
      cascata só usa a FOLGA QUE EXISTE: sem folga, as janelas nascem
      centradas e empilhadas, que é feio e correto, em vez de bonito e fora
      da tela.

   O que NÃO veio do Clínicas: lá o tamanho é 100% proporcional (`0.84 × área`)
   porque só existem dois perfis de janela. Aqui os 28 `defaultSize` do
   registry carregam intenção real — uma ficha de catálogo não quer o tamanho
   da tabela de preços. Então o desejado é RESPEITADO; a área só impõe o teto.
   ══════════════════════════════════════════════════════════════════════════ */

/** Chrome medido no navegador, não estimado. Se o header ou a taskbar mudarem
 *  de altura, estes dois números mudam junto — e são os únicos dois lugares. */
export const HEADER_H = 49;
export const DOCK_H = 30;
/** Respiro entre a janela e as bordas da área — o mesmo do Clínicas. */
const RESPIRO = 24;
export const MARGEM = 12;
/** Piso de usabilidade: abaixo disso a janela não serve pra nada. */
const MIN_W = 460;
const MIN_H = 340;

export function geometriaJanela(
  vw: number,
  vh: number,
  desejado: { w: number; h: number },
  indice: number,
  /** Largura reservada à esquerda pelo menu lateral (variável CSS `--sb-w`). */
  esquerda = 0,
): { w: number; h: number; x: number; y: number } {
  const areaW = Math.max(MIN_W, vw - esquerda);
  const areaH = Math.max(MIN_H, vh - HEADER_H - DOCK_H);

  // O desejado manda, a área impõe o teto, o piso impede o inútil.
  const w = Math.round(Math.min(Math.max(desejado.w, MIN_W), Math.max(MIN_W, areaW - RESPIRO)));
  const h = Math.round(Math.min(Math.max(desejado.h, MIN_H), Math.max(MIN_H, areaH - RESPIRO)));

  const baseX = Math.max(MARGEM, Math.round((areaW - w) / 2));
  const baseY = HEADER_H + Math.max(MARGEM, Math.round((areaH - h) / 2));

  // A cascata NUNCA passa da borda: ela consome só a folga que sobrou.
  const folgaX = Math.max(0, areaW - MARGEM - (baseX + w));
  const folgaY = Math.max(0, HEADER_H + areaH - MARGEM - (baseY + h));
  const passo = (indice % 8) * 26;

  return {
    w,
    h,
    x: esquerda + baseX + Math.min(passo, folgaX),
    y: baseY + Math.min(passo, folgaY),
  };
}

/** Um retângulo de tela (o que `getBoundingClientRect` devolve). */
export interface Retangulo {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** O vão entre o fim do conteúdo e o topo do chip da barra de tarefas (o chip já tem sombra própria; o corpo da janela
 *  ainda tem o seu respiro interno). Um terço da `MARGEM`. */
export const RESPIRO_SOB_O_CHIP = MARGEM / 3;

/**
 * Quanto do FUNDO de uma caixa (o conteúdo de uma janela) fica POR BAIXO do chip flutuante da barra de tarefas
 * (`MdiTaskbar`, «⌘M · janelas»), mais o respiro (`RESPIRO_SOB_O_CHIP`): é o espaço que a janela reserva embaixo para
 * nenhum conteúdo ficar escondido por ele. MEDIDO (os dois retângulos reais), nunca número mágico: a janela não
 * maximizada que termina acima do chip, ou que não cruza a faixa dele na horizontal, reserva 0.
 */
export function reservaSobOChip(caixa: Retangulo, chip: Retangulo | null): number {
  if (!chip) return 0;
  const cruzaNaHorizontal = Math.min(caixa.right, chip.right) - Math.max(caixa.left, chip.left) > 0;
  if (!cruzaNaHorizontal || chip.top >= caixa.bottom || chip.bottom <= caixa.top) return 0;
  return Math.ceil(caixa.bottom - chip.top + RESPIRO_SOB_O_CHIP);
}

/**
 * Janela maximizada: ocupa a área útil inteira — à direita do menu lateral (`--sb-w`), abaixo do header e acima
 * da barra de tarefas. Antes ela começava em x = MARGEM e passava POR BAIXO do trilho de 64px (título cortado).
 */
export function geometriaMaximizada(
  vw: number,
  vh: number,
  /** Largura reservada à esquerda pelo menu lateral (variável CSS `--sb-w`). */
  esquerda = 0,
): { w: number; h: number; x: number; y: number } {
  return {
    x: esquerda + MARGEM,
    y: HEADER_H + MARGEM,
    w: Math.max(MIN_W, vw - esquerda - MARGEM * 2),
    h: Math.max(MIN_H, vh - HEADER_H - DOCK_H - MARGEM * 2),
  };
}

/* ══════════════════════════════════════════════════════════════════════════
   GEOMETRIA LEMBRADA (F10, 29/11/2026 — Hamilton: «deixe o formulário adaptável e que o próprio usuário possa ajustar
   o tamanho»). A janela que declara `lembrarGeometria` guarda o tamanho e a posição que o usuário deixou (e se estava
   maximizada) por CHAVE DA JANELA no localStorage; ao reabrir, volta assim — re-encaixada na tela de AGORA (a tela pode
   ter mudado desde então: o que não cabe é cortado na área útil, nunca abaixo do mínimo da janela).
   ══════════════════════════════════════════════════════════════════════════ */

/** O que se guarda: o retângulo «restaurado» e se a janela ficou maximizada. */
export interface GeometriaGuardada {
  x: number;
  y: number;
  w: number;
  h: number;
  max: boolean;
}

/** A chave do localStorage de uma janela (subir a versão = esquecer o que foi guardado). */
export const chaveGeometria = (janela: string, versao = 1) => `mdi:geom:${janela}:v${versao}`;

/** Lê o que foi guardado; qualquer coisa fora do formato (texto velho, número inválido) = nada guardado. */
export function lerGeometria(bruto: string | null | undefined): GeometriaGuardada | null {
  if (!bruto) return null;
  try {
    const g = JSON.parse(bruto) as Partial<GeometriaGuardada>;
    const nums = [g.x, g.y, g.w, g.h];
    if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    if ((g.w as number) <= 0 || (g.h as number) <= 0) return null;
    return { x: g.x as number, y: g.y as number, w: g.w as number, h: g.h as number, max: !!g.max };
  } catch {
    return null;
  }
}

/**
 * O retângulo guardado, re-encaixado na área útil de agora: a largura e a altura ficam entre o `minimo` da janela e a
 * área (menos as margens) e a janela inteira fica dentro da área (à direita do menu lateral, entre o header e a barra de
 * tarefas). Se a área for menor que o mínimo, vale o mínimo (a janela não encolhe abaixo do que ela precisa).
 */
export function geometriaLembrada(
  vw: number,
  vh: number,
  salvo: Pick<GeometriaGuardada, "x" | "y" | "w" | "h">,
  esquerda = 0,
  minimo: { w: number; h: number } = { w: MIN_W, h: MIN_H },
): { w: number; h: number; x: number; y: number } {
  const areaW = vw - esquerda - MARGEM * 2;
  const areaH = vh - HEADER_H - DOCK_H - MARGEM * 2;
  const w = Math.round(Math.max(minimo.w, Math.min(salvo.w, areaW)));
  const h = Math.round(Math.max(minimo.h, Math.min(salvo.h, areaH)));
  const xMin = esquerda + MARGEM;
  const yMin = HEADER_H + MARGEM;
  const x = Math.round(Math.max(xMin, Math.min(salvo.x, vw - MARGEM - w)));
  const y = Math.round(Math.max(yMin, Math.min(salvo.y, HEADER_H + MARGEM + areaH - h)));
  return { w, h, x, y };
}
