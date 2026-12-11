import { Request, Response } from "express";
import { db } from "../../shared/db";
import { withTransaction } from "../../config/db";
import { montarSet } from "../../shared/upsertParcial";
import { isConstraintViolation } from "../../shared/pgErrors";
import { parseIdSmallint, SMALLINT_MAX } from "../../shared/idsPg";

/* Colunas NUMÉRICAS — nelas, `''` (campo esvaziado pelo REP) vira `null` em
   vez de ir cru pro Postgres, que responderia
   `invalid input syntax for type integer: ""` e derrubaria o save inteiro
   (bug achado na ficha de Indústrias, Hamilton 2026-08-28 — o mesmo helper
   `montarSet` serve todos os CRUDs, então o buraco era de todos).
   Lista extraída do `information_schema`, não escrita à mão. */
const VENDEDORES_NUMERICAS = [
  "ven_codigo",
  "ven_codusu",
  "ven_comissao",
  "ven_filhos",
] as const;

/** R-9 — mensagem única pros ids que não cabem na coluna (ver shared/idsPg.ts). */
const MSG_ID_INVALIDO = `Código inválido — deve ser um número entre 1 e ${SMALLINT_MAX}.`;

/**
 * `sellers` (Vendedores) — porte dos 16 endpoints do V1
 * (`RepOne/backend/src/modules/sellers/sellers.controller.ts`). Mesmo
 * estilo/shape de resposta dos módulos `clients`/`suppliers` desta fase
 * ({success,data} / {success,message}) — ver `suppliers.controller.ts` pro
 * precedente de cada decisão espelhada aqui.
 *
 * As correções do Rito (estranheza do V1 não entra sem ajuste) estão
 * marcadas 🔴 R-1..R-8 nos pontos onde se aplicam — texto completo na spec
 * da missão:
 *  R-1 IDOR nas metas — PUT/DELETE .../metas/:metaId ganham `AND
 *      met_vendedor = :id` no WHERE + 404 honesto quando não afeta linha.
 *  R-2 Escrita (POST/PUT/DELETE) exige master/gerência — `shared/writeGuard.ts`
 *      montado no router (`sellers.routes.ts`); leitura continua livre.
 *  R-3 DELETE conta pedidos ANTES de apagar (409 se houver) e, sem pedidos,
 *      apaga os filhos (`vendedor_ind`/`vendedor_reg`/`vend_metas`) e o
 *      vendedor numa transação — nunca erro cru de FK.
 *  R-4 EM BRANCO PRESERVA no PUT /:id e no PUT .../industries/:industryId
 *      via `montarSet` (allowlist fechada, nunca nome de coluna do body).
 *  R-5 LIST ganha `?active=true|false|all` (default true) — o V1 devolvia
 *      inativo junto sem filtro nenhum.
 *  R-6 `ven_codusu` validado contra `user_nomes` SÓ quando o valor MUDA
 *      (8/10 vendedores do lab já têm o vínculo quebrado — validar sempre
 *      tornaria esses registros impossíveis de salvar por qualquer outro
 *      campo). Duplicidade do V1 mantida (mensagem já era boa).
 *  R-7 PUTs de indústria e meta checam `rowCount` e devolvem 404 quando não
 *      afetam linha (o V1 respondia sucesso mesmo sem tocar nada).
 *  R-8 `ven_imagem` (text, sem upload novo nesta rodada) ganha trava de
 *      tamanho amigável — o V1 aceitava qualquer coisa inline sem limite.
 *
 * Medições no banco (2026-08-04) que a spec pediu para tratar como verdade,
 * substituindo o recon: `ven_imagem` é `text` (não bytea); `vendedor_reg`
 * não tem NENHUMA constraint (nem PK) — duplicata checada na aplicação,
 * como o V1 já fazia pra `vend_metas`; `ven_aniversario` é `varchar(6)`
 * guardando dia+mês sem ano, em formatos mistos — o backend só valida o
 * tamanho (≤6), não normaliza dado legado.
 */

// ─────────────────────────────────────────────────────────────────────────
// R-4 — allowlist de colunas para o upsert parcial de `vendedores`
// ("EM BRANCO PRESERVA"). Nome de coluna SEMPRE vem daqui, NUNCA do body
// (ver shared/upsertParcial.ts). `ven_percom` NÃO existe nesta tabela — a
// comissão mora em `vendedor_ind.vin_percom`, por indústria.
// ─────────────────────────────────────────────────────────────────────────

