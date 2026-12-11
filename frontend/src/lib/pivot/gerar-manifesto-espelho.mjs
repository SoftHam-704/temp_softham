// Gera `MANIFESTO-DO-ESPELHO.json`: o sha256 de cada arquivo do motor de pivot que é ESPELHO byte a byte do que o servidor
// roda (`backend/src/modules/estatisticas/pivot`, E3b dos Mapas, 21/11/2026). O servidor monta a Curva ABC, o Δ e as frases com
// o MESMO `pivotize` que a tela usa para organizar a grade — por isso os ids de linha batem. Mesmo padrão do espelho do motor
// do BI (`components/mdi/bi/painel/gerar-manifesto.mjs`). Rode de qualquer pasta:
//   node src/lib/pivot/gerar-manifesto-espelho.mjs
// O teste `espelho.test.ts` confere os dois lados. Se mudar um destes arquivos, copie para o backend e regenere.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const servidor = path.resolve(aqui, "../../../../backend/src/modules/estatisticas/pivot");
export const ARQUIVOS = ["tipos.ts", "pivotize.ts", "medidas.ts"];
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");

const arquivos = {};
for (const rel of ARQUIVOS) arquivos[rel] = sha(path.join(aqui, rel));
writeFileSync(
  path.join(aqui, "MANIFESTO-DO-ESPELHO.json"),
  JSON.stringify({ servidor: "backend/src/modules/estatisticas/pivot", arquivos }, null, 1) + "\n",
);
console.log(
  `${ARQUIVOS.length} arquivos espelhados (servidor em ${path.relative(aqui, servidor)})`,
);
