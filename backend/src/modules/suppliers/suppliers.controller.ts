import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { buildIndustryScope } from "../../shared/orderScope";
import { carteiraClienteClause } from "../../shared/carteira";
import {
  CODIGO_META_SO_GESTOR,
  MENSAGEM_META_SO_GESTOR,
  podeVerMeta,
} from "../../shared/meta";
import { montarSet } from "../../shared/upsertParcial";

/**
 * `suppliers` (Indústrias) — porte dos 14 endpoints do V1
 * (`RepOne/backend/src/modules/suppliers/suppliers.controller.ts`). Mesmo
 * estilo/shape de resposta do módulo `clients` desta fase (referência
 * canônica do Rito) — ver `clients.controller.ts` pro precedente de cada
 * decisão espelhada aqui.
 *
 * As correções do Rito (estranheza do V1 não entra sem ajuste) estão
 * marcadas 🔴 R-1..R-6 nos pontos onde se aplicam:
 *  R-1 EM BRANCO PRESERVA no PUT /:id e no PUT /:id/contacts/:contactId
 *      (`montarSet`, allowlist, nunca `UPDATE ... SET todas-as-colunas`).
 *  R-2 Escopo por carteira (`buildIndustryScope`) em GET/PUT/DELETE por id
 *      — no V1 só o LIST filtrava.
 *  R-3 `/customers`: allowlist `IN ('P','F')`. Hamilton, 2026-08-28: venda = `P` (pedido) ou `F` (faturado), SO. O `L` foi retirado das ~30 consultas onde estava como "sinonimo legado de F": medido no lab, tem ZERO linhas -- era hipotese de migracao nunca conferida contra o banco. Constante unica em `shared/situacaoPedido.ts`.
 *  R-4 `for_usa_menor_preco` entra no INSERT (não só no UPDATE).
 *  R-5 Validação amigável de `for_nome`/`for_nomered`/`for_cgc` ANTES do
 *      INSERT/UPDATE — o V1 deixava o Postgres estourar cru.
 *  R-6 `ia_conhecimento`: nunca engolir erro — a tabela EXISTE aqui.
 */

// ─────────────────────────────────────────────────────────────────────────
// R-1 — allowlist de colunas para o upsert parcial de `fornecedores`
// ("EM BRANCO PRESERVA"). Nome de coluna SEMPRE vem daqui, NUNCA do body
// (ver shared/upsertParcial.ts). Lista fechada e medida no banco (não confiar
// em migration) — ver a spec da missão pro inventário coluna a coluna.
// ─────────────────────────────────────────────────────────────────────────

/** `fornecedores` — todas as colunas que `PUT /suppliers/:id` pode alterar. */
const FORNECEDORES_COLUMNS = [
  "for_nome",
  "for_endereco",
  "for_bairro",
  "for_cidade",
  "for_uf",
  "for_cep",
  "for_fone",
  "for_fone2",
  "for_fax",
  "for_cgc",
  "for_inscricao",
  "for_email",
  "for_codrep",
  "for_tipo2",
  "for_percom",
  "for_des1",
  "for_des2",
  "for_des3",
  "for_des4",
  "for_des5",
  "for_des6",
  "for_des7",
  "for_des8",
  "for_des9",
  "for_des10",
  "for_homepage",
  "for_contatorep",
  "observacoes",
  "for_obs2",
  "for_nomered",
  "for_locimagem",
  "for_tipofrete",
  "gid",
  "for_logotipo",
  "for_min_order",
  "for_usa_menor_preco",
  "for_linhaamarela",
  "for_catalogo_publico",
  "for_emailnfse",
  "for_usa_seq_pedido",
  "for_seq_pedido",
] as const;

/**
 * Colunas de `fornecedores` onde `null` explícito é valor válido.
 * `for_codrep` é a única com semântica de VÍNCULO opcional (o V1 já gravava
 * `data.for_codrep || null`) — as demais são texto/numérico onde "apagar de
 * verdade" já tem um valor explícito natural (string vazia `''`, ou `0`),
 * então não precisam entrar aqui. Interpretação conservadora (spec não lista
 * essa allowlist coluna a coluna); revisar se a ficha do V2 precisar limpar
 * mais algum vínculo.
 */
