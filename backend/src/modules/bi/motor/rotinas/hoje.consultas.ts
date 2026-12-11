/**
 * Consultas SQL puras da aba Hoje (aba tática do mês aberto).
 * Lê 'mv_vendas_pedido' (com fallback automático para 'vw_vendas' pelo 'consultaDe').
 */
import { consultaDe } from "../chart/fonte-vendas";
import { Params, type Consulta } from "../chart/sql";
import { dimensoes, dl, eE } from "./consultas";
import type { Escopo } from "./escopo";
import { DIAS_SEM_COMPRAR } from "./narrativas";
import { isoDe, somaDias, umAnoAntes, type Janelas } from "./periodo";
import type { Metrica } from "./tipos";

/**
 * Consulta agregada dos vitais do MÊS ABERTO (aba Hoje):
 * - Faturamento atual (do dia 1 do mês aberto até o "dados até") e do mesmo período um ano antes;
 * - Clientes que compraram no mês aberto e no mesmo período um ano antes;
 * - Pedidos realizados no mês aberto e no mesmo período um ano antes.
 */
export function consultaResumoDoMes(
  schema: string,
  j: Janelas,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoes(p, esc));
    const anoAtual = j.ultimoDia.y;
    const mesAtual = j.ultimoDia.m;
    const iniAtual = isoDe({ y: anoAtual, m: mesAtual, d: 1 });
    const fimAtual = isoDe(j.ultimoDia);

    const anoAnt = anoAtual - 1;
    const iniAnt = isoDe({ y: anoAnt, m: mesAtual, d: 1 });
    const fimAnt = isoDe(umAnoAntes(j.ultimoDia));

    const condAtual = `(data >= ${dl(iniAtual)} and data <= ${dl(fimAtual)})`;
    const condAnt = `(data >= ${dl(iniAnt)} and data <= ${dl(fimAnt)})`;

    return {
      sql:
        `with f as materialized (` +
        `select data, cliente_id, pedido_chave, valor${metrica === "pecas" ? ", quantidade" : ""} ` +
        `from ${r.tabela} ` +
        `where (${condAtual} or ${condAnt})${dim}` +
        `) ` +
        `select ` +
        `round(coalesce(sum(case when ${condAtual} then valor end), 0)::numeric, 2)::float8 as fat_atual, ` +
        `round(coalesce(sum(case when ${condAnt} then valor end), 0)::numeric, 2)::float8 as fat_ant, ` +
        `count(distinct case when ${condAtual} then cliente_id end)::int as cli_atual, ` +
        `count(distinct case when ${condAnt} then cliente_id end)::int as cli_ant, ` +
        `count(distinct case when ${condAtual} then pedido_chave end)::int as ped_atual, ` +
        `count(distinct case when ${condAnt} then pedido_chave end)::int as ped_ant` +
        // Peças só quando a chave pede peças (valores = o SQL de sempre).
        (metrica === "pecas"
          ? `, round(coalesce(sum(case when ${condAtual} then quantidade end), 0)::numeric, 3)::float8 as qtd_atual, ` +
            `round(coalesce(sum(case when ${condAnt} then quantidade end), 0)::numeric, 3)::float8 as qtd_ant `
          : " ") +
        `from f`,
      params: p.valores,
    };
  });
}

/**
 * Consulta SQL da lista de clientes que pararam de comprar (90+ dias sem pedido).
 * Janela FIXA: 12 meses até o 'dados até'. Apenas clientes e indústrias ativos.
 */
export function consultaListaClientesSemComprar(
  schema: string,
  j: Janelas,
  limite = 20,
  esc?: Escopo,
): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoes(p, esc));
    const corte = isoDe(somaDias(j.ultimoDia, -DIAS_SEM_COMPRAR));
    const paramLimite = p.add(limite, "int");
    return {
      sql:
        `select cliente_id, min(coalesce(nullif(btrim(cliente), ''), '—')) as cliente, ` +
        `round(coalesce(sum(valor), 0)::numeric, 2)::float8 as valor_12m, ` +
        `to_char(max(data), 'YYYY-MM-DD') as ultima_compra, ` +
        `(${dl(isoDe(j.ultimoDia))}::date - max(data))::int as dias_sem_comprar ` +
        `from ${r.tabela} ` +
        `where cliente_ativo and industria_ativa and cliente_id is not null ` +
        `and data >= ${dl(j.meses.de)} and data <= ${dl(isoDe(j.ultimoDia))}${dim} ` +
        `group by cliente_id having max(data) <= ${dl(corte)} ` +
        `order by valor_12m desc nulls last limit ${paramLimite}`,
      params: p.valores,
    };
  });
}
