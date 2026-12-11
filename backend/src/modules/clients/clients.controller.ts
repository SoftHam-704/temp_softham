import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { carteiraClienteClause, escopoDoRequest } from "../../shared/carteira";
import { montarSet } from "../../shared/upsertParcial";
import { idDaCidadePorNome } from "../../shared/cidadePorNome";
import { inteiroEntre, responderErroDeEntrada } from "../../shared/entrada";
import {
  HISTORICO_LIMITE,
  SQL_HISTORICO_PEDIDOS,
  SQL_HISTORICO_TOTAIS,
  SQL_PULSO,
  SQL_ULTIMA_COMPRA,
  montarPulso,
} from "./clients.consultas";

/* Colunas NUMÉRICAS — nelas, `''` (campo esvaziado pelo REP) vira `null` em
   vez de ir cru pro Postgres, que responderia
   `invalid input syntax for type integer: ""` e derrubaria o save inteiro
   (bug achado na ficha de Indústrias, Hamilton 2026-08-28 — o mesmo helper
   `montarSet` serve todos os CRUDs, então o buraco era de todos).
   Lista extraída do `information_schema`, não escrita à mão. */
const CLIENTES_NUMERICAS = [
  "cli_atuacaoprincipal",
  "cli_codigo",
  "cli_idcidade",
  "cli_latitude",
  "cli_longitude",
  "cli_raio_permitido",
  "cli_regiao2",
  "cli_setor_id",
  "cli_vencsuf",
  "cli_vendedor",
] as const;

/**
 * `clients` — Fase 3, porte dos 22 endpoints do V1
 * (`RepOne/backend/src/modules/clients/clients.controller.ts`, versão pós
 * commit `b6e206f` de 29/07 — o que já corrigiu a transportadora). Cadastro
 * que alimenta PREÇO e PEDIDO: mudança aqui é dinheiro, não CRUD genérico.
 *
 * As correções do Rito (estranheza do V1 não entra sem ajuste) estão
 * marcadas 🔴 R-1..R-6 nos pontos onde se aplicam — ver a missão da Fase 3
 * pro texto completo de cada uma.
 */

// ─────────────────────────────────────────────────────────────────────────
// R-2 — allowlists de colunas para os upserts parciais ("EM BRANCO PRESERVA").
// Nome de coluna SEMPRE vem daqui, NUNCA do body (ver shared/upsertParcial.ts).
// ─────────────────────────────────────────────────────────────────────────

/** `clientes` — todas as colunas que `PUT /clients/:id` pode alterar. */
const CLIENTES_COLUMNS = [
  "cli_nome",
  "cli_fantasia",
  "cli_nomred",
  "cli_cnpj",
  "cli_inscricao",
  "cli_endereco",
  "cli_endnum",
  "cli_complemento",
  "cli_bairro",
  "cli_cep",
  "cli_idcidade",
  "cli_cidade",
  "cli_uf",
  "cli_fone1",
  "cli_fone2",
  "cli_email",
  "cli_emailnfe",
  "cli_emailfinanc",
  "cli_vendedor",
  "cli_regiao2",
  "cli_atividade",
  "cli_setor_id",
  "cli_obspedido",
  "cli_obsrestrita",
  "cli_suframa",
  "cli_latitude",
  "cli_longitude",
  "cli_tipopes",
  "cli_redeloja",
  "cli_dtabertura",
  "cli_cepcob",
  "cli_endcob",
  "cli_baicob",
  "cli_cidcob",
  "cli_ufcob",
  "cli_fone3",
  "cli_atuacao",
  "cli_ignora_estat",
] as const;

/**
 * Colunas de `clientes` onde `null` explícito é valor válido — espelha os
 * `|| null` que o PRÓPRIO V1 já fazia nestas colunas (não é invenção nova:
 * é a semântica que o schema legado já tinha para "vazio"; a diferença é que
 * agora só é ESCRITA quando a chave vem no body). `cli_cnpj` entra porque o
 * V1 já deixava o CNPJ ser limpo por update (sem `||` — pass-through direto)
 * e o front (`ClienteForm.toApi`) manda `null` quando o usuário apaga o
 * campo (`onlyDigits(draft.cnpj) || null`).
 */
const CLIENTES_NULOS_VALIDOS = [
  "cli_cnpj",
  "cli_endnum",
  "cli_complemento",
  "cli_idcidade",
  "cli_vendedor",
  "cli_regiao2",
  "cli_atividade",
  "cli_setor_id",
  "cli_latitude",
  "cli_longitude",
  "cli_dtabertura",
  "cli_atuacao",
  /* a observação restrita precisa poder ser APAGADA quando o impedimento acaba: o front manda null ao limpar */
  "cli_obsrestrita",
] as const;

/** `cli_ind` — condições comerciais por indústria (a aba mais importante). */
const CLI_IND_COLUMNS = [
  "cli_desc1",
  "cli_desc2",
  "cli_desc3",
  "cli_desc4",
  "cli_desc5",
  "cli_desc6",
  "cli_desc7",
  "cli_desc8",
  "cli_desc9",
  "cli_desc10",
  "cli_desc11",
  "cli_transportadora",
  "cli_prazopg",
  "cli_ipi",
  "cli_tabela",
  "cli_codcliind",
  "cli_obsparticular",
  "cli_comprador",
  "cli_frete",
  "cli_emailcomprador",
  "cli_canal", // 🔴 R-6 — fundacional pro módulo de Preços/Pedidos, ver upsertIndustryHandler
] as const;

/** `cli_transportadora=null` = "sem transportadora" (valor legítimo, não ausência). */
const CLI_IND_NULOS_VALIDOS = ["cli_transportadora"] as const;

/** `cli_descpro` — descontos por grupo de produto (chave composta). */
const CLI_DESCPRO_COLUMNS = [
  "cli_desc1",
  "cli_desc2",
  "cli_desc3",
  "cli_desc4",
  "cli_desc5",
  "cli_desc6",
  "cli_desc7",
  "cli_desc8",
  "cli_desc9",
] as const;

