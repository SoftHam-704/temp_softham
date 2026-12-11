/**
 * Extração local e determinística da camada de texto de um PDF.
 *
 * Esta peça é deliberadamente interna: não recebe HTTP, não persiste arquivo,
 * não chama modelo e não conhece `pedidos`/`itens_ped`. É a primeira fronteira
 * da Fase 1 do war game `importacao-pedidos-pdf`.
 *
 * Um PDF sem texto não é "pior extraído": é outro tipo de documento, que
 * exigiria OCR e reabre PDF-D-01/PDF-D-02. A resposta precisa parar ali.
 */
/* ⚠️ IMPORT DINÂMICO, e isto NÃO é estilo — é o que faz o backend subir.
   `pdfjs-dist` é ESM PURO; este backend compila para CommonJS
   (`tsconfig.json: "module": "commonjs"`). Um `import` estático vira
   `require()` no build, e `require()` de módulo ESM lança ERR_REQUIRE_ESM.

   Como o erro passou pelos testes: em desenvolvimento roda `tsx`, que resolve
   ESM sem reclamar, e o vitest idem. Só o BUILD de produção expõe — e expôs do
   pior jeito, derrubando o backend inteiro no boot (deploy de 2026-08-26,
   revertido pelo rollback automático).

   A CURA: `"module": "node16"` no tsconfig, que PRESERVA `await import()` em
   vez de reescrevê-lo como `require()`. O emit continua CommonJS (o
   package.json não tem `"type": "module"`), então nada mais no backend muda.
   O custo é uma chamada assíncrona no primeiro uso — irrelevante numa rota de
   upload.

   O tipo vem por `import type`, que é APAGADO na compilação e não gera
   require: dá tipagem sem custo de runtime. */
import type { getDocument as GetDocumentTipo } from "pdfjs-dist/legacy/build/pdf.mjs" with {
  "resolution-mode": "import",
};

let getDocumentCache: typeof GetDocumentTipo | null = null;

/** Carrega o pdfjs uma vez e reaproveita — o módulo é grande, importar por
 *  requisição seria desperdício. */
async function carregarGetDocument(): Promise<typeof GetDocumentTipo> {
  if (!getDocumentCache) {
    /* Import dinâmico DE VERDADE — preservado no build graças a
       `"module": "node16"` no tsconfig. Com o antigo `"commonjs"`, o TS
       reescrevia até isto como `require()`, e `require()` de ESM lança
       ERR_REQUIRE_ESM: foi o que derrubou o backend no boot em 2026-08-26
       (deploy revertido pelo rollback automático).

       `pdfjs-dist` é ESM puro e não tem versão CJS. O teste
       `test/build-commonjs.test.ts` guarda esta linha inspecionando o `dist/`
       E executando o código compilado. */
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    getDocumentCache = pdfjs.getDocument;
  }
  return getDocumentCache;
}

export type PaginaPdfExtraida = Readonly<{
  numero: number;
  texto: string;
}>;

export type PdfDigitalExtraido = Readonly<{
  paginas: readonly PaginaPdfExtraida[];
  caracteres: number;
}>;

export type FalhaExtracaoPdf = Readonly<{
  ok: false;
  codigo: "ARQUIVO_NAO_PDF" | "PDF_ILEGIVEL" | "PDF_SEM_TEXTO";
  mensagem: string;
}>;

export type ResultadoExtracaoPdf =
  Readonly<{ ok: true; documento: PdfDigitalExtraido }> | FalhaExtracaoPdf;

/**
 * Fronteira única entre a extração paginada e um parser de layout. As páginas
 * continuam disponíveis para evidência; o parser recebe a sequência integral
 * na ordem do documento, sem cada chamador inventar sua própria concatenação.
 */
export function textoDoDocumento(documento: PdfDigitalExtraido): string {
  return documento.paginas.map((pagina) => pagina.texto).join("\n");
}

function parecePdf(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/**
 * Extrai somente texto já embutido. No Node, PDF.js usa worker local/fake
 * worker. Nenhuma decisão comercial é tomada aqui.
 */
export async function extrairPdfDigital(
  arquivo: Uint8Array,
): Promise<ResultadoExtracaoPdf> {
  if (!parecePdf(arquivo)) {
    return {
      ok: false,
      codigo: "ARQUIVO_NAO_PDF",
      mensagem: "Envie um PDF digital válido.",
    };
  }

  const getDocument = await carregarGetDocument();
  const tarefa = getDocument({
    data: new Uint8Array(arquivo),
    stopAtErrors: true,
  });

  try {
    const pdf = await tarefa.promise;
    const paginas: PaginaPdfExtraida[] = [];

    for (let numero = 1; numero <= pdf.numPages; numero += 1) {
      const pagina = await pdf.getPage(numero);
      const conteudo = await pagina.getTextContent();
      const texto = conteudo.items
        .flatMap((item) => ("str" in item && item.str.trim() ? [item.str] : []))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      paginas.push({ numero, texto });
    }

    const caracteres = paginas.reduce(
      (total, pagina) => total + pagina.texto.length,
      0,
    );
    if (caracteres === 0) {
      return {
        ok: false,
        codigo: "PDF_SEM_TEXTO",
        mensagem:
          "Este PDF não possui texto extraível. OCR não faz parte deste piloto.",
      };
    }

    return { ok: true, documento: { paginas, caracteres } };
  } catch {
    return {
      ok: false,
      codigo: "PDF_ILEGIVEL",
      mensagem: "Não foi possível ler este PDF digital.",
    };
  } finally {
    await tarefa.destroy();
  }
}
