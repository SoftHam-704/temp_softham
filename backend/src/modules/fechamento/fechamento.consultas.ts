/**
 * FECHAMENTO DO MÊS — as leituras (F1, 25/11/2026). Só SELECT, numa conexão, EM SEQUÊNCIA (o pool é de 5; F0 §6).
 *
 * Seis passos (oito consultas), todos leves — medido na F1: ~0,45–0,6 s a composição inteira no `softhamdev`:
 *   1. o "dados até" (último dia com venda P/F com itens que não está no futuro — `ultimaDataDeVendaSQL`) e o relógio;
 *   2. o cadastro de clientes (todos: o retrato conta toda venda; a fila só os ativos) com os sinais de rede e a flag de
 *      carteira de quem pede (`carteiraClienteClause`, avaliada aqui como `(TRUE <cláusula>)` — a regra é a da casa);
 *      F6: com a flag de quem não cumpre metas (`ven_cumpremetas = 'N'` = serviço interno, decisão de 04/12/2026; a
 *      coluna ainda se chama `vendedor_promotor`), que no recorte por vendedor do gestor cai em «sem dono»;
 *   3. o cadastro de indústrias, com a flag de escopo de indústria (`buildIndustryScope`, idem);
 *   4. o HISTÓRICO fechado pela tabela de resumo do BI (`mv_vendas_pedido`; a `vw_vendas` quando o tenant não a tem),
 *      do início da janela até o começo da parte ao vivo (três consultas: o resumo existe? até onde ele vai? o histórico);
 *   5. a parte AO VIVO (`pedidos` + `itens_ped`, P/F, a regra de venda da `vw_vendas`): do mês anterior — ou do mês em
 *      que o resumo parou, se ele estiver atrasado — até o "dados até". O resumo só se atualiza no sync/refresh; o mês
 *      aberto não pode depender dele;
 *   6. só para o PAPEL de gestor (D-17), as metas do mês (`ind_metas`). O REP nunca as lê (D-PF-03).
 * F3 (25/11/2026), só a partir do dia 15 (modo completo), mais duas, ainda em sequência:
 *   7. cotações vivas (C/A dos últimos 60 dias) e pedidos do portal (J) com itens — o tenant inteiro, recortado nas contas;
 *   8. o ritmo de cada cliente ativo da carteira — a consulta da Carteira em Risco (`lerRitmosDoChurn`), nunca outra.
 * F5 (25/11/2026), ainda só a partir do dia 15 e ainda em sequência, mais uma:
 *   9. os dias de compra da Carteira em Risco (a MESMA `ped` do churn: `lerDiasDeCompraDoChurn`) — o ritmo da REDE, que
 *      na «recompra vencendo» conta como UM cliente.
 * F9a (28/11/2026, o plano de fechamento inteiro no servidor): colunas a mais nas leituras que já existiam (o telefone do
 * cliente da carteira, a hora do relógio, quantos pedidos, quantos itens) e, ainda em sequência e só no modo completo:
 *   7b. as cotações antigas que continuam cotação (a base da taxa de cotação do plano de 24/11) e desde quando existe `A`;
 *  10. DEPOIS da 1ª montagem (o controller), os produtos do «Ampliar» dos alvos (`lerMixDoAmpliar`: a regra do Expandir
 *      Mix numa ida só).
 *
 * O "hoje" é o relógio do banco. `hoje` injetável existe SÓ para o teste de gabarito congelar a base em 24/11/2026.
 */
import {
  pedidoTemItensSQL,
  ultimaDataDeVendaSQL,
} from "../../shared/pedidoComItens";
import {
  percentualDoMix,
  SELO_MINIMO_COMPRADORES,
  seloDoMix,
} from "../orders/pedido.expandirMix";
import { PRODUTOS_DO_AMPLIAR } from "./fechamento.plano";
import {
  SITUACAO_DO_PORTAL,
  SITUACOES_DE_COTACAO_SQL,
  SITUACOES_DE_VENDA_SQL,
} from "../../shared/situacaoPedido";
import { clienteAtivoSQL, industriaAtivaSQL } from "../../shared/clienteAtivo";
import type { LeitorSql } from "../../shared/scope";
import { sinaisDeRedeSQL } from "../churn/redesEmRisco";
import {
  lerDiasDeCompraDoChurn,
  lerRitmosDoChurn,
  type DiaDeCompra,
  type EscopoDoChurn,
  type RitmoDoCliente,
} from "../churn/churn.service";
import { DIA_MINIMO_DA_PROJECAO } from "../bi/motor/rotinas/projecao";
import {
  DIAS_DA_COTACAO_VIVA,
  inicioDaJanela,
  type ClienteDoFechamento,
  type CotacaoAntiga,
  type DocumentoEmAberto,
  type ProdutoDoAmpliar,
  type EntradaDoFechamento,
  type IndustriaDoFechamento,
  type MetaDaIndustria,
  type VendaDoDia,
} from "./fechamento.derivados";

