/**
 * LEITOR DO DOCUMENTO DO PEDIDO (F10e-1, RN-ENV-P1): lê o que está GRAVADO, numa transação de leitura, com lista FECHADA de
 * colunas (nunca `SELECT *`). Cabeçalho e itens vêm de `repo.lerCabecalho`/`repo.lerItens` (a mesma fonte do
 * `GET /orders/:p/:i`); os totais são `totaisComResumo` (a mesma de `pedido.exibicao.ts`). Itens pela chave
 * `(pedido, indústria)`; o PDF não recalcula nada.
 *
 * NUNCA lidos aqui (RN-ENV-P4): `for_percom`, `vin_percom`, `ven_comissao`, `gru_percomiss`, metas, custos, notas,
 * eventos. O oráculo T-P7 prova que nenhum desses valores chega ao texto do documento.
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import * as repo from "../pedido.repositorio";
import type { Cx, Linha } from "../pedido.repositorio";
import { totaisComResumo, type ResumoFinanceiro } from "../pedido.exibicao";
import {
  emTransacao,
  exigirPedidoVisivel,
  exigirTenantDeLeituraV2,
  transmissaoDoPedido,
  validarChave,
} from "../pedido.service";
import { ErroPedido, type TransmissaoDoPedido } from "../pedido.tipos";

export interface DadosDocumento {
  cab: Linha;
  itens: Linha[];
  totais: {
    bruto: string;
    liquido: string;
    com_ipi: string;
  } & ResumoFinanceiro;
  /** `pro_*` por `ite_idproduto` (código original, conversão, peso, embalagem). */
  produtos: Map<string, Linha>;
  /** nome do grupo por código (`grupos`). */
  grupos: Map<string, string>;
  /** pedido do cliente (`ite_numpedcli`) por `ite_lancto`; vazio = sem OC própria na linha. */
  ocPorItem: Map<string, string>;
  /** código do grupo por `ite_lancto`. */
  grupoDoItem: Map<string, string>;
  cliente: Linha | null;
  observacaoParticular: string | null;
  industria: Linha | null;
  vendedor: string | null;
  transportadora: Linha | null;
  empresa: Linha | null;
  transmissao: TransmissaoDoPedido;
}

const q = async (
  cx: Cx,
  sql: string,
  params: unknown[] = [],
): Promise<Linha[]> => (await cx.query(sql, params)).rows as Linha[];

/**
 * Lê tudo o que o documento precisa, dentro da transação `cx` (a mesma do escopo). Em READ COMMITTED cada comando tem o
 * seu snapshot: cabeçalho e itens podem sair de versões diferentes se alguém grava no meio. Por isso a `ped_versao` é
 * relida no FIM; mudou = repete a leitura uma vez; mudou de novo = 409 (nunca um documento com pedaços de duas versões).
 */
