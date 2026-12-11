/**
 * A PLANILHA do Fechamento do mês (F9b-ligação, 28/11/2026): `GET /fechamento/planilha` (F9a) → arquivo .xlsx com UMA
 * ABA POR LISTA, as colunas e as linhas exatamente como o servidor mandou (o REP recebe só as abas dele) e o nome de
 * arquivo do servidor. Nenhuma conta, nenhum filtro: só desenho de planilha — cabeçalho em negrito e congelado, filtro
 * automático, número como NÚMERO (inteiro com milhar, fração com 2 casas; o «Cód.» sem milhar) e texto digitado por gente
 * neutralizado contra fórmula (`neutralizarTexto`, o mesmo do Financeiro). O `exceljs` entra por `import()` dinâmico.
 * Teste: `fechamentoPlanilha.test.ts`.
 */
import { neutralizarTexto } from "@/components/mdi/fin/finExcel";
import type { CelulaDaPlanilha, PlanilhaDoFechamento } from "./fechamentoAdaptador";

const FUNDO_CAB = "FF1F2A33";
const BORDA = { style: "thin" as const, color: { argb: "FFB8C2C9" } };
/** Colunas de CÓDIGO: número sem separador de milhar (o código é identificador, não quantidade). */
const COLUNA_DE_CODIGO = /^(C[óo]d\.?|Prioridade)$/i;

/** O valor da célula no tipo certo: número fica número; texto é neutralizado; vazio é vazio. */
export function celulaDoFechamento(v: CelulaDaPlanilha): string | number | null {
  if (v === null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  return neutralizarTexto(v);
}

/** O formato de número de uma célula (só apresentação). */
export function formatoDaCelula(coluna: string, v: unknown): string | undefined {
  if (typeof v !== "number") return undefined;
  if (COLUNA_DE_CODIGO.test(coluna.trim())) return "0";
  return Number.isInteger(v) ? "#,##0" : "#,##0.00";
}

/** Gera o .xlsx em memória (o botão e o teste usam). Abas na ordem do servidor. */
export async function gerarPlanilhaDoFechamento(p: PlanilhaDoFechamento): Promise<ArrayBuffer> {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  wb.creator = "RepOne";
  wb.created = new Date();
  for (const aba of p.abas) {
    const ws = wb.addWorksheet(aba.nome, { views: [{ state: "frozen", xSplit: 0, ySplit: 1 }] });
    const cab = ws.addRow(aba.colunas.map((c) => neutralizarTexto(c)));
    cab.height = 20;
    cab.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FUNDO_CAB } };
      cell.alignment = { vertical: "middle" };
      cell.border = { bottom: BORDA };
    });
    for (const linha of aba.linhas) {
      const row = ws.addRow(aba.colunas.map((_, i) => celulaDoFechamento(linha[i] ?? null)));
      row.eachCell((cell, c) => {
        const fmt = formatoDaCelula(aba.colunas[c - 1] ?? "", cell.value);
        if (fmt) {
          cell.numFmt = fmt;
          cell.alignment = { horizontal: "right" };
        }
      });
    }
    aba.colunas.forEach((c, i) => {
      ws.getColumn(i + 1).width = Math.min(48, Math.max(10, c.length + 4));
    });
    if (aba.colunas.length > 0)
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: aba.colunas.length } };
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