/** Uma cláusula ` AND …` da casa já montada, com os parâmetros dela (`$1`…). Vazia = sem recorte. */
export interface ClausulaDeEscopo {
  sql: string;
  params: unknown[];
}

export interface EscopoDaLeitura {
  gestor: boolean;
  /** D-17: a META só para o PAPEL de gestor (`podeVerMeta`) — direito à parte do `gestor` (a equipe). */
  veMeta: boolean;
  semCarteira: boolean;
  /** `carteiraClienteClause(req, params, "c.cli_vendedor")`. */
  carteira: ClausulaDeEscopo;
  /** `buildIndustryScope(req, "f.for_codigo", params).clause`. */
  industria: ClausulaDeEscopo;
  /**
   * O recorte da Carteira em Risco (`escopoDoChurn`: carteira + indústrias do operador, `$1` = a janela) para ler o ritmo
   * de cada cliente (F3: «recompra vencendo»). Ausente = a recompra não é lida (o motivo fica de fora).
   */
  churn?: EscopoDoChurn;
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const p2 = (n: number) => String(n).padStart(2, "0");

/** Primeiro dia do mês anterior ao de `iso`. */
const inicioDoMesAnterior = (iso: string): string => {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return m === 1 ? `${y - 1}-12-01` : `${y}-${p2(m - 1)}-01`;
};

const num = (v: unknown) => Number(v ?? 0);

export async function lerDadosDoFechamento(
  leitor: LeitorSql,
  escopo: EscopoDaLeitura,
  opcoes: { hoje?: string } = {},
): Promise<EntradaDoFechamento & { fonteDoHistorico: "resumo" | "view" }> {
  if (opcoes.hoje !== undefined && !DATA.test(opcoes.hoje))
    throw new Error("hoje inválido");
  const teto = opcoes.hoje ? ` AND p.ped_data <= DATE '${opcoes.hoje}'` : "";

  /* 1 — o "dados até" e o relógio */
  const r0 = await leitor.query(
    `SELECT ${ultimaDataDeVendaSQL(`p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}${teto}`)}::text AS ate,
            ${opcoes.hoje ? `DATE '${opcoes.hoje}'` : "CURRENT_DATE"}::text AS hoje,
            ${opcoes.hoje ? "NULL" : "extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo')"}::int AS hora`,
  );
  const dadosAte = (r0.rows[0]?.ate as string | null) ?? null;
  const hojeDoRelogio = String(r0.rows[0]?.hoje ?? "");
  /* F9a: a hora do relógio de São Paulo (o rótulo do momento do plano: «agora» × «amanhã cedo»); null com «hoje» injetado */
  const horaDoRelogio =
    r0.rows[0]?.hora === null || r0.rows[0]?.hora === undefined
      ? null
      : Number(r0.rows[0].hora);

