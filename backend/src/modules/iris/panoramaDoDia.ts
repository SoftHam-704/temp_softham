/**
 * O PANORAMA DO DIA — "o que importa agora" (war game `iris-cara`, fase 1; Hamilton, 05/10/2026).
 *
 * O RepOne abre com risco ("38 clientes parados"), oportunidade e variação. O modal da IRIS abria numa constelação
 * vazia. Este módulo compõe o mesmo conteúdo — DETERMINÍSTICO, sem modelo — a partir de peças que já existem e já foram
 * provadas:
 *
 *   · CARTEIRA (`ambienteCarteira`)  — quem nunca comprou, quem esfriou, maiores clientes. É a base: se falhar, o
 *     panorama falha (não há o que mostrar sem ela);
 *   · RISCO (`analisarChurn`)        — R$ em risco, quem salvar primeiro e quem encolhe sem sumir. Respeita o escopo do
 *     usuário (master vê tudo; operador só a sua carteira) — por isso a chave do cache é POR ESCOPO;
 *   · VARIAÇÃO (`variacaoAnual`)     — o ano até a data da base contra o MESMO período do ano anterior, pelos ITENS. Entra pelo construtor `comparativoAnual`, que já carrega o recorte ("até 30/09 nos dois
 *     anos") — ano cheio contra parcial deu +95% onde o comparável é +158%.
 *
 * FAIL-SOFT: risco e variação são aditivos. Se um falhar, o panorama sai sem ele (e o motivo vai para o log); só a
 * carteira é obrigatória. META (`metaDoDono`): meses fechados como manchete, indústrias inativas fora.
 */
import { ultimaDataDeVendaSQL } from "../../shared/pedidoComItens";
import type { Request } from "express";
import { db } from "../../shared/db";
import { brlCurto } from "../../shared/formatoBR";
import { podeVerMeta } from "../../shared/meta";
import { mesesFechadosDoAno } from "../../shared/mesesFechados";
import {
  analisarChurn,
  type AnaliseChurn,
  type EstadoChurn,
} from "../churn/churn.service";
import { comparativoAnual } from "./ambienteGap";
import { marcarNatureza } from "./natureza";
import {
  decidirBase,
  variacaoPct,
  linhasDasCelulas,
  type BaseParcial,
} from "./baseComparavel";
import {
  VENDA_POR_PEDIDO_SQL,
  ambienteCarteira,
} from "./environment.controller";

type Ambiente = Awaited<ReturnType<typeof ambienteCarteira>>;

export interface DadosAnuais {
  ano_a: number;
  ano_b: number;
  total: { valor_a: number; valor_b: number; variacao_pct: number | null };
  recorte: { truncado: boolean; ate_o_dia: string; explicacao: string };
  /** Só existe quando o ano anterior tem base PARCIAL no recorte (ver `baseComparavel.ts`); ausente = saída de sempre. */
  base?: BaseParcial;
}

export interface DadosMeta {
  ano: number;
  mes: number;
  dia: number;
  diasNoMes: number;
  /** Quantos meses do ano estão fechados no "dados até" (o mês do dado conta se ele vai até o último dia). */
  mesesFechados: number;
  metaFechado: number | null;
  realizadoFechado: number;
  metaMes: number | null;
  realizadoMes: number;
  vendidoSemMeta: number;
  vendidoTotal: number;
  industriasVendemSemMeta: number;
}

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

/**
 * A meta do dono (tenant inteiro): `ind_metas` (meta oficial coletiva), vendas P/F pelos itens (mesmo
 * critério do `VENDA_POR_PEDIDO_SQL`). UMA definição de meta para a casa inteira (F5 P-3, 02/11/2026), a do BI/aba
 * Metas: só indústrias ATIVAS com meta cadastrada no ano entram, no alvo E no realizado; o vendido fora delas fica
 * à parte; indústria inativa (`for_tipo2='I'`) fica fora — Hamilton, 05/10/2026: a AUTOIMPACT saiu da carteira.
 * A manchete usa os meses FECHADOS (o mês do "dados até" conta como fechado se o dado vai até o último dia dele):
 * somar o mês corrente inteiro contra poucos dias de venda faz "98%" onde o fechado é 110%. O cruzamento é por ANO
 * (a venda de uma indústria com meta no ano conta em qualquer mês), não célula a célula: a célula deixava de fora
 * o que uma indústria com meta vendeu em mês sem meta (R$ 84,5 mil no lab).
 * `null` sem pedido na base ou sem nenhuma meta no ano.
 */
