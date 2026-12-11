/**
 * inativar_sem_movimento — a primeira tool da IRIS que GRAVA.
 *
 * ── Portada do V1 sob a lei da escrita (2026-08-28) ───────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/inativar-sem-movimento.ts`.
 * Escolhida para abrir a série de escrita por ser a **reversível**: inativar é
 * um flip de flag (`A` ↔ `I`), e desfazer é outro flip. Se a lei tiver algum
 * furo, ele aparece aqui com o menor custo possível.
 *
 * ── O que ela resolve ─────────────────────────────────────────────────────
 * Carteira acumula cliente que não compra há anos. Cada um deles polui toda
 * lista, todo relatório, todo roteiro — e o REP não vai limpar 80 cadastros
 * um a um. Pedido real registrado por telefone em 01/07: *"inativa quem não
 * compra desde 01/01/2024"* — e a IRIS do V1 só aceitava "anos", não uma data.
 * Aqui aceita os dois.
 *
 * ── A lei em ação (`leiDaEscrita.ts`) ─────────────────────────────────────
 * 1. **Duas fases.** Sem `confirmar: true` devolve a PRÉVIA e não grava nada.
 * 2. **A prévia destaca o que morde.** Quem NUNCA comprou vem separado: esses
 *    caem pela data de CADASTRO, não pela última compra, e é onde o REP pode
 *    inativar um cliente novo que ainda nem teve chance.
 * 3. **Nível de GERÊNCIA para confirmar** — é `atualizar`/`inativar` na régua,
 *    porque mexe em cadastro que alguém pôs lá. Ver a tabela na lei.
 *
 * ── O filtro que herdou da casa ───────────────────────────────────────────
 * Filial de rede e cliente marcado para ignorar ficam FORA da lista, pela
 * mesma regra de `shared/clienteEstatistica.ts`: filial não compra por si, e
 * inativá-la por "não comprar" seria punir quem nunca teve autonomia.
 */
import { pedidoTemItensSQL } from "../../../shared/pedidoComItens";
import { db } from "../../../shared/db";
import { contaNasEstatisticas } from "../../../shared/clienteEstatistica";
import { SITUACOES_DE_VENDA_SQL } from "../../../shared/situacaoPedido";
import { dataISO } from "../../../shared/dataISO";
import { exigirPreviaVista } from "./confirmacaoComPrevia";
import { podeConfirmar } from "./leiDaEscrita";
import { checkContext, ToolContext } from "./ctx";
import { idsDaCarteira, recorteDeCarteira } from "./_carteira-propria";

export const INATIVAR_SEM_MOVIMENTO_TOOL = {
  name: "inativar_sem_movimento",
  description:
    "Inativa clientes ou indústrias sem pedido há muito tempo — por anos ('sem comprar há " +
    "3 anos') ou a partir de uma data ('quem não compra desde 01/01/2024'). SEMPRE mostre " +
    "a prévia ao REP primeiro: sem confirmar=true nada é gravado. É reversível (flip do " +
    "status A/I). Confirmar exige perfil de gerência ou master.",
  input_schema: {
    type: "object",
    properties: {
      alvo: {
        type: "string",
        enum: ["clientes", "industrias"],
        description: "O que inativar.",
      },
      anos: {
        type: "number",
        description: "Sem pedido há quantos anos (ex.: 2, 3).",
      },
      data_limite: {
        type: "string",
        description:
          "Alternativa a `anos`: inativa quem não compra desde esta data (YYYY-MM-DD). " +
          "Tem prioridade sobre `anos` se os dois vierem.",
      },
      confirmar: {
        type: "boolean",
        description:
          "Padrão FALSE. Só passe true depois que o REP viu a prévia e disse que pode. " +
          "Nunca confirme por conta própria.",
      },
    },
    required: ["alvo"],
  },
} as const;

const DICA =
  "Diga o alvo (clientes/industrias) e o corte: anos sem pedido ou uma data-limite.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface Linha {
  id: number;
  nome: string;
  cnpj?: string;
  ultima: unknown;
  nunca: boolean;
}