  /* 2 — clientes (todos), com os sinais de rede e a flag da carteira */
  const rede = sinaisDeRedeSQL("c");
  const rc = await leitor.query(
    `SELECT c.cli_codigo::int AS id,
            COALESCE(NULLIF(btrim(c.cli_nomred), ''), btrim(c.cli_nome)) AS nome,
            (${clienteAtivoSQL("c")}) AS ativo,
            c.cli_vendedor::int AS vendedor_id,
            NULLIF(btrim(v.ven_nome), '') AS vendedor,
            (v.ven_cumpremetas = 'N') AS vendedor_promotor, -- nome antigo: 'N' é serviço interno (04/12/2026), não promotor
            ${rede.raizCnpj} AS raiz_cnpj,
            ${rede.redeLoja} AS rede_loja,
            (TRUE${escopo.carteira.sql}) AS no_escopo,
            NULLIF(btrim(c.cli_fone1), '') AS fone,
            NULLIF(btrim(c.cli_fone3), '') AS celular
       FROM clientes c
       LEFT JOIN vendedores v ON v.ven_codigo = c.cli_vendedor`,
    escopo.carteira.params,
  );
  const clientes: ClienteDoFechamento[] = rc.rows.map((r) => ({
    id: Number(r.id),
    nome: String(r.nome ?? "").trim(),
    ativo: r.ativo === true,
    vendedorId: r.vendedor_id === null ? null : Number(r.vendedor_id),
    vendedor: r.vendedor === null ? null : String(r.vendedor),
    vendedorPromotor: r.vendedor_promotor === true,
    raizCnpj: r.raiz_cnpj === null ? null : String(r.raiz_cnpj),
    redeLoja: r.rede_loja === null ? null : String(r.rede_loja),
    noEscopo: r.no_escopo === true,
    /* F9a: o telefone (`cli_fone1`, o do Ligar da casa) SÓ de quem está na carteira de quem pede */
    telefone:
      r.no_escopo === true && r.fone !== null && r.fone !== undefined
        ? String(r.fone)
        : null,
    /* F9c: o celular do WhatsApp (`cli_fone3`, sem cair no fone1), com a MESMA guarda: SÓ de quem está na carteira */
    celular:
      r.no_escopo === true && r.celular !== null && r.celular !== undefined
        ? String(r.celular)
        : null,
  }));

  /* 3 — indústrias, com a flag do escopo de indústria */
  const ri = await leitor.query(
    `SELECT f.for_codigo::int AS id,
            COALESCE(NULLIF(btrim(f.for_nomered), ''), f.for_nome) AS nome,
            (${industriaAtivaSQL("f")}) AS ativa,
            (TRUE${escopo.industria.sql}) AS no_escopo
       FROM fornecedores f`,
    escopo.industria.params,
  );
  const industrias: IndustriaDoFechamento[] = ri.rows.map((r) => ({
    id: Number(r.id),
    nome: String(r.nome ?? "").trim(),
    ativa: r.ativa === true,
    noEscopo: r.no_escopo === true,
  }));

  if (!dadosAte)
    return {
      dadosAte,
      hojeDoRelogio,
      gestor: escopo.gestor,
      semCarteira: escopo.semCarteira,
      clientes,
      industrias,
      vendas: [],
      metas: escopo.gestor && escopo.veMeta ? [] : null,
      fonteDoHistorico: "view",
    };

  /* 4 — histórico fechado pelo resumo do BI. A parte ao vivo começa no mês anterior OU no mês em que o resumo parou. */
  const ini = inicioDaJanela(dadosAte);
  const temResumo =
    (
      await leitor.query(
        `SELECT to_regclass('mv_vendas_pedido') IS NOT NULL AS existe`,
      )
    ).rows[0]?.existe === true;
  const fonte = temResumo ? "mv_vendas_pedido" : "vw_vendas";
  let iniVivo = inicioDoMesAnterior(dadosAte);
  if (temResumo) {
    const rm = await leitor.query(
      `SELECT max(data)::text AS ate FROM mv_vendas_pedido WHERE data <= $1::date`,
      [dadosAte],
    );
    const ateDoResumo = (rm.rows[0]?.ate as string | null) ?? null;
    if (!ateDoResumo) iniVivo = ini;
    else if (`${ateDoResumo.slice(0, 7)}-01` < iniVivo)
      iniVivo = `${ateDoResumo.slice(0, 7)}-01`;
  }
  const vendas: VendaDoDia[] = [];
  if (iniVivo > ini) {
    const rh = await leitor.query(
      `SELECT cliente_id::int AS cli, industria_id::int AS ind, data::text AS data, SUM(valor)::float8 AS valor
         FROM ${fonte}
        WHERE data >= $1::date AND data < $2::date
        GROUP BY 1, 2, 3`,
      [ini, iniVivo],
    );
    for (const r of rh.rows)
      vendas.push({
        clienteId: num(r.cli),
        industriaId: num(r.ind),
        data: String(r.data),
        valor: num(r.valor),
      });
  }

  /* 5 — ao vivo: a regra de venda da `vw_vendas` (P/F, soma dos itens) direto nas tabelas */
  const rv = await leitor.query(
    `SELECT p.ped_cliente::int AS cli, p.ped_industria::int AS ind, p.ped_data::text AS data,
            SUM(i.ite_totliquido)::float8 AS valor, COUNT(DISTINCT p.ped_pedido)::int AS pedidos
       FROM pedidos p
       JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      WHERE p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
        AND p.ped_data >= $1::date AND p.ped_data <= $2::date
      GROUP BY 1, 2, 3`,
    [iniVivo < ini ? ini : iniVivo, dadosAte],
  );
  for (const r of rv.rows)
    vendas.push({
      clienteId: num(r.cli),
      industriaId: num(r.ind),
      data: String(r.data),
      valor: num(r.valor),
      /* F9a: quantos pedidos (o pedido é da indústria: cliente × indústria × dia agrupa pedidos inteiros) */
      ...(r.pedidos === undefined ? {} : { pedidos: num(r.pedidos) }),
    });

