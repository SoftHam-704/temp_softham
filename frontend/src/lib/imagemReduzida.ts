/* ============================================================
   imagemReduzida — a imagem escolhida pelo usuário vira um data URL PEQUENO antes de ir ao servidor (Raspa R1,
   30/11/2026). Regra do V1 para o logotipo da indústria (`IndustriasPage.tsx` handleLogoChange): caixa de 300 × 200,
   proporção mantida, centralizada sobre BRANCO, JPEG 0,85. Os 10 logotipos medidos no clone saíram com 5–13 KB.
   Ajuste do V2: tipo de arquivo conferido (PNG/JPEG/WebP; SVG e o resto são recusados — o servidor recusa também) e, se
   ainda passar do teto, a qualidade desce até caber; não cabendo, erro com frase (nunca envio em silêncio).
   ============================================================ */

export const TIPOS_IMAGEM_ACEITOS = ["image/png", "image/jpeg", "image/webp"] as const;
/** teto do data URL (o servidor aceita até 90 mil caracteres — `suppliers.controller.ts` FOR_LOGOTIPO_MAX) */
export const TETO_IMAGEM_REDUZIDA = 85_000;

/** Tamanho dentro da caixa, sem deformar e sem ampliar além da caixa. */
export function caberNaCaixa(
  w: number,
  h: number,
  maxW: number,
  maxH: number,
): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const r = Math.min(maxW / w, maxH / h);
  return { w: Math.round(w * r), h: Math.round(h * r) };
}

export class ErroImagem extends Error {}

function carregar(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => falha(new ErroImagem("Não foi possível ler esta imagem."));
    img.src = src;
  });
}

/** Arquivo → data URL JPEG na caixa `largura × altura` (fundo branco). Lança `ErroImagem` com a frase para a tela. */
export async function reduzirImagem(arquivo: File, largura = 300, altura = 200): Promise<string> {
  if (!(TIPOS_IMAGEM_ACEITOS as readonly string[]).includes(arquivo.type))
    throw new ErroImagem("Envie uma imagem PNG, JPEG ou WebP.");
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await carregar(url);
    const alvo = caberNaCaixa(img.naturalWidth, img.naturalHeight, largura, altura);
    if (alvo.w === 0) throw new ErroImagem("Imagem vazia.");
    const cv = document.createElement("canvas");
    cv.width = largura;
    cv.height = altura;
    const ctx = cv.getContext("2d");
    if (!ctx) throw new ErroImagem("O navegador não conseguiu preparar a imagem.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, largura, altura);
    ctx.drawImage(img, (largura - alvo.w) / 2, (altura - alvo.h) / 2, alvo.w, alvo.h);
    for (const q of [0.85, 0.7, 0.5]) {
      const jpg = cv.toDataURL("image/jpeg", q);
      if (jpg.length <= TETO_IMAGEM_REDUZIDA) return jpg;
    }
    throw new ErroImagem("A imagem continua grande demais mesmo reduzida.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
