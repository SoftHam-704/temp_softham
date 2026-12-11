/**
 * remover_itens — tira item do catálogo: inativa, reativa ou exclui.
 *
 * ── Portada do V1 sob a lei da escrita (2026-08-28) ───────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/remover-itens.ts`.
 *
 * ── Três ações, três riscos diferentes ────────────────────────────────────
 * | ação | o que faz | nível | reversível? |
 * |---|---|---|---|
 * | `inativar` | some do catálogo, histórico intacto | gerência | sim |
 * | `reativar` | volta ao catálogo | gerência | sim |
 * | `excluir`  | apaga o registro | **master** | **NÃO** |
 *
 * A régua vem da `leiDaEscrita.ts`. Excluir é master porque **item com
 * movimento é histórico, não lixo de cadastro**: apagá-lo deixa o pedido
 * apontando para um produto que não existe mais, e o relatório do ano passado
 * deixa de fechar.
 *
 * ── A frase do V1 que resume a postura ────────────────────────────────────
 *   *"Não removo nada no escuro."*
 * Sem lista de códigos ou padrão explícito, a tool não varre o catálogo
 * "adivinhando" o que o REP quis dizer. Pergunta.
 *
 * ── O que a prévia SEMPRE mostra ──────────────────────────────────────────
 * Quantos dos itens têm movimento — separado, e primeiro. É a informação que
 * faz o REP escolher `inativar` no lugar de `excluir`, e a tool sugere a troca
 * em vez de só avisar.
 */
import { db } from "../../../shared/db";
import {
  aplicarRemocao,
  avisoDosQueFicam,
  Criterio,
  idsQueMudam,
  impedimentoDeExclusao,
  mensagemDoFeito,
  montarPreviaRemocao,
  nadaAFazer,
  rotuloDaSituacao,
  selecionarItens,
} from "../previas/removerItens";
import { exigirPreviaVista } from "./confirmacaoComPrevia";
import { marcarPrevia, podeConfirmar } from "./leiDaEscrita";
import { contarMovimento, resolverIndustria } from "./catalogoEscrita";
import { checkContext, ToolContext } from "./ctx";

type Acao = "inativar" | "reativar" | "excluir";
const ACOES: Acao[] = ["inativar", "reativar", "excluir"];

export const REMOVER_ITENS_TOOL = {
  name: "remover_itens",
  description:
    "Inativa, reativa ou exclui itens do catálogo de uma indústria. Use para 'tira esses " +
    "códigos do catálogo', 'reativa o item X', 'limpa os códigos terminados em 000'. " +
    "PREFIRA inativar: some do catálogo e preserva o histórico. Excluir é irreversível e " +
    "só para perfil master. Exige lista de códigos ou padrão — não remove nada no escuro.",
  input_schema: {
    type: "object",
    properties: {
      industria: {
        type: "string",
        description: "Nome da indústria (parcial).",
      },
      acao: {
        type: "string",
        enum: ["inativar", "reativar", "excluir"],
        description: "Padrão: inativar (o mais seguro).",
      },
      codigos: {
        type: "array",
        items: { type: "string" },
        description: "Lista de códigos. Aceita com ou sem traço/espaço.",
      },
      padrao: {
        type: "object",
        properties: {
          modo: {
            type: "string",
            enum: ["igual", "comeca", "termina", "contem"],
          },
          valor: { type: "string" },
        },
        description:
          "Alternativa à lista: ex.: { modo: 'termina', valor: '000' }.",
      },
      confirmar: {
        type: "boolean",
        description:
          "Padrão FALSE. Só true depois que o REP viu a prévia e aprovou.",
      },
    },
    required: ["industria"],
  },
} as const;

const DICA =
  "Informe a indústria e a lista de códigos (ou um padrão). A ação padrão é inativar.";