const FORNECEDORES_NULOS_VALIDOS = ["for_codrep"] as const;

/* Colunas NUMÉRICAS da tabela — nelas, `''` (campo esvaziado pelo REP na
   ficha) vira `null` em vez de ir cru pro Postgres.

   Sem isto, salvar a ficha com qualquer campo numérico apagado dava 500:
   `invalid input syntax for type integer: ""` (Hamilton, 2026-08-28 — o erro
   apareceu no console dele ao salvar a AUTOIMPACT).

   Lista extraída do `information_schema` do próprio banco, não escrita à mão:
   integer/numeric/double precision de `fornecedores`. `for_codigo` e
   `for_seq_pedido` entram por completude (nem chegam pelo body, mas se um dia
   chegarem, o tratamento é o mesmo). */
const FORNECEDORES_NUMERICAS = [
  "for_codigo",
  "for_codrep",
  "for_des1",
  "for_des2",
  "for_des3",
  "for_des4",
  "for_des5",
  "for_des6",
  "for_des7",
  "for_des8",
  "for_des9",
  "for_des10",
  "for_min_order",
  "for_percom",
  "for_seq_pedido",
] as const;

/** `contato_for` — colunas que `PUT /suppliers/:id/contacts/:contactId` pode alterar. */
const CONTATO_FOR_COLUMNS = [
  "con_nome",
  "con_cargo",
  "con_telefone",
  "con_celular",
  "con_email",
  "con_dtnasc",
  "con_obs",
  "con_timequetorce",
  "con_esportepreferido",
  "con_hobby",
] as const;

/** `con_dtnasc=null` = "sem data de nascimento cadastrada" (valor legítimo, não ausência). */
const CONTATO_FOR_NULOS_VALIDOS = ["con_dtnasc"] as const;

// ─────────────────────────────────────────────────────────────────────────
// 🔴 R-5 — validação amigável ANTES de tocar o banco. O V1 não validava e
// deixava o Postgres estourar cru: erro genérico de "value too long for type
// character varying(15)" quando `for_nomered` passava de 15 chars, ou erro
// de NOT NULL quando `for_nome`/`for_cgc` vinham vazios no create.
// `parcial=true` (PUT) só valida o que VEIO no body — respeita "EM BRANCO
// PRESERVA": não força presença de campo que o body não tocou.
// ─────────────────────────────────────────────────────────────────────────
const FOR_NOME_MAX = 75;
const FOR_NOMERED_MAX = 15;
const FOR_CGC_MAX = 18;

function validarFornecedor(
  data: Record<string, unknown>,
  parcial: boolean,
): string | null {
  const hasOwn = (k: string) => Object.prototype.hasOwnProperty.call(data, k);

  if (!parcial || hasOwn("for_nome")) {
    const nome = String(data.for_nome ?? "").trim();
    if (!nome) return "Nome é obrigatório.";
    if (nome.length > FOR_NOME_MAX)
      return `Nome excede o limite de ${FOR_NOME_MAX} caracteres.`;
  }

  if (!parcial || hasOwn("for_nomered")) {
    const nomered = String(data.for_nomered ?? "").trim();
    if (!nomered) return "Nome reduzido é obrigatório.";
    if (nomered.length > FOR_NOMERED_MAX)
      return `Nome reduzido excede o limite de ${FOR_NOMERED_MAX} caracteres — use uma abreviação.`;
  }

  if (!parcial || hasOwn("for_cgc")) {
    const cgc = String(data.for_cgc ?? "").trim();
    if (!cgc) return "CNPJ/CPF é obrigatório.";
    if (cgc.length > FOR_CGC_MAX)
      return `CNPJ/CPF excede o limite de ${FOR_CGC_MAX} caracteres.`;
  }

  return validarLogotipo(data) ?? validarSequencia(data);
}

