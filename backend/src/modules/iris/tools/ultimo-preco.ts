/**
 * ultimo_preco — quanto cobrei desse cliente, e como o preço andou.
 *
 * ── Nasceu como tool F4 do V2, ampliada com o V1 (2026-08-28) ─────────────
 * A versão original exigia `cliente_id` numérico e devolvia UMA linha. O
 * `ultimo_preco_cliente` do V1 (58 linhas) faz duas coisas a mais, e as duas
 * mudam o valor da resposta:
 *
 * 1. **Aceita o cliente pelo NOME.** O REP fala "a Fortbras", não "o cliente
 *    73" — e o modelo não tem como saber o id. Exigir o número faz a tool
 *    falhar na pergunta mais natural que existe, ou pior: o modelo chuta um id.
 *    É o mesmo defeito que a `curva_abc_cruzada` do V1 pagou com incidente.
 *
 * 2. **Devolve o HISTÓRICO, não só a última.** "Quanto cobrei da última vez"
 *    quase nunca é a pergunta real — a pergunta é "posso segurar esse preço?".
 *    Uma linha só não responde; a sequência responde. Com o histórico, a IRIS
 *    vê se o preço subiu, desceu ou está parado, e o REP entra na conversa
 *    sabendo.
 *
 * ── O que a tool NÃO faz ──────────────────────────────────────────────────
 * Não recomenda preço nem calcula desconto. A política de preço é da indústria
 * (as 3 camadas: bruto, líquido/promoção, especial — ver
 * `corpus/referencia/modulo-industrias.md`), e essa decisão não é da IRIS.
 * Aqui é histórico: o que foi cobrado, quando, e por quanto.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { checkContext, ToolContext } from "./ctx";

export const ULTIMO_PRECO_TOOL = {
  name: "ultimo_preco",
  description:
    "Histórico de preço de um produto para um cliente — o que foi cobrado, quando, e como " +
    "o preço andou nas últimas compras. Use para 'qual o último preço que vendi o item X " +
    "para o cliente Y', 'quanto cobrei da última vez', 'esse preço subiu?'. Aceita o cliente " +
    "pelo NOME (não precisa do código) e o produto com ou sem traço/espaço.",
  input_schema: {
    type: "object",
    properties: {
      cliente: {
        type: "string",
        description: "Nome do cliente (busca parcial).",
      },
      cliente_id: {
        type: "integer",
        description: "Alternativa ao nome, quando já se sabe o código.",
      },
      produto_codigo: {
        type: "string",
        description: "Código do produto (aceita AB-1234, ab 1234 ou AB1234).",
      },
      limite: {
        type: "number",
        description:
          "Quantas compras devolver (1 a 20; padrão 10). Da mais recente para a mais antiga.",
      },
    },
    /* 🔴 O `cliente` É OBRIGATÓRIO NA PRÁTICA — o executor recusa sem ele
       (`erro: "cliente_obrigatorio"`, linha ~98). O schema dizia o contrário,
       e essa incoerência me custou quatro rodadas em 2026-08-29: o Hamilton
       perguntou "qual o último preço que vendi o MB4053B?", a IRIS pediu o
       cliente, e eu tratei isso como defeito DELA. Reescrevi a descrição da
       tool, a do campo e o mapa do systemPrompt para ela parar de pedir —
       até rodar a tool direto e ver que ela RECUSA sem cliente.

       A IRIS estava certa. Preço é negociado POR CLIENTE (as 3 camadas da
       indústria — ver `modulo-industrias.md`), e "último preço do item" sem
       dizer para quem misturaria condições comerciais diferentes. Pedir o
       cliente é o comportamento correto.

       ⇒ O schema passa a dizer a verdade. Contrato que mente sobre a
       implementação faz o modelo tentar o que vai falhar — e faz quem lê
       (eu) corrigir o lado errado. */
    required: ["produto_codigo", "cliente"],
  },
} as const;

export interface UltimoPrecoInput {
  cliente?: unknown;
  cliente_id?: unknown;
  produto_codigo?: unknown;
  limite?: unknown;
}

const DICA =
  "Informe o produto e o cliente (nome basta). Ex.: produto_codigo='AB1234', cliente='Loja Beta'.";

/** Normaliza espaço múltiplo dos dois lados da busca por nome. */
const NORM_SQL = (col: string) =>
  `UPPER(regexp_replace(COALESCE(${col}, ''), '\\s+', ' ', 'g'))`;

