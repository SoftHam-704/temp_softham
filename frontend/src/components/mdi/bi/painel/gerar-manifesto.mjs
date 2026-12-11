// Gera `MANIFESTO-DO-MOTOR.json`: o sha256 de cada arquivo do painel que é ESPELHO do motor do backend
// (`backend/src/modules/bi/motor`, D-12 do war game bi-janela-mdi). Rode de qualquer pasta:
//   node src/components/mdi/bi/painel/gerar-manifesto.mjs
// Arquivos que DIVERGEM de propósito entram em EXCECOES (com o motivo); o teste `contrato.test.ts` confere os dois lados.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const motor = path.resolve(aqui, "../../../../../../backend/src/modules/bi/motor");
const PASTAS = ["chart", "rotinas", "filtros", "descobertas", "engine", "glossario", "data"];
export const EXCECOES = {
  "chart/fonte.ts":
    "hook e resolução da fonte do frontend (o do motor é só o tipo); fala com /bi/painel/*",
};
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const andar = (d, base = d) =>
  readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    return statSync(p).isDirectory()
      ? andar(p, base)
      : [path.relative(base, p).split(path.sep).join("/")];
  });

const arquivos = {};
for (const pasta of PASTAS)
  for (const rel of andar(path.join(aqui, pasta), aqui)) {
    // teste não é contrato: cada lado tem os seus (o do frontend roda em ambiente sem banco e sem arquivos do servidor)
    if (/.test.ts$/.test(rel) || !existsSync(path.join(motor, rel)) || rel in EXCECOES) continue;
    arquivos[rel] = sha(path.join(aqui, rel));
  }
writeFileSync(
  path.join(aqui, "MANIFESTO-DO-MOTOR.json"),
  JSON.stringify({ excecoes: EXCECOES, arquivos }, null, 1) + "\n",
);
console.log(
  `${Object.keys(arquivos).length} arquivos espelhados, ${Object.keys(EXCECOES).length} exceções`,
);
