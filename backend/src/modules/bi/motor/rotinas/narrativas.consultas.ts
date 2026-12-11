/**
 * SQL da narrativa 5 (clientes ativos sem comprar há 90+ dias) — PURO, só SELECT, mesma disciplina de `consultas.ts`:
 * data só por `dl` (literal validado), filtros de dimensão por `onde()` como `$n`, schema só por `consultaDe`. Lê o resumo
 * por pedido (`mv_vendas_pedido`; colunas cliente_id, data, valor, cliente_ativo, industria_ativa), com o mesmo SQL sobre a
 * view como `fallback` para o tenant sem as tabelas. A janela é FIXA (12 meses até o "dados até", só realizado): o filtro de
 * período do filtro global não vale aqui (o cartão declara isso); as dimensões valem.
 */
import { consultaDe } from "../chart/fonte-vendas";
import { Params, type Consulta } from "../chart/sql";
import { dimensoes, dl, eE } from "./consultas";
import type { Escopo } from "./escopo";
import { DIAS_SEM_COMPRAR } from "./narrativas";
import { isoDe, somaDias, type Janelas } from "./periodo";

/**
 * Um cliente por linha do agrupamento: valor do histórico na janela e a última compra; só entra quem está há
 * `DIAS_SEM_COMPRAR` dias ou mais sem comprar. Cliente e indústria ATIVOS (o REP não trabalha o que está inativo).
 */
export function consultaClientesSemComprar(schema: string, j: Janelas, esc?: Escopo): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoes(p, esc));
    const corte = isoDe(somaDias(j.ultimoDia, -DIAS_SEM_COMPRAR));
    return {
      sql:
        `select count(*)::int as clientes, round(coalesce(sum(v), 0)::numeric, 2)::float8 as valor from (` +
        `select cliente_id, sum(valor) as v, max(data) as ult from ${r.tabela} ` +
        `where cliente_ativo and industria_ativa and cliente_id is not null ` +
        `and data >= ${dl(j.meses.de)} and data <= ${dl(isoDe(j.ultimoDia))}${dim} ` +
        `group by cliente_id having max(data) <= ${dl(corte)}) x`,
      params: p.valores,
    };
  });
}
