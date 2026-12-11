/**
 * REDUÇÃO DE LOGOTIPO em memória (F10e-1, ajuste 6 aprovado em 23/11/2026): logotipo acima do limite é reduzido ao
 * tamanho de impressão em vez de omitido. NADA é gravado (banco, ficha): é só o que entra no PDF.
 *
 * Sem dependência nativa: `pngjs` (MIT) e `jpeg-js` (BSD-3), ambas JavaScript puro. Redução por média de caixa (suficiente
 * para logotipo) mantendo proporção; PNG continua PNG (transparência preservada), JPEG continua JPEG. Imagem corrompida,
 * enorme demais ou que mesmo reduzida não cabe = `null` (o documento sai sem logo e com aviso).
 */
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";

/** Tamanho de impressão do logotipo é ~120×46 pt; 480×184 px dá ~290 dpi. */
const MAX_LARGURA = 480;
const MAX_ALTURA = 184;
/** Imagem de origem acima disto (pixels) nem é decodificada: protege a memória do servidor (RGBA = 4 bytes por pixel). */
const MAX_PIXELS = 25_000_000;
/** Parâmetros da redução: entram no código de conferência (mudar o algoritmo muda o documento). */
export const VERSAO_REDUCAO = `v1-${MAX_LARGURA}x${MAX_ALTURA}-q80`;

interface Raster {
  w: number;
  h: number;
  data: Uint8Array;
}

function reduzirRaster(r: Raster, fator: number): Raster {
  const escala = Math.min(
    1,
    (MAX_LARGURA * fator) / r.w,
    (MAX_ALTURA * fator) / r.h,
  );
  if (escala >= 1) return r;
  const w = Math.max(1, Math.round(r.w * escala));
  const h = Math.max(1, Math.round(r.h * escala));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * r.h) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * r.h) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * r.w) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * r.w) / w));
      let rs = 0;
      let gs = 0;
      let bs = 0;
      let as = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * r.w + xx) * 4;
          const a = r.data[i + 3]!;
          // média ponderada pela opacidade: borda transparente não "suja" a cor
          rs += r.data[i]! * a;
          gs += r.data[i + 1]! * a;
          bs += r.data[i + 2]! * a;
          as += a;
          n++;
        }
      }
      const o = (y * w + x) * 4;
      if (as > 0) {
        out[o] = Math.round(rs / as);
        out[o + 1] = Math.round(gs / as);
        out[o + 2] = Math.round(bs / as);
      }
      out[o + 3] = Math.round(as / n);
    }
  }
  return { w, h, data: out };
}

/**
 * `dataUri` (PNG ou JPEG em base64) -> data URI menor, com no máximo `limite` caracteres; `null` se não for possível.
 * Tenta três reduções sucessivas (tamanho de impressão, 70% e 45%) antes de desistir.
 */
export function reduzirLogotipo(
  dataUri: string,
  limite: number,
): string | null {
  try {
    const b = bytesDe(dataUri);
    if (!b) return null;
    const png = b.png;
    // teto de pixels pelo CABEÇALHO, antes de decodificar
    const dim = dimensoesDaImagem(b.bytes, png);
    if (!dim || dim.w < 1 || dim.h < 1 || dim.w * dim.h > MAX_PIXELS)
      return null;
    const origem = decodificar(b.bytes, png);
    for (const fator of [1, 0.7, 0.45]) {
      const r = reduzirRaster(origem, fator);
      let saida: Buffer;
      if (png) {
        const p = new PNG({ width: r.w, height: r.h });
        p.data = Buffer.from(r.data);
        saida = PNG.sync.write(p, { colorType: 6 });
      } else {
        saida = Buffer.from(
          jpeg.encode({ width: r.w, height: r.h, data: r.data }, 80).data,
        );
      }
      const uri = `data:image/${png ? "png" : "jpeg"};base64,${saida.toString("base64")}`;
      if (uri.length <= limite) return uri;
    }
    return null;
  } catch {
    return null;
  }
}

/** Bytes do base64 de um data URI de PNG/JPEG, ou `null` se o formato não é esse. */
function bytesDe(dataUri: string): { bytes: Buffer; png: boolean } | null {
  const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(
    dataUri.trim(),
  );
  if (!m) return null;
  return {
    bytes: Buffer.from(m[2]!.replace(/\s/g, ""), "base64"),
    png: m[1] === "png",
  };
}

/**
 * Largura e altura lidas SÓ do cabeçalho (PNG: IHDR nos bytes 16-23; JPEG: marcador SOFn), sem decodificar: é isto que
 * permite recusar uma imagem de 6000×6000 antes de ela custar 144 MB de memória.
 */