export async function metaDoDono(req: Request): Promise<DadosMeta | null> {
  const c = db(req);
  const ref = await c.query(`
    SELECT to_char(${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= CURRENT_DATE")},'YYYY-MM-DD') AS hoje`);
  const hoje = (ref.rows[0] as { hoje: string | null } | undefined)?.hoje;
  if (!hoje) return null;
  const [ano, mes] = hoje.split("-").map(Number);
  const mesesFechados = mesesFechadosDoAno(ano, hoje);
  const r = await c.query(
    `WITH meta AS (
       SELECT m.met_industria AS ind, t.mes::int AS mes, round(COALESCE(t.v, 0)::numeric, 2) AS meta
         FROM ind_metas m
         JOIN fornecedores f ON f.for_codigo = m.met_industria AND COALESCE(f.for_tipo2, 'A') <> 'I'
         CROSS JOIN LATERAL unnest(ARRAY[m.met_jan, m.met_fev, m.met_mar, m.met_abr, m.met_mai, m.met_jun,
                                         m.met_jul, m.met_ago, m.met_set, m.met_out, m.met_nov, m.met_dez])
                            WITH ORDINALITY AS t(v, mes)
        WHERE m.met_ano = $1
     ),
     conj AS (SELECT DISTINCT ind FROM meta),
     venda AS (
       SELECT p.ped_industria AS ind, extract(month FROM p.ped_data)::int AS mes,
              SUM((SELECT SUM(i.ite_totliquido)::numeric FROM itens_ped i
                    WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)) AS valor
         FROM pedidos p
         JOIN fornecedores fv ON fv.for_codigo = p.ped_industria AND COALESCE(fv.for_tipo2, 'A') <> 'I'
        WHERE p.ped_situacao IN ('P','F')
          AND p.ped_data >= make_date($1, 1, 1) AND p.ped_data <= $3::date
        GROUP BY 1, 2
     )
     SELECT (SELECT SUM(meta) FROM meta WHERE mes <= $4) AS meta_fechado,
            COALESCE((SELECT SUM(valor) FROM venda WHERE ind IN (SELECT ind FROM conj) AND mes <= $4), 0) AS realizado_fechado,
            (SELECT SUM(meta) FROM meta WHERE mes = $2) AS meta_mes,
            COALESCE((SELECT SUM(valor) FROM venda WHERE ind IN (SELECT ind FROM conj) AND mes = $2), 0) AS realizado_mes,
            COALESCE((SELECT SUM(valor) FROM venda WHERE ind NOT IN (SELECT ind FROM conj)), 0) AS sem_meta,
            COALESCE((SELECT SUM(valor) FROM venda), 0) AS total,
            (SELECT COUNT(DISTINCT ind) FROM venda WHERE valor > 0 AND ind NOT IN (SELECT ind FROM conj)) AS inds_sem_meta,
            (SELECT COUNT(*) FROM meta WHERE meta > 0) AS n_meta,
            extract(day FROM $3::date)::int AS dia,
            extract(day FROM (date_trunc('month', $3::date) + interval '1 month - 1 day'))::int AS dias_no_mes`,
    [ano, mes, hoje, mesesFechados],
  );
  const l = r.rows[0] as Record<string, string | number | null> | undefined;
  if (!l || Number(l.n_meta) === 0) return null;
  const n = (v: unknown) => (v == null ? null : Number(v));
  return {
    ano,
    mes,
    dia: Number(l.dia),
    diasNoMes: Number(l.dias_no_mes),
    mesesFechados,
    metaFechado: n(l.meta_fechado),
    realizadoFechado: Number(l.realizado_fechado),
    metaMes: n(l.meta_mes),
    realizadoMes: Number(l.realizado_mes),
    vendidoSemMeta: Number(l.sem_meta),
    vendidoTotal: Number(l.total),
    industriasVendemSemMeta: Number(l.inds_sem_meta),
  };
}

const DESCRICAO_DO_ESTADO: Partial<Record<EstadoChurn, string>> = {
  PERDIDO: "parou de comprar",
  SANGRANDO: "caindo",
  ENCOLHENDO: "encolhendo",
  ATRASADO: "atrasado",
};
const SEVERIDADE: Partial<Record<EstadoChurn, string>> = {
  PERDIDO: "risco",
  SANGRANDO: "risco",
  ENCOLHENDO: "atencao",
  ATRASADO: "atencao",
};