  /* 6 — metas do mês: SÓ o PAPEL de gestor (D-17; o REP e o operador «livre» não leem, não recebem, não inferem) */
  let metas: MetaDaIndustria[] | null = null;
  if (escopo.gestor && escopo.veMeta) {
    const rmeta = await leitor.query(
      `SELECT m.met_industria::int AS id, COALESCE(v.meta, 0)::float8 AS meta
         FROM ind_metas m
         CROSS JOIN LATERAL (VALUES (1, m.met_jan), (2, m.met_fev), (3, m.met_mar), (4, m.met_abr), (5, m.met_mai),
                                    (6, m.met_jun), (7, m.met_jul), (8, m.met_ago), (9, m.met_set), (10, m.met_out),
                                    (11, m.met_nov), (12, m.met_dez)) v(mes, meta)
        WHERE m.met_ano = $1 AND v.mes = $2`,
      [Number(dadosAte.slice(0, 4)), Number(dadosAte.slice(5, 7))],
    );
    metas = rmeta.rows.map((r) => ({
      industriaId: num(r.id),
      meta: num(r.meta),
    }));
  }

  /* 7 e 8 — os motivos da F3, só no modo completo (antes do dia 15 a fila não é montada): */
  let documentos: DocumentoEmAberto[] | null = null;
  let cotacoesAntigas: CotacaoAntiga[] | null = null;
  let confirmadaDesde: string | null = null;
  let ritmos: RitmoDoCliente[] | null = null;
  let diasDeCompra: { hoje: string | null; dias: DiaDeCompra[] } | null = null;
  if (Number(dadosAte.slice(8, 10)) >= DIA_MINIMO_DA_PROJECAO) {
    /* 7 — cotações vivas (C/A, últimos 60 dias) e pedidos do portal (J, qualquer data) com itens, do tenant inteiro: o
       recorte de escopo e de ativos é feito nas contas, pelas mesmas flags da venda. Nada no futuro (até o "dados até"). */
    const rd = await leitor.query(
      `SELECT p.ped_pedido::text AS pedido, p.ped_cliente::int AS cli, p.ped_industria::int AS ind,
              btrim(p.ped_situacao) AS sit, p.ped_data::text AS data, SUM(i.ite_totliquido)::float8 AS valor,
              COUNT(*)::int AS itens
         FROM pedidos p
         JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE ((p.ped_situacao IN ${SITUACOES_DE_COTACAO_SQL} AND p.ped_data >= $1::date - $2::int)
               OR p.ped_situacao = '${SITUACAO_DO_PORTAL}')
          AND p.ped_data <= $1::date
        GROUP BY 1, 2, 3, 4, 5`,
      [dadosAte, DIAS_DA_COTACAO_VIVA],
    );
    documentos = rd.rows.map((r) => ({
      pedido: String(r.pedido).trim(),
      clienteId: num(r.cli),
      industriaId: num(r.ind),
      situacao: String(r.sit),
      data: String(r.data),
      valor: num(r.valor),
      ...(r.itens === undefined ? {} : { itens: num(r.itens) }),
    }));

    /* 7b — F9a: a base da «taxa de cotação» do plano de 24/11 (`METODO.md`, consulta `cotHist`): as cotações C/A de 1º de
       janeiro do ano anterior até 61 dias antes do "dados até" que CONTINUAM cotação, e se a loja comprou a mesma indústria
       (P/F com itens) em até 30 dias depois de cada uma; mais a data da primeira cotação confirmada (`A`) do tenant. O
       recorte de escopo é feito nas contas. Corrigido do método de 24/11: o «por valor» dele usava `LEAST(v, NULL)`, que no
       Postgres IGNORA o NULL e contava a cotação inteira como seguida quando não havia compra (F9a §3). */
    const rh = await leitor.query(
      `WITH cot AS (
         SELECT p.ped_cliente::int AS cli, p.ped_industria::int AS ind, p.ped_data::date AS d
           FROM pedidos p
          WHERE p.ped_situacao IN ${SITUACOES_DE_COTACAO_SQL}
            AND p.ped_data >= $2::date AND p.ped_data <= $1::date - 61
            AND ${pedidoTemItensSQL("p")})
       SELECT cot.cli, cot.ind, cot.d::text AS data,
              EXISTS (SELECT 1 FROM pedidos x
                       WHERE x.ped_cliente = cot.cli AND x.ped_industria = cot.ind
                         AND x.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
                         AND x.ped_data >= cot.d AND x.ped_data <= cot.d + 30
                         AND ${pedidoTemItensSQL("x")}) AS seguida,
              NULL::text AS desde
         FROM cot
       UNION ALL
       SELECT NULL, NULL, NULL, NULL,
              (SELECT min(p.ped_data)::text FROM pedidos p WHERE btrim(p.ped_situacao) = 'A' AND p.ped_data <= $1::date)`,
      [dadosAte, `${Number(dadosAte.slice(0, 4)) - 1}-01-01`],
    );
    cotacoesAntigas = [];
    for (const r of rh.rows) {
      if (r.cli === null || r.cli === undefined) {
        confirmadaDesde = (r.desde as string | null) ?? null;
        continue;
      }
      cotacoesAntigas.push({
        clienteId: num(r.cli),
        industriaId: num(r.ind),
        data: String(r.data),
        seguida: r.seguida === true,
      });
    }

    /* 8 — o ritmo de cada cliente ativo da carteira: a consulta da Carteira em Risco (`lerRitmosDoChurn`, a MESMA de
       `analisarChurn`), DEPOIS das outras e na mesma conexão — nunca em paralelo (pool de 5). */
    if (escopo.churn) {
      ritmos = await lerRitmosDoChurn(leitor, escopo.churn, {
        ate: opcoes.hoje,
      });
      /* 9 — F5: os dias de compra da MESMA `ped` (uma linha por cliente × dia, no recorte de indústria), de onde sai o
         ritmo da REDE (rede = um cliente na recompra). Depois do ritmo, na mesma conexão. */
      diasDeCompra = await lerDiasDeCompraDoChurn(leitor, escopo.churn, {
        ate: opcoes.hoje,
      });
    }
  }

