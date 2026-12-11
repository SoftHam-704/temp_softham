/**
 * CONTA-CORRENTE DAS REPRESENTADAS — as leituras (SQL). Todo dinheiro é calculado AQUI, no PostgreSQL (numeric), e sai em
 * TEXTO decimal: o servidor monta as frases e a tela só mostra (K1).
 *
 *  K1 · BASE = NOTA REGISTRADA (`fatura_ped`): `fat_valorfat` (double) arredondado a 2 casas POR NOTA antes de somar; a
 *       competência é o mês de `fat_datafat`; nota × pedido SEMPRE por (pedido, indústria) — o V1 juntava só pelo número
 *       (`reports.routes.ts:933,1051`) e DOBRAVA a nota quando o número se repetia em duas indústrias. Sem nota, não há
 *       apuração: pedido `F` sem nota não entra (nunca se estima).
 *  K3 · Escritório = valor × % cheio da indústria (`for_percom`), como o V1, sem regra de grupo. Preposto fica fora.
 *  K4 · Nota do V1 com `fat_percent` > 0 usa o `fat_comissao` gravado (`legado_v1`); nota do V1 0/0 vai para a FILA «nota
 *       sem %» (o V1 gravava 0/0 na baixa por XML, `nfe.controller.ts:381-389`). Nunca 0 silencioso nem recálculo.
 *  K2 · Competência FECHADA vale o que está congelado em `fin_comissao_nota` (o % de hoje não reescreve o passado); nota
 *       lançada depois aparece como PENDENTE e nunca muda o valor fechado; nota apagada depois do fechamento fica marcada.
 *  NFS-e (V1 `fin_nfse`, a última coisa do sistema): faturado à indústria = Σ `vr_bruto` fora de CANCELADA/ERRO (CONTROLE, PENDENTE e EMITIDA contam: o V1 lança o mês antes de emitir); recebido = Σ das
 *       marcadas «Transferido» (o V1 não tinha Contas a Receber para isso). A ponte NFS-e × apuração é a fase K3.
 *
 * As tabelas opcionais (`fin_comissao_nota` da K2, `fin_nfse`, a coluna `fat_origem` da ponte do Faturar) são conferidas
 * no catálogo a cada leitura: sem elas, a conta-corrente roda em PRÉVIA (nada quebra no `softhamdev` antes do dia D).
 */
import type { PoolClient } from "pg";

export type Leitor = Pick<PoolClient, "query">;
type Linha = Record<string, string | null>;

const q = async (cx: Leitor, sql: string, params: unknown[] = []) =>
  (await cx.query(sql, params)).rows as Linha[];

export interface Instalacao {
  /** `fin_comissao_nota` existe (K2: fechar/reabrir) */
  fechamento: boolean;
  /** `fin_nfse` existe */
  nfse: boolean;
  /** `fatura_ped.fat_origem` existe (a ponte do Faturar separa nota do V2 × V1) */
  origemDaNota: boolean;
}

export async function instalacao(cx: Leitor): Promise<Instalacao> {
  const r = await q(
    cx,
    `SELECT (to_regclass('fin_comissao_nota') IS NOT NULL)::text AS fechamento,
            (to_regclass('fin_nfse') IS NOT NULL)::text AS nfse,
            EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('fatura_ped') AND attname = 'fat_origem'
                       AND NOT attisdropped)::text AS origem`,
  );
  return {
    fechamento: r[0]?.fechamento === "true",
    nfse: r[0]?.nfse === "true",
    origemDaNota: r[0]?.origem === "true",
  };
}

const NUMERO_VALIDO = (col: string) =>
  `(${col} IS NOT NULL AND ${col}::text NOT IN ('NaN', 'Infinity', '-Infinity'))`;

/**
 * As NOTAS do período, classificadas (uma linha por nota + as linhas fechadas cuja nota sumiu). Parâmetros:
 * `$1` início (date), `$2` fim exclusivo (date), `$3` competência inicial, `$4` competência final, `$5` indústria (ou NULL).
 */
