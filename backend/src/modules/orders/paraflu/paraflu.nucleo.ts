/**
 * PARAFLU — NÚCLEO PURO da carga de faturamento (porte FIEL do V1, 01/12/2026).
 *
 * Decisão do Hamilton (01/12/2026): «sobre a LAG, siga fielmente o que existe no V1, pois é o que funciona hoje e não
 * devemos mudar isso». A LAG é a ÚNICA que usa a PARAFLU (R$ 49 mi em 2025): os números dela no V2 têm de sair IGUAIS aos
 * do V1. Por isso este arquivo reproduz, sem corrigir, as regras de `RepOne/backend/src/modules/portal/portal.controller.ts`
 * (`lerPlanilhaParaflu` :84-108, `parsePeriodoParaData` :111-118, `parafluPreviewHandler` :339-385 e o agrupamento do
 * `parafluImportHandler` :400-470): cabeçalho achado nas 15 primeiras linhas pela coluna «Documento»; teto de 80.000
 * linhas; agrupamento POR `Documento` (só o número, como o V1); período AA-MM → dia 1º; itens só com `Qtde Fat > 0`;
 * mesmo código na mesma nota soma; guarda de período inválido e de ano futuro.
 *
 * As diferenças em relação ao V1 são só de plumbing, sem efeito no resultado: tudo é puro (sem banco, sem disco).
 * As anomalias que o V1 tem e a LAG convive (notas com número repetido, devoluções ignoradas, produto fora do catálogo
 * derrubando a nota) estão medidas em `war-games/paraflu-faturamento/outputs/fases/F0-amostra-LAG.md`; NÃO são
 * corrigidas aqui por decisão do Hamilton.
 */
import * as XLSX from "xlsx";

export const PARAFLU_MAX_LINHAS = 80000;
const CHAVES_DOCUMENTO = ["Documento", "DOCUMENTO", "documento", "Doc", "NFe"];

export type LinhaDaPlanilha = Record<string, unknown>;

/** Lê a 1ª aba, localiza o cabeçalho REAL (pula banners tipo «Filtros aplicados») e devolve as linhas. */
export function lerPlanilhaParaflu(
  dados: Buffer | Uint8Array,
): LinhaDaPlanilha[] {
  const wb = XLSX.read(dados, { type: "buffer" });
  const nome = wb.SheetNames[0];
  const sheet = nome ? wb.Sheets[nome] : undefined;
  if (!sheet) throw new Error("Planilha sem aba legível.");
  // sem blankrows:false: o índice REAL da linha vira o `range`
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
  let headerRow = -1;
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const cells = (matrix[i] || []).map((c) => String(c ?? "").trim());
    if (cells.some((c) => CHAVES_DOCUMENTO.includes(c))) {
      headerRow = i;
      break;
    }
  }
  if (headerRow < 0) {
    throw new Error(
      'Não encontrei a coluna "Documento" no cabeçalho. Confira se é a planilha correta exportada do portal PARAFLU.',
    );
  }
  const rows = XLSX.utils.sheet_to_json<LinhaDaPlanilha>(sheet, {
    range: headerRow,
  });
  if (rows.length > PARAFLU_MAX_LINHAS) {
    throw new Error(
      `Planilha com ${rows.length} linhas — acima do limite de ${PARAFLU_MAX_LINHAS}. Exporte um intervalo menor e importe em partes.`,
    );
  }
  return rows;
}

/** «AA-MM» → ano, mês, dia 1º; `null` se inválido (NUNCA cai na data de hoje). */
export function parsePeriodo(
  periodo: unknown,
): { ano: number; mes: number; iso: string } | null {
  const m = /^(\d{2})-(\d{2})$/.exec(String(periodo ?? "").trim());
  if (!m) return null;
  const yy = parseInt(m[1]!, 10);
  const mm = parseInt(m[2]!, 10);
  if (mm < 1 || mm > 12) return null;
  const ano = 2000 + yy;
  return { ano, mes: mm, iso: `${ano}-${String(mm).padStart(2, "0")}-01` };
}