  return {
    dadosAte,
    hojeDoRelogio,
    gestor: escopo.gestor,
    semCarteira: escopo.semCarteira,
    clientes,
    industrias,
    vendas,
    metas,
    documentos,
    ritmos,
    diasDeCompra,
    horaDoRelogio,
    cotacoesAntigas,
    confirmadaDesde,
    fonteDoHistorico: temResumo ? "resumo" : "view",
  };
}

/**
 * 10 — F9a: os produtos da lista «Ampliar» (a 2ª leitura, DEPOIS da 1ª montagem, na MESMA conexão, em sequência): para cada
 * alvo (cliente × indústria × a carteira dele), a regra do Expandir Mix (`orders/pedido.repositorio.ts:mixDaCarteira` +
 * `pedido.expandirMix.ts`) numa ida só — clientes ATIVOS da mesma carteira (`cli_vendedor` do alvo; sem vendedor = todos),
 * sem o próprio alvo, com venda P/F com itens da indústria até o "dados até"; o produto que o alvo NUNCA comprou (P/F), com
 * 2+ clientes (`SELO_MINIMO_COMPRADORES`) e linha ativa com preço > 0 em ALGUMA tabela da indústria (o plano de 24/11; no
 * editor o preço sai da tabela do pedido — F9a §3). Os `PRODUTOS_DO_AMPLIAR` primeiros por alvo (mais clientes, depois o
 * código); o selo e o % são os do Mix (`seloDoMix`, `percentualDoMix`).
 */