export function sqlDasLinhas(i: Instalacao): string {
  const k = i.fechamento
    ? `LEFT JOIN fin_comissao_nota k ON k.fat_pedido = f.fat_pedido AND k.fat_industria = f.fat_industria
                                   AND k.fat_lancto = f.fat_lancto AND k.estornado_em IS NULL`
    : "";
  const kCols = i.fechamento
    ? "k.percentual AS pct_k, k.valor AS valor_k, k.base AS base_k"
    : "NULL::numeric AS pct_k, NULL::numeric AS valor_k, NULL::numeric AS base_k";
  /* Sem a tabela de fechamento, $3 e $4 não aparecem em lugar nenhum e o Postgres recusa o parâmetro solto («could not
     determine data type of parameter $3», 500 achado na varredura de 30/11 no softhamdev, que ainda não tem a DDL). A
     tautologia NULL-segura só dá o TIPO aos dois parâmetros; não filtra nada. */
  const tipar = i.fechamento
    ? ""
    : " AND $3::text IS NOT DISTINCT FROM $3::text AND $4::text IS NOT DISTINCT FROM $4::text";
  const v2 = i.origemDaNota ? "COALESCE(f.fat_origem, 'v1') <> 'v1'" : "false";
  const orfas = i.fechamento
    ? `UNION ALL
       SELECT k.fat_pedido, k.fat_industria AS ind, k.fat_lancto, NULL::varchar AS nf, NULL::text AS datafat, k.competencia::text AS comp,
              k.base, k.percentual, k.valor, 'orfa'::text AS classe, NULL::int AS cliente, NULL::text AS cliente_nome
         FROM fin_comissao_nota k
        WHERE k.estornado_em IS NULL AND k.competencia BETWEEN $3 AND $4 AND ($5::int IS NULL OR k.fat_industria = $5)
          AND NOT EXISTS (SELECT 1 FROM fatura_ped f2 WHERE f2.fat_pedido = k.fat_pedido AND f2.fat_industria = k.fat_industria
                                                        AND f2.fat_lancto = k.fat_lancto)`
    : "";
  return `
    WITH n AS (
      SELECT f.fat_pedido, f.fat_industria AS ind, f.fat_lancto, f.fat_nf AS nf, to_char(f.fat_datafat, 'DD/MM/YYYY') AS datafat,
             to_char(f.fat_datafat, 'YYYY-MM') AS comp,
             CASE WHEN ${NUMERO_VALIDO("f.fat_valorfat")} THEN round(f.fat_valorfat::numeric, 2) END AS base,
             f.fat_percent, f.fat_comissao, ${v2} AS v2,
             CASE WHEN ${NUMERO_VALIDO("fo.for_percom")} THEN round(fo.for_percom::numeric, 4) END AS pct_hoje,
             p.ped_cliente AS cliente, COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS cliente_nome,
             ${kCols}
        FROM fatura_ped f
        JOIN fornecedores fo ON fo.for_codigo = f.fat_industria
        LEFT JOIN pedidos p ON p.ped_pedido = f.fat_pedido AND p.ped_industria = f.fat_industria
        LEFT JOIN clientes c ON c.cli_codigo = p.ped_cliente
        ${k}
       WHERE f.fat_datafat >= $1::date AND f.fat_datafat < $2::date AND ($5::int IS NULL OR f.fat_industria = $5)${tipar}
    ), c AS (
      SELECT n.*,
             CASE
               WHEN valor_k IS NOT NULL THEN 'fechada'
               WHEN base IS NULL OR base <= 0 THEN 'sem_valor'
               WHEN NOT v2 AND fat_percent > 0 AND fat_percent <= 100 AND fat_comissao >= 0 THEN 'legado_v1'
               WHEN NOT v2 THEN 'v1_sem_pct'
               WHEN pct_hoje > 0 AND pct_hoje <= 100 THEN 'apurado'
               ELSE 'industria_sem_pct'
             END AS classe
        FROM n
    )
    SELECT fat_pedido, ind, fat_lancto, nf, datafat, comp,
           CASE WHEN classe = 'fechada' THEN base_k ELSE base END AS base,
           CASE classe WHEN 'fechada' THEN pct_k WHEN 'legado_v1' THEN fat_percent::numeric WHEN 'apurado' THEN pct_hoje END AS percentual,
           CASE classe WHEN 'fechada' THEN valor_k WHEN 'legado_v1' THEN fat_comissao::numeric
                       WHEN 'apurado' THEN round(base * pct_hoje / 100, 2) END AS valor,
           classe, cliente, cliente_nome
      FROM c
    ${orfas}`;
}

/**
 * A conta-corrente: indústria × competência (apurado · NFS-e · recebido · a faturar · a receber), mais as contagens que a
 * situação da linha usa. Mesmos parâmetros de `sqlDasLinhas`.
 */