export async function inativarSemMovimento(
  input: {
    alvo?: unknown;
    anos?: unknown;
    data_limite?: unknown;
    confirmar?: unknown;
  },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const alvo =
    input?.alvo === "industrias"
      ? "industrias"
      : input?.alvo === "clientes"
        ? "clientes"
        : null;
  if (!alvo) {
    return {
      erro: "alvo_obrigatorio",
      mensagem: "Inativar o quê — clientes ou indústrias?",
      dica: DICA,
    };
  }

  const dataLimite = DATE_RE.test(String(input?.data_limite ?? ""))
    ? String(input.data_limite)
    : null;
  const anos = Number(input?.anos);
  const temAnos = Number.isFinite(anos) && anos > 0 && anos <= 50;

  if (!dataLimite && !temAnos) {
    return {
      erro: "corte_obrigatorio",
      mensagem:
        "Há quantos anos sem pedido, ou a partir de qual data? Sem um dos dois eu não " +
        "inativo nada — o corte é o que decide quem entra na lista.",
      dica: DICA,
    };
  }

  const confirmar = input?.confirmar === true;

  /* O porteiro roda ANTES da consulta quando é para gravar: recusar depois de
     varrer a base seria trabalho jogado fora, e pior, daria a impressão de que
     chegou perto de acontecer. */
  if (confirmar) {
    const recusa = podeConfirmar("inativar", ctx, `Inativar ${alvo} em massa`);
    if (recusa) return { ...recusa };
  }

  /* Data-limite tem prioridade sobre anos — foi o pedido do REP por telefone,
     e é o mais específico dos dois. */
  const corteSQL = dataLimite
    ? "$1::date"
    : "(CURRENT_DATE - make_interval(years => $1::int))";
  const params: unknown[] = [dataLimite ?? Math.trunc(anos)];

  /* B1 (F2.2b): com o recorte de carteira, a lista (prévia E gravação) só considera clientes da carteira de quem
     pergunta. O leitor do app (`db(req)`) não grava `app.vendedor_id`, então a view escopada não serve aqui: os
     códigos vêm do leitor escopado (`idsDaCarteira`) e entram como parâmetro. Falha ao ler = erro, nunca a lista
     inteira. O alvo `industrias` não muda. */
  let condCarteira = "";
  if (alvo === "clientes" && recorteDeCarteira(ctx)) {
    const carteira = await idsDaCarteira(ctx);
    if (carteira.ok === false)
      return { erro: carteira.erro, mensagem: carteira.mensagem, dica: DICA };
    params.push([...carteira.ids]);
    condCarteira = `\n           AND c.cli_codigo = ANY($${params.length}::int[])`;
  }

  const sql =
    alvo === "clientes"
      ? `
        WITH ult AS (
          SELECT ped_cliente, MAX(ped_data) AS ultima
            FROM pedidos
           WHERE ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
             AND ${pedidoTemItensSQL("pedidos")}
           GROUP BY ped_cliente
        )
        SELECT c.cli_codigo                                        AS id,
               COALESCE(NULLIF(TRIM(c.cli_nomred), ''), c.cli_nome) AS nome,
               c.cli_cnpj                                          AS cnpj,
               u.ultima,
               (u.ultima IS NULL)                                  AS nunca
          FROM clientes c
          LEFT JOIN ult u ON u.ped_cliente = c.cli_codigo
         WHERE c.cli_tipopes = 'A'
           AND ${contaNasEstatisticas("c")}
           AND COALESCE(u.ultima, c.cli_datacad) < ${corteSQL}${condCarteira}
         ORDER BY nome
      `
      : `
        WITH ult AS (
          SELECT ped_industria, MAX(ped_data) AS ultima
            FROM pedidos
           WHERE ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
             AND ${pedidoTemItensSQL("pedidos")}
           GROUP BY ped_industria
        )
        SELECT f.for_codigo                                          AS id,
               COALESCE(NULLIF(TRIM(f.for_nomered), ''), f.for_nome)  AS nome,
               f.for_cgc                                             AS cnpj,
               u.ultima,
               (u.ultima IS NULL)                                    AS nunca
          FROM fornecedores f
          LEFT JOIN ult u ON u.ped_industria = f.for_codigo
         WHERE COALESCE(f.for_tipo2, 'A') <> 'I'
           AND (u.ultima IS NULL OR u.ultima < ${corteSQL})
         ORDER BY nome
      `;

  const conexao = db(ctx.request as never);
  const r = await conexao.query<Linha>(sql, params as never[]);
  const linhas = r.rows;

  const criterio = dataLimite
    ? `sem pedido desde ${dataLimite}`
    : `sem pedido há ${Math.trunc(anos)} ano(s)`;

  if (linhas.length === 0) {
    return {
      alvo,
      criterio,
      afetados: 0,
      mensagem: `Nenhum ${alvo === "clientes" ? "cliente" : "indústria"} ativo se encaixa em "${criterio}". Nada a inativar.`,
    };
  }

  /* 🔴 O QUE MORDE, separado. Quem nunca comprou cai pela data de CADASTRO —
     e aí pode ser um cliente novo que ainda não teve chance, não um morto. É
     a linha onde o REP percebe que o corte pegou gente demais. */
  const nunca = linhas.filter((x) => x.nunca);
  const pararam = linhas.filter((x) => !x.nunca);

  const amostra = (l: Linha[]) =>
    l.slice(0, 12).map((x) => ({
      id: x.id,
      nome: x.nome,
      cnpj: x.cnpj ?? "",
      ultima_compra: dataISO(x.ultima),
    }));

  const corpo = {
    alvo,
    criterio,
    afetados: linhas.length,
    detalhe: {
      pararam_de_comprar: pararam.length,
      nunca_compraram: nunca.length,
    },
    ...(nunca.length
      ? {
          atencao_nunca_compraram:
            `${nunca.length} ${alvo === "clientes" ? "clientes" : "indústrias"} nunca ` +
            `compraram e entraram pela data de CADASTRO, não pela última compra. Entre ` +
            `eles pode haver cadastro novo que ainda não teve chance — vale conferir ` +
            `antes de confirmar.`,
          exemplos_nunca_compraram: amostra(nunca),
        }
      : {}),
    exemplos: amostra(pararam),
    reversivel:
      "Inativar é um flip de status (A → I). Dá para voltar do mesmo jeito.",
  };

  const retida = exigirPreviaVista({
    ferramenta: "inativar_sem_movimento",
    ctx,
    confirmar,
    efeito: {
      alvo,
      criterio,
      ids: linhas.map((x) => Number(x.id)).sort((a, b) => a - b),
    },
    corpo,
    resumo: `${linhas.length} ${alvo === "clientes" ? "clientes" : "indústrias"} seriam inativados (${criterio}).`,
  });
  if (retida) return retida;

  /* ── GRAVA ────────────────────────────────────────────────────────────
     Em transação, pelos ids. A lista é a mesma que o REP viu: se o critério
     passar a pegar outro conjunto (um pedido entrou, por exemplo), a
     conferência acima recusa e mostra a prévia nova. */
  const ids = linhas.map((x) => x.id);
  const alterados = await conexao.transaction(async (cx) => {
    const up =
      alvo === "clientes"
        ? await cx.query(
            `UPDATE clientes SET cli_tipopes = 'I' WHERE cli_codigo = ANY($1::int[]) AND cli_tipopes = 'A'`,
            [ids],
          )
        : await cx.query(
            `UPDATE fornecedores SET for_tipo2 = 'I' WHERE for_codigo = ANY($1::int[]) AND COALESCE(for_tipo2, 'A') <> 'I'`,
            [ids],
          );
    return up.rowCount ?? 0;
  });

  return {
    ...corpo,
    previa: false,
    confirmado: true,
    gravados: alterados,
    mensagem:
      `${alterados} ${alvo === "clientes" ? "clientes" : "indústrias"} inativados (${criterio}). ` +
      `É reversível: para voltar, basta reativar no cadastro.`,
  };
}