/* Raspa R1 — o «último nº usado» da sequência própria do pedido (`for_seq_pedido`) é inteiro ≥ 0: o motor do pedido
   soma 1 a ele (`pedido.repositorio.ts`). O V1 aceitava qualquer número (a tela fazia `parseInt || 0`). */
function validarSequencia(data: Record<string, unknown>): string | null {
  if (!Object.prototype.hasOwnProperty.call(data, "for_seq_pedido"))
    return null;
  const v = data.for_seq_pedido;
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0)
    return "Sequência do pedido: informe um número inteiro igual ou maior que zero.";
  return null;
}

/* 🔴 Raspa R1 (30/11/2026) — LOGOTIPO da indústria. O V1 gravava em `for_logotipo` o que viesse (a tela dele reduzia a
   imagem a 300×200 JPEG, mas a API aceitava qualquer texto). Aqui: só imagem embutida de formato comum (PNG, JPEG,
   WebP em data URL base64) e com teto — o portal do lojista e o papel do pedido exibem este valor; um endereço externo
   ou um SVG não entram. `''` é o «remover» explícito (lei "em branco preserva": ausente não toca, vazio apaga). */
/* Abaixo do teto do `express.json()` padrão (100 KB), para a recusa sair com esta frase e não como 413 cru. A tela
   reduz a imagem a 300×200 JPEG antes de enviar (regra do V1): os 10 logotipos do clone têm 5–13 KB. */
export const FOR_LOGOTIPO_MAX = 90_000;
const LOGOTIPO_ACEITO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function validarLogotipo(data: Record<string, unknown>): string | null {
  if (!Object.prototype.hasOwnProperty.call(data, "for_logotipo")) return null;
  const v = data.for_logotipo;
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !LOGOTIPO_ACEITO.test(v))
    return "Logotipo inválido: envie uma imagem PNG, JPEG ou WebP.";
  if (v.length > FOR_LOGOTIPO_MAX)
    return "Logotipo grande demais. Envie uma imagem menor.";
  return null;
}

