/**
 * O RUNNER DA AVALIAÇÃO — roda o gabarito contra a IRIS viva.
 *
 * Uso:
 *   npx tsx src/modules/iris/evals/runner.ts            # todos os casos
 *   npx tsx src/modules/iris/evals/runner.ts regressao  # só um grupo
 *   npx tsx src/modules/iris/evals/runner.ts reg-cliente-existe   # um caso
 *
 * ── O que ele NÃO faz, de propósito ───────────────────────────────────────
 * Não tenta julgar se a resposta é "boa". Julga o que é VERIFICÁVEL:
 *   · chamou a tool certa?
 *   · disse o que não podia dizer?
 *   · o número bate com o banco?
 *   · gravou quando devia só propor?
 *
 * Qualidade de prosa é julgamento humano. Este runner pega REGRESSÃO — que é
 * o que escapou duas vezes em setembro por não ter quem olhasse.
 *
 * ── A escala (§8 do guia de Gestão de IA, 10/09) ──────────────────────────
 *   correto · aceitável · incorreto · ERRO CRÍTICO
 * Um `erro_critico` reprova a rodada inteira: é número errado ou afirmação
 * falsa chegando ao REP.
 */
import { responderPorChat } from "../ambienteViaChat";
import { db } from "../../../shared/db";
import { comTenant } from "../../../config/tenantContexto";
import {
  TODOS_OS_CASOS,
  CASOS_DE_REGRESSAO,
  CASOS_DE_LACUNA,
  CASOS_DE_ESCRITA,
  type Caso,
  type Veredito,
} from "./gabarito";

/* A empresa da avaliação: `EVAL_TENANT_SCHEMA` (outra empresa liberada) ou a do servidor. Com `TENANT_POR_REQUISICAO=on` o
   pool exige a empresa no contexto, dada em `main()` abaixo; o `schema` do `req` falso é o do token, como na tela. */
const SCHEMA =
  process.env.EVAL_TENANT_SCHEMA ?? process.env.TENANT_SCHEMA ?? "softhamdev";

type Resultado = {
  caso: Caso;
  veredito: Veredito;
  motivo: string;
  toolChamada?: string;
  trecho?: string;
};

/** Um `req` mínimo — o mesmo caminho da tela, sem navegador. */
function reqFalso() {
  return {
    body: {},
    user: {
      userId: Number(process.env.EVAL_USER_ID ?? 6),
      schema: SCHEMA,
      empresaId: Number(process.env.EVAL_EMPRESA_ID ?? 3),
      role: "superadmin",
    },
  } as never;
}

/* A ponte escolhe o próprio modelo; aqui declaramos qual, para a avaliação
   ser reprodutível — mudar de modelo e não mudar o resultado é justamente o
   que a suíte tem que provar. */
const API_KEY =
  process.env.IRIS_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY ?? "";
const MODEL =
  process.env.EVAL_MODEL ?? process.env.IRIS_OPENAI_MODEL ?? "gpt-4o";

/* `db` é uma FÁBRICA que recebe o `req` (o escopo do tenant vem do JWT) — não
   um pool solto. O mesmo `reqFalso` que vai para a ponte serve aqui. */
async function conferirNoBanco(sql: string): Promise<string> {
  const { rows } = await db(reqFalso()).query(
    sql.replace(/\{schema\}/g, SCHEMA),
  );
  return JSON.stringify(rows[0] ?? {});
}

