/* eslint-disable @typescript-eslint/no-explicit-any -- linhas do oráculo SQL são heterogêneas (texto, número, json) */
/**
 * Ferramentas das PROVAS DE INTEGRAÇÃO do pedido contra o schema de ENSAIO (F6): atores e clientes SINTÉTICOS, oráculo
 * SQL independente (cada SELECT é escrito aqui; nenhuma função do serviço ou do motor diz se o serviço acertou),
 * fixtures e limpeza. Só é importado por `*.integracao.test.ts` (config `vitest.pedido-integracao.config.ts`, que fixa
 * `TENANT_SCHEMA=softhamdev_ensaio` ANTES de qualquer import). O lab (`softhamdev`) e o `basesales` nunca.
 *
 * Mesmos atores e fixtures da F5 (o ensaio é um só); a F5 mantém as suas cópias locais, intocadas.
 */
import type { Request } from "express";
import { env } from "../../../config/env";
import { pool } from "../../../config/db";
import { exigirSchemaDeEnsaioOuLancar } from "./guardaEnsaio";

export const SCHEMA = "softhamdev_ensaio";
export const FOTOGRAFIA_F0 = "f8aa106a7661761882d10343096a1997";
export const IND = 8; // IMA
export const TAB = "IMA 2026 12%";
export const P1 = "AL-2527"; // bruto 87,63 · IPI 3,25
export const P2 = "AL-2528"; // bruto 94,64
export const P3 = "AL-253"; // bruto 25,69
export const P4 = "AL-254"; // bruto 23,33
export const IND_B = 3; // MOBENSANI (declarada de ZB)
export const TAB_B = "MOBENSANI AGOSTO 2026";
export const P_B = "MB115";

export interface Ator {
  id: number;
  nome: string;
  iniciais: string | null;
  role: string;
  ven: number | null;
}
export const ZM: Ator = {
  id: 9001,
  nome: "ZM MASTER F5",
  iniciais: "ZM",
  role: "master",
  ven: 9001,
};
export const ZN: Ator = {
  id: 9002,
  nome: "ZN MASTER SEM VEN",
  iniciais: "ZN",
  role: "master",
  ven: null,
};
export const ZA: Ator = {
  id: 9003,
  nome: "ZA REP A",
  iniciais: "ZA",
  role: "user",
  ven: 9003,
};
export const ZB: Ator = {
  id: 9004,
  nome: "ZB REP B",
  iniciais: "ZB",
  role: "user",
  ven: 9004,
};
export const ZC: Ator = {
  id: 9005,
  nome: "ZC SEM VEN",
  iniciais: "ZC",
  role: "user",
  ven: null,
};
export const ZX: Ator = {
  id: 9006,
  nome: "ZX SEM INICIAIS",
  iniciais: null,
  role: "master",
  ven: null,
};
export const ATORES = [ZM, ZN, ZA, ZB, ZC, ZX];

export const C_ZA = 9000001; // titular ZA (9003)
export const C_ZB = 9000002; // titular ZB (9004)
export const C_SEM = 9000003; // sem titular
export const C_SUF = 9000004; // titular ZA, SUFRAMA
const CLIENTES = [
  { id: C_ZA, ven: 9003, suframa: null as string | null },
  { id: C_ZB, ven: 9004, suframa: null },
  { id: C_SEM, ven: null, suframa: null },
  { id: C_SUF, ven: 9003, suframa: "123456789" },
];

export const reqDe = (a: Ator, schema: string = SCHEMA): Request =>
  ({
    user: { userId: a.id, role: a.role, schema, name: a.nome },
    method: "POST",
    body: {},
    params: {},
    query: {},
  }) as unknown as Request;

/**
 * Toda leitura do oráculo roda NO PRIMÁRIO (ACH-F4-05): transação cujo primeiro comando é uma escrita sem efeito, e
 * `pg_is_in_recovery()` conferido. Réplica atrasada leria "pedido não existe" logo depois do COMMIT.
 */