// ─── GET /suppliers ─────────────────────────────────────────────────────────
export async function listSuppliersHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search, active = "true" } = req.query;

    /* Raspa R1 (30/11/2026): a lista traz TODA coluna que a ficha mostra — MENOS o logotipo.
       Por quê: a `CrudWindow` abre a ficha com a linha da lista, e o Excel do cadastro sai das linhas da lista. Com as
       11 colunas de antes, a ficha abria com endereço, frete e D1–D10 em branco, e um «Salvar» sem mexer neles mandava
       zero (o `toApi` sempre envia os descontos). O logotipo (data URL de 5–13 KB cada, medido) fica de fora: viria em
       toda lista e em todo seletor de indústria; a ficha o busca em `GET /suppliers/:id`. */
    let query = `
      SELECT
        f.for_codigo, f.for_nomered, f.for_nome, f.for_cgc, f.for_inscricao,
        f.for_email, f.for_fone, f.for_fone2, f.for_cidade, f.for_uf,
        f.for_cep, f.for_endereco, f.for_bairro,
        f.for_percom, f.for_tipo2, f.for_min_order,
        f.for_codrep, f.for_tipofrete, f.for_homepage, f.for_catalogo_publico,
        f.for_usa_menor_preco, f.for_obs2,
        f.for_des1, f.for_des2, f.for_des3, f.for_des4, f.for_des5,
        f.for_des6, f.for_des7, f.for_des8, f.for_des9, f.for_des10,
        f.for_emailnfse, f.for_usa_seq_pedido, f.for_seq_pedido
      FROM fornecedores f
      WHERE 1=1
    `;
    const params: unknown[] = [];

    // Escopo por carteira do REP (mesma função usada por orders/shared/orderScope.ts):
    // master/gerência veem todas as indústrias; REP comum só as que atende
    // (vendedor_ind). É o MESMO filtro que o V1 já aplicava aqui
    // (`getLinkedSellerId` + `buildIndustryFilterClause`).
    const scope = await buildIndustryScope(req, "f.for_codigo", params);
    query += scope.clause;

    if (active === "true")
      query += ` AND (f.for_tipo2 = 'A' OR f.for_tipo2 IS NULL)`;
    else if (active === "false") query += ` AND f.for_tipo2 = 'I'`;

    if (search) {
      const idx = scope.params.length + 1;
      query += ` AND (f.for_nome ILIKE $${idx} OR f.for_nomered ILIKE $${idx} OR f.for_cgc ILIKE $${idx})`;
      scope.params.push(`%${search}%`);
    }

    query += ` ORDER BY f.for_nomered`;

    const result = await db(req).query(query, scope.params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /suppliers/:id ─────────────────────────────────────────────────────
export async function getSupplierHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;

    // 🔴 R-2 — o V1 não filtrava GET-by-id por carteira (só o LIST filtrava):
    // um REP conseguia abrir a ficha de qualquer indústria por id direto na
    // URL. Mesmo escopo do list, aplicado aqui também.
    const params: unknown[] = [parseInt(String(id))];
    const scope = await buildIndustryScope(req, "for_codigo", params);

    const result = await db(req).query(
      `SELECT * FROM fornecedores WHERE for_codigo = $1 ${scope.clause}`,
      scope.params,
    );

    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Indústria não encontrada." });
      return;
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /suppliers ────────────────────────────────────────────────────────
export async function createSupplierHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const data = req.body;

    const erro = validarFornecedor(data, false);
    if (erro) {
      res.status(400).json({ success: false, message: erro });
      return;
    }

    // Validação de CNPJ duplicado — mantida do V1 (regra de negócio legítima),
    // inclusive a particularidade: só compara contra indústrias ATIVAS
    // (`for_tipo2 = 'A'`). Uma colisão com cadastro INATIVO não bloqueia o
    // create — é a mesma válvula de escape que o V1 já tinha pro cadastro
    // legado/sujo (não é bug, é comportamento intencional preservado).
    if (data.for_cgc) {
      const dup = await db(req).query(
        `SELECT for_codigo FROM fornecedores WHERE for_cgc = $1 AND for_tipo2 = 'A'`,
        [data.for_cgc],
      );
      if (dup.rows.length > 0) {
        res.status(400).json({
          success: false,
          message: "Já existe uma indústria ativa com este CNPJ.",
        });
        return;
      }
    }

    const result = await db(req).query(
      `
      INSERT INTO fornecedores (
        for_nome, for_nomered, for_cgc, for_inscricao,
        for_fone, for_fone2, for_fax, for_email, for_endereco, for_bairro,
        for_cidade, for_uf, for_cep,
        for_percom, for_tipofrete, for_codrep, for_homepage, for_contatorep,
        for_des1, for_des2, for_des3, for_des4, for_des5,
        for_des6, for_des7, for_des8, for_des9, for_des10,
        observacoes, for_obs2, for_locimagem, for_logotipo, gid,
        for_tipo2, for_min_order,
        for_usa_menor_preco, for_linhaamarela, for_catalogo_publico,
        for_emailnfse, for_usa_seq_pedido, for_seq_pedido
      ) VALUES (
        $1,$2,$3,$4,
        $5,$6,$7,$8,$9,$10,
        $11,$12,$13,
        $14,$15,$16,$17,$18,
        $19,$20,$21,$22,$23,
        $24,$25,$26,$27,$28,
        $29,$30,$31,$32,$33,
        $34,$35,
        $36,$37,$38,
        $39,$40,$41
      ) RETURNING for_codigo
    `,
      [
        data.for_nome,
        data.for_nomered,
        data.for_cgc,
        data.for_inscricao || null,
        data.for_fone || null,
        data.for_fone2 || null,
        data.for_fax || null,
        data.for_email || null,
        data.for_endereco || null,
        data.for_bairro || null,
        data.for_cidade || null,
        data.for_uf || null,
        data.for_cep || null,
        data.for_percom || 0,
        data.for_tipofrete || "C",
        data.for_codrep || null,
        data.for_homepage || null,
        data.for_contatorep || null,
        data.for_des1 || 0,
        data.for_des2 || 0,
        data.for_des3 || 0,
        data.for_des4 || 0,
        data.for_des5 || 0,
        data.for_des6 || 0,
        data.for_des7 || 0,
        data.for_des8 || 0,
        data.for_des9 || 0,
        data.for_des10 || 0,
        data.observacoes || null,
        data.for_obs2 || null,
        data.for_locimagem || null,
        data.for_logotipo || null,
        data.gid || null,
        data.for_tipo2 || "A",
        data.for_min_order || 0,
        // 🔴 R-4 — `for_usa_menor_preco` entra no INSERT. O V1 só tinha esta
        // coluna no UPDATE: indústria nova nascia sem valor explícito pra
        // flag (NULL, apesar da coluna ser NOT NULL com default false no
        // banco — dependia do default silencioso em vez de decisão explícita
        // do backend). Aqui grava explícito, default false.
        data.for_usa_menor_preco === true,
        data.for_linhaamarela === true,
        data.for_catalogo_publico ?? true,
        data.for_emailnfse || null,
        data.for_usa_seq_pedido === true,
        Number.isFinite(Number(data.for_seq_pedido))
          ? Math.trunc(Number(data.for_seq_pedido))
          : 0,
      ],
    );

    res.json({
      success: true,
      message: "Indústria cadastrada com sucesso!",
      id: result.rows[0].for_codigo,
    });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /suppliers/:id ──────────────────────────────────────────────────────
export async function updateSupplierHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const body = req.body;

    const erro = validarFornecedor(body, true);
    if (erro) {
      res.status(400).json({ success: false, message: erro });
      return;
    }

    // Duplicidade de CNPJ, excluindo o próprio — mesma regra do create, só
    // compara contra ATIVOS (comportamento do V1 preservado de propósito).
    if (body.for_cgc) {
      const dup = await db(req).query(
        `SELECT for_codigo FROM fornecedores WHERE for_cgc = $1 AND for_codigo != $2 AND for_tipo2 = 'A'`,
        [body.for_cgc, parseInt(String(id))],
      );
      if (dup.rows.length > 0) {
        res.status(400).json({
          success: false,
          message: "Já existe outra indústria com este CNPJ.",
        });
        return;
      }
    }

    // 🔴 R-1 — "EM BRANCO PRESERVA": SET dinâmico a partir das chaves
    // PRESENTES no body (allowlist `FORNECEDORES_COLUMNS`, nunca nome vindo
    // do body — ver shared/upsertParcial.ts). O V1 fazia
    // `UPDATE fornecedores SET todas-as-colunas`, então salvar a ficha
    // parcial ZERAVA desconto/percentual não tocado pelo REP.
    const {
      setSql,
      params: setParams,
      tocou,
    } = montarSet(body, FORNECEDORES_COLUMNS, {
      colunasComNulo: FORNECEDORES_NULOS_VALIDOS,
      colunasNumericas: FORNECEDORES_NUMERICAS,
    });

    if (tocou) {
      const idIndex = setParams.length + 1;
      const queryParams = [...setParams, parseInt(String(id))];

      // 🔴 R-2 — escopo por carteira também no UPDATE (o V1 não checava nada
      // aqui: um REP conseguia editar/inativar indústria de outro REP).
      const scope = await buildIndustryScope(req, "for_codigo", queryParams, {
        administrativo: true,
      });

      /* `RETURNING *` — o front PRECISA do registro salvo de volta.
         (Hamilton, 2026-08-28: "ajustei a Autoimpact para inativo e quando
         salvei, o fluxo retornou para um tipo de insert".)

         O `save()` do BaseForm faz `fromApi(data?.data ?? data)` e guarda o
         resultado como o novo draft. Devolvendo só `{success, message}`, o
         `fromApi` não achava `for_codigo`, o `id` virava `""` — e
         `isNew = draft.id === ""` passava a ser TRUE. A ficha se convertia em
         "novo cadastro" com os campos preenchidos: o próximo salvar teria
         criado uma indústria duplicada. */
      const result = await db(req).query(
        `UPDATE fornecedores SET ${setSql} WHERE for_codigo=$${idIndex} ${scope.clause} RETURNING *`,
        scope.params,
      );

      if (result.rowCount === 0) {
        res.status(404).json({
          success: false,
          message: "Indústria não encontrada ou fora da sua carteira.",
        });
        return;
      }

      res.json({
        success: true,
        message: "Indústria atualizada com sucesso!",
        /* `?? null` porque `rows` pode não vir (driver/mock que devolve só
           `rowCount`). O contrato é "data existe"; o valor pode ser null. */
        data: result.rows?.[0] ?? null,
      });
      return;
    }

    /* `tocou` falso = body sem nenhuma coluna conhecida (nada a atualizar).
       Devolve o registro ATUAL, para o front não ficar sem `data` — o mesmo
       motivo do RETURNING acima. */
    /* O mesmo escopo de indústria do UPDATE: sem ele, um body sem coluna conhecida devolvia a ficha
       de QUALQUER indústria (SELECT * sem escopo). Fora do escopo = vazio → 404 igual ao UPDATE. */
    const atualParams: unknown[] = [parseInt(String(id))];
    const atualScope = await buildIndustryScope(
      req,
      "for_codigo",
      atualParams,
      { administrativo: true },
    );
    const atual = await db(req).query(
      `SELECT * FROM fornecedores WHERE for_codigo=$1${atualScope.clause}`,
      atualScope.params,
    );
    if (!atual.rows?.length) {
      res
        .status(404)
        .json({ success: false, message: "Indústria não encontrada." });
      return;
    }
    res.json({
      success: true,
      message: "Indústria atualizada com sucesso!",
      data: atual.rows?.[0] ?? null,
    });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /suppliers/:id ───────────────────────────────────────────────────
export async function deleteSupplierHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;

    // 🔴 R-2 — escopo por carteira também no DELETE (soft) — o V1 não checava
    // nada aqui: um REP conseguia inativar indústria de outro REP.
    const params: unknown[] = [parseInt(String(id))];
    const scope = await buildIndustryScope(req, "for_codigo", params, {
      administrativo: true,
    });

    // Inativação lógica (SOFT delete) — nunca DELETE físico de indústria.
    const result = await db(req).query(
      `UPDATE fornecedores SET for_tipo2 = 'I' WHERE for_codigo = $1 ${scope.clause}`,
      scope.params,
    );

    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Indústria não encontrada ou fora da sua carteira.",
      });
      return;
    }

    res.json({ success: true, message: "Indústria inativada com sucesso." });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /suppliers/:id/contacts ─────────────────────────────────────────────