/**
 * O ano até a data da base contra o MESMO período do ano anterior. A âncora é o último pedido P/F da base (o "hoje" do
 * laboratório, o mesmo critério do churn). Valor = SUM dos ITENS (`VENDA_POR_PEDIDO_SQL`).
 * Devolve `null` quando não há pedido nenhum (não há o que comparar).
 */
export async function variacaoAnual(req: Request): Promise<DadosAnuais | null> {
  const c = db(req);
  return variacaoAnualCom((sql, params) => c.query(sql, params));
}

/** Uma consulta ao banco do tenant: `variacaoAnual` injeta a real; os testes, uma de mentira. */
export type Consultar = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: unknown[] }>;

export const SQL_ANUAL = `
    WITH ${VENDA_POR_PEDIDO_SQL},
    ref AS (
      SELECT ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= CURRENT_DATE")} AS hoje
    )
    SELECT to_char(r.hoje, 'YYYY-MM-DD') AS hoje,
           EXTRACT(YEAR FROM r.hoje)::int AS ano,
           COALESCE(SUM(p.valor) FILTER (
             WHERE p.ped_data BETWEEN make_date(EXTRACT(YEAR FROM r.hoje)::int, 1, 1) AND r.hoje), 0) AS atual,
           COALESCE(SUM(p.valor) FILTER (
             WHERE p.ped_data BETWEEN make_date(EXTRACT(YEAR FROM r.hoje)::int - 1, 1, 1)
                                  AND (r.hoje - INTERVAL '1 year')::date), 0) AS anterior
      FROM ref r
      LEFT JOIN pv p ON true
     WHERE r.hoje IS NOT NULL
     GROUP BY r.hoje
  `;

/**
 * A BASE POR INDÚSTRIA: uma linha por (indústria, ano, mês) com as vendas já cortadas no recorte (ano corrente até
 * "hoje"; ano anterior até o mesmo dia), o início da indústria (1º pedido válido, piso 1990) e se o cadastro está
 * inativo. O mês inicial do comparável, o gatilho e as somas saem de `decidirBase` (`baseComparavel.ts`).
 * $1 = "hoje da base".
 */
export const SQL_BASE_POR_INDUSTRIA = `
    WITH ${VENDA_POR_PEDIDO_SQL},
    ref AS (
      SELECT $1::date AS hoje, EXTRACT(YEAR FROM $1::date)::int AS y, ($1::date - INTERVAL '1 year')::date AS fim_ant
    ),
    ini AS (
      SELECT p.ped_industria AS ind, MIN(p.ped_data) AS inicio
        FROM pv p WHERE p.ped_data >= DATE '1990-01-01' GROUP BY 1
    )
    SELECT p.ped_industria AS ind, f.for_nomered AS nome, to_char(i.inicio, 'YYYY-MM-DD') AS inicio,
           (COALESCE(f.for_tipo2, 'A') = 'I') AS inativa,
           CASE WHEN EXTRACT(YEAR FROM p.ped_data)::int = r.y THEN 'atual' ELSE 'anterior' END AS ano,
           EXTRACT(MONTH FROM p.ped_data)::int AS mes,
           SUM(p.valor) AS valor
      FROM pv p
      CROSS JOIN ref r
      JOIN ini i ON i.ind = p.ped_industria
      LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
     WHERE p.ped_data BETWEEN make_date(r.y, 1, 1) AND r.hoje
        OR p.ped_data BETWEEN make_date(r.y - 1, 1, 1) AND r.fim_ant
     GROUP BY p.ped_industria, f.for_nomered, i.inicio, f.for_tipo2, 5, 6`;

