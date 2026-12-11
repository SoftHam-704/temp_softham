/**
 * `remover_itens` em três partes: preparar (só leitura), conferir (trava e compara) e aplicar. A ferramenta do chat e
 * a rota do botão usam as mesmas peças: o SQL de seleção e de gravação mora só aqui.
 */
import type { Cx, Diferenca, ExecutorDePrevia, Preparada } from "./tipos";

export type Acao = "inativar" | "reativar" | "excluir";

export type Criterio =
  | { codigos: string[]; padrao: null }
  | { codigos: null; padrao: { modo: string; valor: string } };

export interface ItemSelecionado {
  pro_id: number;
  pro_codprod: string;
  pro_nome: string | null;
  /** BOOLEAN no banco; `null` conta como ativo (`IS NOT FALSE`, como o resto do backend). */
  pro_status: boolean | null;
}

export const rotuloDaSituacao = (s: boolean | null | undefined) =>
  s === false ? "Inativo" : "Ativo";

export const contarItens = (n: number) => (n === 1 ? "1 item" : `${n} itens`);

const adjetivo = (acao: Acao, n: number) =>
  (acao === "reativar" ? "ativo" : "inativo") + (n === 1 ? "" : "s");

/** Quem já está como a ação pede não é regravado nem contado. Excluir alcança todos. */
export const jaEstaNaSituacao = (acao: Acao, situacao: string) =>
  acao !== "excluir" && situacao === rotuloDaSituacao(acao === "reativar");

export const idsQueMudam = (acao: Acao, itens: ItemSelecionado[]) =>
  itens
    .filter((x) => !jaEstaNaSituacao(acao, rotuloDaSituacao(x.pro_status)))
    .map((x) => Number(x.pro_id));

export const nadaAFazer = (acao: Acao, n: number) =>
  `${n === 1 ? "Este item já está" : `Os ${n} itens já estão`} ${adjetivo(acao, n)}. Nada a fazer.`;

export const avisoDosQueFicam = (acao: Acao, n: number) =>
  `${contarItens(n)} já ${n === 1 ? "está" : "estão"} ${adjetivo(acao, n)} e não ${n === 1 ? "será alterado" : "serão alterados"}.`;

export function mensagemDoFeito(
  acao: Acao,
  afetados: number,
  jaEstavam: number,
  industria: string,
) {
  const feito =
    (acao === "excluir"
      ? "excluído"
      : acao === "inativar"
        ? "inativado"
        : "reativado") + (afetados === 1 ? "" : "s");
  const resto = jaEstavam
    ? ` ${contarItens(jaEstavam)} já ${jaEstavam === 1 ? "estava" : "estavam"} ${adjetivo(acao, jaEstavam)}.`
    : "";
  return `${contarItens(afetados)} ${feito} na ${industria}.${resto}`;
}

/** O banco recusa apagar item que já saiu em pedido (FK `fk_itens_ped_produto`, RESTRICT). */
export const impedimentoDeExclusao = (comMovimento: number) =>
  `${comMovimento} item(ns) já saíram em pedido e o banco não deixa excluí-los. Inativar tira do catálogo e ` +
  "preserva o histórico; ou exclua só os que nunca saíram.";