export async function lerDadosDoDocumento(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<DadosDocumento> {
  for (let tentativa = 1; ; tentativa++) {
    const dados = await lerUmaVez(cx, pedido, industria);
    const fim = (
      await q(
        cx,
        `SELECT ped_versao::text AS v FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2`,
        [pedido, industria],
      )
    )[0]?.v;
    if (fim === dados.cab.ped_versao) return dados;
    if (tentativa >= 2) {
      throw new ErroPedido(
        "PEDIDO_MUDOU",
        "O pedido foi alterado enquanto o documento era montado. Tente de novo.",
        409,
      );
    }
  }
}

async function lerUmaVez(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<DadosDocumento> {
  const cab = await repo.lerCabecalho(cx, pedido, industria);
  if (!cab) {
    throw new ErroPedido(
      "PEDIDO_NAO_ENCONTRADO",
      "Pedido não encontrado.",
      404,
    );
  }
  const itens = await repo.lerItens(cx, pedido, industria);

  const ids = [
    ...new Set(itens.map((i) => i.proid).filter((x): x is string => !!x)),
  ];
  const produtos = new Map<string, Linha>();
  if (ids.length > 0) {
    const r = await q(
      cx,
      `SELECT pro_id::text AS id, pro_codigooriginal AS original, pro_conversao AS conversao,
              pro_peso::numeric::text AS peso, pro_embalagem::text AS embalagem,
              pro_grupo::text AS grupo
         FROM cad_prod WHERE pro_id = ANY($1::int[])`,
      [ids.map((x) => Number.parseInt(x, 10))],
    );
    for (const l of r) produtos.set(l.id!, l);
  }

  // `ite_grupo` está vazio em 100% dos itens do lab (F10e-0): o grupo do produto vem de `cad_prod.pro_grupo`.
  const grupoDoItem = new Map<string, string>();
  const grupos = new Map<string, string>();
  for (const i of itens) {
    const g = produtos.get(i.proid ?? "")?.grupo;
    if (g && i.lancto) grupoDoItem.set(i.lancto, g);
  }
  const gcods = [...new Set(grupoDoItem.values())].map((x) =>
    Number.parseInt(x, 10),
  );
  if (gcods.length > 0) {
    const r = await q(
      cx,
      `SELECT gru_codigo::text AS id, gru_nome AS nome FROM grupos WHERE gru_codigo = ANY($1::int[])`,
      [gcods],
    );
    for (const l of r) grupos.set(l.id!, l.nome ?? "");
  }

  const ocPorItem = new Map<string, string>();
  for (const l of await q(
    cx,
    `SELECT ite_lancto::text AS lancto, ite_numpedcli AS oc FROM itens_ped
      WHERE ite_pedido = $1 AND ite_industria = $2 AND COALESCE(btrim(ite_numpedcli), '') <> ''`,
    [pedido, industria],
  ))
    ocPorItem.set(l.lancto!, l.oc ?? "");

  const cliente =
    (
      await q(
        cx,
        `SELECT cli_codigo::text AS codigo, cli_nome, cli_nomred, cli_cnpj, cli_inscricao, cli_endereco, cli_endnum, cli_complemento,
                cli_bairro, cli_cidade, cli_uf, cli_cep, cli_fone1, cli_email, cli_emailnfe, cli_suframa,
                cli_endcob, cli_baicob, cli_cidcob, cli_cepcob, cli_ufcob
           FROM clientes WHERE cli_codigo = $1`,
        [cab.ped_cliente],
      )
    )[0] ?? null;

  const obsParticular =
    (
      await q(
        cx,
        `SELECT cli_obsparticular AS obs FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2 ORDER BY cli_lancamento LIMIT 1`,
        [cab.ped_cliente, industria],
      )
    )[0]?.obs ?? null;

  const ind =
    (
      await q(
        cx,
        `SELECT for_codigo::text AS codigo, for_nome, for_nomered, for_codrep::text AS codrep, for_logotipo,
                for_usa_menor_preco::text AS menor
           FROM fornecedores WHERE for_codigo = $1`,
        [industria],
      )
    )[0] ?? null;

  const vendedor =
    cab.ped_vendedor && cab.ped_vendedor !== "0"
      ? ((
          await q(cx, `SELECT ven_nome FROM vendedores WHERE ven_codigo = $1`, [
            cab.ped_vendedor,
          ])
        )[0]?.ven_nome ?? null)
      : null;

  const transportadora =
    cab.ped_transp && cab.ped_transp !== "0"
      ? ((
          await q(
            cx,
            `SELECT tra_nome, tra_cgc, tra_fone, tra_email FROM transportadora WHERE tra_codigo = $1`,
            [cab.ped_transp],
          )
        )[0] ?? null)
      : null;

  const empresa =
    (
      await q(
        cx,
        `SELECT emp_nome, emp_cnpj, emp_fones, emp_endereco, emp_bairro, emp_cidade, emp_uf, emp_cep, emp_logotipo
           FROM empresa_status ORDER BY emp_id LIMIT 1`,
      )
    )[0] ?? null;

  const transmissao = await transmissaoDoPedido(cx, pedido, industria, []);

  return {
    cab,
    itens,
    totais: totaisComResumo({
      bruto: cab.bru ?? "0",
      liquido: cab.liq ?? "0",
      com_ipi: cab.ipi ?? "0",
    }),
    produtos,
    grupos,
    grupoDoItem,
    ocPorItem,
    cliente,
    observacaoParticular: obsParticular,
    industria: ind,
    vendedor,
    transportadora,
    empresa,
    transmissao,
  };
}

/**
 * Mesmas checagens de acesso do `GET /orders/:p/:i` (tenant de ensaio, escopo de carteira, 404 idêntico) e leitura em
 * transação SOMENTE LEITURA (depois do alfinete no primário). Nenhum efeito colateral.
 */
export async function lerDocumentoDoPedido(
  req: Request,
  chave: { pedido: string; industria: number | string },
): Promise<DadosDocumento> {
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  return emTransacao(req, async (cx) => {
    await cx.query("SET TRANSACTION READ ONLY");
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirPedidoVisivel(
      req,
      cx,
      escopo,
      user,
      k.pedido,
      k.industria,
      false,
    );
    return lerDadosDoDocumento(cx, k.pedido, k.industria);
  });
}
