/**
 * Exporta a `Matriz` (ver `paraMatriz.ts`) para `.xlsx`. O `exceljs` entra por `import()` DINÂMICO: só é baixado
 * no clique em "Exportar", nunca no bundle da janela. Aqui não há regra de negócio — só desenho: números como
 * NÚMERO com formato, subtotais e total em negrito, painel congelado (cabeçalho + 1ª coluna) e filtros.
 */
import type { FormatoMedida } from "./tipos";
import type { Matriz } from "./paraMatriz";

const FORMATO_EXCEL: Record<FormatoMedida, string> = {
  moeda: '"R$" #,##0.00',
  inteiro: "#,##0",
  decimal: "#,##0.00",
  percentual: "0.0%",
  data: "dd/mm/yyyy",
};

/** "AAAA-MM-DD" → Date em UTC (o Excel guarda data sem fuso; evita o dia "andar" no fuso local). */
function dataIso(s: string): Date {
  const [a, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

export async function exportarExcel(matriz: Matriz, nomeArquivo: string): Promise<void> {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  wb.creator = "RepOne";
  const ws = wb.addWorksheet("Vendas", {
    views: [{ state: "frozen", xSplit: 1 + matriz.nExtras, ySplit: matriz.cabecalhos.length }],
  });

  const nE = matriz.nExtras;
  const nCols = 1 + nE + matriz.colunas.length;
  const FUNDO_CAB = "FF1F2A33";
  const FUNDO_SUB = "FFE7ECEF";
  const FUNDO_TOTAL = "FFD3DCE1";
  const BORDA = { style: "thin" as const, color: { argb: "FFB8C2C9" } };

  /* cabeçalhos */
  matriz.cabecalhos.forEach((textos) => {
    const row = ws.addRow(textos);
    row.height = 20;
    row.eachCell((cell, c) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FUNDO_CAB } };
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 1 ? "left" : "center",
        wrapText: false,
      };
      cell.border = { bottom: BORDA, right: BORDA };
    });
  });
  for (const m of matriz.mesclagens) ws.mergeCells(m.l0 + 1, m.c0 + 1, m.l1 + 1, m.c1 + 1);

  /* corpo */
  for (const l of matriz.linhas) {
    const row = ws.addRow([
      l.rotulo,
      ...l.extras,
      ...l.valores.map((v, i) =>
        v === null ? null : matriz.colunas[i].formato === "data" ? dataIso(String(v)) : v,
      ),
    ]);
    const destaque = l.tipo !== "folha";
    row.getCell(1).alignment = { indent: Math.max(0, l.nivel - 1) };
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      if (c > 1 + nE) {
        const col = matriz.colunas[c - 2 - nE];
        // peça com fração (só na linha de um produto): mostra as casas; as demais seguem inteiras
        cell.numFmt =
          col.medida === "qtd" && typeof cell.value === "number" && !Number.isInteger(cell.value)
            ? "#,##0.0##"
            : FORMATO_EXCEL[col.formato];
        cell.alignment = { horizontal: "right" };
      } else if (c > 1) {
        cell.alignment = { horizontal: "right" }; // coluna derivada (texto pronto: classe, Δ)
      }
      if (destaque) {
        cell.font = { bold: true };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: l.tipo === "total" ? FUNDO_TOTAL : FUNDO_SUB },
        };
      }
    });
  }

  /* larguras e filtro (na última linha de cabeçalho) */
  ws.getColumn(1).width = Math.min(
    60,
    Math.max(18, ...matriz.linhas.map((l) => l.rotulo.length + 2 * Math.max(0, l.nivel - 1) + 2)),
  );
  for (let i = 0; i < nE; i++) ws.getColumn(i + 2).width = 16;
  matriz.colunas.forEach((c, i) => {
    ws.getColumn(i + 2 + nE).width = c.formato === "moeda" ? 18 : c.formato === "data" ? 13 : 14;
  });
  const ultimaCab = matriz.cabecalhos.length;
  ws.autoFilter = {
    from: { row: ultimaCab, column: 1 },
    to: { row: ultimaCab, column: nCols },
  };

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
