/** Baixa um CSV gerado no navegador (BOM para o Excel pt-BR abrir os acentos). Fonte única dos relatórios do Financeiro. */
export function downloadCsv(filename: string, header: string, rows: string[]) {
  const blob = new Blob(["﻿" + [header, ...rows].join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