export async function listContactsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `SELECT * FROM contato_for WHERE con_fornec = $1 ORDER BY con_nome`,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/CONTACTS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /suppliers/:id/contacts ────────────────────────────────────────────
export async function createContactHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const d = req.body;

    const result = await db(req).query(
      `
      INSERT INTO contato_for (
        con_fornec, con_nome, con_cargo, con_telefone, con_celular, con_email,
        con_dtnasc, con_obs, con_timequetorce, con_esportepreferido, con_hobby
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING *
    `,
      [
        parseInt(String(id)),
        d.con_nome || null,
        d.con_cargo || null,
        d.con_telefone || null,
        d.con_celular || null,
        d.con_email || null,
        d.con_dtnasc || null,
        d.con_obs || null,
        d.con_timequetorce || null,
        d.con_esportepreferido || null,
        d.con_hobby || null,
      ],
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/CONTACTS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /suppliers/:id/contacts/:contactId ──────────────────────────────────
export async function updateContactHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, contactId } = req.params;
    const body = req.body;

    // 🔴 R-1 — mesma disciplina "EM BRANCO PRESERVA" do cadastro pai: o V1
    // fazia `UPDATE contato_for SET todas-as-colunas`, zerando cargo/telefone
    // não tocado pelo REP num PATCH parcial da agenda de contatos.
    const { setSql, params, tocou } = montarSet(body, CONTATO_FOR_COLUMNS, {
      colunasComNulo: CONTATO_FOR_NULOS_VALIDOS,
    });

    if (tocou) {
      /* O porteiro confere só a indústria do :id da URL; o contato tem de SER dessa indústria — senão "indústria
         própria na URL + contato de outra indústria" alterava a linha alheia. Zero linhas = 404. */
      const r = await db(req).query(
        `UPDATE contato_for SET ${setSql} WHERE con_codigo=$${params.length + 1} AND con_fornec=$${params.length + 2}`,
        [...params, parseInt(String(contactId)), parseInt(String(id))],
      );
      if (!r.rowCount) {
        res
          .status(404)
          .json({ success: false, message: "Contato não encontrado." });
        return;
      }
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/CONTACTS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /suppliers/:id/contacts/:contactId ───────────────────────────────
// HARD delete (mesmo comportamento do V1) — contato não carrega histórico
// financeiro/fiscal como o cadastro pai; não há motivo de negócio pra
// inativação lógica aqui.
export async function deleteContactHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, contactId } = req.params;
    const r = await db(req).query(
      `DELETE FROM contato_for WHERE con_codigo = $1 AND con_fornec = $2`,
      [parseInt(String(contactId)), parseInt(String(id))],
    );
    if (!r.rowCount) {
      res
        .status(404)
        .json({ success: false, message: "Contato não encontrado." });
      return;
    }
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/CONTACTS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /suppliers/:id/customers ────────────────────────────────────────────
// READ-ONLY — clientes que já compraram desta indústria.
export async function listSupplierCustomersHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    /* 🔒 Carteira (atendimento): clientes que compraram da indústria, só os do operador restrito. */
    const paramsCli: unknown[] = [parseInt(String(id))];
    const carteiraCli = await carteiraClienteClause(
      req,
      paramsCli,
      "c.cli_vendedor",
    );
    const result = await db(req).query(
      `
      SELECT
        c.cli_codigo, c.cli_nomred, c.cli_cnpj, c.cli_cidade,
        MAX(p.ped_data)              AS ultima_compra,
        COUNT(DISTINCT p.ped_pedido) AS qtd_pedidos,
        SUM(p.ped_totliq)            AS total_compras
      FROM pedidos p
      JOIN clientes c ON p.ped_cliente = c.cli_codigo
      WHERE p.ped_industria = $1
        -- R-3 -- dominio fechado da casa: so 'P' e 'F' contam (ver
        -- sinônimo F=L, achado do Curador em 2026-07-27 — mesma correção já
        -- aplicada em clients.controller.ts:clienteHistoricoHandler). O V1
        -- filtrava só IN ('P','F') aqui: pedido faturado sob o código 'L'
        -- sumia da lista de clientes que já compraram desta indústria.
        -- Lei da casa: allowlist SEMPRE, nunca "diferente de".
        AND p.ped_situacao IN ('P','F')
        AND ${pedidoTemItensSQL("p")}${carteiraCli}
      GROUP BY c.cli_codigo, c.cli_nomred, c.cli_cnpj, c.cli_cidade
      ORDER BY total_compras DESC
    `,
      paramsCli,
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/CUSTOMERS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /suppliers/:id/goals/:year ──────────────────────────────────────────
export async function getSupplierGoalsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!(await podeVerMeta(req))) {
      res.status(403).json({
        success: false,
        code: CODIGO_META_SO_GESTOR,
        message: MENSAGEM_META_SO_GESTOR,
      });
      return;
    }
    const { id, year } = req.params;
    const result = await db(req).query(
      `SELECT * FROM ind_metas WHERE met_industria = $1 AND met_ano = $2`,
      [parseInt(String(id)), parseInt(String(year))],
    );
    res.json({ success: true, data: result.rows[0] || null });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/GOALS] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /suppliers/:id/goals/:year ──────────────────────────────────────────