export function dimensoesDaImagem(
  bytes: Buffer,
  png: boolean,
): { w: number; h: number } | null {
  if (png) {
    if (bytes.length < 24 || bytes.toString("latin1", 12, 16) !== "IHDR")
      return null;
    return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
  }
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marcador = bytes[i + 1]!;
    if (marcador === 0xff) {
      i++;
      continue;
    }
    if (
      marcador === 0xd8 ||
      (marcador >= 0xd0 && marcador <= 0xd7) ||
      marcador === 0x01
    ) {
      i += 2;
      continue;
    }
    const tam = bytes.readUInt16BE(i + 2);
    const sof =
      marcador >= 0xc0 &&
      marcador <= 0xcf &&
      marcador !== 0xc4 &&
      marcador !== 0xc8 &&
      marcador !== 0xcc;
    if (sof)
      return { h: bytes.readUInt16BE(i + 5), w: bytes.readUInt16BE(i + 7) };
    i += 2 + tam;
  }
  return null;
}

function decodificar(bytes: Buffer, png: boolean): Raster {
  if (png) {
    const l = PNG.sync.read(bytes);
    return { w: l.width, h: l.height, data: l.data };
  }
  const j = jpeg.decode(bytes, {
    useTArray: true,
    formatAsRGBA: true,
    maxMemoryUsageInMB: 128,
    maxResolutionInMP: 25,
  });
  return { w: j.width, h: j.height, data: j.data as Uint8Array };
}

/**
 * A imagem é PNG/JPEG de verdade? Confere o tamanho (teto de 25 megapixels, pelo cabeçalho) e DECODIFICA por inteiro:
 * assinatura válida com corpo corrompido não passa (o `pdfkit` derrubaria o PDF inteiro com ela).
 */
export function logotipoDecodifica(dataUri: string): boolean {
  try {
    const b = bytesDe(dataUri);
    if (!b) return false;
    const dim = dimensoesDaImagem(b.bytes, b.png);
    if (!dim || dim.w < 1 || dim.h < 1 || dim.w * dim.h > MAX_PIXELS)
      return false;
    const r = decodificar(b.bytes, b.png);
    return r.w === dim.w && r.h === dim.h;
  } catch {
    return false;
  }
}

/* ================= cache pequeno de resultado (N7) =================
   O logotipo da empresa é o MESMO em todo pedido: validar (decodificar até 25 MP) e reduzir a cada documento seria jogar
   CPU fora. Chave = SHA-256 do data URI de ORIGEM; guarda só o RESULTADO (booleano ou a imagem já reduzida, ≤ 150 mil
   caracteres), no máximo 16 entradas por tipo (sai a MENOS usada recentemente). Mudou o logo na ficha = outro hash = refaz. */
const CAPACIDADE = 16; // o lab tem 10 indústrias com logo, mais o da empresa
export class Memo<V> {
  private readonly mapa = new Map<string, V>();
  acertos = 0;
  faltas = 0;
  obter(chave: string, calcula: () => V): V {
    if (this.mapa.has(chave)) {
      this.acertos++;
      // LRU de verdade: o acerto RENOVA a entrada (vai para o fim da ordem de inserção)
      const v = this.mapa.get(chave)!;
      this.mapa.delete(chave);
      this.mapa.set(chave, v);
      return v;
    }
    this.faltas++;
    const v = calcula();
    if (this.mapa.size >= this.capacidade)
      this.mapa.delete(this.mapa.keys().next().value!);
    this.mapa.set(chave, v);
    return v;
  }
  tem(chave: string): boolean {
    return this.mapa.has(chave);
  }
  constructor(readonly capacidade: number = CAPACIDADE) {}
  limpar(): void {
    this.mapa.clear();
    this.acertos = 0;
    this.faltas = 0;
  }
}
const memoValidacao = new Memo<boolean>();
const memoReducao = new Memo<string | null>();
const chaveDe = (uri: string, extra = ""): string =>
  createHash("sha256").update(uri.trim()).update(extra).digest("hex");

/** Mesma validação de `logotipoDecodifica`, lembrando o resultado por hash do logo de origem. */
export const logotipoDecodificaEmCache = (uri: string): boolean =>
  memoValidacao.obter(chaveDe(uri), () => logotipoDecodifica(uri));

/** Mesma redução de `reduzirLogotipo`, lembrando o resultado por hash do logo de origem (e pelo limite). */
export const reduzirLogotipoEmCache = (
  uri: string,
  limite: number,
): string | null =>
  memoReducao.obter(chaveDe(uri, `|${limite}|${VERSAO_REDUCAO}`), () =>
    reduzirLogotipo(uri, limite),
  );

export const estatisticasDoCacheDeLogo = (): {
  validacao: { acertos: number; faltas: number };
  reducao: { acertos: number; faltas: number };
} => ({
  validacao: { acertos: memoValidacao.acertos, faltas: memoValidacao.faltas },
  reducao: { acertos: memoReducao.acertos, faltas: memoReducao.faltas },
});

export const limparCacheDeLogo = (): void => {
  memoValidacao.limpar();
  memoReducao.limpar();
};