export async function removerItens(
  input: {
    industria?: unknown;
    acao?: unknown;
    codigos?: unknown;
    padrao?: unknown;
    confirmar?: unknown;
  },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const acao: Acao = ACOES.includes(input?.acao as Acao)
    ? (input.acao as Acao)
    : "inativar";
  const confirmar = input?.confirmar === true;

  /* Excluir é MASTER; inativar/reativar param na gerência. O porteiro roda
     antes de varrer o catálogo. */
  if (confirmar) {
    const recusa = podeConfirmar(
      acao === "excluir" ? "excluir" : "inativar",
      ctx,
      acao === "excluir" ? "Excluir itens em definitivo" : `${acao} itens`,
    );
    if (recusa) {
      return acao === "excluir"
        ? {
            ...recusa,
            /* Recusa com SAÍDA: inativar resolve o problema real (sumir do
               catálogo) sem o risco que motivou a trava. */
            alternativa:
              "Posso INATIVAR em vez de excluir — some do catálogo do mesmo jeito e " +
              "preserva o histórico dos pedidos. Quer assim?",
          }
        : { ...recusa };
    }
  }

  const ind = await resolverIndustria(input?.industria, ctx);
  if (!ind.ok) return { ...ind.resposta, dica: DICA };
  const forId = ind.industria.for_codigo;

  const codigos = Array.isArray(input?.codigos)
    ? (input.codigos as unknown[]).map((c) => String(c).trim()).filter(Boolean)
    : [];
  const p = input?.padrao as { modo?: unknown; valor?: unknown } | undefined;
  const padrao =
    p && String(p.valor ?? "").trim()
      ? { modo: String(p.modo ?? "igual"), valor: String(p.valor) }
      : null;

  if (codigos.length === 0 && !padrao) {
    /* "Não removo nada no escuro" — a frase do V1, e a postura certa. */
    return {
      precisa: "criterio",
      mensagem:
        "Quais itens exatamente? Me dê a lista de códigos ou um padrão " +
        '(ex.: código terminado em "000"). Não removo nada no escuro.',
      dica: DICA,
    };
  }

  const criterio: Criterio = codigos.length
    ? { codigos, padrao: null }
    : { codigos: null, padrao: padrao! };
  const conexao = db(ctx.request as never);
  const prods = {
    rows: await selecionarItens(conexao as never, forId, criterio),
  };

  if (prods.rows.length === 0) {
    return {
      vazio: true,
      industria: ind.industria.nome,
      criterio: codigos.length
        ? `${codigos.length} código(s)`
        : `padrão ${padrao!.modo} "${padrao!.valor}"`,
      mensagem: `Nenhum item da ${ind.industria.nome} bateu com esse critério. Nada a fazer.`,
    };
  }

  const ids = prods.rows.map((x) => Number(x.pro_id));
  const idsAGravar = idsQueMudam(acao, prods.rows);
  const jaEstavam = ids.length - idsAGravar.length;
  const movimento = await contarMovimento(ids, ctx);
  const comMovimento = prods.rows.filter((x) =>
    movimento.get(Number(x.pro_id)),
  );
  const pedidosAfetados = [...movimento.values()].reduce((s, n) => s + n, 0);

  const corpo: Record<string, unknown> = {
    industria: ind.industria.nome,
    acao,
    itens: prods.rows.length,
    criterio: codigos.length
      ? `${codigos.length} código(s) informado(s)`
      : `padrão ${padrao!.modo} "${padrao!.valor}"`,
    ...(jaEstavam && idsAGravar.length
      ? { ja_na_situacao: avisoDosQueFicam(acao, jaEstavam) }
      : {}),
    ...(comMovimento.length
      ? {
          /* 🔴 A informação que decide a ação. Vem primeiro e com nome claro. */
          atencao_tem_historico: {
            itens_com_movimento: comMovimento.length,
            linhas_de_pedido: pedidosAfetados,
            aviso:
              acao === "excluir"
                ? impedimentoDeExclusao(comMovimento.length)
                : `${comMovimento.length} destes itens têm histórico (${pedidosAfetados} linhas de pedido). ` +
                  `Inativar não mexe nele — o passado continua inteiro.`,
            exemplos: comMovimento.slice(0, 10).map((x) => ({
              codigo: x.pro_codprod,
              nome: x.pro_nome,
              linhas: movimento.get(Number(x.pro_id)) ?? 0,
            })),
          },
        }
      : {}),
    lista: prods.rows.slice(0, 30).map((x) => ({
      codigo: x.pro_codprod,
      nome: x.pro_nome,
      status_atual: rotuloDaSituacao(x.pro_status),
      linhas_de_pedido: movimento.get(Number(x.pro_id)) ?? 0,
    })),
    ...(prods.rows.length > 30 ? { e_mais: prods.rows.length - 30 } : {}),
  };

  const verbo =
    acao === "inativar"
      ? "inativados"
      : acao === "reativar"
        ? "reativados"
        : "EXCLUÍDOS";
  /* Confirmação por botão: o cartão vai para a tela e o modelo não grava, com ou sem `confirmar`. */
  if (ctx.previas?.ativa("remover_itens") && !ctx.somenteLeitura) {
    const cartao = await ctx.previas.registrar(
      "remover_itens",
      montarPreviaRemocao({
        forId,
        industria: ind.industria.nome,
        acao,
        criterio,
        itens: prods.rows,
        movimento,
      }),
    );
    return {
      ...marcarPrevia(
        { ...corpo, ...(confirmar ? { confirmacao_recusada: true } : {}) },
        idsAGravar.length
          ? `${idsAGravar.length} item(ns) da ${ind.industria.nome} seriam ${verbo}.`
          : nadaAFazer(acao, jaEstavam),
      ),
      cartao_na_tela: cartao.previaId,
      como_confirmar: !idsAGravar.length
        ? "Não há o que confirmar: o cartão não tem botão. Diga ao REP que nada precisa mudar."
        : "A confirmação é pelo botão do cartão que já está na tela. NÃO chame com confirmar=true e não peça para " +
          "escrever «pode»: diga ao REP para conferir o cartão e apertar o botão.",
    };
  }

  if (!idsAGravar.length) {
    return {
      ...corpo,
      previa: false,
      confirmado: false,
      nada_a_fazer: true,
      afetados: 0,
      mensagem: `${nadaAFazer(acao, jaEstavam)} (${ind.industria.nome})`,
    };
  }

  if (confirmar && acao === "excluir" && comMovimento.length) {
    /* Sem esta recusa, o banco derrubaria a exclusão inteira com um erro cru. */
    return {
      ...marcarPrevia(
        { ...corpo, confirmacao_recusada: true },
        impedimentoDeExclusao(comMovimento.length),
      ),
      como_confirmar:
        "Não repita a exclusão deste conjunto. Ofereça inativar, ou excluir só os códigos sem movimento.",
    };
  }

  const retida = exigirPreviaVista({
    ferramenta: "remover_itens",
    ctx,
    confirmar,
    efeito: {
      forId,
      acao,
      /* O movimento só entra na exclusão: ali ele muda a decisão; ao inativar, um pedido novo não muda o efeito. */
      itens: prods.rows
        .map(
          (x) =>
            [
              Number(x.pro_id),
              x.pro_status ?? "",
              acao === "excluir" ? (movimento.get(Number(x.pro_id)) ?? 0) : 0,
            ] as const,
        )
        .sort((a, b) => a[0] - b[0]),
    },
    corpo,
    resumo:
      `${idsAGravar.length} item(ns) da ${ind.industria.nome} seriam ${verbo}` +
      (acao === "excluir"
        ? " — e isso NÃO tem desfazer."
        : jaEstavam
          ? `; ${avisoDosQueFicam(acao, jaEstavam)}`
          : "."),
  });
  if (retida) return retida;

  /* ── GRAVA, pelos IDS da prévia ────────────────────────────────────────── */
  const afetados = await conexao.transaction((cx) =>
    aplicarRemocao(cx, acao, idsAGravar),
  );

  return {
    ...corpo,
    previa: false,
    confirmado: true,
    afetados,
    mensagem:
      acao === "excluir"
        ? `${afetados} item(ns) excluídos da ${ind.industria.nome}. Isso não tem desfazer — ` +
          `se algum foi por engano, o cadastro precisa ser refeito à mão.`
        : `${mensagemDoFeito(acao, afetados, jaEstavam, ind.industria.nome)} ` +
          "É reversível: dá para voltar com a ação contrária.",
  };
}