// Upsert por (met_ano, met_industria) — PK composta da tabela (NÃO existe
// met_id/met_codigo). Só Gerência/Master (a rota exige; D-13). «Em branco preserva»:
// mês ausente, null ou "" NÃO é tocado (o V1 zerava); zerar é mandar 0.
const MESES_DA_META = [
  "met_jan",
  "met_fev",
  "met_mar",
  "met_abr",
  "met_mai",
  "met_jun",
  "met_jul",
  "met_ago",
  "met_set",
  "met_out",
  "met_nov",
  "met_dez",
] as const;

export async function upsertSupplierGoalsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, year } = req.params;
    const d = (req.body ?? {}) as Record<string, unknown>;
    const valores: (number | null)[] = [];
    for (const mes of MESES_DA_META) {
      const v = d[mes];
      if (v === undefined || v === null || String(v).trim() === "") {
        valores.push(null);
        continue;
      }
      const n =
        typeof v === "number" || typeof v === "string" ? Number(v) : NaN;
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({
          success: false,
          message: `Valor de meta inválido em ${mes.slice(4)}.`,
        });
        return;
      }
      valores.push(n);
    }

    const colunas = MESES_DA_META.join(", ");
    const bind = (i: number) => `$${i + 3}::double precision`;
    await db(req).query(
      `
      INSERT INTO ind_metas (met_industria, met_ano, ${colunas})
      VALUES ($1, $2, ${MESES_DA_META.map((_, i) => `COALESCE(${bind(i)}, 0)`).join(", ")})
      ON CONFLICT (met_ano, met_industria) DO UPDATE SET
        ${MESES_DA_META.map((m, i) => `${m} = COALESCE(${bind(i)}, ind_metas.${m})`).join(", ")}
    `,
      [parseInt(String(id)), parseInt(String(year)), ...valores],
    );

    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [SUPPLIERS/GOALS] upsert:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /suppliers/:id/ia-knowledge ─────────────────────────────────────────