export async function variacaoAnualCom(
  consultar: Consultar,
): Promise<DadosAnuais | null> {
  const r = await consultar(SQL_ANUAL);
  const l = r.rows[0] as
    { hoje: string; ano: number; atual: string; anterior: string } | undefined;
  if (!l) return null;
  const atual = Number(l.atual);
  const anterior = Number(l.anterior);
  const [, mes, dia] = l.hoje.split("-");
  const dados: DadosAnuais = {
    ano_a: l.ano - 1,
    ano_b: l.ano,
    total: {
      valor_a: anterior,
      valor_b: atual,
      variacao_pct: variacaoPct(anterior, atual),
    },
    recorte: {
      truncado: true,
      ate_o_dia: `${mes}-${dia}`,
      explicacao:
        `Compara o ano até ${dia}/${mes} com o mesmo período do ano anterior, pelos itens vendidos. ` +
        `Ano cheio contra ano parcial distorce a variação.`,
    },
  };

  /* A base parcial é ADITIVA: se a consulta falhar, o cartão sai como sempre saiu (o motivo vai para o log). */
  try {
    const ind = await consultar(SQL_BASE_POR_INDUSTRIA, [l.hoje]);
    const linhas = linhasDasCelulas(
      (ind.rows as Array<Record<string, unknown>>).map((x) => ({
        ind: String(x.ind),
        nome: (x.nome as string | null) ?? null,
        inicio: String(x.inicio),
        inativa: x.inativa === true,
        ano: x.ano === "atual" ? ("atual" as const) : ("anterior" as const),
        mes: Number(x.mes),
        valor: Number(x.valor),
      })),
    );
    const base = decidirBase(linhas, l.hoje);
    if (base) dados.base = base;
  } catch (e) {
    console.error(
      "❌ [IRIS/panorama] base do comparativo falhou, o cartão sai sem o contexto:",
      (e as Error)?.message,
    );
  }
  return dados;
}

const inteiro = (n: number) => n.toLocaleString("pt-BR");

/**
 * Compõe o panorama a partir das peças — PURA (sem banco): é o que os testes exercitam. `risco` e `anual` são opcionais
 * (fail-soft). Os objetos novos entram NA FRENTE (é o que importa agora); os da carteira seguem atrás.
 */