/** `vendedores` — todas as colunas que `PUT /sellers/:id` pode alterar. */
const VENDEDORES_COLUMNS = [
  "ven_nome",
  "ven_endereco",
  "ven_bairro",
  "ven_cidade",
  "ven_cep",
  "ven_uf",
  "ven_fone1",
  "ven_fone2",
  "ven_aniversario",
  "ven_cpf",
  "ven_rg",
  "ven_ctps",
  "ven_email",
  "ven_nomeusu",
  "ven_dtadmissao",
  "ven_dtdemissao",
  "ven_status",
  "ven_cumpremetas",
  "ven_filiacao",
  "ven_obs",
  "ven_codusu",
  "ven_imagem",
] as const;

/**
 * Colunas de `vendedores` onde `null` explícito é valor válido. As 3 datas
 * entram porque o form manda `|| null` quando o REP limpa o campo — sem
 * isso a regra "em branco preserva" protegeria DEMAIS e o REP não
 * conseguiria apagar uma data já gravada. `ven_codusu` entra porque
 * desvincular o login do vendedor é uma ação legítima (o front hoje manda
 * `0` nesse caso, não `null` — a permissão fica aqui de propósito, pra não
 * depender de qual dos dois valores "vazio" o chamador escolher).
 */
const VENDEDORES_NULOS_VALIDOS = [
  "ven_aniversario",
  "ven_dtadmissao",
  "ven_dtdemissao",
  "ven_codusu",
] as const;

/** `vendedor_ind` — a ÚNICA coluna que `PUT /sellers/:id/industries/:industryId` pode alterar. */
const VENDEDOR_IND_COLUMNS = ["vin_percom"] as const;

const MONTHS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
] as const;

// ─────────────────────────────────────────────────────────────────────────
// R-8 / validação amigável ANTES de tocar o banco. O V1 não validava nada
// aqui e deixava o Postgres estourar cru (varchar(45)/varchar(6) sem trava).
// `parcial=true` (PUT) só valida o que VEIO no body — respeita "EM BRANCO
// PRESERVA": não força presença de campo que o body não tocou.
// ─────────────────────────────────────────────────────────────────────────
const VEN_NOME_MAX = 45;
const VEN_ANIVERSARIO_MAX = 6;
/** Trava amigável de tamanho pra `ven_imagem` (text, base64 inline) — 2 MB. Não
 * é upload novo, só o limite que faltava (correção R-8). */
const VEN_IMAGEM_MAX_CHARS = 2 * 1024 * 1024;

function validarVendedor(
  data: Record<string, unknown>,
  parcial: boolean,
): string | null {
  const hasOwn = (k: string) => Object.prototype.hasOwnProperty.call(data, k);

  if (!parcial || hasOwn("ven_nome")) {
    const nome = String(data.ven_nome ?? "").trim();
    if (!nome) return "Nome é obrigatório.";
    if (nome.length > VEN_NOME_MAX)
      return `Nome excede o limite de ${VEN_NOME_MAX} caracteres.`;
  }

  if (hasOwn("ven_aniversario") && data.ven_aniversario != null) {
    const aniversario = String(data.ven_aniversario);
    if (aniversario.length > VEN_ANIVERSARIO_MAX)
      return `Aniversário excede o limite de ${VEN_ANIVERSARIO_MAX} caracteres (formato DD/MM).`;
  }

  if (hasOwn("ven_imagem") && data.ven_imagem != null) {
    const imagem = String(data.ven_imagem);
    if (imagem.length > VEN_IMAGEM_MAX_CHARS)
      return "Imagem excede o tamanho máximo de 2 MB.";
  }

  return null;
}

/**
 * R-6 — valida `ven_codusu` contra `user_nomes` e contra duplicidade, SÓ
 * quando o valor MUDA em relação ao atual (create: sempre "muda", já que
 * não existe atual). Devolve mensagem de erro amigável ou `null`.
 */