/**
 * Normaliza o body de `PUT /clients/:id` ANTES do `montarSet`:
 *  - alias legado `cli_vendedor_id`/`cli_regiao_id` (nomes que o front manda,
 *    `ClienteForm.toApi`) → coluna real `cli_vendedor`/`cli_regiao2` (o V1
 *    fazia `data.cli_vendedor_id || data.cli_vendedor || null` na hora do
 *    INSERT/UPDATE; aqui a fusão acontece ANTES pra `montarSet` só precisar
 *    olhar pro nome de coluna real).
 *  - latitude/longitude/data de abertura/idcidade/atividade/setor: o V1
 *    grava `null` quando o valor vier vazio/inválido (`data.x || null` ou
 *    `parseFloat(...) : null`) — replica a MESMA normalização de valor aqui,
 *    ANTES de decidir se toca ou não (`montarSet` só decide SE toca, não o
 *    valor final).
 *  - `cli_ignora_estat`: sempre vira boolean explícito quando a chave vem
 *    (nunca fica em limbo undefined/null).
 * Só mexe na chave se ela (ou o alias dela) estiver PRESENTE no body — não
 * inventa chave nova pra um campo que nunca veio.
 */
function normalizarClienteBody(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const body: Record<string, unknown> = { ...raw };
  const hasOwn = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  if (hasOwn("cli_vendedor_id") || hasOwn("cli_vendedor")) {
    const v = body.cli_vendedor_id ?? body.cli_vendedor;
    body.cli_vendedor = v || null;
  }
  delete body.cli_vendedor_id;

  if (hasOwn("cli_regiao_id") || hasOwn("cli_regiao2")) {
    const v = body.cli_regiao_id ?? body.cli_regiao2;
    body.cli_regiao2 = v || null;
  }
  delete body.cli_regiao_id;

  if (hasOwn("cli_latitude")) {
    const v = body.cli_latitude;
    body.cli_latitude = v && !isNaN(Number(v)) ? parseFloat(String(v)) : null;
  }
  if (hasOwn("cli_longitude")) {
    const v = body.cli_longitude;
    body.cli_longitude = v && !isNaN(Number(v)) ? parseFloat(String(v)) : null;
  }
  if (hasOwn("cli_dtabertura"))
    body.cli_dtabertura = body.cli_dtabertura || null;
  if (hasOwn("cli_idcidade")) body.cli_idcidade = body.cli_idcidade || null;
  if (hasOwn("cli_atividade")) body.cli_atividade = body.cli_atividade || null;
  if (hasOwn("cli_setor_id")) body.cli_setor_id = body.cli_setor_id || null;
  if (hasOwn("cli_endnum")) body.cli_endnum = body.cli_endnum || null;
  if (hasOwn("cli_complemento"))
    body.cli_complemento = body.cli_complemento || null;
  if (hasOwn("cli_ignora_estat"))
    body.cli_ignora_estat = body.cli_ignora_estat === true;

  return body;
}

/* Duplicidade de CNPJ: o bloqueio vale para todos, mas código e nome do cliente existente só
   aparecem se ele está na carteira de quem pede — senão seria uma sonda de existência/identidade
   de cliente alheio. Fora da carteira: mensagem genérica. */
const MSG_SO_GERENCIA_VENDEDOR =
  "Somente a gerência altera o vendedor do cliente.";
/** O body pediu um vendedor DIFERENTE do operador? (vazio/null/0 ou o próprio = não.) */
function pediuOutroVendedor(pedido: unknown, proprio: number | null): boolean {
  if (pedido === undefined || pedido === null || pedido === "" || pedido === 0)
    return false;
  return Number(pedido) !== proprio;
}
const MSG_CNPJ_GENERICA = "Já existe um cliente com este CNPJ/CPF cadastrado.";
async function duplicadoVisivel(
  req: Request,
  vendedorDoDuplicado: unknown,
): Promise<boolean> {
  const escopo = await escopoDoRequest(req);
  if (escopo.modo === "livre") return true;
  return (
    escopo.modo === "restrito" && Number(vendedorDoDuplicado) === escopo.venId
  );
}