export function sqlDoResumo(i: Instalacao): string {
  const nfse = i.nfse
    ? `SELECT for_codigo AS ind, competencia::text AS comp, sum(vr_bruto) AS faturado,
              COALESCE(sum(vr_bruto) FILTER (WHERE transf), 0) AS recebido, count(*) AS n_nfse
         FROM fin_nfse
        WHERE competencia BETWEEN $3 AND $4 AND upper(COALESCE(status, '')) NOT IN ('CANCELADA', 'ERRO')
          AND ($5::int IS NULL OR for_codigo = $5)
        GROUP BY 1, 2`
    : `SELECT NULL::int AS ind, NULL::text AS comp, NULL::numeric AS faturado, NULL::numeric AS recebido, NULL::bigint AS n_nfse WHERE false`;
  const fech = i.fechamento
    ? `SELECT fat_industria AS ind, competencia::text AS comp, max(fechado_em) AS em,
              (array_agg(fechado_por_nome ORDER BY fechado_em DESC))[1] AS por
         FROM fin_comissao_nota WHERE estornado_em IS NULL GROUP BY 1, 2`
    : `SELECT NULL::int AS ind, NULL::text AS comp, NULL::timestamptz AS em, NULL::text AS por WHERE false`;
  return `
    WITH l AS (${sqlDasLinhas(i)}),
    nf AS (${nfse}),
    fe AS (${fech}),
    ag AS (
      SELECT ind, comp,
             count(*) FILTER (WHERE classe <> 'orfa') AS notas,
             COALESCE(sum(base) FILTER (WHERE classe <> 'orfa'), 0) AS base,
             count(*) FILTER (WHERE classe IN ('sem_valor', 'v1_sem_pct', 'industria_sem_pct')) AS na_fila,
             COALESCE(sum(valor) FILTER (WHERE classe IN ('fechada', 'orfa')), 0) AS v_fechado,
             COALESCE(sum(valor) FILTER (WHERE classe IN ('apurado', 'legado_v1')), 0) AS v_previa,
             count(*) FILTER (WHERE classe IN ('apurado', 'legado_v1')) AS n_previa,
             count(*) FILTER (WHERE classe = 'orfa') AS orfas
        FROM l GROUP BY 1, 2
    ),
    ch AS (SELECT ind, comp FROM ag UNION SELECT ind, comp FROM nf),
    r AS (
      SELECT ch.ind, ch.comp, COALESCE(NULLIF(btrim(fo.for_nomered), ''), fo.for_nome, ch.ind::text) AS industria_nome,
             (fe.ind IS NOT NULL) AS fechada, to_char(fe.em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS fechado_em, fe.por AS fechado_por,
             COALESCE(ag.notas, 0) AS notas, COALESCE(ag.na_fila, 0) AS na_fila, COALESCE(ag.orfas, 0) AS orfas,
             COALESCE(ag.base, 0) AS base,
             CASE WHEN fe.ind IS NOT NULL THEN COALESCE(ag.v_fechado, 0) ELSE COALESCE(ag.v_previa, 0) END AS apurado,
             CASE WHEN fe.ind IS NOT NULL THEN COALESCE(ag.n_previa, 0) ELSE 0 END AS pendentes,
             CASE WHEN fe.ind IS NOT NULL THEN COALESCE(ag.v_previa, 0) ELSE 0 END AS pendente_valor,
             CASE WHEN fe.ind IS NULL THEN COALESCE(ag.n_previa, 0) ELSE 0 END AS a_fechar,
             COALESCE(nf.faturado, 0) AS faturado, COALESCE(nf.recebido, 0) AS recebido, COALESCE(nf.n_nfse, 0) AS n_nfse
        FROM ch
        LEFT JOIN ag ON ag.ind = ch.ind AND ag.comp = ch.comp
        LEFT JOIN nf ON nf.ind = ch.ind AND nf.comp = ch.comp
        LEFT JOIN fe ON fe.ind = ch.ind AND fe.comp = ch.comp
        LEFT JOIN fornecedores fo ON fo.for_codigo = ch.ind
    )
    SELECT ind::text, comp, industria_nome, fechada::text, fechado_em, fechado_por,
           notas::text, na_fila::text, orfas::text, pendentes::text, a_fechar::text, n_nfse::text,
           base::numeric(15,2)::text AS base, apurado::numeric(15,2)::text AS apurado,
           pendente_valor::numeric(15,2)::text AS pendente_valor,
           faturado::numeric(15,2)::text AS faturado, recebido::numeric(15,2)::text AS recebido,
           (apurado - faturado)::numeric(15,2)::text AS a_faturar, (faturado - recebido)::numeric(15,2)::text AS a_receber
      FROM r`;
}