const norm = (c: unknown) =>
  String(c ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

/** Os itens do critério. O código é comparado normalizado (`MB-4106` = `mb 4106`). */
export async function selecionarItens(
  cx: Cx,
  forId: number,
  criterio: Criterio,
): Promise<ItemSelecionado[]> {
  const canon = `regexp_replace(upper(trim(pro_codprod)), '[^A-Z0-9]', '', 'g')`;
  const params: unknown[] = [forId];
  let filtro: string;
  if (criterio.codigos) {
    params.push(criterio.codigos.map(norm));
    filtro = `${canon} = ANY($2::text[])`;
  } else {
    params.push(norm(criterio.padrao.valor));
    const modo = criterio.padrao.modo;
    filtro =
      modo === "termina"
        ? `${canon} LIKE '%' || $2`
        : modo === "comeca"
          ? `${canon} LIKE $2 || '%'`
          : modo === "contem"
            ? `${canon} LIKE '%' || $2 || '%'`
            : `${canon} = $2`;
  }
  const r = await cx.query(
    `SELECT pro_id, pro_codprod, pro_nome, pro_status
       FROM cad_prod
      WHERE pro_industria = $1 AND ${filtro}
      ORDER BY pro_codprod`,
    params,
  );
  return r.rows as ItemSelecionado[];
}

export async function movimentoDosItens(
  cx: Cx,
  ids: number[],
): Promise<Map<number, number>> {
  const mapa = new Map<number, number>();
  if (ids.length === 0) return mapa;
  const r = await cx.query(
    `SELECT ite_idproduto, COUNT(*)::int AS n
       FROM itens_ped
      WHERE ite_idproduto = ANY($1::int[])
      GROUP BY ite_idproduto`,
    [ids],
  );
  for (const x of r.rows as Array<{ ite_idproduto: number; n: number }>)
    mapa.set(Number(x.ite_idproduto), Number(x.n));
  return mapa;
}

/** Grava pelos IDS. Quem chama já está numa transação. */
export async function aplicarRemocao(
  cx: Cx,
  acao: Acao,
  ids: number[],
): Promise<number> {
  if (acao === "excluir") {
    /* Ordem importa: a tabela de preços referencia o produto. */
    await cx.query(
      `DELETE FROM cad_tabelaspre WHERE itab_idprod = ANY($1::int[])`,
      [ids],
    );
    const r = await cx.query(
      `DELETE FROM cad_prod WHERE pro_id = ANY($1::int[])`,
      [ids],
    );
    return r.rowCount ?? 0;
  }
  const r = await cx.query(
    `UPDATE cad_prod SET pro_status = $1 WHERE pro_id = ANY($2::int[])`,
    [acao === "reativar", ids],
  );
  return r.rowCount ?? 0;
}

interface ConteudoRemocao {
  forId: number;
  industria: string;
  acao: Acao;
  itens: Array<{
    id: number;
    codigo: string;
    status: string;
    movimento: number;
  }>;
}

const VERBO: Record<Acao, string> = {
  inativar: "Inativar",
  reativar: "Reativar",
  excluir: "Excluir em definitivo",
};

const TEXTO_DO_MODO: Record<string, string> = {
  igual: "igual a",
  comeca: "começando com",
  termina: "terminando em",
  contem: "contendo",
};

export const atoDaAcao = (acao: Acao) =>
  acao === "excluir" ? ("excluir" as const) : ("inativar" as const);

export function montarPreviaRemocao(p: {
  forId: number;
  industria: string;
  acao: Acao;
  criterio: Criterio;
  itens: ItemSelecionado[];
  movimento: Map<number, number>;
}): Preparada {
  const comMovimento = p.itens.filter((x) => p.movimento.get(Number(x.pro_id)));
  const linhasDePedido = [...p.movimento.values()].reduce((s, n) => s + n, 0);
  const conteudo: ConteudoRemocao = {
    forId: p.forId,
    industria: p.industria,
    acao: p.acao,
    itens: p.itens
      .map((x) => ({
        id: Number(x.pro_id),
        codigo: x.pro_codprod,
        status: rotuloDaSituacao(x.pro_status),
        /* O movimento só decide na exclusão: ao inativar, um pedido novo não muda o efeito. */
        movimento:
          p.acao === "excluir" ? (p.movimento.get(Number(x.pro_id)) ?? 0) : 0,
      }))
      .sort((a, b) => a.id - b.id),
  };
  const avisos: string[] = [];
  if (p.acao === "excluir")
    avisos.push("Excluir não tem desfazer: o cadastro é apagado.");
  /* Excluir com item que já saiu em pedido tem IMPEDIMENTO, que já diz isso (e a tabela traz as linhas de pedido
     de cada item): repetir a frase como aviso era o mesmo recado duas vezes. Ao inativar não há impedimento, e o
     aviso segue ("o histórico não muda"). */
  if (comMovimento.length && p.acao !== "excluir")
    avisos.push(
      `${comMovimento.length} item(ns) já saíram em pedido (${linhasDePedido} linhas).` +
        " O histórico não muda.",
    );
  const mudam = idsQueMudam(p.acao, p.itens).length;
  const ficam = p.itens.length - mudam;
  if (ficam && mudam) avisos.push(avisoDosQueFicam(p.acao, ficam));
  const impedimento =
    p.acao === "excluir" && comMovimento.length
      ? impedimentoDeExclusao(comMovimento.length)
      : mudam === 0
        ? nadaAFazer(p.acao, ficam)
        : null;
  /* O título conta o que muda; sem nada a mudar, o que foi pedido. */
  const n = mudam || p.itens.length;
  return {
    ato: atoDaAcao(p.acao),
    entrada: {
      forId: p.forId,
      industria: p.industria,
      acao: p.acao,
      codigos: p.criterio.codigos,
      padrao: p.criterio.padrao,
    },
    conteudo: conteudo as unknown as Record<string, unknown>,
    exibicao: {
      titulo: `${VERBO[p.acao]} ${n} item(ns) da ${p.industria}`,
      resumo: p.criterio.codigos
        ? `${p.criterio.codigos.length} código(s) informado(s)`
        : `Código ${TEXTO_DO_MODO[p.criterio.padrao.modo] ?? "igual a"} "${p.criterio.padrao.valor}"`,
      irreversivel: p.acao === "excluir",
      avisos,
      impedimento,
      colunas: [
        { chave: "codigo", rotulo: "Código" },
        { chave: "nome", rotulo: "Produto" },
        { chave: "situacao", rotulo: "Situação na prévia" },
        { chave: "linhas_de_pedido", rotulo: "Linhas de pedido" },
      ],
      linhas: p.itens.map((x) => ({
        codigo: x.pro_codprod,
        nome: x.pro_nome,
        situacao: rotuloDaSituacao(x.pro_status),
        linhas_de_pedido: p.movimento.get(Number(x.pro_id)) ?? 0,
      })),
    },
  };
}

export const executorRemoverItens: ExecutorDePrevia = {
  ferramenta: "remover_itens",

  tela: (ato) => ({
    chave: "tabelas-precos",
    flag: ato === "excluir" ? "excluir" : "modificar",
  }),

  async conferir(cx, conteudo) {
    const c = conteudo as unknown as ConteudoRemocao;
    const ids = c.itens.map((x) => x.id);
    /* Trava as linhas-alvo em ordem de id: o que se confere é o que se grava. */
    const r = await cx.query(
      `SELECT pro_id, pro_status FROM cad_prod
        WHERE pro_id = ANY($1::int[]) AND pro_industria = $2
        ORDER BY pro_id FOR UPDATE`,
      [ids, c.forId],
    );
    const agora = new Map(
      (r.rows as Array<{ pro_id: number; pro_status: boolean | null }>).map(
        (x) => [Number(x.pro_id), rotuloDaSituacao(x.pro_status)],
      ),
    );
    const movimento =
      c.acao === "excluir" ? await movimentoDosItens(cx, ids) : new Map();
    const diferencas: Diferenca[] = [];
    for (const item of c.itens) {
      const status = agora.get(item.id);
      if (status === undefined)
        diferencas.push({
          id: item.id,
          item: item.codigo,
          o_que: "não está mais no catálogo desta indústria",
        });
      else if (status !== item.status)
        diferencas.push({
          id: item.id,
          item: item.codigo,
          o_que: "a situação mudou",
        });
      else if (
        c.acao === "excluir" &&
        (movimento.get(item.id) ?? 0) !== item.movimento
      )
        diferencas.push({
          id: item.id,
          item: item.codigo,
          o_que: "o movimento em pedidos mudou",
        });
    }
    return diferencas;
  },

  async aplicar(cx, conteudo) {
    const c = conteudo as unknown as ConteudoRemocao;
    const ids = c.itens
      .filter((x) => !jaEstaNaSituacao(c.acao, x.status))
      .map((x) => x.id);
    const afetados = await aplicarRemocao(cx, c.acao, ids);
    if (afetados !== ids.length)
      throw new Error(
        `remover_itens: esperava ${ids.length} linha(s), a gravação alcançou ${afetados}`,
      );
    return {
      afetados,
      mensagem: mensagemDoFeito(
        c.acao,
        afetados,
        c.itens.length - ids.length,
        c.industria,
      ),
    };
  },

  async preparar(cx, entrada) {
    const forId = Number(entrada.forId);
    const acao = entrada.acao as Acao;
    const criterio = {
      codigos: (entrada.codigos as string[] | null) ?? null,
      padrao:
        (entrada.padrao as { modo: string; valor: string } | null) ?? null,
    } as Criterio;
    const itens = await selecionarItens(cx, forId, criterio);
    if (itens.length === 0) return null;
    const movimento = await movimentoDosItens(
      cx,
      itens.map((x) => Number(x.pro_id)),
    );
    return montarPreviaRemocao({
      forId,
      industria: String(entrada.industria),
      acao,
      criterio,
      itens,
      movimento,
    });
  },
};