async function validarVenCodusu(
  req: Request,
  novoCodusu: number,
  vendedorId: number | null,
): Promise<string | null> {
  const dup = await db(req).query(
    vendedorId === null
      ? `SELECT ven_codigo, ven_nome FROM vendedores WHERE ven_codusu = $1`
      : `SELECT ven_codigo, ven_nome FROM vendedores WHERE ven_codusu = $1 AND ven_codigo <> $2`,
    vendedorId === null ? [novoCodusu] : [novoCodusu, vendedorId],
  );
  if (dup.rows.length > 0) {
    const v = dup.rows[0];
    return `Este usuário já está vinculado ao vendedor "${v.ven_nome}" (id ${v.ven_codigo}). Desvincule-o primeiro.`;
  }

  // R-6 — o defeito que a spec mediu: 4 de 11 vendedores no lab apontam pra
  // um user_nomes.codigo que NÃO EXISTE. Validar existência de verdade, não
  // só duplicidade (o V1 só barrava duplicata).
  const existe = await db(req).query(
    `SELECT codigo FROM user_nomes WHERE codigo = $1`,
    [novoCodusu],
  );
  if (existe.rows.length === 0) {
    return `Usuário de código ${novoCodusu} não existe.`;
  }

  return null;
}

/** O `ven_nomeusu` é só a legenda do vínculo: sai sempre do cadastro do usuário, nunca de digitação. */
async function loginDoUsuario(req: Request, codigo: number): Promise<string> {
  const r = await db(req).query(
    `SELECT usuario FROM user_nomes WHERE codigo = $1`,
    [codigo],
  );
  return String(r.rows[0]?.usuario ?? "").trim();
}

// ─── GET /sellers/user-options ──────────────────────────────────────────────
/**
 * Lista ENXUTA para ligar vendedor a usuário: código, login, nome, se está ativo e a quem já está ligado. Nada de
 * senha, papel ou grupo — a lista completa de usuários (`GET /users`) segue só do Master (D-14).
 */
export async function listSellerUserOptionsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(`
      SELECT u.codigo, u.usuario, u.nome, u.sobrenome,
             (u.ativo IS NOT FALSE) AS ativo,
             v.ven_codigo, v.ven_nome
        FROM user_nomes u
        LEFT JOIN LATERAL (
               SELECT ven_codigo, ven_nome FROM vendedores
                WHERE ven_codusu = u.codigo ORDER BY ven_codigo LIMIT 1
             ) v ON TRUE
       ORDER BY (u.ativo IS NOT FALSE) DESC, lower(u.usuario), u.codigo
    `);
    res.json({ success: true, data: r.rows });
  } catch (error: any) {
    console.error("❌ [SELLERS] user-options:", error.message);
    res
      .status(500)
      .json({ success: false, message: "Erro ao listar os usuários." });
  }
}

// ─── GET /sellers ───────────────────────────────────────────────────────────
export async function listSellersHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search, active = "true" } = req.query;

    let query = `
      SELECT ven_codigo, ven_nome, ven_fone1, ven_fone2, ven_email,
             ven_nomeusu, ven_status, ven_cidade, ven_uf
      FROM vendedores
      WHERE 1=1
    `;
    const params: unknown[] = [];

    // R-5 — o V1 devolvia inativo junto, sem filtro nenhum. Mesmo contrato
    // de ?active= já usado em suppliers/clients (default "true").
    if (active === "true")
      query += ` AND (ven_status = 'A' OR ven_status IS NULL)`;
    else if (active === "false") query += ` AND ven_status = 'I'`;

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      query += ` AND (ven_nome ILIKE $${idx} OR ven_email ILIKE $${idx} OR ven_nomeusu ILIKE $${idx} OR ven_cpf ILIKE $${idx})`;
    }

    query += ` ORDER BY ven_nome`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SELLERS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /sellers/:id ───────────────────────────────────────────────────────
export async function getSellerHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `SELECT * FROM vendedores WHERE ven_codigo = $1`,
      [parseInt(String(id))],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Vendedor não encontrado." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [SELLERS] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /sellers ──────────────────────────────────────────────────────────