export interface Periodo {
  inicio: string;
  fimExclusivo: string;
  de: string;
  ate: string;
}

const params = (p: Periodo, industria: number | null) => [
  p.inicio,
  p.fimExclusivo,
  p.de,
  p.ate,
  industria,
];

export async function lerResumo(
  cx: Leitor,
  i: Instalacao,
  p: Periodo,
  industria: number | null,
): Promise<{ linhas: Linha[]; total: Linha }> {
  const base = sqlDoResumo(i);
  const linhas = await q(
    cx,
    `SELECT * FROM (${base}) x ORDER BY comp DESC, industria_nome`,
    params(p, industria),
  );
  const total = await q(
    cx,
    `SELECT COALESCE(sum(base::numeric), 0)::numeric(15,2)::text AS base, COALESCE(sum(apurado::numeric), 0)::numeric(15,2)::text AS apurado,
            COALESCE(sum(faturado::numeric), 0)::numeric(15,2)::text AS faturado, COALESCE(sum(recebido::numeric), 0)::numeric(15,2)::text AS recebido,
            COALESCE(sum(a_faturar::numeric), 0)::numeric(15,2)::text AS a_faturar, COALESCE(sum(a_receber::numeric), 0)::numeric(15,2)::text AS a_receber,
            COALESCE(sum(na_fila::int), 0)::text AS na_fila, COALESCE(sum(notas::int), 0)::text AS notas
       FROM (${base}) x`,
    params(p, industria),
  );
  return { linhas, total: total[0]! };
}

/** As notas (e linhas fechadas órfãs) de UMA indústria × competência, para a gaveta de detalhe. */
export async function lerNotas(
  cx: Leitor,
  i: Instalacao,
  p: Periodo,
  industria: number,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT fat_pedido, ind::text, fat_lancto::text, nf, datafat, comp, base::numeric(15,2)::text AS base,
            percentual::numeric(7,4)::text AS percentual, valor::numeric(15,2)::text AS valor, classe, cliente::text, cliente_nome
       FROM (${sqlDasLinhas(i)}) x
      ORDER BY (classe = 'orfa'), datafat NULLS LAST, fat_pedido, fat_lancto`,
    params(p, industria),
  );
}

/** A FILA «nota sem %» (T2) do período: as notas que a apuração NÃO conta (marca e mostra). */
export async function lerFila(
  cx: Leitor,
  i: Instalacao,
  p: Periodo,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT x.fat_pedido, x.ind::text, COALESCE(NULLIF(btrim(fo.for_nomered), ''), fo.for_nome) AS industria_nome, x.fat_lancto::text,
            x.nf, x.datafat, x.comp, x.base::numeric(15,2)::text AS base, x.classe, x.cliente::text, x.cliente_nome
       FROM (${sqlDasLinhas(i)}) x
       JOIN fornecedores fo ON fo.for_codigo = x.ind
      WHERE x.classe IN ('sem_valor', 'v1_sem_pct', 'industria_sem_pct')
      ORDER BY x.comp DESC, industria_nome, x.datafat, x.fat_pedido
      LIMIT 1001`,
    params(p, null),
  );
}

/**
 * Raspa R3b (editar nota no Faturar): a nota tem apuração do escritório que mudar VALOR/DATA desmancharia? (a) nota do V1 com
 * `fat_percent` > 0 (K4: o V1 gravou a apuração sobre o valor) ou (b) linha ATIVA num fechamento (K2, `fin_comissao_nota`,
 * conferida no catálogo: sem a tabela, só a regra (a)). Mora aqui porque só a conta-corrente conhece essas colunas.
 */
export async function notaTemApuracao(
  cx: Leitor,
  pedido: string,
  industria: number,
  lancto: number,
): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT (COALESCE(fat_percent, 0) > 0)::text AS v1,
            (to_regclass('fin_comissao_nota') IS NOT NULL)::text AS tem_fech
       FROM fatura_ped WHERE fat_pedido = $1 AND fat_industria = $2 AND fat_lancto = $3`,
    [pedido, industria, lancto],
  );
  if (r[0]?.v1 === "true") return true;
  if (r[0]?.tem_fech !== "true") return false;
  const f = await q(
    cx,
    `SELECT 1 AS x FROM fin_comissao_nota
      WHERE fat_pedido = $1 AND fat_industria = $2 AND fat_lancto = $3 AND estornado_em IS NULL LIMIT 1`,
    [pedido, industria, lancto],
  );
  return f.length > 0;
}