export const sql = async <T = Record<string, unknown>>(
  texto: string,
  params: unknown[] = [],
): Promise<T[]> => {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "UPDATE pedido_rascunho SET rsc_versao = rsc_versao WHERE false",
    );
    const replica = (await c.query("SELECT pg_is_in_recovery() AS r")).rows[0]
      .r;
    if (replica) throw new Error("oráculo leu da RÉPLICA: leitura inválida");
    const rows = (await c.query(texto, params)).rows as T[];
    await c.query("COMMIT");
    return rows;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
};

export const um = async <T = Record<string, unknown>>(
  texto: string,
  params: unknown[] = [],
): Promise<T> => (await sql<T>(texto, params))[0]!;

/** Escrita de FIXTURE/ajuste do ensaio (nunca o serviço): uma transação curta. */
export async function escrever(
  comandos: [string, unknown[]?][],
): Promise<void> {
  exigirSchemaDeEnsaioOuLancar(env.TENANT_SCHEMA, "oráculo.escrever"); // VR-4 / R-VR-13
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '30s'");
    for (const [texto, params] of comandos) await c.query(texto, params ?? []);
    await c.query("SET CONSTRAINTS ALL IMMEDIATE");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

export async function contagens(): Promise<Record<string, number>> {
  return await um(`SELECT (SELECT count(*) FROM pedidos)::int AS pedidos, (SELECT count(*) FROM itens_ped)::int AS itens,
                          (SELECT count(*) FROM pedido_evento)::int AS eventos, (SELECT count(*) FROM pedido_transmissao)::int AS transmissoes`);
}

export const proximoDaSequence = async (): Promise<string> =>
  (
    await um<{ p: string }>(
      `SELECT (CASE WHEN is_called THEN last_value + 1 ELSE last_value END)::text AS p FROM pedidos_ped_numero_seq`,
    )
  ).p;

/** Fotografia do histórico (só `v1`, fora do prefixo Z): MESMO SQL de `dados/ensaio-pedidos/03-fotografia.cjs --so-v1`. */
export async function fotografiaV1(): Promise<{
  md5: string;
  pedidos: number;
}> {
  const { createHash } = await import("node:crypto");
  const rows = await sql<{
    ped_pedido: string;
    ped_industria: number;
    n_itens: string;
    hash_cab: string;
    hash_itens: string;
  }>(`
    WITH it AS (
      SELECT ite_pedido, ite_industria, count(*) n,
             md5(string_agg(concat_ws('|', ite_produto, ite_quant::text, ite_puni::text, ite_puniliq::text, ite_totbruto::text, ite_totliquido::text,
                 ite_des1::text, ite_des2::text, ite_des3::text, ite_des4::text, ite_des5::text, ite_des6::text, ite_des7::text, ite_des8::text, ite_des9::text, ite_des10::text, ite_des11::text),
                 E'\\n' ORDER BY ite_lancto)) h
      FROM itens_ped GROUP BY 1,2)
    SELECT p.ped_pedido, p.ped_industria, coalesce(it.n,0) n_itens,
           md5(concat_ws('|', p.ped_situacao, p.ped_data::text, p.ped_cliente::text, p.ped_vendedor::text, p.ped_totliq::text, p.ped_totbruto::text, p.ped_totalipi::text)) hash_cab,
           coalesce(it.h,'-') hash_itens
    FROM pedidos p LEFT JOIN it ON it.ite_pedido=p.ped_pedido AND it.ite_industria=p.ped_industria
    WHERE p.ped_canal_criacao = 'v1' AND p.ped_pedido !~ '^Z'
    ORDER BY p.ped_pedido, p.ped_industria`);
  const linhas = rows.map((r) =>
    [
      r.ped_pedido,
      r.ped_industria,
      r.n_itens,
      r.hash_cab,
      r.hash_itens,
      createHash("md5")
        .update(r.hash_cab + r.hash_itens)
        .digest("hex"),
    ].join(","),
  );
  return {
    md5: createHash("md5").update(linhas.join("\n")).digest("hex"),
    pedidos: rows.length,
  };
}

export const cab = async (
  pedido: string,
  industria = IND,
): Promise<Record<string, any>> =>
  um(
    `SELECT ped_pedido, ped_numero, ped_vendedor, ped_cliente, ped_situacao, ped_origem, ped_canal_criacao, ped_versao,
             ped_totliq::numeric::text AS liq, ped_totbruto::numeric::text AS bru, ped_totalipi::numeric::text AS ipi,
             ped_obs, ped_oc, ped_comprador, ped_emailcomp, ped_pedindustria, ped_tabela, ped_condpag, ped_tipofrete,
             ped_transp, ped_cliind, ped_enviado, ped_consolidado_id, ped_situacao_original,
             ped_pri::numeric::text AS d1, ped_seg::numeric::text AS d2, ped_data::text AS data
        FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2`,
    [pedido, industria],
  );

export const itens = async (
  pedido: string,
  industria = IND,
): Promise<Record<string, any>[]> =>
  sql(
    `SELECT ite_lancto, ite_seq, ite_produto, ite_idproduto, ite_embuch, ite_quant::numeric::text AS q, ite_puni::numeric::text AS puni,
              ite_puniliq::numeric::text AS pl, ite_totliquido::numeric::text AS tl, ite_totbruto::numeric::text AS tb,
              ite_ipi::numeric::text AS ipi, ite_st::numeric::text AS st, ite_valcomipi::numeric::text AS vi, ite_valcomst::numeric::text AS vs,
              ite_camada_preco, ite_motivo_preco, ite_editado_mao, ite_forcado_multiplo, ite_promocao, ite_descontos,
              ite_desc_promo_cliente::numeric::text AS promo_cli, ite_qtdfat::text AS qtdfat, ite_faturado, ite_numpedcli,
              ite_data::text AS data,
              ite_des1::numeric::text AS d1, ite_des2::numeric::text AS d2, ite_des3::numeric::text AS d3, ite_des4::numeric::text AS d4,
              ite_des5::numeric::text AS d5, ite_des6::numeric::text AS d6, ite_des7::numeric::text AS d7, ite_des8::numeric::text AS d8,
              ite_des9::numeric::text AS d9, ite_des10::numeric::text AS d10, ite_des11::numeric::text AS d11
         FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2 ORDER BY ite_seq, ite_lancto`,
    [pedido, industria],
  );

export const eventos = async (
  pedido: string,
  industria = IND,
): Promise<Record<string, any>[]> =>
  sql(
    `SELECT evt_id::text AS id, evt_tipo, evt_situacao_de, evt_situacao_para, evt_versao_antes, evt_versao_depois,
              evt_user_id, evt_user_nome, evt_ven_codigo, evt_origem, evt_muda_venda, evt_motivo, evt_diff, evt_quando
         FROM pedido_evento WHERE evt_pedido = $1 AND evt_industria = $2 ORDER BY evt_id`,
    [pedido, industria],
  );

/** md5 da LINHA inteira + xmin de cada item do pedido: prova "nenhum item foi sequer reescrito" (xmin) e "byte a byte" (md5). */
export const impressaoDosItens = async (
  pedido: string,
  industria = IND,
): Promise<{ lancto: number; md5: string; xmin: string }[]> =>
  sql(
    `SELECT ite_lancto::int AS lancto, md5(i::text) AS md5, i.xmin::text AS xmin
       FROM itens_ped i WHERE ite_pedido = $1 AND ite_industria = $2 ORDER BY ite_lancto`,
    [pedido, industria],
  );

/** S-02: pedidos Z* do V2 com cabeçalho ≠ Σ itens (tolerância R$ 0,005). Deve ser SEMPRE 0. */
export async function pedidosV2Divergentes(): Promise<number> {
  return (
    await um<{ n: number }>(`
    SELECT count(*)::int AS n FROM pedidos p
     WHERE p.ped_canal_criacao <> 'v1' AND p.ped_pedido ~ '^Z'
       AND (abs(coalesce(p.ped_totliq,0)::numeric   - (SELECT coalesce(sum(i.ite_totliquido::numeric),0) FROM itens_ped i WHERE i.ite_pedido=p.ped_pedido AND i.ite_industria=p.ped_industria)) >= 0.005
         OR abs(coalesce(p.ped_totbruto,0)::numeric - (SELECT coalesce(sum(i.ite_totbruto::numeric),0)   FROM itens_ped i WHERE i.ite_pedido=p.ped_pedido AND i.ite_industria=p.ped_industria)) >= 0.005
         OR abs(coalesce(p.ped_totalipi,0)::numeric - (SELECT coalesce(sum(i.ite_valcomipi::numeric),0)  FROM itens_ped i WHERE i.ite_pedido=p.ped_pedido AND i.ite_industria=p.ped_industria)) >= 0.005)`)
  ).n;
}

/* ================================ fixtures ================================ */

export async function limparTudo(): Promise<void> {
  exigirSchemaDeEnsaioOuLancar(env.TENANT_SCHEMA, "oráculo.limparTudo"); // VR-4 / R-VR-13
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '30s'");
    // sobras de provas que caíram no meio (gatilhos de falha forçada)
    for (const t of [
      "DROP TRIGGER IF EXISTS trg_teste_f5_falha ON itens_ped",
      "DROP FUNCTION IF EXISTS fn_teste_f5_falha()",
      "DROP TRIGGER IF EXISTS trg_teste_f5_falha_ed ON itens_ped",
      "DROP FUNCTION IF EXISTS fn_teste_f5_falha_ed()",
      "DROP TRIGGER IF EXISTS trg_teste_f6_falha_evento ON pedido_evento",
      "DROP FUNCTION IF EXISTS fn_teste_f6_falha_evento()",
      "DROP TRIGGER IF EXISTS trg_teste_f6_falha_trn ON pedido_transmissao",
      "DROP FUNCTION IF EXISTS fn_teste_f6_falha_trn()",
      "DROP TRIGGER IF EXISTS trg_teste_f10e3_falha ON pedido_evento",
      "DROP FUNCTION IF EXISTS fn_teste_f10e3_falha()",
      "DROP TRIGGER IF EXISTS trg_pedido_seq_industria ON pedidos",
      "DROP FUNCTION IF EXISTS fn_pedido_seq_industria()",
    ])
      await c.query(t);
    // append-only: só o teste, só o ensaio, só as linhas dos atores sintéticos
    await c.query(
      "ALTER TABLE pedido_evento DISABLE TRIGGER trg_pedido_evento_somente_inclusao",
    );
    await c.query(
      "ALTER TABLE pedido_transmissao DISABLE TRIGGER trg_pedido_transmissao_somente_inclusao",
    );
    await c.query(
      "CREATE TEMP TABLE _f6_pedidos_do_teste ON COMMIT DROP AS SELECT DISTINCT evt_pedido AS p, evt_industria AS i FROM pedido_evento WHERE evt_user_id BETWEEN 9001 AND 9006 AND evt_pedido !~ '^RO'",
    );
    await c.query(
      "DELETE FROM pedido_transmissao WHERE trn_evento_id IN (SELECT evt_id FROM pedido_evento WHERE evt_user_id BETWEEN 9001 AND 9006)",
    );
    // F10e-3: o envio é somente-inclusão como o evento; só o teste, só o ensaio, só os atores sintéticos.
    // Depois das transmissões (FK trn_envio_id) e antes de evento/pedido.
    await c.query(
      "ALTER TABLE pedido_envio DISABLE TRIGGER trg_pedido_envio_sem_delete",
    );
    await c.query(
      "DELETE FROM pedido_envio WHERE env_user_id BETWEEN 9001 AND 9006",
    );
    await c.query(
      "ALTER TABLE pedido_envio ENABLE TRIGGER trg_pedido_envio_sem_delete",
    );
    await c.query(
      "DELETE FROM pedido_rascunho WHERE rsc_dono_user_id BETWEEN 9001 AND 9006",
    );
    await c.query(
      "DELETE FROM pedido_evento WHERE evt_user_id BETWEEN 9001 AND 9006",
    );
    await c.query("DELETE FROM fatura_ped WHERE fat_pedido ~ '^Z'");
    // raspa R3b: encerramentos de saldo dos pedidos de teste (tabela opcional: só se o APLICAR rodou no ensaio)
    if (
      (
        await c.query(
          "SELECT to_regclass('pedido_saldo_encerrado') IS NOT NULL AS ok",
        )
      ).rows[0]?.ok === true
    )
      await c.query(
        "DELETE FROM pedido_saldo_encerrado WHERE ped_pedido ~ '^Z' OR encerrado_por BETWEEN 9001 AND 9006",
      );
    await c.query(
      "DELETE FROM itens_ped i USING _f6_pedidos_do_teste t WHERE i.ite_pedido = t.p AND i.ite_industria = t.i AND i.ite_pedido !~ '^RO'",
    );
    await c.query(
      "DELETE FROM pedidos p USING _f6_pedidos_do_teste t WHERE p.ped_pedido = t.p AND p.ped_industria = t.i AND p.ped_canal_criacao <> 'v1'",
    );
    await c.query(
      "ALTER TABLE pedido_evento ENABLE TRIGGER trg_pedido_evento_somente_inclusao",
    );
    await c.query(
      "ALTER TABLE pedido_transmissao ENABLE TRIGGER trg_pedido_transmissao_somente_inclusao",
    );
    await c.query("DELETE FROM itens_ped WHERE ite_pedido ~ '^Z'");
    await c.query("DELETE FROM pedidos WHERE ped_pedido ~ '^Z'");
    await c.query(
      "DELETE FROM cli_ind WHERE cli_codigo BETWEEN 9000001 AND 9000009",
    );
    await c.query(
      "DELETE FROM clientes WHERE cli_codigo BETWEEN 9000001 AND 9000009",
    );
    await c.query(
      "DELETE FROM vendedor_ind WHERE vin_codigo BETWEEN 9001 AND 9006",
    );
    await c.query(
      "DELETE FROM vendedores WHERE ven_codigo BETWEEN 9001 AND 9006",
    );
    await c.query(
      "DELETE FROM parametros WHERE par_usuario BETWEEN 9001 AND 9006",
    );
    await c.query("DELETE FROM user_nomes WHERE codigo BETWEEN 9001 AND 9006");
    await c.query("SET CONSTRAINTS ALL IMMEDIATE");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

export async function criarFixtures(): Promise<void> {
  exigirSchemaDeEnsaioOuLancar(env.TENANT_SCHEMA, "oráculo.criarFixtures"); // VR-4 / R-VR-13
  for (const a of ATORES) {
    await pool.query(
      `INSERT INTO user_nomes (codigo, nome, sobrenome, telefone, iniciais, master, gerencia, ativo)
       VALUES ($1, $2, 'TESTE F6', '0', $3, $4, false, true)`,
      [a.id, a.nome.slice(0, 20), a.iniciais, a.role === "master"],
    );
    if (a.ven !== null) {
      await pool.query(
        `INSERT INTO vendedores (ven_codigo, ven_nome, ven_codusu, ven_status) VALUES ($1, $2, $3, 'A')`,
        [a.ven, a.nome, a.id],
      );
    }
  }
  for (const c of CLIENTES) {
    await pool.query(
      `INSERT INTO clientes (cli_codigo, cli_nome, cli_nomred, cli_vendedor, cli_suframa, cli_tipopes)
       VALUES ($1, 'ZZ CLIENTE TESTE F6', 'ZZ F6', $2, $3, 'A')`,
      [c.id, c.ven, c.suframa],
    );
  }
  // D-15: ZB declarou UMA indústria (a 3); ZA não declarou nenhuma (vazio = livre)
  await pool.query(
    `INSERT INTO vendedor_ind (vin_codigo, vin_industria) VALUES (9004, $1)`,
    [IND_B],
  );
  await pool.query(
    `INSERT INTO cli_ind (cli_codigo, cli_forcodigo) VALUES ($1, $2)`,
    [C_ZB, IND_B],
  );
  await pool.query(
    `INSERT INTO cli_ind (cli_codigo, cli_forcodigo) VALUES ($1, $2)`,
    [C_ZA, IND],
  );
}
