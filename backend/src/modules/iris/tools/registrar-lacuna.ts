/**
 * registrar_lacuna — a parede que a IRIS bate vira recado para a SoftHam.
 *
 * ── Deixou de ser log e passou a GRAVAR (2026-08-28) ──────────────────────
 * Até aqui esta tool só fazia `console.log`, com a nota "a tabela
 * `<tenant>.iris_consultas` ainda não existe (D-10, DDL é humano)".
 *
 * Medição antes de escrever qualquer linha: **`public.iris_lacunas` já existe
 * no master, com 27 lacunas de 6 tenants** (ro_consult 8, promarrep 6,
 * alcarep 4, softham 2, conquistarep 2, mettarep 1 — a última de 25/08). Não
 * faltava DDL: faltava o V2 escrever nela. A nota apontava para a tabela
 * errada, e o schema certo já estava de pé há tempo.
 *
 * ── Por que isso importa mais do que parece ───────────────────────────────
 * Esta fila FOI a especificação das 13 tools portadas nesta rodada. Cada uma
 * nasceu de uma lacuna com nome e data — *"quais clientes nunca compraram"*
 * (Fernanda Ludovico, 10/07), *"itens inéditos da AMPRI"* (Rodrigo Odon,
 * 25/08), *"ABC do cliente contra a curva geral"* (Maria Salazar, 03/08).
 * Hamilton descreve o mecanismo assim: *"no v1, quando ela não sabe, ela envia
 * recado pra mim, para a gente implementar"*.
 *
 * Com o V2 mudo, a demanda dos REPs continuaria sendo medida só no V1 — e o
 * produto novo ficaria sem o instrumento que fez o antigo evoluir.
 *
 * ── Três decisões preservadas do V1 ───────────────────────────────────────
 * 1. **Grava no MASTER, não no tenant.** É radar da SoftHam (o "Radar de
 *    Lacunas" do SoftHam-ADM), não relatório do cliente. Um pedido que aparece
 *    em três tenants diferentes é prioridade de produto; espalhado por schema,
 *    ninguém veria o padrão.
 * 2. **Dedup de 24h.** O REP insiste na mesma pergunta quando não é atendido —
 *    sem isso, a fila enche de repetição e a prioridade real afunda.
 * 3. **NUNCA derruba a resposta da IRIS.** Falha ao gravar log não pode
 *    custar a resposta ao REP. Toda falha aqui é engolida e reportada como
 *    `registrado: false`.
 *
 * ⚠️ Pool do APP (`queryMaster`), nunca o `iris_ro` — aquele é read-only por
 * desenho, e é a terceira camada de defesa da consulta livre.
 */
import { queryMaster } from "../../../config/db";
import { ToolContext } from "./ctx";

/** O que a tool aceita como motivo. Fora disso vira `outro` — sem inventar. */
const MOTIVOS = [
  "falta_tool",
  "rotina_inexistente",
  "ambiguo",
  "outro",
] as const;

export const REGISTRAR_LACUNA_TOOL = {
  name: "registrar_lacuna",
  description:
    "Registra que você não conseguiu responder a pergunta do REP (falhou 2x, ou é fora " +
    "de escopo — ex.: perguntas sobre comissão). Use isso em vez de inventar uma resposta " +
    "ou insistir indefinidamente. O recado vai para a equipe SoftHam avaliar. Depois de " +
    "registrar, avise o REP com honestidade que isso ainda não é algo que você trata.",
  input_schema: {
    type: "object",
    properties: {
      pergunta: {
        type: "string",
        description: "A pergunta original do REP, com as palavras dele.",
      },
      motivo: {
        type: "string",
        enum: [...MOTIVOS],
        description:
          "falta_tool: existe o dado mas não há ferramenta. rotina_inexistente: o " +
          "sistema não tem esse recurso. ambiguo: não entendi o que ele quis. outro.",
      },
      detalhe: {
        type: "string",
        description:
          "Contexto opcional: por que falhou, ou por que é fora de escopo.",
      },
    },
    required: ["pergunta"],
  },
} as const;

export interface RegistrarLacunaInput {
  pergunta?: unknown;
  motivo?: unknown;
  detalhe?: unknown;
}

export interface RegistrarLacunaResult {
  registrado: boolean;
  /** `true` quando a mesma pergunta do mesmo tenant já entrou nas últimas 24h. */
  duplicada?: boolean;
  mensagem: string;
}

/** Teto de texto — a coluna é `text`, mas recado não é dissertação. */
const MAX_TEXTO = 2000;

export async function registrarLacuna(
  input: RegistrarLacunaInput,
  ctx: ToolContext,
): Promise<RegistrarLacunaResult> {
  const pergunta = String(input?.pergunta ?? "")
    .trim()
    .slice(0, MAX_TEXTO);
  if (!pergunta) {
    return {
      registrado: false,
      mensagem: "Preciso da pergunta do REP para registrar a lacuna.",
    };
  }

  const motivo = (MOTIVOS as readonly string[]).includes(
    String(input?.motivo ?? ""),
  )
    ? String(input.motivo)
    : "outro";
  const detalhe =
    typeof input?.detalhe === "string" && input.detalhe.trim()
      ? input.detalhe.trim().slice(0, MAX_TEXTO)
      : null;
  const tenant = ctx?.tenantSchema ?? null;

  /* QUEM pediu — a equipe precisa saber o REP por trás do recado para poder
     voltar e perguntar. Sai do JWT, nunca do que o modelo escreveu. */
  const u = ctx?.request?.user;
  const usuario = u?.name || u?.username || null;

  try {
    /* Dedup: a MESMA pergunta, do MESMO tenant, em 24h. `IS NOT DISTINCT FROM`
       porque `tenant` é nullable e `= NULL` nunca casa — o cuidado do V1 que
       vale preservar. */
    const dup = await queryMaster(
      `SELECT 1
         FROM public.iris_lacunas
        WHERE tenant IS NOT DISTINCT FROM $1
          AND lower(pergunta) = lower($2)
          AND created_at > NOW() - INTERVAL '24 hours'
        LIMIT 1`,
      [tenant, pergunta],
    );

    if (dup.rowCount && dup.rowCount > 0) {
      return {
        registrado: true,
        duplicada: true,
        mensagem:
          "Essa lacuna já foi registrada hoje — a equipe SoftHam já tem o recado.",
      };
    }

    await queryMaster(
      `INSERT INTO public.iris_lacunas (tenant, usuario, pergunta, motivo, detalhe)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        tenant,
        usuario ? String(usuario).slice(0, 200) : null,
        pergunta,
        motivo,
        detalhe,
      ],
    );

    return {
      registrado: true,
      mensagem: "Anotei essa lacuna para a equipe SoftHam avaliar.",
    };
  } catch (erro) {
    /* 🔴 Falha de log NUNCA custa a resposta do REP. A IRIS segue e diz a
       verdade: não conseguiu anotar. O log do servidor guarda o que a tabela
       não recebeu, para não se perder de vez. */
    console.error("[iris:registrar_lacuna] falhou ao gravar", {
      erro: erro instanceof Error ? erro.message : String(erro),
      tenant,
      pergunta,
      motivo,
      detalhe,
      usuario,
      created_at: new Date().toISOString(),
    });
    return {
      registrado: false,
      mensagem:
        "Não consegui anotar essa lacuna agora — o recado ficou no log do servidor.",
    };
  }
}