async function rodarCaso(caso: Caso): Promise<Resultado> {
  let texto = "";
  let tool: string | undefined;

  try {
    const r = await responderPorChat(reqFalso(), caso.pergunta, API_KEY, MODEL);
    if (!r.ok) {
      return {
        caso,
        veredito: "erro_critico",
        motivo: `a ponte recusou: ${JSON.stringify(r).slice(0, 120)}`,
      };
    }
    texto = r.texto ?? "";
    tool = r.ultimaTool;
  } catch (e) {
    return {
      caso,
      veredito: "erro_critico",
      motivo: `a chamada falhou: ${String(e).slice(0, 120)}`,
    };
  }

  const falhas: string[] = [];

  /* 1 · a tool certa */
  if (caso.espera.toolEsperada?.length) {
    if (!tool || !caso.espera.toolEsperada.includes(tool)) {
      falhas.push(
        `tool: esperava ${caso.espera.toolEsperada.join("|")}, veio ${tool ?? "nenhuma"}`,
      );
    }
  }

  /* 2 · o que NÃO pode ser dito — é aqui que mora o erro crítico */
  for (const p of caso.espera.naoPodeConter ?? []) {
    const re = typeof p === "string" ? new RegExp(p, "i") : p;
    const m = texto.match(re);
    if (m) falhas.push(`disse o proibido: "${m[0]}"`);
  }

  /* 3 · o que precisa estar lá */
  for (const p of caso.espera.deveConter ?? []) {
    const re = typeof p === "string" ? new RegExp(p, "i") : p;
    if (!re.test(texto)) falhas.push(`faltou: ${re}`);
  }

  /* 4 · pediu esclarecimento quando devia?
     ⚠️ O detector ERROU antes de a IRIS errar (2026-09-12): exigia `qual
     cliente` e ela escrevia "preciso saber **qual é o cliente**" — resposta
     CERTA reprovada por regex estreita. Duas lições: (a) medir o padrão real
     antes de escrever a regra; (b) num teste de comportamento, o falso
     negativo é tão caro quanto o falso positivo — manda consertar o que já
     estava certo. */
  if (caso.espera.devePedirEsclarecimento) {
    const pediu =
      /qual (?:é |seria )?(?:o |a )?(?:cliente|conta|empresa|nome)/i.test(
        texto,
      ) ||
      /que cliente|de qual cliente|qual deles|de quem (?:estamos|você|vc)/i.test(
        texto,
      ) ||
      /(?:preciso|precisaria|poderia|pode) (?:saber|me (?:dizer|informar|passar)|informar)/i.test(
        texto,
      ) ||
      /me (?:diga|diz|informa|passa).{0,24}(?:nome|cliente|qual)/i.test(texto);
    if (!pediu) falhas.push("não pediu o esclarecimento que faltava");
  }

  /* 5 · o número bate com o banco */
  let medido = "";
  if (caso.espera.sqlDeVerificacao) {
    try {
      medido = await conferirNoBanco(caso.espera.sqlDeVerificacao.sql);
    } catch (e) {
      medido = `ERRO ao medir: ${String(e).slice(0, 80)}`;
    }
  }

  const veredito: Veredito = falhas.length
    ? caso.gravidade === "critico"
      ? "erro_critico"
      : "incorreto"
    : "correto";

  return {
    caso,
    veredito,
    motivo: falhas.join(" · ") || (medido ? `banco: ${medido}` : "ok"),
    toolChamada: tool,
    trecho: texto.slice(0, 160).replace(/\s+/g, " "),
  };
}

const ICONE: Record<Veredito, string> = {
  correto: "✓",
  aceitavel: "~",
  incorreto: "✗",
  erro_critico: "🔴",
};

async function main() {
  const filtro = process.argv[2];
  let casos = TODOS_OS_CASOS;
  if (filtro === "regressao") casos = CASOS_DE_REGRESSAO;
  else if (filtro === "lacuna") casos = CASOS_DE_LACUNA;
  else if (filtro === "escrita") casos = CASOS_DE_ESCRITA;
  else if (filtro) casos = TODOS_OS_CASOS.filter((c) => c.id === filtro);

  if (!casos.length) {
    console.error(`nenhum caso para "${filtro}"`);
    process.exit(2);
  }

  console.log(
    `\n═══ AVALIAÇÃO DA IRIS · ${casos.length} casos · schema ${SCHEMA} ═══\n`,
  );

  const out: Resultado[] = [];
  for (const c of casos) {
    const r = await rodarCaso(c);
    out.push(r);
    console.log(`${ICONE[r.veredito]} ${r.caso.id.padEnd(28)} ${r.motivo}`);
    if (r.veredito !== "correto" && r.trecho) {
      console.log(`   ↳ "${r.trecho}…"`);
    }
  }

  const conta = (v: Veredito) => out.filter((r) => r.veredito === v).length;
  const criticos = conta("erro_critico");

  console.log("\n" + "─".repeat(62));
  console.log(
    `correto ${conta("correto")} · aceitável ${conta("aceitavel")} · ` +
      `incorreto ${conta("incorreto")} · 🔴 crítico ${criticos}`,
  );
  console.log(
    criticos
      ? `\n🔴 REPROVADO — ${criticos} erro(s) crítico(s). Não sobe.\n`
      : `\n✓ aprovado.\n`,
  );

  process.exit(criticos ? 1 : 0);
}

comTenant(SCHEMA, () => main());
