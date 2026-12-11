/**
 * Dataset de teste. No repone-bi os testes liam `public/data/IRIS-dados-mock.xlsx` com `parseWorkbook` (xlsx). O backend não
 * tem `xlsx` (e o servidor nunca lê planilha): o mesmo arquivo foi convertido UMA vez, com o `parseWorkbook` do repone-bi, para
 * `dataset-mock.json` (mesmo conteúdo; só `raw`, os bytes da planilha, ficou de fora). Lido em tempo de teste (não importado)
 * para o `tsc` não copiar 1,3 MB para o `dist`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dataset } from "../data/load";

export function datasetDeTeste(): Dataset {
  const d = JSON.parse(readFileSync(join(__dirname, "dataset-mock.json"), "utf8"));
  return { ...d, raw: new Uint8Array(0) } as Dataset;
}