export async function ultimoPreco(
  input: UltimoPrecoInput,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;

  const produtoCodigo =
    typeof input?.produto_codigo === "string"
      ? input.produto_codigo.trim()
      : "";
  if (!produtoCodigo) {
    return {
      erro: "produto_obrigatorio",
      mensagem: "De qual produto? Preciso do código.",
      dica: DICA,
    };
  }

  const nome = String(input?.cliente ?? "").trim();
  const idDireto = Number(input?.cliente_id);
  const temId = Number.isInteger(idDireto) && idDireto > 0;
  if (!nome && !temId) {
    return {
      erro: "cliente_obrigatorio",
      mensagem: "Para qual cliente? Pode ser o nome.",
      dica: DICA,
    };
  }
  const limite = Math.max(1, Math.min(20, Number(input?.limite) || 10));

  const conds = [
    /* Código normalizado dos dois lados: MB-4106 = mb 4106 = MB4106. */
    `regexp_replace(upper(trim(v.produto_codigo)), '[^A-Z0-9]', '', 'g') =
     regexp_replace(upper(trim($1)),               '[^A-Z0-9]', '', 'g')`,
  ];
  const params: unknown[] = [produtoCodigo];

  if (temId) {
    params.push(idDireto);
    conds.push(`v.cliente_id = $${params.length}`);
  } else {
    params.push(`%${nome.replace(/\s+/g, " ").toUpperCase()}%`);
    conds.push(`${NORM_SQL("v.cliente")} LIKE $${params.length}`);
  }

  const r = await runScopedQuery({
    sql: `
      SELECT v.pedido,
             v.data,
             v.cliente_id,
             v.cliente,
             v.industria,
             v.produto_codigo,
             v.produto_nome,
             v.quantidade,
             v.preco_unitario_bruto,
             v.preco_unitario_liquido,
             v.valor_total_liquido,
             COUNT(*) OVER ()::int AS total_real
        FROM v_iris_pedido_itens v
       WHERE ${conds.join(" AND ")}
       ORDER BY v.data DESC, v.pedido DESC
       LIMIT ${limite}
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (r.ok === false) {
    return { erro: r.reason, mensagem: r.detail, dica: DICA };
  }

  const linhas = r.rows as Array<Record<string, unknown>>;
  if (linhas.length === 0) {
    return {
      erro: "sem_dados",
      mensagem:
        `Não achei venda do item "${produtoCodigo}" para ` +
        `${temId ? `o cliente ${idDireto}` : `"${nome}"`}. ` +
        `O código foi comparado ignorando traço e maiúsculas — pode ser que este ` +
        `cliente nunca tenha comprado esse item, o que já é uma resposta útil.`,
      filtros: { produto_codigo: produtoCodigo, cliente: nome || idDireto },
    };
  }

  /* ⚠️ Vários clientes podem casar com o nome ("Fortbras" tem 4 filiais). Se
     isso acontecer, a resposta MISTURA preços de lojas diferentes — e preço de
     outra loja não serve para negociar com esta. Dito em voz alta. */
  const clientes = [...new Set(linhas.map((x) => String(x.cliente)))];

  /* ⚠️ Dinheiro arredondado a 2 casas AQUI. As colunas de preço são `double`
     no schema legado (um dos anti-padrões que o V2 não repete), e o valor cru
     vem como 20.559999262023002. A IRIS narra o que recebe — sem isto, o REP
     lê "R$ 20,559999262023002" na tela. Arredondar na saída não conserta o
     schema, mas impede que a sujeira dele chegue ao usuário. */
  const dinheiro = (v: unknown) => Number(Number(v ?? 0).toFixed(2));

  const compras = linhas.map((x) => ({
    pedido: x.pedido,
    data: dataISO(x.data),
    cliente_id: x.cliente_id,
    cliente: x.cliente,
    industria: x.industria,
    quantidade: Number(x.quantidade),
    preco_bruto: dinheiro(x.preco_unitario_bruto),
    preco_liquido: dinheiro(x.preco_unitario_liquido),
    valor_total: dinheiro(x.valor_total_liquido),
  }));

  const atual = compras[0];
  const anterior = compras[1] ?? null;

  /* A leitura que o REP quer: o preço andou? A conta é feita AQUI, não pela
     IRIS — número que vira palavra sai da tool (ver `shared/statusCliente.ts`,
     mesma lei). */
  const variacao =
    anterior && anterior.preco_liquido > 0
      ? Number(
          (
            ((atual.preco_liquido - anterior.preco_liquido) /
              anterior.preco_liquido) *
            100
          ).toFixed(1),
        )
      : null;

  const precos = compras.map((c) => c.preco_liquido).filter((p) => p > 0);

  return {
    produto: {
      /* O código como está no BANCO, não como o REP digitou — ele pediu
         "mb-4106" e o cadastro é "MB4106"; devolver o do banco é o que ele
         copia para o pedido. */
      codigo: linhas[0].produto_codigo,
      nome: linhas[0].produto_nome ?? "",
    },
    cliente: temId ? { cliente_id: idDireto } : { busca: nome },
    ...(clientes.length > 1
      ? {
          atencao_varios_clientes:
            `"${nome}" casou com ${clientes.length} clientes (${clientes.join(", ")}) e o ` +
            `histórico abaixo MISTURA os preços deles. Preço de outra loja não serve para ` +
            `negociar com esta — informe o cliente exato se precisar do preço de um só.`,
        }
      : {}),
    ultimo_preco: {
      valor: atual.preco_liquido,
      bruto: atual.preco_bruto,
      data: atual.data,
      pedido: atual.pedido,
      quantidade: atual.quantidade,
    },
    /* `null` quando não há com o que comparar — nunca 0, que a IRIS leria como
       "o preço não mudou". */
    variacao_vs_anterior_pct: variacao,
    faixa_no_historico:
      precos.length > 1
        ? { menor: Math.min(...precos), maior: Math.max(...precos) }
        : null,
    compras_no_historico: linhas.length > 0 ? Number(linhas[0].total_real) : 0,
    mostrando: compras.length,
    historico: compras,
  };
}
