/**
 * A LEI DA ESCRITA DA IRIS — o que ela pode mudar, e sob que condições.
 *
 * ── Firmada por Hamilton, 2026-08-28 ──────────────────────────────────────
 *   *"Esse é o meu sonho, parceiro: ela PROPOR baseado em FATOS CONCRETOS.
 *    Não vejo problemas, pois a nossa nova versão será com a IRIS ATIVA."*
 *
 * Isto destrava as tools que gravam. Mas destravar não é abrir: a lei existe
 * justamente para que "IRIS ativa" seja confiável em vez de assustadora.
 *
 * ── A fronteira, em uma linha ─────────────────────────────────────────────
 *
 *      A IRIS PROPÕE COM O FATO NA MÃO. QUEM CONFIRMA É O REP.
 *
 * Não é desconfiança do modelo — é como funciona qualquer funcionário com
 * procuração. A frase que Hamilton usou ao decidir o zeramento de descontos
 * (2026-08-25) diz o resto: *"a IRIS é funcionária bem-mandada: se mandar
 * certo, ela faz certo"*. Funcionária bem-mandada mostra o que vai fazer
 * ANTES de fazer — e é isso que a prévia é.
 *
 * ── As três regras ────────────────────────────────────────────────────────
 *
 * **1. DUAS FASES, sempre.** Toda tool de escrita nasce com `confirmar`
 *    default `false`. Sem `confirmar: true` explícito ela devolve a PRÉVIA:
 *    o que mudaria, em quantos registros, com os valores de antes e depois.
 *    Não grava nada. É o padrão que o V1 aplica nas 6 tools de escrita dele.
 *
 * **2. A PRÉVIA DESTACA O QUE MORDE.** Não basta listar o que vai mudar: o
 *    que APAGA, ZERA ou é irreversível vem separado e em primeiro lugar. O V1
 *    aprendeu isso doendo — ver `atualizar-descontos.ts`: um lote que mexia só
 *    no D1 deixaria D2..D5 com o valor velho, *"cascata nova misturada com
 *    antiga, sem erro nenhum aparecendo, e o preço saindo errado em 6 lojas
 *    sem ninguém saber por quê"*.
 *
 * **3. O NÍVEL EXIGIDO É DO ATO, não da tool.** Ler a prévia é de todo mundo;
 *    confirmar depende do que a ação faz. A régua vem de `shared/roles.ts`,
 *    que já existe e é a mesma do resto do sistema — a IRIS não inventa uma
 *    hierarquia paralela.
 *
 * ── A régua por tipo de ato ───────────────────────────────────────────────
 *
 * | Ato | Nível | Por quê |
 * |---|---|---|
 * | CRIAR registro novo | OPERADOR | não destrói nada; errar é apagar depois |
 * | ATUALIZAR campo | GERÊNCIA | sobrescreve valor que alguém pôs lá |
 * | INATIVAR (reversível) | GERÊNCIA | some da tela, mas volta com um flag |
 * | EXCLUIR / MESCLAR | MASTER | irreversível, e mescla move histórico |
 *
 * ⚠️ Escrita **nunca** passa pelo pool `iris_ro` — aquele é read-only por
 * desenho e é a terceira camada de defesa da consulta livre. Tool que grava
 * usa o pool do app, com o escopo do JWT.
 */
import { LEVEL, levelOf } from "../../../shared/roles";
import { ToolContext } from "./ctx";

/** O que o ato faz com o dado — é isso que define o nível exigido. */
export type TipoDeAto = "criar" | "atualizar" | "inativar" | "excluir";

const NIVEL_POR_ATO: Record<TipoDeAto, number> = {
  criar: LEVEL.OPERADOR,
  atualizar: LEVEL.GERENCIA,
  inativar: LEVEL.GERENCIA,
  excluir: LEVEL.MASTER,
};

const NOME_DO_NIVEL: Record<number, string> = {
  [LEVEL.OPERADOR]: "operador",
  [LEVEL.GERENCIA]: "gerência",
  [LEVEL.MASTER]: "representante master",
};

export interface RecusaDeEscrita {
  erro: "sem_permissao" | "sem_sessao" | "somente_leitura";
  mensagem: string;
  /** O que a IRIS pode fazer no lugar — nunca deixar o REP sem saída. */
  dica: string;
}

/** Nível mínimo para confirmar o ato (a mesma régua do porteiro e do botão). */
export const nivelDoAto = (ato: TipoDeAto): number => NIVEL_POR_ATO[ato];

/**
 * Porteiro da CONFIRMAÇÃO. A prévia não passa por aqui — ver a prévia é de
 * todo mundo, e é justamente o que permite ao REP pedir a alguém com nível
 * que confirme.
 *
 * Devolve `null` quando pode seguir; a recusa pronta quando não.
 */
export function podeConfirmar(
  ato: TipoDeAto,
  ctx: ToolContext,
  oQueFaz: string,
): RecusaDeEscrita | null {
  /* Superfície de leitura (a ponte): fail-closed ANTES de olhar o perfil. A
     confirmação exige o ir-e-vir prévia→confirmação do chat, que ela não tem. */
  if (ctx?.somenteLeitura) {
    return {
      erro: "somente_leitura",
      mensagem:
        "Esta tela só consulta. Não gravo alterações por aqui — peça no chat, " +
        "onde eu mostro a prévia e você confirma.",
      dica: "Posso mostrar a prévia do que mudaria; a confirmação é no chat.",
    };
  }
  const role = ctx?.request?.user?.role;
  if (!ctx?.request?.user) {
    /* Sem sessão não há de quem verificar o nível. Fail-closed: a dúvida
       resolve para NÃO gravar. */
    return {
      erro: "sem_sessao",
      mensagem:
        "Não consigo confirmar essa alteração sem a sua sessão identificada.",
      dica: "Entre de novo no sistema e repita o pedido.",
    };
  }

  const exigido = NIVEL_POR_ATO[ato];
  if (levelOf(role) >= exigido) return null;

  return {
    erro: "sem_permissao",
    mensagem:
      `${oQueFaz} exige perfil de ${NOME_DO_NIVEL[exigido]}, e ` +
      (NOME_DO_NIVEL[levelOf(role)]
        ? `o seu é de ${NOME_DO_NIVEL[levelOf(role)]}`
        : "o seu perfil não é reconhecido") +
      ". Não vou gravar.",
    /* A recusa não é um beco: a prévia continua disponível, e ela é o que o
       REP leva a quem pode aprovar. */
    dica:
      "Posso te mostrar a prévia do que mudaria — leve para quem tem o perfil " +
      "e a alteração sai com um comando só.",
  };
}

/**
 * Marca a resposta como PRÉVIA, em formato que a IRIS não consegue confundir
 * com "feito".
 *
 * O nome do campo é `previa: true` e a mensagem diz "NADA foi gravado" —
 * redundante de propósito. O modelo lê a resposta inteira, e a pior falha
 * possível aqui é ele narrar como concluído algo que só foi simulado.
 */
export function marcarPrevia<T extends Record<string, unknown>>(
  dados: T,
  resumo: string,
): T & {
  previa: true;
  confirmado: false;
  mensagem: string;
  como_confirmar: string;
} {
  return {
    ...dados,
    previa: true,
    confirmado: false,
    mensagem: `PRÉVIA — NADA foi gravado ainda. ${resumo}`,
    como_confirmar:
      "Se estiver certo, peça a confirmação ao REP e chame a mesma tool com " +
      "confirmar=true. Nunca confirme por conta própria.",
  };
}
