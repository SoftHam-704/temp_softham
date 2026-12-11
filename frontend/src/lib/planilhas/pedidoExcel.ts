import { baixarXlsx, neutralizarTexto } from "@/components/mdi/fin/finExcel";
import type { ExcelDoPedido, LinhaExcelDoPedido } from "@/lib/pedido/impressao";

/* ============================================================
   EXCEL DO PEDIDO (raspa R2, item 4) — o MESMO desenho do V1 (`RepOne/src/shared/utils/exportOrderToExcel.ts`): aba «Pedido»,
   A4 paisagem, Arial 8; linhas 1–7 de cabeçalho (:94-143); títulos na linha 8 em verde #008000 com texto amarelo (:147-161);
   colunas CODIGO · DESCRICAO · ITEM COMPLEMENTO · (vazia) · QTD · PREÇO BRUTO · PREÇO LIQUIDO · TOTAL LIQUIDO · IPI % ·
   UNIT. COM IPI · TOTAL COM IPI · ST % · UNIT COM IPI/ST; faixas de grupo mescladas A:M em #D4EDDA (:225-245); totais e
   «Observações:» (:310-331); arquivo `Pedido_{nº}_{cliente}.xlsx` (:344-345).
   «Incluir código interno (SAP)» (V1 `PrintOrderDialog.tsx:197-208`, marcado por padrão): ITEM COMPLEMENTO = complemento
   (o código do cliente/SAP), senão o código original; desmarcado = só o código original (:274-276).
   Os VALORES chegam PRONTOS do servidor como texto decimal (`GET /orders/:p/:i/impressao`, `excel`): aqui eles só viram
   número de CÉLULA com formato — nenhuma conta. Fica fora de `lib/pedido` de propósito: a lei da tela do pedido proíbe
   converter texto em número, e esta é a única fronteira onde a planilha exige número (e não faz conta com ele).
   ============================================================ */

const VERDE = "FF008000";
const AMARELO = "FFFFFF00";
const VERDE_CLARO = "FFD4EDDA";
const FMT_DINHEIRO = "#,##0.00";
const FMT_PCT = "0.00";