export async function getIaKnowledgeHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `SELECT * FROM ia_conhecimento WHERE for_codigo = $1`,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows[0] || {} });
  } catch (error: any) {
    // 🔴 R-6 — nunca engolir erro. O V1 capturava `42P01` (tabela não existe)
    // e devolvia `{}` fingindo sucesso — aqui a tabela `ia_conhecimento`
    // EXISTE de verdade; se der erro, é erro de verdade. Propaga 500 honesto.
    console.error("❌ [SUPPLIERS/IA] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /suppliers/:id/ia-knowledge ────────────────────────────────────────
export async function upsertIaKnowledgeHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    // `industria_id` está sendo DROPADA da tabela agora — nunca referenciar
    // aqui, a chave é sempre `for_codigo`.
    const { nome_marca, resumo_negocio, persona_ia, palavras_chave } = req.body;
    const fid = parseInt(String(id));

    await db(req).query(
      `
      INSERT INTO ia_conhecimento (for_codigo, nome_marca, resumo_negocio, persona_ia, palavras_chave)
      VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (for_codigo) DO UPDATE SET
        nome_marca=$2, resumo_negocio=$3, persona_ia=$4, palavras_chave=$5, updated_at=NOW()
    `,
      [
        fid,
        nome_marca || "",
        resumo_negocio || null,
        persona_ia || null,
        palavras_chave || null,
      ],
    );

    res.json({ success: true, message: "Conhecimento salvo com sucesso!" });
  } catch (error: any) {
    // Mesma lei do R-6 — sem catch de "tabela não existe" aqui.
    console.error("❌ [SUPPLIERS/IA] upsert:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}