// ─── GET /clients ───────────────────────────────────────────────────────────
export async function listClientsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { page = 1, limit = 10, search, active = "true" } = req.query;

    const pageNum = inteiroEntre(page, "page", 1, 2_147_483_647, 1);
    const limitNum = inteiroEntre(limit, "limit", 1, 2_147_483_647, 10);
    const offset = (pageNum - 1) * limitNum;

    let query = `
      SELECT
        c.cli_codigo,
        c.cli_cnpj,
        c.cli_nomred,
        c.cli_nome,
        c.cli_fantasia,
        COALESCE(cid.cid_nome, c.cli_cidade) AS cli_cidade,
        COALESCE(cid.cid_uf, c.cli_uf)       AS cli_uf,
        c.cli_fone1                            AS cli_fone,
        c.cli_email,
        c.cli_redeloja,
        c.cli_vendedor,
        COALESCE(v.ven_nome, '')                               AS cli_vendedor_nome,
        c.cli_tipopes,
        c.cli_atuacao,
        CASE WHEN c.cli_tipopes = 'A' THEN true ELSE false END AS cli_status
      FROM clientes c
      LEFT JOIN public.cidades    cid ON c.cli_idcidade = cid.cid_codigo
      LEFT JOIN vendedores v   ON v.ven_codigo   = c.cli_vendedor
      WHERE 1=1
    `;
    const params: unknown[] = [];
    let idx = 1;

    // Escopo de CARTEIRA (`escopoDeCarteira`, shared/scope.ts): master/gerência ou interruptor
    // da empresa desligado = livre; REP comum só os clientes DELE; REP SEM vínculo de vendedor
    // = carteira vazia (falha fechado — antes `venId null` caía em "sem filtro" e via a empresa
    // inteira; o vínculo `ven_codusu` esteve dessincronizado em 8/10 usuários do clone).
    const escopo = await escopoDoRequest(req);
    if (escopo.modo === "vazio") {
      query += ` AND FALSE`;
    } else if (escopo.modo === "restrito") {
      query += ` AND c.cli_vendedor = $${idx++}`;
      params.push(escopo.venId);
    }

    if (search) {
      query += ` AND (
        c.cli_nome    ILIKE $${idx} OR
        c.cli_fantasia ILIKE $${idx} OR
        c.cli_nomred  ILIKE $${idx} OR
        c.cli_cnpj    ILIKE $${idx} OR
        c.cli_redeloja ILIKE $${idx} OR
        cid.cid_nome  ILIKE $${idx} OR
        CAST(c.cli_codigo AS TEXT) ILIKE $${idx}
      )`;
      params.push(`%${search}%`);
      idx++;
    }

    if (active === "true") query += ` AND c.cli_tipopes = 'A'`;
    else if (active === "false") query += ` AND c.cli_tipopes = 'I'`;

    const countRes = await db(req).query(
      `SELECT count(*) FROM (${query}) AS t`,
      params,
    );
    const total = parseInt(countRes.rows[0].count);

    query += ` ORDER BY c.cli_nomred ASC LIMIT $${idx} OFFSET $${idx + 1}`;
    params.push(limitNum, offset);

    /* `ultima_compra` (aditivo): data do último pedido P/F, texto `YYYY-MM-DD`
       calculado no SQL (sem fuso), `null` = nunca comprou. Só calculado para as
       linhas da PÁGINA (o `count` acima não paga por ela). Ver
       `clients.consultas.ts`. */
    const result = await db(req).query(
      `SELECT t.*, ${SQL_ULTIMA_COMPRA}
         FROM (${query}) AS t
        ORDER BY t.cli_nomred ASC`,
      params,
    );

    res.json({
      success: true,
      data: result.rows,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    if (responderErroDeEntrada(res, error)) return;
    console.error("❌ [CLIENTS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id ───────────────────────────────────────────────────────
export async function getClientHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;

    const result = await db(req).query(
      `
      SELECT
        c.cli_codigo, c.cli_nome, c.cli_fantasia, c.cli_nomred,
        c.cli_cnpj, c.cli_inscricao,
        c.cli_endereco, c.cli_endnum, c.cli_complemento, c.cli_bairro, c.cli_cep,
        c.cli_idcidade, c.cli_cidade, c.cli_uf,
        c.cli_fone1, c.cli_fone2, c.cli_fone3, c.cli_email,
        c.cli_emailnfe, c.cli_emailfinanc,
        c.cli_vendedor AS cli_vendedor_id,
        c.cli_regiao2   AS cli_regiao_id,
        c.cli_atividade,
        c.cli_setor_id,
        s.set_nome AS setor_nome,
        c.cli_obspedido, c.cli_obsrestrita, c.cli_suframa,
        c.cli_latitude, c.cli_longitude,
        c.cli_tipopes, c.cli_redeloja, c.cli_atuacao, c.cli_ignora_estat,
        c.cli_dtabertura, c.cli_datacad,
        c.cli_cepcob, c.cli_endcob, c.cli_baicob, c.cli_cidcob, c.cli_ufcob
      FROM clientes c
      LEFT JOIN setores s ON s.set_codigo = c.cli_setor_id
      WHERE c.cli_codigo = $1
    `,
      [id],
    );

    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Cliente não encontrado." });
      return;
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [CLIENTS] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /clients ──────────────────────────────────────────────────────────
export async function createClientHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const data = req.body;

    /* 🔒 Carteira: operador comum restrito cria cliente NA PRÓPRIA carteira (o `cli_vendedor` do body é
       ignorado); sem vínculo de vendedor não cria (403). Master/gerência e interruptor desligado ("todos
       atendem todos"): o body decide, como sempre. */
    const escopoCriacao = await escopoDoRequest(req);
    if (escopoCriacao.modo === "vazio") {
      res.status(403).json({
        success: false,
        message:
          "Seu usuário não tem um vendedor vinculado, então não é possível cadastrar clientes. Peça ao administrador para vincular seu usuário a um vendedor.",
      });
      return;
    }

    if (
      escopoCriacao.modo === "restrito" &&
      pediuOutroVendedor(
        data.cli_vendedor_id || data.cli_vendedor,
        escopoCriacao.venId,
      )
    ) {
      res
        .status(403)
        .json({ success: false, message: MSG_SO_GERENCIA_VENDEDOR });
      return;
    }

    // 🔴 R-4 — bloqueio de duplicidade por CNPJ/CPF NORMALIZADO (só dígitos).
    // Comparar `cli_cnpj = $1` (string exata) deixa máscara diferente
    // ('00.000.000/0000-00' vs '00000000000000') escapar e criar duplicata
    // (incidente de um cliente 2026-07-13 no V1). No CREATE, bloqueia contra
    // QUALQUER status (ativo ou inativo) — assimetria INTENCIONAL com o UPDATE
    // (que só bloqueia ativo-contra-ativo, ver updateClientHandler): criar de
    // novo não tem motivo legítimo pra colidir com nada; corrigir um cadastro
    // existente (inclusive herdado/sujo) precisa poder salvar por cima.
    const cnpjDigits = String(data.cli_cnpj || "").replace(/\D/g, "");
    if (cnpjDigits.length >= 11) {
      // só valida CNPJ(14)/CPF(11) real; ignora vazio/curto
      const dup = await db(req).query(
        `SELECT cli_codigo, cli_nomred, cli_nome, cli_tipopes, cli_vendedor
           FROM clientes
          WHERE regexp_replace(COALESCE(cli_cnpj,''),'[^0-9]','','g') = $1`,
        [cnpjDigits],
      );
      if (dup.rows.length > 0) {
        const ex = dup.rows[0];
        if (!(await duplicadoVisivel(req, ex.cli_vendedor))) {
          res.status(400).json({ success: false, message: MSG_CNPJ_GENERICA });
          return;
        }
        const nome = ex.cli_nomred || ex.cli_nome || "sem nome";
        const inativo =
          ex.cli_tipopes !== "A"
            ? " (inativo — reative o cadastro existente)"
            : "";
        res.status(400).json({
          success: false,
          message: `Já existe um cliente com este CNPJ/CPF: #${ex.cli_codigo} — ${nome}${inativo}.`,
        });
        return;
      }
    }

    const result = await db(req).query(
      `
      INSERT INTO clientes (
        cli_nome, cli_fantasia, cli_nomred, cli_cnpj, cli_inscricao,
        cli_endereco, cli_endnum, cli_complemento, cli_bairro, cli_cep,
        cli_idcidade, cli_cidade, cli_uf,
        cli_fone1, cli_fone2, cli_email, cli_emailnfe, cli_emailfinanc,
        cli_vendedor, cli_regiao2, cli_atividade, cli_setor_id,
        cli_obspedido, cli_suframa,
        cli_latitude, cli_longitude,
        cli_tipopes, cli_redeloja, cli_dtabertura, cli_datacad,
        cli_cepcob, cli_endcob, cli_baicob, cli_cidcob, cli_ufcob, cli_fone3,
        cli_atuacao, cli_ignora_estat, cli_obsrestrita
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
        $19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39
      ) RETURNING cli_codigo
    `,
      [
        data.cli_nome,
        data.cli_fantasia,
        data.cli_nomred,
        data.cli_cnpj || null,
        data.cli_inscricao,
        data.cli_endereco,
        data.cli_endnum || null,
        data.cli_complemento || null,
        data.cli_bairro,
        data.cli_cep,
        /* A ficha manda a cidade só em texto: sem o código, o cliente nasce fora dos roteiros e do mapa (check-list dos
           cadastros, 04/12/2026). O servidor acha o código pelo nome + UF quando ele não vem. */
        data.cli_idcidade ||
          (await idDaCidadePorNome(req, data.cli_cidade, data.cli_uf)),
        data.cli_cidade,
        data.cli_uf,
        data.cli_fone1,
        data.cli_fone2,
        data.cli_email,
        data.cli_emailnfe,
        data.cli_emailfinanc,
        escopoCriacao.modo === "restrito"
          ? escopoCriacao.venId
          : data.cli_vendedor_id || data.cli_vendedor || null,
        data.cli_regiao_id || data.cli_regiao2 || null,
        data.cli_atividade || null,
        data.cli_setor_id || null,
        data.cli_obspedido,
        data.cli_suframa,
        data.cli_latitude && !isNaN(data.cli_latitude)
          ? parseFloat(data.cli_latitude)
          : null,
        data.cli_longitude && !isNaN(data.cli_longitude)
          ? parseFloat(data.cli_longitude)
          : null,
        data.cli_tipopes || "A",
        data.cli_redeloja,
        data.cli_dtabertura || null,
        data.cli_datacad || new Date(),
        data.cli_cepcob,
        data.cli_endcob,
        data.cli_baicob,
        data.cli_cidcob,
        data.cli_ufcob,
        data.cli_fone3,
        data.cli_atuacao || null,
        // 🔴 R-5 — `cli_ignora_estat` é uma flag INVERTIDA: `false` = o cliente
        // COMPRA (comprador de verdade); `true` = ignorar em estatística / não
        // compra. O nome mente (parece "true = ignora tudo dele", mas o
        // sentido é "true = não é comprador"). Porte o COMPORTAMENTO como está
        // (não renomear coluna) — a UI deve rotular como "Comprador" (ver
        // `ClienteForm.ts`: campo `compra`), nunca como "Ignora estatística".
        // Default FALSE: lojista nasce como comprador; REP marca só quem NÃO compra.
        data.cli_ignora_estat === true,
        data.cli_obsrestrita || null,
      ],
    );

    res.json({
      success: true,
      message: "Cliente cadastrado com sucesso!",
      id: result.rows[0].cli_codigo,
    });
  } catch (error: any) {
    console.error("❌ [CLIENTS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /clients/:id ────────────────────────────────────────────────────────
export async function updateClientHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const body = normalizarClienteBody(req.body);

    /* A cidade veio em texto e sem o código (é o que a ficha manda): o servidor acha o código pelo nome + UF
       (check-list dos cadastros, 04/12/2026). Casou → grava o código. Não casou → só zera o código se o TEXTO mudou (o
       código antigo não vale para a cidade nova); com o mesmo texto de antes, não mexe (6 clientes do lab têm um texto
       que não é o nome oficial e um código certo). Cidade em branco não mexe em nada («em branco preserva»). */
    const textoDaCidade =
      typeof body.cli_cidade === "string" ? body.cli_cidade.trim() : "";
    if (textoDaCidade && !body.cli_idcidade) {
      const atual = await db(req).query<{
        cli_cidade: string | null;
        cli_uf: string | null;
      }>("SELECT cli_cidade, cli_uf FROM clientes WHERE cli_codigo = $1", [
        parseInt(String(id)),
      ]);
      const antes = atual.rows[0];
      const uf =
        typeof body.cli_uf === "string" && body.cli_uf.trim()
          ? body.cli_uf
          : (antes?.cli_uf ?? "");
      const achado = await idDaCidadePorNome(req, textoDaCidade, uf);
      const mudou =
        textoDaCidade.toUpperCase() !==
          String(antes?.cli_cidade ?? "")
            .trim()
            .toUpperCase() ||
        String(uf).trim().toUpperCase() !==
          String(antes?.cli_uf ?? "")
            .trim()
            .toUpperCase();
      if (achado !== null) body.cli_idcidade = achado;
      else if (mudou) body.cli_idcidade = null;
      else delete body.cli_idcidade;
    }

    /* 🔒 Operador restrito não transfere cliente: `cli_vendedor` do body é descartado (a carteira só muda
       por master/gerência ou com o interruptor da empresa desligado). */
    const escopoEdicao = await escopoDoRequest(req);
    if (escopoEdicao.modo === "restrito") {
      /* Pedir OUTRO vendedor é tentativa de transferir: aviso claro (403) em vez de sucesso silencioso.
         Vazio/null ou o próprio vendedor dele: segue, o campo é ignorado. */
      if (pediuOutroVendedor(body.cli_vendedor, escopoEdicao.venId)) {
        res
          .status(403)
          .json({ success: false, message: MSG_SO_GERENCIA_VENDEDOR });
        return;
      }
      delete body.cli_vendedor;
    }

    // 🔴 R-4 — duplicidade por CNPJ/CPF normalizado, excluindo o próprio.
    // ASSIMETRIA INTENCIONAL com o CREATE (que bloqueia contra QUALQUER
    // status): aqui só bloqueia se o registro salvo é ATIVO e colidiria com
    // OUTRO cliente ATIVO de mesmo CNPJ. Uma duplicata INATIVA (legado/lixo
    // de importação) NÃO trava a edição — senão o REP não consegue nem
    // corrigir o cadastro que tem um par inativo herdado. Porte igual ao V1
    // (não é bug, é a válvula de escape pro cadastro sujo herdado).
    const cnpjDigits = String(body.cli_cnpj ?? "").replace(/\D/g, "");
    if (cnpjDigits.length >= 11 && body.cli_tipopes === "A") {
      const dup = await db(req).query(
        `SELECT cli_codigo, cli_nomred, cli_nome, cli_vendedor
           FROM clientes
          WHERE regexp_replace(COALESCE(cli_cnpj,''),'[^0-9]','','g') = $1
            AND cli_codigo != $2
            AND cli_tipopes = 'A'`,
        [cnpjDigits, parseInt(String(id))],
      );
      if (dup.rows.length > 0) {
        const ex = dup.rows[0];
        if (!(await duplicadoVisivel(req, ex.cli_vendedor))) {
          res.status(400).json({ success: false, message: MSG_CNPJ_GENERICA });
          return;
        }
        const nome = ex.cli_nomred || ex.cli_nome || "sem nome";
        res.status(400).json({
          success: false,
          message: `Já existe outro cliente com este CNPJ/CPF: #${ex.cli_codigo} — ${nome}.`,
        });
        return;
      }
    }

    // 🔴 R-2 — "EM BRANCO PRESERVA": SET dinâmico a partir das chaves
    // PRESENTES no body (allowlist `CLIENTES_COLUMNS`, nunca nome vindo do
    // body — ver shared/upsertParcial.ts). Chave ausente não entra no SET
    // (coluna intocada); `null` só é gravado nas colunas de
    // `CLIENTES_NULOS_VALIDOS` (documentadas acima). Corpo vazio → nenhum UPDATE.
    const { setSql, params, tocou } = montarSet(body, CLIENTES_COLUMNS, {
      colunasComNulo: CLIENTES_NULOS_VALIDOS,
      colunasNumericas: CLIENTES_NUMERICAS,
    });

    if (tocou) {
      await db(req).query(
        `UPDATE clientes SET ${setSql} WHERE cli_codigo=$${params.length + 1}`,
        [...params, id],
      );
    }

    res.json({ success: true, message: "Cliente atualizado com sucesso!" });
  } catch (error: any) {
    console.error("❌ [CLIENTS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /clients/:id ──────────────────────────────────────────────────────
export async function deleteClientHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    // Inativação lógica (SOFT delete) — nunca DELETE físico de cliente.
    await db(req).query(
      `UPDATE clientes SET cli_tipopes = 'I' WHERE cli_codigo = $1`,
      [id],
    );
    res.json({ success: true, message: "Cliente inativado com sucesso." });
  } catch (error: any) {
    console.error("❌ [CLIENTS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/contacts ────────────────────────────────────────────────
export async function listContactsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `SELECT * FROM cli_aniv WHERE ani_cliente = $1 ORDER BY ani_nome`,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [CLIENTS/CONTACTS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /clients/:id/contacts ───────────────────────────────────────────────
export async function createContactHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const d = req.body;

    const result = await db(req).query(
      `
      INSERT INTO cli_aniv (
        ani_cliente, ani_nome, ani_funcao, ani_fone, ani_email,
        ani_diaaniv, ani_mes, ani_niver,
        ani_timequetorce, ani_esportepreferido, ani_hobby, ani_obs
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      RETURNING *
    `,
      [
        parseInt(String(id)),
        (d.ani_nome || "").trim().toUpperCase(),
        (d.ani_funcao || "").trim().toUpperCase() || null,
        d.ani_fone || null,
        d.ani_email || null,
        d.ani_diaaniv ? parseInt(d.ani_diaaniv) : null,
        d.ani_mes ? parseInt(d.ani_mes) : null,
        d.ani_diaaniv && d.ani_mes
          ? `2001-${String(d.ani_mes).padStart(2, "0")}-${String(d.ani_diaaniv).padStart(2, "0")}`
          : null,
        d.ani_timequetorce || null,
        d.ani_esportepreferido || null,
        d.ani_hobby || null,
        d.ani_obs || null,
      ],
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [CLIENTS/CONTACTS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /clients/:id/contacts/:lancto ────────────────────────────────────────
export async function updateContactHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, lancto } = req.params;
    const d = req.body;

    const r = await db(req).query(
      `
      UPDATE cli_aniv SET
        ani_nome=$1, ani_funcao=$2, ani_fone=$3, ani_email=$4,
        ani_diaaniv=$5, ani_mes=$6, ani_niver=$7,
        ani_timequetorce=$8, ani_esportepreferido=$9, ani_hobby=$10, ani_obs=$11
      WHERE ani_lancto=$12 AND ani_cliente=$13
    `,
      [
        (d.ani_nome || "").trim().toUpperCase(),
        (d.ani_funcao || "").trim().toUpperCase() || null,
        d.ani_fone || null,
        d.ani_email || null,
        d.ani_diaaniv ? parseInt(d.ani_diaaniv) : null,
        d.ani_mes ? parseInt(d.ani_mes) : null,
        d.ani_diaaniv && d.ani_mes
          ? `2001-${String(d.ani_mes).padStart(2, "0")}-${String(d.ani_diaaniv).padStart(2, "0")}`
          : null,
        d.ani_timequetorce || null,
        d.ani_esportepreferido || null,
        d.ani_hobby || null,
        d.ani_obs || null,
        parseInt(String(lancto)),
        parseInt(String(id)),
      ],
    );
    /* O filho tem de ser DO cliente do :id (a guarda do param só prova o :id): senão "id próprio +
       contato de outro cliente" alterava a linha alheia. Nenhuma linha = 404 idêntico. */
    if (!r.rowCount) {
      res
        .status(404)
        .json({ success: false, message: "Contato não encontrado." });
      return;
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [CLIENTS/CONTACTS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /clients/:id/contacts/:lancto ─────────────────────────────────────
export async function deleteContactHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, lancto } = req.params;
    const r = await db(req).query(
      `DELETE FROM cli_aniv WHERE ani_lancto = $1 AND ani_cliente = $2`,
      [parseInt(String(lancto)), parseInt(String(id))],
    );
    if (!r.rowCount) {
      res
        .status(404)
        .json({ success: false, message: "Contato não encontrado." });
      return;
    }
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [CLIENTS/CONTACTS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/industries ──────────────────────────────────────────────
export async function listIndustriesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    // 🔴 R-1 — `cli_transportadora` referencia `transportadora.tra_codigo` — NÃO
    // `fornecedores`. É o mesmo código que o modal grava (o select vem de
    // `/aux/transportadoras`, que lista `tra_codigo`). Resolver esse campo em
    // `fornecedores` (tabela das INDÚSTRIAS) fazia a ficha mostrar nome de
    // INDÚSTRIA no lugar da transportadora quando os números coincidiam, e não
    // mostrar nada quando não coincidiam — era o bug até 2026-07-28 (PRO-MAR:
    // 39 de 41 vínculos sumiam da tela e 2 exibiam indústria). Corrigido no V1
    // pelo commit `b6e206f`; portado aqui já correto.
    const result = await db(req).query(
      `
      SELECT
        ci.cli_lancamento, ci.cli_codigo, ci.cli_forcodigo,
        ci.cli_desc1, ci.cli_desc2, ci.cli_desc3, ci.cli_desc4, ci.cli_desc5,
        ci.cli_desc6, ci.cli_desc7, ci.cli_desc8, ci.cli_desc9,
        ci.cli_desc10, ci.cli_desc11,
        ci.cli_prazopg, ci.cli_transportadora, ci.cli_tabela,
        ci.cli_comprador, ci.cli_emailcomprador, ci.cli_frete,
        ci.cli_codcliind, ci.cli_obsparticular, ci.cli_ipi,
        ci.cli_canal,
        f.for_nomered  AS industria_nome,
        t.tra_nome     AS transportadora_nome
      FROM cli_ind ci
      LEFT JOIN fornecedores f   ON f.for_codigo = ci.cli_forcodigo
      LEFT JOIN transportadora t ON t.tra_codigo = ci.cli_transportadora AND ci.cli_transportadora > 0
      WHERE ci.cli_codigo = $1
      ORDER BY f.for_nomered
    `,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [CLIENTS/INDUSTRIES] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /clients/:id/industries ─────────────────────────────────────────────
// Upsert por (cli_codigo, cli_forcodigo): existe → UPDATE parcial (R-2);
// não existe → INSERT com os defaults do V1.
export async function upsertIndustryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const d = req.body;

    if (!d.cli_forcodigo) {
      res
        .status(400)
        .json({ success: false, message: "Indústria é obrigatória." });
      return;
    }

    const cliId = parseInt(String(id));
    const forId = parseInt(d.cli_forcodigo);

    const existing = await db(req).query(
      `SELECT cli_lancamento FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2`,
      [cliId, forId],
    );

    if (existing.rows.length > 0) {
      const lancamento = existing.rows[0].cli_lancamento;

      // 🔴 R-2 — a correção que vale dinheiro. O V1 fazia
      // `d.cli_desc1 || 0`, `d.cli_canal || 'varejo'`, `d.cli_prazopg || ''`
      // etc. no upsert: campo AUSENTE do body virava 0/'varejo'/'' e
      // SOBRESCREVIA o valor existente — um PATCH parcial zerava a cascata de
      // desconto do cliente EM SILÊNCIO (defeito nº3 do catálogo da casa,
      // validador frouxo com `0`, combinado com a violação da lei "EM BRANCO
      // PRESERVA"). Agora: só entra no SET o que veio no body.
      const { setSql, params, tocou } = montarSet(d, CLI_IND_COLUMNS, {
        colunasComNulo: CLI_IND_NULOS_VALIDOS,
        colunasNumericas: CLIENTES_NUMERICAS,
      });

      if (tocou) {
        await db(req).query(
          `UPDATE cli_ind SET ${setSql} WHERE cli_lancamento=$${params.length + 1}`,
          [...params, lancamento],
        );
      }

      res.json({ success: true, data: { cli_lancamento: lancamento } });
      return;
    }

    // Registro NOVO: os defaults do V1 valem normalmente (R-2 só se aplica ao
    // UPDATE — um vínculo novo nasce com 0/''/'varejo' pros campos não informados).
    const result = await db(req).query(
      `
      INSERT INTO cli_ind (
        cli_codigo, cli_forcodigo,
        cli_desc1, cli_desc2, cli_desc3, cli_desc4, cli_desc5,
        cli_desc6, cli_desc7, cli_desc8, cli_desc9, cli_desc10,
        cli_transportadora, cli_prazopg, cli_ipi, cli_tabela,
        cli_codcliind, cli_obsparticular, cli_comprador,
        cli_frete, cli_emailcomprador, cli_desc11,
        cli_canal
      ) VALUES (
        $1, $2,
        $3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
        $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,
        $23
      ) RETURNING cli_lancamento
    `,
      [
        cliId,
        forId,
        d.cli_desc1 || 0,
        d.cli_desc2 || 0,
        d.cli_desc3 || 0,
        d.cli_desc4 || 0,
        d.cli_desc5 || 0,
        d.cli_desc6 || 0,
        d.cli_desc7 || 0,
        d.cli_desc8 || 0,
        d.cli_desc9 || 0,
        d.cli_desc10 || 0,
        d.cli_transportadora || null,
        d.cli_prazopg || "",
        d.cli_ipi || "",
        d.cli_tabela || "",
        d.cli_codcliind || "",
        d.cli_obsparticular || "",
        d.cli_comprador || "",
        d.cli_frete || "",
        d.cli_emailcomprador || "",
        d.cli_desc11 || 0,
        // 🔴 R-6 — `cli_canal` (mig 043) é FUNDACIONAL: decide a BASE DE PREÇO
        // (varejo × distribuidor) POR INDÚSTRIA, não globalmente. Errar isso
        // erra todo pedido de distribuidor. Default 'varejo' só no INSERT — no
        // UPDATE obedece o R-2 (ausente = não toca, nunca reseta o canal em
        // silêncio pro cliente que já era distribuidor).
        d.cli_canal || "varejo",
      ],
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [CLIENTS/INDUSTRIES] upsert:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /clients/:id/industries/:lancamento ───────────────────────────────
export async function deleteIndustryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, lancamento } = req.params;
    const r = await db(req).query(
      `DELETE FROM cli_ind WHERE cli_lancamento = $1 AND cli_codigo = $2`,
      [parseInt(String(lancamento)), parseInt(String(id))],
    );
    if (!r.rowCount) {
      res
        .status(404)
        .json({ success: false, message: "Vínculo não encontrado." });
      return;
    }
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [CLIENTS/INDUSTRIES] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/discounts ────────────────────────────────────────────────
export async function listDiscountsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const result = await db(req).query(
      `
      SELECT
        d.*,
        f.for_nomered AS industria_nome,
        g.gru_nome    AS grupo_nome
      FROM cli_descpro d
      LEFT JOIN fornecedores f ON f.for_codigo = d.cli_forcodigo
      LEFT JOIN grupos g ON g.gru_codigo = d.cli_grupo
      WHERE d.cli_codigo = $1
      ORDER BY f.for_nomered, g.gru_nome
    `,
      [parseInt(String(id))],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [CLIENTS/DISCOUNTS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /clients/:id/discounts ───────────────────────────────────────────────
// Upsert por (cli_codigo, cli_forcodigo, cli_grupo). O V1 fazia isso num só
// INSERT ... ON CONFLICT DO UPDATE — trocado aqui por SELECT + branch
// (mesmo padrão de upsertIndustryHandler acima) porque é o jeito direto de
// aplicar R-2 (SET dinâmico só com o que veio no body) sem reconstruir a
// cláusula ON CONFLICT DO UPDATE dinamicamente a cada chamada. Mesma chave
// composta, mesmo resultado; só a forma de chegar lá muda.
export async function upsertDiscountHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const d = req.body;

    if (!d.cli_forcodigo || !d.cli_grupo) {
      res.status(400).json({
        success: false,
        message: "Indústria e Grupo são obrigatórios.",
      });
      return;
    }

    const cliId = parseInt(String(id));
    const forId = parseInt(d.cli_forcodigo);
    const grpId = parseInt(d.cli_grupo);

    const existing = await db(req).query(
      `SELECT cli_codigo FROM cli_descpro WHERE cli_codigo=$1 AND cli_forcodigo=$2 AND cli_grupo=$3`,
      [cliId, forId, grpId],
    );

    if (existing.rows.length > 0) {
      // 🔴 R-2 — mesmo raciocínio do cli_ind: campo de desconto AUSENTE no
      // body não é tocado (preserva o valor gravado). Sem isso, um PATCH
      // parcial zerava a cascata em silêncio — é dinheiro.
      const { setSql, params, tocou } = montarSet(d, CLI_DESCPRO_COLUMNS);

      if (tocou) {
        await db(req).query(
          `UPDATE cli_descpro SET ${setSql}
           WHERE cli_codigo=$${params.length + 1} AND cli_forcodigo=$${params.length + 2} AND cli_grupo=$${params.length + 3}`,
          [...params, cliId, forId, grpId],
        );
      }

      const row = await db(req).query(
        `SELECT * FROM cli_descpro WHERE cli_codigo=$1 AND cli_forcodigo=$2 AND cli_grupo=$3`,
        [cliId, forId, grpId],
      );
      res.json({ success: true, data: row.rows[0] });
      return;
    }

    // Registro NOVO: defaults do V1 valem normalmente (R-2 só protege UPDATE).
    const result = await db(req).query(
      `
      INSERT INTO cli_descpro (
        cli_codigo, cli_forcodigo, cli_grupo,
        cli_desc1, cli_desc2, cli_desc3, cli_desc4, cli_desc5,
        cli_desc6, cli_desc7, cli_desc8, cli_desc9
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      RETURNING *
    `,
      [
        cliId,
        forId,
        grpId,
        d.cli_desc1 || 0,
        d.cli_desc2 || 0,
        d.cli_desc3 || 0,
        d.cli_desc4 || 0,
        d.cli_desc5 || 0,
        d.cli_desc6 || 0,
        d.cli_desc7 || 0,
        d.cli_desc8 || 0,
        d.cli_desc9 || 0,
      ],
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [CLIENTS/DISCOUNTS] upsert:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /clients/:id/discounts/:industryId/:groupId ───────────────────────
export async function deleteDiscountHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, industryId, groupId } = req.params;
    await db(req).query(
      `DELETE FROM cli_descpro WHERE cli_codigo=$1 AND cli_forcodigo=$2 AND cli_grupo=$3`,
      [
        parseInt(String(id)),
        parseInt(String(industryId)),
        parseInt(String(groupId)),
      ],
    );
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [CLIENTS/DISCOUNTS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/prospeccao ───────────────────────────────────────────────
// Retorna todas as indústrias com flag selected (opt-in via indclientes)
export async function listProspeccaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliId = parseInt(String(req.params.id));
    const result = await db(req).query(
      `
      SELECT
        f.for_codigo  AS id,
        COALESCE(f.for_nomered, f.for_nome) AS nome,
        f.for_nome    AS nome_completo,
        EXISTS (
          SELECT 1 FROM indclientes ic
          WHERE ic.cli_id = $1 AND ic.cli_indid = f.for_codigo
        ) AS selected
      FROM fornecedores f
      WHERE (f.for_tipo2 = 'A' OR f.for_tipo2 IS NULL)
      ORDER BY COALESCE(f.for_nomered, f.for_nome)
    `,
      [cliId],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [CLIENTS/PROSPECCAO] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /clients/:id/prospeccao ───────────────────────────────────────────────
// Substitui seleção: apaga tudo e insere os marcados
export async function upsertProspeccaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliId = parseInt(String(req.params.id));
    const { industryIds }: { industryIds: number[] } = req.body;
    await db(req).query(`DELETE FROM indclientes WHERE cli_id = $1`, [cliId]);
    if (industryIds && industryIds.length > 0) {
      for (const indId of industryIds) {
        await db(req).query(
          `INSERT INTO indclientes (cli_id, cli_indid, gid) VALUES ($1, $2, '')
           ON CONFLICT DO NOTHING`,
          [cliId, indId],
        );
      }
    }
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [CLIENTS/PROSPECCAO] upsert:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/areas ─────────────────────────────────────────────────────
// Áreas de atuação são CATÁLOGO FECHADO mantido pela SoftHam, vivendo em
// `public.area_atu`. Cada tenant ainda tem cópia local de area_atu (legado
// V1), mas o sistema deixa de ler dela — sempre `public.area_atu` agora
// (search_path do pool traz `softhamdev,public`, então precisa QUALIFICAR
// pra não cair na cópia local por engano). A relação cliente↔área permanece
// em `[tenant].atua_cli`.
export async function listAreasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliId = parseInt(String(req.params.id));
    const result = await db(req).query(
      `
      SELECT
        a.atu_id   AS id,
        a.atu_descricao AS nome,
        EXISTS (
          SELECT 1 FROM atua_cli ac
          WHERE ac.atu_idcli = $1 AND ac.atu_atuaid = a.atu_id
        ) AS selected
      FROM public.area_atu a
      WHERE COALESCE(a.atu_sel, 'S') = 'S'
      ORDER BY a.atu_descricao
    `,
      [cliId],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [CLIENTS/AREAS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /clients/:id/areas ──────────────────────────────────────────────────────
// Substitui seleção: apaga tudo e insere os marcados
export async function upsertAreasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliId = parseInt(String(req.params.id));
    const { areaIds }: { areaIds: number[] } = req.body;
    await db(req).query(`DELETE FROM atua_cli WHERE atu_idcli = $1`, [cliId]);
    if (areaIds && areaIds.length > 0) {
      for (const areaId of areaIds) {
        await db(req).query(
          `INSERT INTO atua_cli (atu_idcli, atu_atuaid) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [cliId, areaId],
        );
      }
    }
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [CLIENTS/AREAS] upsert:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /clients/vincular-regioes ─────────────────────────────────────────────
export async function vincularRegioesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    /* Só mexe na carteira de quem pede: master/gerência = todos; operador = só os seus clientes (mesmo com o
       interruptor desligado: é escrita); sem vínculo = 0 linhas. */
    const params: unknown[] = [];
    const carteira = await carteiraClienteClause(
      req,
      params,
      "c.cli_vendedor",
      {
        administrativo: true,
      },
    );
    const result = await db(req).query(
      `
      UPDATE clientes c
      SET cli_regiao2 = cr.reg_id
      FROM cidades_regioes cr
      WHERE c.cli_idcidade = cr.cid_id
        AND c.cli_regiao2 IS NULL
        AND c.cli_idcidade IS NOT NULL${carteira}
    `,
      params,
    );
    res.json({ success: true, atualizados: result.rowCount ?? 0 });
  } catch (error: any) {
    console.error("❌ [CLIENTS] vincular-regioes:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/historico ──────────────────────────────────────────────────
/**
 * Histórico de compras do cliente. Contrato (campos antigos mantidos):
 *  - `industrias[]`: `for_codigo`, `for_nomered`, `ultima_compra` (MAX ped_data P/F);
 *  - `pedidos[]`: `ped_pedido`, `ped_data`, `ped_totliq`, `for_nomered` — a partir de
 *    02/11/2026 `ped_totliq` é a SOMA dos itens (`ite_totliquido`, a regra de valor da
 *    casa) e não mais o total do cabeçalho do pedido (divergia em 30 de 4.623
 *    pedidos de 12 meses; pedido sem item vale 0);
 *  - NOVOS (aditivos): `total_pedidos` e `valor_total` = o total REAL de todos os
 *    pedidos P/F do cliente (independe do limite da lista); `limite` e `truncado`
 *    — `truncado: true` quando `total_pedidos > limite` (a lista traz só os
 *    `limite` mais recentes). O corte silencioso de 200 acabou: nunca se corta sem avisar.
 */
export async function clienteHistoricoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const cliId = parseInt(String(id));

    // 🔴 R-3 — venda = `P` ou `F`, SÓ (Hamilton, 2026-08-28; o `L` tem ZERO
    // linhas no lab e saiu das ~30 consultas). Constante única em
    // `shared/situacaoPedido.ts`; allowlist SEMPRE, nunca "diferente de".
    const [industrias, pedidos, totais] = await Promise.all([
      db(req).query(
        `
        SELECT f.for_codigo, COALESCE(f.for_nomered, f.for_nome) AS for_nomered,
               MAX(p.ped_data) AS ultima_compra
        FROM pedidos p
        JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_cliente = $1
          AND p.ped_situacao IN ('P','F')
          AND ${pedidoTemItensSQL("p")}
        GROUP BY f.for_codigo, f.for_nomered, f.for_nome
        ORDER BY ultima_compra DESC
      `,
        [cliId],
      ),
      db(req).query(SQL_HISTORICO_PEDIDOS, [cliId]),
      db(req).query(SQL_HISTORICO_TOTAIS, [cliId]),
    ]);

    const totalPedidos = Number(totais.rows[0]?.total_pedidos ?? 0);
    res.json({
      success: true,
      industrias: industrias.rows,
      pedidos: pedidos.rows,
      total_pedidos: totalPedidos,
      valor_total: Number(totais.rows[0]?.valor_total ?? 0),
      limite: HISTORICO_LIMITE,
      truncado: totalPedidos > HISTORICO_LIMITE,
    });
  } catch (error: any) {
    console.error("❌ [CLIENTS] historico:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /clients/:id/pulso ──────────────────────────────────────────────────────
/**
 * Pulso de 12 meses do cliente. Contrato:
 *   { success, meses: [{ mes: 'YYYY-MM', valor, pedidos }] (12, do mais antigo ao
 *     mês corrente, meses sem compra = 0/0), total_12m, pedidos_12m }
 * valor = SUM(ite_totliquido) dos pedidos P/F (nunca impostos, nunca `ped_totliq`).
 * Escopo: `router.param("id")` (`exigirClienteNaCarteira`) — cliente fora da carteira, ou
 * inexistente, responde 404 sem distinguir (não vaza a existência); REP sem vínculo → 404.
 */
export async function clientePulsoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliId = parseInt(String(req.params.id));
    if (!Number.isInteger(cliId)) {
      res.status(400).json({ success: false, message: "Cliente inválido." });
      return;
    }

    /* Escopo (fora da carteira = inexistente = 404): garantido pelo `router.param("id")` de
       clients.routes.ts (`exigirClienteNaCarteira`), que vale para TODAS as rotas /:id. */
    const r = await db(req).query(SQL_PULSO, [cliId, null]);
    res.json({ success: true, ...montarPulso(r.rows as never) });
  } catch (error: any) {
    console.error("❌ [CLIENTS] pulso:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}