/** Texto decimal do servidor («1234.5») → número da célula; vazio/ilegível = célula vazia. Nunca soma nem arredonda. */
export function celulaNumerica(t: string | null | undefined): number | null {
  const s = String(t ?? "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** ITEM COMPLEMENTO como o V1 (`exportOrderToExcel.ts:274-276`). */
export function complementoDoItem(
  l: Extract<LinhaExcelDoPedido, { tipo: "item" }>,
  incluirSap: boolean,
): string {
  return incluirSap ? l.complemento || l.cod_original : l.cod_original;
}

/** Gera o .xlsx em memória (botão e testes). */
export async function gerarExcelDoPedido(
  x: ExcelDoPedido,
  incluirSap: boolean,
): Promise<ArrayBuffer> {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  wb.creator = "RepOne";
  wb.created = new Date();
  const ws = wb.addWorksheet("Pedido", {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  const t = (v: string) => neutralizarTexto(v ?? "");
  const c = x.cabecalho;
  const rotulo = (r: number, col: number, texto: string, valor: string) => {
    const a = ws.getCell(r, col);
    a.value = texto;
    a.font = { name: "Arial", size: 8, bold: true };
    const b = ws.getCell(r, col + 1);
    b.value = t(valor);
    b.font = { name: "Arial", size: 8 };
  };
  rotulo(1, 1, "Pedido Nº:", c.pedido);
  rotulo(1, 4, "OC do Cliente:", c.oc);
  rotulo(1, 7, "Data:", c.data);
  rotulo(2, 1, "Cliente:", c.cliente);
  rotulo(3, 1, "Endereço:", c.endereco);
  rotulo(3, 4, "Cidade/UF:", c.cidade_uf);
  rotulo(3, 7, "CEP:", c.cep);
  rotulo(4, 1, "CNPJ:", c.cnpj);
  rotulo(4, 4, "INSCRIÇÃO:", c.inscricao);
  rotulo(4, 7, "Telefone:", c.telefone);
  rotulo(5, 1, "Descontos:", c.descontos);
  rotulo(6, 1, "Condições:", c.condicoes);
  rotulo(7, 1, "Transportadora:", c.transportadora);
  rotulo(7, 4, "FRETE:", c.frete);

  const titulos = [
    "CODIGO",
    "DESCRICAO",
    "ITEM COMPLEMENTO",
    "",
    "QTD",
    "PREÇO BRUTO",
    "PREÇO LIQUIDO",
    "TOTAL LIQUIDO",
    "IPI %",
    "UNIT. COM IPI",
    "TOTAL COM IPI",
    "ST %",
    "UNIT COM IPI/ST",
  ];
  const cab = ws.getRow(8);
  titulos.forEach((tt, i) => {
    const cel = cab.getCell(i + 1);
    cel.value = tt;
    cel.font = { name: "Arial", size: 8, bold: true, color: { argb: AMARELO } };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE } };
    cel.alignment = { vertical: "middle", horizontal: i >= 4 ? "right" : "left" };
  });

  let r = 9;
  for (const l of x.linhas) {
    if (l.tipo === "item") {
      const row = ws.getRow(r);
      const nums: [number, string, string][] = [
        [5, l.qtd, "0"],
        [6, l.bruto, FMT_DINHEIRO],
        [7, l.liquido, FMT_DINHEIRO],
        [8, l.total_liquido, FMT_DINHEIRO],
        [9, l.ipi_pct, FMT_PCT],
        [10, l.unit_com_ipi, FMT_DINHEIRO],
        [11, l.total_com_ipi, FMT_DINHEIRO],
        [12, l.st_pct, FMT_PCT],
        [13, l.unit_com_imp, FMT_DINHEIRO],
      ];
      row.getCell(1).value = t(l.codigo);
      row.getCell(2).value = t(l.descricao);
      row.getCell(3).value = t(complementoDoItem(l, incluirSap));
      for (const [col, v, fmt] of nums) {
        const cel = row.getCell(col);
        cel.value = celulaNumerica(v);
        cel.numFmt = fmt === "0" ? (/\./.test(v) ? "0.###" : "0") : fmt;
        cel.alignment = { horizontal: "right" };
      }
      row.eachCell({ includeEmpty: true }, (cel) => {
        cel.font = { name: "Arial", size: 8 };
      });
    } else {
      ws.mergeCells(r, 1, r, 13);
      const cel = ws.getCell(r, 1);
      cel.value = t(l.texto);
      cel.font = { name: "Arial", size: 8, bold: true };
      cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_CLARO } };
    }
    r += 1;
  }
  const tot = ws.getRow(r);
  tot.getCell(5).value = celulaNumerica(x.totais.qtd);
  tot.getCell(7).value = "Total liquido";
  tot.getCell(8).value = celulaNumerica(x.totais.total_liquido);
  tot.getCell(8).numFmt = FMT_DINHEIRO;
  tot.getCell(9).value = celulaNumerica(x.totais.total_final);
  tot.getCell(9).numFmt = FMT_DINHEIRO;
  tot.eachCell({ includeEmpty: true }, (cel) => {
    cel.font = { name: "Arial", size: 8, bold: true };
  });
  r += 2;
  ws.getCell(r, 1).value = "Observações:";
  ws.getCell(r, 1).font = { name: "Arial", size: 8, bold: true };
  ws.getCell(r, 2).value = t(x.observacao);
  ws.getCell(r, 2).font = { name: "Arial", size: 8 };

  [16, 40, 20, 3, 8, 12, 12, 13, 7, 12, 13, 7, 14].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Gera e baixa com o nome do V1. */
export async function baixarExcelDoPedido(x: ExcelDoPedido, incluirSap: boolean): Promise<void> {
  baixarXlsx(await gerarExcelDoPedido(x, incluirSap), x.arquivo);
}