export async function lerMixDoAmpliar(
  leitor: LeitorSql,
  alvos: ReadonlyArray<{
    clienteId: number;
    industriaId: number;
    vendedorId: number | null;
  }>,
  dadosAte: string,
): Promise<ProdutoDoAmpliar[]> {
  if (!DATA.test(dadosAte)) throw new Error("dadosAte inválido");
  if (alvos.length === 0) return [];
  const r = await leitor.query(
    /* Desempenho (medido no lab, 20 alvos do gestor): por alvo, a conta da carteira se repetia e o anti-join do «já comprou»
       era refeito linha a linha — 19 s. Aqui a carteira é lida UMA vez por (indústria, vendedor) e o «já comprou» é
       MATERIALIZED: ~1,6 s, o mesmo resultado (o alvo nunca comprou os candidatos, então contá-lo ou não na carteira não
       muda o «n»; a base o exclui). */
    `WITH alvo AS (
       SELECT * FROM unnest($1::int[], $2::int[], $3::int[]) AS a(cli, ind, ven)),
     par AS (SELECT DISTINCT ind, ven FROM alvo),
     k AS (
       SELECT par.ind, par.ven, c.cli_codigo
         FROM par
         JOIN clientes c ON COALESCE(c.cli_tipopes, 'A') = 'A' AND (par.ven IS NULL OR c.cli_vendedor = par.ven)),
     ped AS MATERIALIZED (
       SELECT DISTINCT k.ind, k.ven, p.ped_cliente AS cli, p.ped_pedido
         FROM k
         JOIN pedidos p ON p.ped_cliente = k.cli_codigo AND p.ped_industria = k.ind
                       AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
                       AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= $4::date),
     v AS MATERIALIZED (
       SELECT ped.ind, ped.ven, ped.cli, TRIM(i.ite_produto) AS codigo
         FROM ped JOIN itens_ped i ON i.ite_pedido = ped.ped_pedido AND i.ite_industria = ped.ind
        GROUP BY 1, 2, 3, 4),
     cnt AS (SELECT ind, ven, codigo, count(*)::int AS n FROM v WHERE codigo <> '' GROUP BY 1, 2, 3),
     compradores AS (SELECT DISTINCT ind, ven, cli FROM ped),
     base AS (
       SELECT a.cli AS alvo, a.ind, a.ven,
              (SELECT count(*) FROM compradores x
                WHERE x.ind = a.ind AND x.ven IS NOT DISTINCT FROM a.ven AND x.cli <> a.cli)::int AS base
         FROM alvo a),
     ja AS MATERIALIZED (
       SELECT DISTINCT a.cli, a.ind, upper(TRIM(i.ite_produto)) AS codigo
         FROM alvo a
         JOIN pedidos p ON p.ped_cliente = a.cli AND p.ped_industria = a.ind AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
         JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria),
     cand AS (
       SELECT b.alvo, b.ind, cnt.codigo, cnt.n, b.base, pr.pro_nome AS nome,
              row_number() OVER (PARTITION BY b.alvo, b.ind ORDER BY cnt.n DESC, cnt.codigo) AS rk
         FROM base b
         JOIN cnt ON cnt.ind = b.ind AND cnt.ven IS NOT DISTINCT FROM b.ven
         JOIN LATERAL (SELECT x.pro_id, x.pro_nome FROM cad_prod x
                        WHERE x.pro_industria = cnt.ind AND TRIM(x.pro_codprod) = cnt.codigo
                        ORDER BY x.pro_id LIMIT 1) pr ON true
        WHERE cnt.n >= $5::int
          AND NOT EXISTS (SELECT 1 FROM ja WHERE ja.cli = b.alvo AND ja.ind = b.ind AND ja.codigo = upper(cnt.codigo))
          AND EXISTS (SELECT 1 FROM cad_tabelaspre t
                       WHERE t.itab_idprod = pr.pro_id AND t.itab_idindustria = cnt.ind AND COALESCE(t.itab_status, true) = true
                         AND GREATEST(COALESCE(t.itab_precobruto, 0), COALESCE(t.itab_precopromo, 0),
                                      COALESCE(t.itab_precoespecial, 0)) > 0))
     SELECT alvo::int AS cli, ind::int AS ind, codigo, n::int AS n, base::int AS base, nome
       FROM cand WHERE rk <= $6::int ORDER BY alvo, ind, rk`,
    [
      alvos.map((a) => a.clienteId),
      alvos.map((a) => a.industriaId),
      alvos.map((a) => a.vendedorId),
      dadosAte,
      SELO_MINIMO_COMPRADORES,
      PRODUTOS_DO_AMPLIAR,
    ],
  );
  return r.rows.map((x) => {
    const clientes = num(x.n);
    const base = num(x.base);
    return {
      clienteId: num(x.cli),
      industriaId: num(x.ind),
      codigo: String(x.codigo).trim(),
      nome:
        x.nome === null || x.nome === undefined ? null : String(x.nome).trim(),
      clientes,
      base,
      percentual: percentualDoMix(clientes, base),
      selo: seloDoMix(clientes, base),
    };
  });
}