export function comporPanorama(
  carteira: Ambiente,
  risco: AnaliseChurn | null,
  anual: DadosAnuais | null,
  meta: DadosMeta | null = null,
): Ambiente {
  const novos: unknown[] = [];
  const insights: unknown[] = [];
  const ferramentas: string[] = ["ambienteCarteira"];
  let foco = carteira.focusStatement;

  if (risco && risco.emRisco.length > 0 && risco.resumo.valorEmRiscoTotal > 0) {
    ferramentas.push("analisarChurn");
    const r = risco.resumo;
    const conc = r.concentracao;
    novos.push(
      {
        id: "risco-total",
        kind: "metrica",
        title: "Em risco",
        subtitle: "Deixou de entrar no semestre",
        icon: "alert",
        // peso máximo DE PROPÓSITO: é o número que pede ação
        weight: 0.98,
        accent: "ember",
        payload: {
          kind: "metrica",
          value: brlCurto(r.valorEmRiscoTotal),
          delta: `${inteiro(risco.referencia.emRiscoTotal)} clientes${conc ? ` · ${inteiro(conc.clientes)} cobrem 65%` : ""}`,
          deltaPositive: false,
        },
      },
      {
        id: "salvar-primeiro",
        kind: "lista",
        title: "Quem salvar primeiro",
        subtitle: "Maior valor em risco",
        icon: "target",
        weight: 0.92,
        accent: "ember",
        payload: {
          kind: "lista",
          // `detail` é UMA LINHA na casca: valor · situação, e só
          items: risco.emRisco.slice(0, 4).map((c) => ({
            name: c.nome,
            detail: `${brlCurto(c.valorEmRisco)} · ${DESCRICAO_DO_ESTADO[c.estado] ?? "em risco"}`,
            severity: SEVERIDADE[c.estado] ?? "atencao",
          })),
        },
      },
    );
    const topo = risco.emRisco[0];
    foco =
      `${brlCurto(r.valorEmRiscoTotal)} em risco, em ${inteiro(risco.referencia.emRiscoTotal)} clientes — ` +
      `comece por ${topo.nome}.`;
    if (r.invisivel.clientes > 0) {
      insights.push({
        id: "i-invisivel",
        tone: "atencao",
        title: `${inteiro(r.invisivel.clientes)} clientes estão encolhendo sem sumir`,
        body:
          `Compram no ritmo de sempre, só que muito menos — nenhum alerta de "cliente parado" pega eles. ` +
          `Somam ${brlCurto(r.invisivel.valor)} do que está em risco.`,
        action: "Ver quem está encolhendo",
      });
    }
  }

  if (anual) {
    const objeto = comparativoAnual(anual);
    if (objeto) {
      ferramentas.push("comparativoAnual");
      novos.push(objeto);
    }
  }

  if (meta) {
    const fechadoOk = meta.metaFechado != null && meta.metaFechado > 0;
    const base = fechadoOk ? meta.metaFechado! : meta.metaMes;
    const feito = fechadoOk ? meta.realizadoFechado : meta.realizadoMes;
    if (base != null && base > 0) {
      ferramentas.push("metaDoDono");
      const razao = (feito / base) * 100;
      // uma casa, como a aba Metas do BI ("110,6%"): o mesmo número em qualquer tela
      const pct = (Math.round(razao * 10) / 10).toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      });
      const dif = feito - base;
      const fechados = meta.mesesFechados ?? Math.max(0, meta.mes - 1);
      // o mês do dado só aparece "em andamento" se AINDA está aberto (dados até antes do último dia dele)
      const mesAberto = fechados < meta.mes;
      const periodo = fechadoOk
        ? `Até ${MESES[fechados - 1]}`
        : `${MESES[meta.mes - 1][0].toUpperCase()}${MESES[meta.mes - 1].slice(1)} (dia ${meta.dia} de ${meta.diasNoMes})`;
      const partes: string[] = [];
      if (fechadoOk && mesAberto && meta.metaMes != null && meta.metaMes > 0) {
        partes.push(
          `${MESES[meta.mes - 1]}: ${brlCurto(meta.realizadoMes)} de ${brlCurto(meta.metaMes)} (dia ${meta.dia} de ${meta.diasNoMes})`,
        );
      }
      if (meta.vendidoSemMeta > 0) {
        partes.push(
          `${brlCurto(meta.vendidoSemMeta)} vendidos por indústrias sem meta no ano`,
        );
      }
      novos.push({
        id: "meta-do-ano",
        kind: "metrica",
        title: "Meta",
        subtitle: periodo,
        icon: "target",
        weight: 0.9,
        accent: dif >= 0 ? "lumina" : "aureole",
        qualification: {
          scope: fechadoOk ? "meses fechados" : "mês em andamento",
          // o `delta` da casca tem teto de 60 caracteres: o que não cabe nele vai AQUI (teto 600).
          // O ⓘ cita a definição: a mesma da home e do BI (F5 P-3).
          caveat: [
            ...partes,
            "Só indústrias ativas com meta no ano, no alvo e no realizado (venda P/F pelos itens); " +
              "meses fechados até o último pedido. É a mesma conta da home e da aba Metas do BI.",
          ].join(" · "),
        },
        payload: {
          kind: "metrica",
          value: `${pct}%`,
          delta: `${dif >= 0 ? "+" : "−"}${brlCurto(Math.abs(dif))} ${dif >= 0 ? "acima" : "abaixo"} da meta`,
          deltaPositive: dif >= 0,
        },
      });
    }
  }

  return {
    ...carteira,
    focusStatement: foco,
    objects: [...novos, ...carteira.objects],
    insights: [...insights, ...carteira.insights],
    _fonte: { ...carteira._fonte, ferramentas },
  } as Ambiente;
}

/** O panorama real: a carteira é obrigatória; risco e variação entram se vierem (falha vai para o log). */
export async function ambientePanoramaDoDia(req: Request): Promise<Ambiente> {
  const [carteira, risco, anual, meta] = await Promise.allSettled([
    ambienteCarteira(req),
    analisarChurn(req, { limite: 4 }),
    variacaoAnual(req),
    /* D-13: a meta só entra para quem pode vê-la; os outros recebem o panorama sem o cartão. */
    podeVerMeta(req).then((ve) => (ve ? metaDoDono(req) : null)),
  ]);
  if (carteira.status === "rejected") throw carteira.reason;
  const ok = <T>(r: PromiseSettledResult<T>, nome: string): T | null => {
    if (r.status === "fulfilled") return r.value;
    console.error(
      `❌ [IRIS/panorama] ${nome} falhou, o panorama sai sem ele:`,
      (r.reason as Error)?.message,
    );
    return null;
  };
  /* Selo «Dado»/«Inferência»: cada bloco sai com a origem declarada (`natureza.ts`). */
  return marcarNatureza(
    comporPanorama(
      carteira.value,
      ok(risco, "risco"),
      ok(anual, "variação"),
      ok(meta, "meta"),
    ),
  );
}
