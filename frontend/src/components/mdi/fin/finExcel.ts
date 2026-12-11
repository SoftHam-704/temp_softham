import type { PlanilhaXlsx, TipoCelula, ValorCelula } from "./finPlanilhas";

/* ============================================================
   finExcel — desenha uma `PlanilhaXlsx` (finPlanilhas.ts) como arquivo .xlsx (item 6, 03/11/2026).
   O `exceljs` (já dependência do projeto, MIT) entra por `import()` DINÂMICO: vira um chunk à parte, baixado só no
   clique em "Exportar Excel". Planilha de verdade: números são NÚMEROS (R$ #,##0.00), datas são DATAS, percentual é %,
   cabeçalho em negrito e congelado, larguras úteis, subtotais/totais em negrito. Texto digitado por gente nunca vira
   fórmula: começa com = + - @ tab ou CR → ganha apóstrofo na frente (a mesma proteção do CSV, `celulaCsv`).
   ============================================================ */

export const FORMATO_MOEDA = '"R$" #,##0.00';
const FORMATO: Record<Exclude<TipoCelula, "texto" | "data">, string> = {
  moeda: FORMATO_MOEDA,
  percentual: "0.0%",
  inteiro: "#,##0",
};
const FORMATO_DATA = "dd/mm/yyyy";
export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Texto que a planilha poderia executar como fórmula ganha `'` na frente (igual ao CSV). */
export function neutralizarTexto(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/** Nome de aba válido no Excel: sem [ ] : * ? / \, até 31 caracteres, nunca vazio. */
export function nomeDeAba(nome: string): string {
  const limpo = nome
    .replace(/[[\]:*?/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31);
  return limpo || "Planilha";
}

/** "AAAA-MM-DD" → Date em UTC (o Excel guarda data sem fuso). Fora do formato = `null`. */
export function dataDeIso(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) || d.getUTCMonth() !== Number(m[2]) - 1 ? null : d;
}

/** O valor que vai na célula, já no tipo certo (número, data ou texto neutralizado). */
export function valorDaCelula(tipo: TipoCelula, v: ValorCelula): string | number | Date | null {
  if (v === null || v === undefined || v === "") return null;
  if (tipo === "texto") return neutralizarTexto(String(v));
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (tipo === "data") return dataDeIso(v) ?? neutralizarTexto(v);
  const n = Number(v);
  return Number.isFinite(n) ? n : neutralizarTexto(v);
}

const FUNDO_CAB = "FF033745";
const FUNDO_SUB = "FFE7ECEF";
const FUNDO_TOTAL = "FFD3DCE1";
const BORDA = { style: "thin" as const, color: { argb: "FFB8C2C9" } };

/** Gera o .xlsx em memória (usado pelo botão e pelos testes). */
export async function gerarXlsx(p: PlanilhaXlsx): Promise<ArrayBuffer> {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  wb.creator = "RepOne";
  wb.created = new Date();
  const ws = wb.addWorksheet(nomeDeAba(p.aba));

  p.topo.forEach((t, i) => {
    const row = ws.addRow([neutralizarTexto(t)]);
    row.getCell(1).font = i === 0 ? { bold: true, size: 13 } : { color: { argb: "FF485858" } };
  });
  if (p.topo.length > 0) ws.addRow([]);

  const cab = ws.addRow(p.colunas.map((c) => c.titulo));
  cab.height = 20;
  cab.eachCell((cell, c) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FUNDO_CAB } };
    cell.alignment = {
      vertical: "middle",
      horizontal: p.colunas[c - 1]?.tipo === "texto" ? "left" : "right",
    };
    cell.border = { bottom: BORDA };
  });
  ws.views = [{ state: "frozen", xSplit: 0, ySplit: cab.number }];

  for (const l of p.linhas) {
    const row = ws.addRow(p.colunas.map((c, i) => valorDaCelula(c.tipo, l.celulas[i] ?? null)));
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      const tipo = p.colunas[c - 1]?.tipo ?? "texto";
      if (tipo === "data") {
        if (cell.value instanceof Date) cell.numFmt = FORMATO_DATA;
        cell.alignment = { horizontal: "right" };
      } else if (tipo !== "texto") {
        cell.numFmt = FORMATO[tipo];
        cell.alignment = { horizontal: "right" };
      }
      if (l.estilo) {
        cell.font = { bold: true };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: l.estilo === "total" ? FUNDO_TOTAL : FUNDO_SUB },
        };
      }
    });
  }

  p.colunas.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.largura ?? (c.tipo === "moeda" ? 18 : 16);
  });

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Gera e baixa o arquivo. */
export async function baixarExcel(nomeArquivo: string, p: PlanilhaXlsx): Promise<void> {
  baixarXlsx(await gerarXlsx(p), nomeArquivo);
}

/** Baixa um .xlsx já gerado (também o do Fechamento do mês, `lib/fechamentoPlanilha.ts`). */
export function baixarXlsx(buf: ArrayBuffer, nomeArquivo: string): void {
  const blob = new Blob([buf], { type: MIME_XLSX });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