export async function createSellerHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const data = req.body;

    const erro = validarVendedor(data, false);
    if (erro) {
      res.status(400).json({ success: false, message: erro });
      return;
    }

    // R-6 — duplicidade + existência real do vínculo, só quando informado.
    if (data.ven_codusu && Number(data.ven_codusu) > 0) {
      const erroCodusu = await validarVenCodusu(
        req,
        Number(data.ven_codusu),
        null,
      );
      if (erroCodusu) {
        res.status(400).json({ success: false, message: erroCodusu });
        return;
      }
    }

    const legenda =
      Number(data.ven_codusu) > 0
        ? await loginDoUsuario(req, Number(data.ven_codusu))
        : "";

    const result = await db(req).query(
      `
      INSERT INTO vendedores (
        ven_nome, ven_endereco, ven_bairro, ven_cidade, ven_cep, ven_uf,
        ven_fone1, ven_fone2, ven_aniversario, ven_cpf, ven_rg, ven_ctps,
        ven_email, ven_nomeusu, ven_dtadmissao, ven_dtdemissao, ven_status,
        ven_cumpremetas, ven_filiacao, ven_obs, ven_codusu, ven_imagem
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
      RETURNING ven_codigo
    `,
      [
        data.ven_nome,
        data.ven_endereco || null,
        data.ven_bairro || null,
        data.ven_cidade || null,
        data.ven_cep || null,
        data.ven_uf || null,
        data.ven_fone1 || null,
        data.ven_fone2 || null,
        data.ven_aniversario || null,
        data.ven_cpf || null,
        data.ven_rg || null,
        data.ven_ctps || null,
        data.ven_email || null,
        legenda || null,
        data.ven_dtadmissao || null,
        data.ven_dtdemissao || null,
        data.ven_status || "A",
        data.ven_cumpremetas || "S",
        data.ven_filiacao || null,
        data.ven_obs || null,
        data.ven_codusu || null,
        data.ven_imagem || null,
      ],
    );

    res.json({
      success: true,
      message: "Vendedor cadastrado com sucesso!",
      id: result.rows[0].ven_codigo,
    });
  } catch (error: any) {
    console.error("❌ [SELLERS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /sellers/:id ───────────────────────────────────────────────────────
export async function updateSellerHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const vendedorId = parseInt(String(id));
    const body = req.body;

    const erro = validarVendedor(body, true);
    if (erro) {
      res.status(400).json({ success: false, message: erro });
      return;
    }

    // R-6 — só valida (duplicidade + existência) quando ven_codusu MUDA.
    // Mudou o vínculo, a legenda acompanha: login do usuário escolhido, ou vazia ao desligar.
    const hasOwn = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    let dados: Record<string, unknown> = body;
    if (hasOwn("ven_codusu")) {
      const novoCodusu = Number(body.ven_codusu) || 0;
      const atual = await db(req).query(
        `SELECT ven_codusu FROM vendedores WHERE ven_codigo = $1`,
        [vendedorId],
      );
      const codusuAtual = Number(atual.rows[0]?.ven_codusu) || 0;

      if (codusuAtual !== novoCodusu) {
        if (novoCodusu > 0) {
          const erroCodusu = await validarVenCodusu(
            req,
            novoCodusu,
            vendedorId,
          );
          if (erroCodusu) {
            res.status(400).json({ success: false, message: erroCodusu });
            return;
          }
        }
        dados = {
          ...body,
          ven_nomeusu:
            novoCodusu > 0 ? await loginDoUsuario(req, novoCodusu) : "",
        };
      }
    }

    // R-4 — "EM BRANCO PRESERVA": SET dinâmico a partir das chaves PRESENTES
    // no body (allowlist `VENDEDORES_COLUMNS`, nunca nome vindo do body — ver
    // shared/upsertParcial.ts). O V1 fazia
    // UPDATE vendedores SET todas-as-colunas, então salvar a ficha parcial
    // zerava/apagava campo não tocado pelo REP.
    const {
      setSql,
      params: setParams,
      tocou,
    } = montarSet(dados, VENDEDORES_COLUMNS, {
      colunasComNulo: VENDEDORES_NULOS_VALIDOS,
      colunasNumericas: VENDEDORES_NUMERICAS,
    });

    if (tocou) {
      const idIndex = setParams.length + 1;
      const result = await db(req).query(
        `UPDATE vendedores SET ${setSql} WHERE ven_codigo=$${idIndex}`,
        [...setParams, vendedorId],
      );

      if (result.rowCount === 0) {
        res
          .status(404)
          .json({ success: false, message: "Vendedor não encontrado." });
        return;
      }
    }

    res.json({ success: true, message: "Vendedor atualizado com sucesso!" });
  } catch (error: any) {
    console.error("❌ [SELLERS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /sellers/:id ────────────────────────────────────────────────────
export async function deleteSellerHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const vendedorId = parseInt(String(id));

    // R-3 — vendedores é HARD-delete (mantido, é o comportamento do V1 e a
    // ficha não tem soft-delete), mas NÃO existe FK de pedidos.ped_vendedor
    // pra vendedores (medição no banco) — o banco deixaria apagar e órfão
    // milhares de pedidos em silêncio. Conta ANTES de apagar; se houver, 409.
    const pedidos = await db(req).query(
      `SELECT COUNT(*)::int AS total FROM pedidos WHERE ped_vendedor = $1`,
      [vendedorId],
    );
    const totalPedidos = pedidos.rows[0]?.total ?? 0;
    if (totalPedidos > 0) {
      res.status(409).json({
        success: false,
        message: `Este vendedor possui ${totalPedidos} pedido(s) — inative em vez de excluir.`,
      });
      return;
    }

    const excluido = await withTransaction(async (client) => {
      const found = await client.query(
        `SELECT ven_codigo FROM vendedores WHERE ven_codigo = $1`,
        [vendedorId],
      );
      if (!found.rows[0]) return false;

      await client.query(`DELETE FROM vendedor_ind WHERE vin_codigo = $1`, [
        vendedorId,
      ]);
      await client.query(`DELETE FROM vendedor_reg WHERE vin_codigo = $1`, [
        vendedorId,
      ]);
      await client.query(`DELETE FROM vend_metas WHERE met_vendedor = $1`, [
        vendedorId,
      ]);
      await client.query(`DELETE FROM vendedores WHERE ven_codigo = $1`, [
        vendedorId,
      ]);
      return true;
    });

    if (!excluido) {
      res
        .status(404)
        .json({ success: false, message: "Vendedor não encontrado." });
      return;
    }

    res.json({ success: true, message: "Vendedor excluído com sucesso." });
  } catch (error: any) {
    // Defensivo: as FKs de CRM (crm_followup/crm_interacao/crm_oportunidade/
    // crm_visita) e visitas_campo apontam pra vendedores com ON DELETE
    // RESTRICT (medição no banco) — não são "filhos" deste módulo pra apagar
    // em cascata, mas também não podem estourar erro cru de FK pro REP.
    if (isConstraintViolation(error)) {
      res.status(409).json({
        success: false,
        message:
          "Este vendedor possui vínculos (CRM/visitas) que impedem a exclusão — inative em vez de excluir.",
      });
      return;
    }
    console.error("❌ [SELLERS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /sellers/:id/industries ────────────────────────────────────────────
export async function listSellerIndustriesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `
      SELECT vi.vin_industria, vi.vin_codigo, vi.vin_percom,
             f.for_nomered, f.for_nome
      FROM vendedor_ind vi
      INNER JOIN fornecedores f ON vi.vin_industria = f.for_codigo
      WHERE vi.vin_codigo = $1
      ORDER BY f.for_nomered
    `,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SELLERS/INDUSTRIES] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /sellers/:id/industries ───────────────────────────────────────────
export async function addSellerIndustryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const vendedorId = parseInt(String(id));
    const { vin_industria, vin_percom = 0 } = req.body;

    if (!vin_industria) {
      res
        .status(400)
        .json({ success: false, message: "Indústria é obrigatória." });
      return;
    }

    // R-9 — vin_industria e smallint no clone: id fora da faixa virava 500 com
    // erro cru do Postgres (22003). Ver shared/idsPg.ts.
    const industriaId = parseIdSmallint(vin_industria);
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    await db(req).query(
      `INSERT INTO vendedor_ind (vin_codigo, vin_industria, vin_percom) VALUES ($1, $2, $3)`,
      [vendedorId, industriaId, vin_percom],
    );
    res.json({ success: true, message: "Indústria vinculada com sucesso!" });
  } catch (error: any) {
    // vendedor_ind TEM PK composta (vin_codigo, vin_industria) — medição no
    // banco confirmou; o catch de 23505 do V1 continua válido aqui (ao
    // contrário de vendedor_reg, ver addSellerRegionHandler).
    if (error.code === "23505") {
      res.status(400).json({
        success: false,
        message: "Esta indústria já está vinculada ao vendedor.",
      });
      return;
    }
    console.error("❌ [SELLERS/INDUSTRIES] add:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /sellers/:id/industries/:industryId ────────────────────────────────
export async function updateSellerIndustryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, industryId } = req.params;
    const vendedorId = parseInt(String(id));
    const industriaId = parseIdSmallint(industryId); // R-9 (ver shared/idsPg.ts)
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // R-4 — só a comissão pode ser alterada aqui; body sem vin_percom não
    // dispara UPDATE nenhum (o V1 fazia `vin_percom = 0` default, zerando a
    // comissão num PUT que nem tocou o campo).
    const {
      setSql,
      params: setParams,
      tocou,
    } = montarSet(req.body, VENDEDOR_IND_COLUMNS);

    if (tocou) {
      const result = await db(req).query(
        `UPDATE vendedor_ind SET ${setSql} WHERE vin_codigo=$${setParams.length + 1} AND vin_industria=$${setParams.length + 2}`,
        [...setParams, vendedorId, industriaId],
      );

      // R-7 — o V1 respondia sucesso mesmo sem afetar linha nenhuma.
      if (result.rowCount === 0) {
        res.status(404).json({
          success: false,
          message: "Vínculo indústria/vendedor não encontrado.",
        });
        return;
      }
    }

    res.json({ success: true, message: "Vínculo atualizado com sucesso!" });
  } catch (error: any) {
    console.error("❌ [SELLERS/INDUSTRIES] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /sellers/:id/industries/:industryId ─────────────────────────────
export async function deleteSellerIndustryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, industryId } = req.params;
    const industriaId = parseIdSmallint(industryId); // R-9 (ver shared/idsPg.ts)
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }
    await db(req).query(
      `DELETE FROM vendedor_ind WHERE vin_codigo = $1 AND vin_industria = $2`,
      [parseInt(String(id)), industriaId],
    );
    res.json({ success: true, message: "Indústria removida." });
  } catch (error: any) {
    console.error("❌ [SELLERS/INDUSTRIES] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /sellers/:id/regions ────────────────────────────────────────────────
export async function listSellerRegionsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `
      SELECT vr.vin_codigo, vr.vin_regiao, r.reg_descricao AS reg_nome, r.reg_codigo
      FROM vendedor_reg vr
      INNER JOIN regioes r ON r.reg_codigo = vr.vin_regiao
      WHERE vr.vin_codigo = $1
      ORDER BY r.reg_descricao
    `,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SELLERS/REGIONS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /sellers/:id/regions ───────────────────────────────────────────────
export async function addSellerRegionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const vendedorId = parseInt(String(id));
    const { vin_regiao } = req.body;

    if (!vin_regiao) {
      res
        .status(400)
        .json({ success: false, message: "Região é obrigatória." });
      return;
    }
    // R-9 — vin_regiao tambem e smallint (ver shared/idsPg.ts).
    const regiaoId = parseIdSmallint(vin_regiao);
    if (regiaoId === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // Medição no banco: vendedor_reg NÃO TEM CONSTRAINT NENHUMA (nem PK) — o
    // catch de 23505 do V1 é código morto aqui (POST duas vezes criaria DUAS
    // linhas iguais). Duplicata checada na aplicação ANTES do INSERT.
    const dup = await db(req).query(
      `SELECT 1 FROM vendedor_reg WHERE vin_codigo = $1 AND vin_regiao = $2`,
      [vendedorId, regiaoId],
    );
    if (dup.rows.length > 0) {
      res.status(400).json({
        success: false,
        message: "Esta região já está vinculada ao vendedor.",
      });
      return;
    }

    await db(req).query(
      `INSERT INTO vendedor_reg (vin_codigo, vin_regiao) VALUES ($1, $2)`,
      [vendedorId, regiaoId],
    );
    res.json({ success: true, message: "Região vinculada com sucesso!" });
  } catch (error: any) {
    console.error("❌ [SELLERS/REGIONS] add:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /sellers/:id/regions/:regionId ───────────────────────────────────
export async function deleteSellerRegionHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, regionId } = req.params;
    const regiaoId = parseIdSmallint(regionId); // R-9 (ver shared/idsPg.ts)
    if (regiaoId === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }
    await db(req).query(
      `DELETE FROM vendedor_reg WHERE vin_codigo = $1 AND vin_regiao = $2`,
      [parseInt(String(id)), regiaoId],
    );
    res.json({ success: true, message: "Região removida." });
  } catch (error: any) {
    console.error("❌ [SELLERS/REGIONS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /sellers/:id/metas ──────────────────────────────────────────────────
export async function listSellerMetasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const { ano } = req.query;

    let query = `
      SELECT vm.met_id, vm.met_ano, vm.met_industria, vm.met_vendedor,
             vm.met_jan, vm.met_fev, vm.met_mar, vm.met_abr, vm.met_mai, vm.met_jun,
             vm.met_jul, vm.met_ago, vm.met_set, vm.met_out, vm.met_nov, vm.met_dez,
             f.for_nomered AS industria_nome
      FROM vend_metas vm
      LEFT JOIN fornecedores f ON f.for_codigo = vm.met_industria
      WHERE vm.met_vendedor = $1
    `;
    const params: unknown[] = [parseInt(String(id))];

    if (ano) {
      params.push(parseInt(String(ano)));
      query += ` AND vm.met_ano = $${params.length}`;
    }

    query += ` ORDER BY vm.met_ano DESC, f.for_nomered`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SELLERS/METAS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /sellers/:id/metas ─────────────────────────────────────────────────
export async function createSellerMetaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const vendedorId = parseInt(String(id));
    const { met_ano, met_industria, ...months } = req.body;

    if (!met_ano || !met_industria) {
      res
        .status(400)
        .json({ success: false, message: "Ano e indústria são obrigatórios." });
      return;
    }

    // vend_metas tem PK só em met_id (medição no banco) — sem UNIQUE em
    // (vendedor, ano, indústria). A barreira é só de aplicação (e é racy),
    // mas é a mesma que o V1 já tinha — mantida.
    const dup = await db(req).query(
      `SELECT met_id FROM vend_metas WHERE met_vendedor=$1 AND met_ano=$2 AND met_industria=$3`,
      [vendedorId, met_ano, met_industria],
    );
    if (dup.rows.length > 0) {
      res.status(400).json({
        success: false,
        message: "Já existe uma meta para este ano e indústria.",
      });
      return;
    }

    const result = await db(req).query(
      `
      INSERT INTO vend_metas (
        met_vendedor, met_ano, met_industria,
        met_jan, met_fev, met_mar, met_abr, met_mai, met_jun,
        met_jul, met_ago, met_set, met_out, met_nov, met_dez
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      RETURNING met_id
    `,
      [
        vendedorId,
        met_ano,
        met_industria,
        ...MONTHS.map((m) => months[`met_${m}`] || 0),
      ],
    );

    res.json({
      success: true,
      message: "Meta criada com sucesso!",
      id: result.rows[0].met_id,
    });
  } catch (error: any) {
    console.error("❌ [SELLERS/METAS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /sellers/:id/metas/:metaId ──────────────────────────────────────────
export async function updateSellerMetaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, metaId } = req.params;
    const vendedorId = parseInt(String(id));
    const metaIdNum = parseInt(String(metaId));
    const months = req.body;

    // R-1 (o mais grave) — o V1 filtrava só por met_id: PUT /sellers/999/metas/1
    // atualizava a meta 1 mesmo pertencendo ao vendedor 333. `AND
    // met_vendedor = $14` fecha o IDOR; R-7 devolve 404 quando não afeta linha
    // (meta de outro vendedor, ou meta inexistente).
    const result = await db(req).query(
      `
      UPDATE vend_metas SET
        met_jan=$1, met_fev=$2, met_mar=$3, met_abr=$4, met_mai=$5, met_jun=$6,
        met_jul=$7, met_ago=$8, met_set=$9, met_out=$10, met_nov=$11, met_dez=$12
      WHERE met_id=$13 AND met_vendedor=$14
    `,
      [...MONTHS.map((m) => months[`met_${m}`] || 0), metaIdNum, vendedorId],
    );

    if (result.rowCount === 0) {
      res.status(404).json({ success: false, message: "Meta não encontrada." });
      return;
    }

    res.json({ success: true, message: "Meta atualizada com sucesso!" });
  } catch (error: any) {
    console.error("❌ [SELLERS/METAS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /sellers/:id/metas/:metaId ───────────────────────────────────────
export async function deleteSellerMetaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, metaId } = req.params;
    const vendedorId = parseInt(String(id));
    const metaIdNum = parseInt(String(metaId));

    // R-1 — mesmo IDOR do PUT: o V1 deletava por met_id sozinho.
    const result = await db(req).query(
      `DELETE FROM vend_metas WHERE met_id = $1 AND met_vendedor = $2`,
      [metaIdNum, vendedorId],
    );

    if (result.rowCount === 0) {
      res.status(404).json({ success: false, message: "Meta não encontrada." });
      return;
    }

    res.json({ success: true, message: "Meta removida." });
  } catch (error: any) {
    console.error("❌ [SELLERS/METAS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}