const txt = (v: unknown): string => String(v ?? "").trim();
/** `parseFloat(x || 0)` do V1 (texto «1234,5» NÃO vira número: o V1 também não convertia). */
const num = (v: unknown): number => parseFloat(String(v || 0));

/* ------------------------------- prévia (V1 :339-385) ------------------------------- */

export interface NotaDaPrevia {
  documento: string;
  cnpj: string;
  pedidoCompra: string;
  periodo: string;
  dataPrevista: string | null;
  periodoValido: boolean;
  totalFat: number;
  qtdItens: number;
}

export interface PreviaParaflu {
  data: NotaDaPrevia[];
  totalRows: number;
  totalNFes: number;
  /** > 0 ⇒ a importação será bloqueada até a planilha ser corrigida */
  semPeriodo: number;
}

export function previaParaflu(rows: LinhaDaPlanilha[]): PreviaParaflu {
  const mapa = new Map<string, NotaDaPrevia>();
  for (const row of rows) {
    const doc = txt(row["Documento"] || row["DOCUMENTO"] || "");
    if (!doc) continue;
    let n = mapa.get(doc);
    if (!n) {
      const periodo = txt(row["Período"] || "");
      const p = parsePeriodo(periodo);
      n = {
        documento: doc,
        cnpj: txt(row["CNPJ"] || ""),
        pedidoCompra: txt(row["Pedido de compra"] || ""),
        periodo,
        dataPrevista: p ? p.iso : null,
        periodoValido: !!p,
        totalFat: 0,
        qtdItens: 0,
      };
      mapa.set(doc, n);
    }
    n.totalFat += num(row["R$ Fat"]);
    n.qtdItens++;
  }
  const data = [...mapa.values()];
  return {
    data,
    totalRows: rows.length,
    totalNFes: data.length,
    semPeriodo: data.filter((n) => !n.periodoValido).length,
  };
}

/* ------------------------- agrupamento da importação (V1 :400-470) ------------------------- */

export interface ItemDaNota {
  codigo: string;
  descricao: string;
  quantidade: number;
  valor: number;
  precoUnitario: number;
  qtdePend: number;
  rPend: number;
}

export interface NotaParaImportar {
  documento: string;
  cnpj: string;
  pedidoCompra: string;
  periodo: string;
  items: ItemDaNota[];
  totalFat: number;
  totalPend: number;
}

/** Primeiro valor presente (`!== undefined && !== null`) entre as grafias aceitas, como o `getCol` do V1. */
function col(row: LinhaDaPlanilha, ...chaves: string[]): unknown {
  for (const k of chaves) {
    const v = row[k];
    if (v !== undefined && v !== null) return v;
  }
  return null;
}

export interface AgrupamentoParaflu {
  notas: NotaParaImportar[];
  /** linhas sem `Documento` (o V1 conta e ignora) */
  ignoradas: number;
}

export function agruparParaImportar(
  rows: LinhaDaPlanilha[],
): AgrupamentoParaflu {
  const grupos = new Map<string, NotaParaImportar>();
  let ignoradas = 0;
  for (const row of rows) {
    const documento = txt(
      col(row, "Documento", "DOCUMENTO", "documento", "Doc", "NFe"),
    );
    if (!documento) {
      ignoradas++;
      continue;
    }
    const cnpj = txt(col(row, "CNPJ", "cnpj", "Cnpj"));
    const codProduto = txt(
      col(
        row,
        "Cód. Produto",
        "COD. PRODUTO",
        "Cod. Produto",
        "Código",
        "CODIGO",
        "codigo",
      ),
    );
    const descProduto = txt(
      col(
        row,
        "Descrição produto",
        "DESCRIÇÃO PRODUTO",
        "Descricao produto",
        "Descrição",
        "DESCRICAO",
      ),
    );
    const pedidoCompra = txt(
      col(
        row,
        "Pedido de compra",
        "PEDIDO DE COMPRA",
        "Pedido de Compra",
        "PedidoCompra",
      ),
    );
    const rFat = num(col(row, "R$ Fat", "R$ FAT", "Valor Fat", "ValorFat"));
    const qtdeFat = num(
      col(row, "Qtde Fat", "QTDE FAT", "Quantidade Fat", "QtdeFat"),
    );
    const rPend = num(col(row, "R$ Pend", "R$ PEND", "Valor Pend"));
    const qtdePend = num(col(row, "Qtde Pend", "QTDE PEND", "Quantidade Pend"));
    const periodo = txt(col(row, "Período", "PERÍODO", "Periodo", "PERIODO"));

    let g = grupos.get(documento);
    if (!g) {
      g = {
        documento,
        cnpj,
        pedidoCompra,
        periodo,
        items: [],
        totalFat: 0,
        totalPend: 0,
      };
      grupos.set(documento, g);
    }
    if (codProduto && qtdeFat > 0) {
      const ex = g.items.find((i) => i.codigo === codProduto);
      if (ex) {
        ex.quantidade += qtdeFat;
        ex.valor += rFat;
        ex.qtdePend += qtdePend;
        ex.rPend += rPend;
        ex.precoUnitario = ex.quantidade > 0 ? ex.valor / ex.quantidade : 0;
      } else {
        g.items.push({
          codigo: codProduto,
          descricao: descProduto,
          quantidade: qtdeFat,
          valor: rFat,
          precoUnitario: qtdeFat > 0 ? rFat / qtdeFat : 0,
          qtdePend,
          rPend,
        });
      }
      // totais recalculados dos itens consolidados (evita contar duplicata duas vezes)
      g.totalFat = g.items.reduce((s, i) => s + i.valor, 0);
      g.totalPend = g.items.reduce((s, i) => s + i.rPend, 0);
    }
    if (cnpj && !g.cnpj) g.cnpj = cnpj;
    if (pedidoCompra && !g.pedidoCompra) g.pedidoCompra = pedidoCompra;
  }
  return { notas: [...grupos.values()], ignoradas };
}

/* ------------------------------ guardas de data (V1 :456-486) ------------------------------ */

/**
 * Devolve a mensagem de recusa (a importação INTEIRA é abortada, atômica) ou `null`. `anoAtual` é injetável para teste.
 * 1) toda nota precisa de Período AA-MM válido; 2) «AA-MM» com AA = dia (ex.: «29-06») viraria o ano 2029 (incidente
 *    Paraflu de 27/06/2026): ano acima de `anoAtual + 1` aborta.
 */
export function recusaDePeriodo(
  notas: NotaParaImportar[],
  anoAtual: number,
): string | null {
  const sem = notas.filter((n) => !parsePeriodo(n.periodo));
  if (sem.length > 0) {
    const ex = sem
      .slice(0, 8)
      .map((n) => `${n.documento} (Período="${n.periodo || "—"}")`)
      .join(", ");
    return `Importação cancelada: ${sem.length} de ${notas.length} nota(s) sem Período válido (formato AA-MM). Nenhum pedido foi gravado, para não carimbar datas erradas. Corrija a coluna "Período" na planilha. Ex.: ${ex}`;
  }
  const limite = anoAtual + 1;
  const futuro = notas.filter(
    (n) => (parsePeriodo(n.periodo)?.ano ?? 0) > limite,
  );
  if (futuro.length > 0) {
    const ex = futuro
      .slice(0, 8)
      .map((n) => `${n.documento} (Período="${n.periodo}")`)
      .join(", ");
    return `Importação cancelada: ${futuro.length} nota(s) com Período em ano futuro improvável. O formato esperado é AA-MM (ano-mês), ex.: "26-06" = junho/2026. A planilha parece estar em DIA-mês (ex.: "29-06" = 29 de junho), o que jogaria o faturamento para o futuro. Corrija a coluna "Período" para AA-MM e reimporte. Ex.: ${ex}`;
  }
  return null;
}
