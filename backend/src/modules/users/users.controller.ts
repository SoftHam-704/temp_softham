/**
 * USUÁRIOS — a base de quem entra, e as políticas de grupo.
 *
 * ── O RITO aplicado (Hamilton, 2026-08-30) ────────────────────────────────
 * Portado de `RepOne/backend/src/modules/users/`. Decisões dele: **as duas
 * abas** (base de usuários + políticas de grupo) e **senhas migradas para
 * bcrypt** antes desta tela existir. Recon em `prep-utilitarios-v1.md` §4.
 *
 * ── 🔴 SENHA: hash sempre, e ela nunca volta ──────────────────────────────
 * O V1 gravava `req.body.senha` cru no INSERT/UPDATE — sem hash. Medido no
 * lab antes desta rodada: **10 dos 11 usuários com senha em texto plano**, e
 * todas iguais a `123`.
 *
 * Aqui:
 *   · toda senha passa por `passwordGateway.hash` (bcrypt cost 10) — o mesmo
 *     gateway que o login usa, para não haver duas verdades sobre o formato;
 *   · a senha NUNCA sai numa resposta. Nem mascarada, nem em `length`;
 *   · senha vazia no update PRESERVA a atual (lei "EM BRANCO PRESERVA") —
 *     senão editar o telefone de alguém trocaria a senha dele por vazio.
 *
 * ── ⚠️ O campo `ativo` era FANTASMA no V1 ─────────────────────────────────
 * O recon aponta: o front mandava e mostrava badge, mas `listUsersHandler`
 * devolvia `ativo: true` hardcoded e o INSERT/UPDATE nunca o gravava. A
 * coluna EXISTE na tabela (conferido no banco). Aqui ela é lida e gravada de
 * verdade — um toggle que não faz nada é pior que toggle nenhum, porque o
 * gestor acha que desligou o acesso de alguém.
 *
 * ── As políticas de grupo BLOQUEIAM de verdade (Hamilton, 2026-10-02) ─────
 * A matriz (`user_menu_superior`) é aplicada no backend por `shared/permissoes.ts`
 * (`requirePermission`) e entregue ao front no login para esconder menu e botão.
 * Grupo sem linha para uma tela LIBERA a tela (lista de negação); master nunca é
 * bloqueado. Revoga a premissa antiga de que a matriz era "só organização".
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { levelOf, LEVEL } from "../../shared/roles";
import { esquecerUsuariosConferidos } from "../../middleware/usuarioAtivo";
import { passwordGateway } from "../auth/password-gateway";
import { mudarAcesso, mudarAcessoNaTransacao } from "./users.acesso";
import { invalidarCachePermissoes, montarMapa } from "../../shared/permissoes";
import {
  CHAVES_CATALOGO,
  SECOES,
  TELAS,
  chaveDaDescricao,
  telaDoCatalogo,
} from "../../shared/permissoesTelas";

/** Colunas do usuário — `senha` NÃO está aqui, e é de propósito. */
const CAMPOS_USUARIO = [
  "codigo",
  "nome",
  "sobrenome",
  "usuario",
  "grupo",
  "master",
  "gerencia",
  "ativo",
  "telefone",
  "iniciais",
] as const;

const NAO_SE_DESLIGA = "Você não pode desativar o próprio usuário.";

/** `user_nomes.grupo` é VARCHAR (o código do grupo) — nunca número. Vazio vira NULL ('' não é grupo). */
function codigoGrupoOuNull(v: unknown): string | null {
  const c = String(v ?? "")
    .trim()
    .toUpperCase();
  return c === "" ? null : c;
}

/** Sem FK no clone, a existência é checada aqui — senão o usuário ficaria num grupo fantasma. */
async function grupoExiste(req: Request, codigo: string): Promise<boolean> {
  const r = await db(req).query("SELECT 1 FROM user_grupos WHERE grupo = $1", [
    codigo,
  ]);
  return r.rows.length > 0;
}

function podeEscrever(req: Request): boolean {
  return levelOf(req.user?.role) >= LEVEL.MASTER;
}

/**
 * `master`/`gerencia` chegam como boolean OU como char legado (`S`/`N`/`T`/
 * `1`/`Y`) — resquício do schema Delphi/Firebird que o V1 ainda carrega.
 * Normalizar aqui evita que `"N"` (string não-vazia) vire `true`.
 */
function toBool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "")
    .trim()
    .toUpperCase();
  return s === "S" || s === "T" || s === "1" || s === "Y" || s === "TRUE";
}

export async function listarUsuariosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(
      `SELECT ${CAMPOS_USUARIO.join(", ")},
              -- O que a tela precisa saber sobre a senha, e só isso: se
              -- existe e se está em hash. O valor NUNCA sai daqui.
              (senha IS NOT NULL AND senha <> '') AS tem_senha,
              (LENGTH(senha) = 60 AND LEFT(senha, 2) = '$2') AS senha_com_hash,
              reg.ureg_acao AS acesso_acao, reg.ureg_autor_nome AS acesso_autor, reg.ureg_em AS acesso_em
         FROM user_nomes
         LEFT JOIN LATERAL (
              SELECT ureg_acao, ureg_autor_nome, ureg_em FROM user_nomes_registro
               WHERE ureg_usuario = user_nomes.codigo ORDER BY ureg_id DESC LIMIT 1
         ) reg ON true
        ORDER BY nome, sobrenome`,
    );
    res.json({ success: true, data: r.rows });
  } catch (error: any) {
    console.error("❌ [USERS] listar:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

export async function criarUsuarioHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const nome = String(b.nome ?? "").trim();
    const login = String(b.usuario ?? "").trim();
    const senha = String(b.senha ?? "");

    if (!nome || !login) {
      res
        .status(400)
        .json({ success: false, message: "Nome e login são obrigatórios." });
      return;
    }
    if (!senha) {
      /* Usuário sem senha entraria com string vazia. É recusa, não default. */
      res
        .status(400)
        .json({ success: false, message: "Defina uma senha para o usuário." });
      return;
    }

    const grupoInformado = codigoGrupoOuNull(b.grupo);
    if (grupoInformado && !(await grupoExiste(req, grupoInformado))) {
      res.status(400).json({
        success: false,
        message: `O grupo "${grupoInformado}" não existe.`,
      });
      return;
    }

    const dup = await db(req).query(
      "SELECT ativo FROM user_nomes WHERE LOWER(usuario) = LOWER($1)",
      [login],
    );
    if (dup.rows.length > 0) {
      const inativo = dup.rows.every((x: any) => x.ativo === false);
      res.status(409).json({
        success: false,
        message: inativo
          ? `O login "${login}" é de um usuário inativo. Reative-o em vez de criar outro.`
          : `O login "${login}" já existe.`,
      });
      return;
    }

    const r = await db(req).query(
      `INSERT INTO user_nomes
         (nome, sobrenome, usuario, senha, grupo, master, gerencia, ativo, telefone, iniciais)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING ${CAMPOS_USUARIO.join(", ")}`,
      [
        nome,
        String(b.sobrenome ?? "").trim(),
        login,
        /* Hash SEMPRE — mesmo gateway do login, para não haver duas verdades
           sobre o formato da senha. */
        await passwordGateway.hash(senha),
        grupoInformado,
        toBool(b.master),
        toBool(b.gerencia),
        b.ativo === undefined ? true : toBool(b.ativo),
        String(b.telefone ?? "").trim(),
        String(b.iniciais ?? "")
          .trim()
          .slice(0, 4),
      ],
    );
    invalidarCachePermissoes();
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (error: any) {
    console.error("❌ [USERS] criar:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

export async function atualizarUsuarioHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const codigo = Number(req.params.codigo);
    if (!Number.isInteger(codigo)) {
      res.status(400).json({ success: false, message: "Usuário inválido." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;

    const sets: string[] = [];
    const params: unknown[] = [];
    const põe = (col: string, valor: unknown) => {
      params.push(valor);
      sets.push(`${col} = $${params.length}`);
    };

    /* Texto: vazio PRESERVA (lei da casa). */
    for (const [col, chave] of [
      ["nome", "nome"],
      ["sobrenome", "sobrenome"],
      ["usuario", "usuario"],
      ["telefone", "telefone"],
      ["iniciais", "iniciais"],
    ] as const) {
      const v = b[chave];
      if (typeof v === "string" && v.trim() !== "") põe(col, v.trim());
    }

    /* Booleanos: `false` é uma ESCOLHA, não um vazio — desligar o acesso de
       alguém precisa funcionar. Por isso a checagem é `in`, não truthy. */
    for (const [col, chave] of [
      ["master", "master"],
      ["gerencia", "gerencia"],
    ] as const) {
      if (chave in b) põe(col, toBool(b[chave]));
    }
    /* O ACESSO não entra no UPDATE comum: passa por `users.acesso`, que registra quem fez e encerra as sessões. */
    const acesso = b.ativo == null ? null : toBool(b.ativo);
    if (acesso === false && codigo === Number(req.user?.userId)) {
      res.status(400).json({ success: false, message: NAO_SE_DESLIGA });
      return;
    }

    if ("grupo" in b) {
      const g = codigoGrupoOuNull(b.grupo);
      if (g && !(await grupoExiste(req, g))) {
        res
          .status(400)
          .json({ success: false, message: `O grupo "${g}" não existe.` });
        return;
      }
      põe("grupo", g);
    }

    /* A SENHA: só entra se veio preenchida — e sempre com hash. Vazio mantém
       a atual, senão editar o telefone de alguém apagaria a senha dele. */
    const senha = b.senha;
    if (typeof senha === "string" && senha.trim() !== "") {
      põe("senha", await passwordGateway.hash(senha));
    }

    if (sets.length === 0 && acesso === null) {
      res.status(400).json({ success: false, message: "Nada para atualizar." });
      return;
    }

    params.push(codigo);
    const sql = sets.length
      ? `UPDATE user_nomes SET ${sets.join(", ")}
          WHERE codigo = $${params.length}
        RETURNING ${CAMPOS_USUARIO.join(", ")}`
      : `SELECT ${CAMPOS_USUARIO.join(", ")} FROM user_nomes WHERE codigo = $1`;
    /* Dados e acesso na mesma transação: ficha meio salva não existe. */
    const r =
      acesso === null
        ? await db(req).query(sql, params)
        : await db(req).transaction(async (client) => {
            await mudarAcessoNaTransacao(client, req, codigo, acesso);
            return client.query(sql, params);
          });
    if (r.rows.length === 0) {
      res
        .status(404)
        .json({ success: false, message: "Usuário não encontrado." });
      return;
    }
    invalidarCachePermissoes(); // trocar o grupo/papel de alguém vale já, não em 30 s
    if (acesso !== null) esquecerUsuariosConferidos(); // desligar o acesso vale já
    res.json({ success: true, data: r.rows[0] });
  } catch (error: any) {
    console.error("❌ [USERS] atualizar:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

/**
 * DELETE /users/:codigo - o registro fica: INATIVA, encerra as sessões e anota quem fez (Hamilton, 04/12/2026).
 */
export async function excluirUsuarioHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const codigo = Number(req.params.codigo);
    if (!Number.isInteger(codigo)) {
      res.status(400).json({ success: false, message: "Usuário inválido." });
      return;
    }
    /* Ninguém se desliga: o master ficaria de fora do sistema que administra. */
    if (codigo === Number(req.user?.userId)) {
      res.status(400).json({ success: false, message: NAO_SE_DESLIGA });
      return;
    }
    const r = await mudarAcesso(req, codigo, false);
    if (r === "nao-existe") {
      res
        .status(404)
        .json({ success: false, message: "Usuário não encontrado." });
      return;
    }
    invalidarCachePermissoes();
    esquecerUsuariosConferidos(); // o token antigo para de valer já
    res.json({ success: true, inativado: true, jaEstava: r === "ja-estava" });
  } catch (error: any) {
    console.error("[USERS] inativar:", error.message);
    res.status(500).json({
      success: false,
      message: "Não foi possível inativar o usuário.",
    });
  }
}

/* ── POLÍTICAS DE GRUPO ─────────────────────────────────────────────────────
   Schema REAL (medido no lab em 02/10/2026): `user_grupos(grupo varchar(20) PK, descricao varchar(20))`
   e `user_menu_superior(grupo, indice, opcao, descricao, invisivel, incluir, modificar, excluir, porsenha)`.
   A versão anterior lia `g.codigo, g.nome` — colunas que NÃO existem — e a tela engolia o erro mostrando
   "Nenhum grupo criado". O vínculo do usuário é `user_nomes.grupo` (varchar), nunca número.

   Desde 02/10/2026 a matriz BLOQUEIA de verdade (`shared/permissoes.ts`). */

/** `user_grupos.descricao` é varchar(20) neste clone; passar disso estoura 22001. */
const MAX_DESCRICAO_GRUPO = 20;
const MAX_CODIGO_GRUPO = 20;

function normalizaCodigoGrupo(v: unknown): string {
  return String(v ?? "")
    .trim()
    .toUpperCase();
}

export async function listarGruposHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(
      `SELECT g.grupo, COALESCE(NULLIF(btrim(g.descricao), ''), g.grupo) AS descricao,
              (SELECT COUNT(*)::int FROM user_nomes u WHERE u.grupo = g.grupo) AS usuarios
         FROM user_grupos g ORDER BY 2, g.grupo`,
    );
    res.json({ success: true, data: r.rows });
  } catch (error: any) {
    console.error("❌ [USERS] grupos:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

export async function salvarGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const descricao = String(b.descricao ?? "").trim();
    if (!descricao) {
      res
        .status(400)
        .json({ success: false, message: "Informe o nome do grupo." });
      return;
    }
    if (descricao.length > MAX_DESCRICAO_GRUPO) {
      res.status(400).json({
        success: false,
        message: `O nome do grupo aceita até ${MAX_DESCRICAO_GRUPO} caracteres.`,
      });
      return;
    }

    /* PUT /groups/:grupo renomeia (o código é a chave e NÃO muda). POST cria com código + nome. */
    const codigoRota = req.params.grupo
      ? normalizaCodigoGrupo(req.params.grupo)
      : "";
    if (codigoRota) {
      const r = await db(req).query(
        "UPDATE user_grupos SET descricao = $1 WHERE grupo = $2 RETURNING grupo, descricao",
        [descricao, codigoRota],
      );
      if (r.rows.length === 0) {
        res
          .status(404)
          .json({ success: false, message: "Grupo não encontrado." });
        return;
      }
      res.json({ success: true, data: r.rows[0] });
      return;
    }

    const codigo = normalizaCodigoGrupo(b.grupo);
    if (!codigo) {
      res
        .status(400)
        .json({ success: false, message: "Informe o código do grupo." });
      return;
    }
    if (codigo.length > MAX_CODIGO_GRUPO) {
      res.status(400).json({
        success: false,
        message: `O código do grupo aceita até ${MAX_CODIGO_GRUPO} caracteres.`,
      });
      return;
    }
    const r = await db(req).query(
      "INSERT INTO user_grupos (grupo, descricao) VALUES ($1, $2) RETURNING grupo, descricao",
      [codigo, descricao],
    );
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (error: any) {
    if (error?.code === "23505") {
      res.status(409).json({
        success: false,
        message: "Já existe um grupo com este código.",
      });
      return;
    }
    console.error("❌ [USERS] salvar grupo:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

export async function excluirGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const codigo = normalizaCodigoGrupo(req.params.grupo);
    /* Grupo com gente dentro não some: os usuários ficariam órfãos de
       política sem ninguém perceber. */
    const uso = await db(req).query(
      "SELECT COUNT(*)::int n FROM user_nomes WHERE grupo = $1",
      [codigo],
    );
    if (Number(uso.rows[0]?.n) > 0) {
      res.status(409).json({
        success: false,
        message: `Este grupo tem ${uso.rows[0].n} usuário(s). Mova-os antes de excluir.`,
      });
      return;
    }
    /* A matriz do grupo sai junto (sem FK no clone: sem isto ficaria linha órfã). */
    await db(req).transaction(async (client) => {
      await client.query("DELETE FROM user_menu_superior WHERE grupo = $1", [
        codigo,
      ]);
      await client.query("DELETE FROM user_grupos WHERE grupo = $1", [codigo]);
    });
    invalidarCachePermissoes();
    res.json({ success: true });
  } catch (error: any) {
    console.error("❌ [USERS] excluir grupo:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

/* ── A MATRIZ de permissões do grupo ────────────────────────────────────── */

/** GET /users/groups/:grupo/permissions — o catálogo de telas do V2 com o que o grupo tem hoje. */
export async function obterPermissoesGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const codigo = normalizaCodigoGrupo(req.params.grupo);
    const g = await db(req).query(
      "SELECT grupo, descricao FROM user_grupos WHERE grupo = $1",
      [codigo],
    );
    if (g.rows.length === 0) {
      res
        .status(404)
        .json({ success: false, message: "Grupo não encontrado." });
      return;
    }
    /* SEM seed no GET (o V1 gravava no banco ao LER — R14): leitura não escreve. */
    const linhas = await db(req).query(
      `SELECT descricao, invisivel, incluir, modificar, excluir
         FROM user_menu_superior WHERE grupo = $1`,
      [codigo],
    );
    const mapa = montarMapa(linhas.rows as Array<Record<string, unknown>>);
    res.json({
      success: true,
      data: {
        grupo: g.rows[0].grupo,
        descricao: g.rows[0].descricao,
        secoes: SECOES,
        telas: TELAS.map((t) => {
          const f = mapa.get(t.chave);
          return {
            chave: t.chave,
            label: t.label,
            secao: t.secao,
            ver: f ? f.ver : true,
            incluir: f ? f.incluir : true,
            modificar: f ? f.modificar : true,
            excluir: f ? f.excluir : true,
          };
        }),
      },
    });
  } catch (error: any) {
    console.error("❌ [USERS] permissões do grupo:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

/**
 * PUT /users/groups/:grupo/permissions — body `{ telas: [{ chave, ver, incluir, modificar, excluir }] }`.
 * Substitui as linhas das telas enviadas. Linhas de telas FORA do catálogo V2 (dado migrado do V1) são
 * preservadas; linhas de SEÇÃO (`sec.*`) saem — a UI do V2 grava as telas-filhas, nunca a seção.
 */
export async function salvarPermissoesGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeEscrever(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    const codigo = normalizaCodigoGrupo(req.params.grupo);
    const telasIn = (req.body ?? {}).telas;
    if (!Array.isArray(telasIn)) {
      res
        .status(400)
        .json({ success: false, message: "Envie a lista de telas." });
      return;
    }
    const novas: Array<{
      chave: string;
      ver: boolean;
      incluir: boolean;
      modificar: boolean;
      excluir: boolean;
    }> = [];
    for (const x of telasIn as Array<Record<string, unknown>>) {
      const chave = String(x?.chave ?? "");
      if (!CHAVES_CATALOGO.has(chave)) {
        res
          .status(400)
          .json({ success: false, message: `Tela desconhecida: "${chave}".` });
        return;
      }
      const ver = x.ver !== false;
      /* Tela escondida nega TUDO — não existe "não vê mas inclui". */
      novas.push({
        chave,
        ver,
        incluir: ver && x.incluir !== false,
        modificar: ver && x.modificar !== false,
        excluir: ver && x.excluir !== false,
      });
    }
    if (new Set(novas.map((n) => n.chave)).size !== novas.length) {
      res
        .status(400)
        .json({ success: false, message: "Tela repetida na lista." });
      return;
    }

    const existe = await db(req).query(
      "SELECT 1 FROM user_grupos WHERE grupo = $1",
      [codigo],
    );
    if (existe.rows.length === 0) {
      res
        .status(404)
        .json({ success: false, message: "Grupo não encontrado." });
      return;
    }

    await db(req).transaction(async (client) => {
      /* Trava o grupo: dois saves simultâneos não duplicam linhas (a tabela do clone não tem PK nem
         UNIQUE que impeça). */
      await client.query(
        "SELECT 1 FROM user_grupos WHERE grupo = $1 FOR UPDATE",
        [codigo],
      );
      /* 🔴 Apaga pela POSIÇÃO FÍSICA da linha (`ctid`), NÃO por `indice`: sem PK o `indice` não
         identifica a linha. Em tenant com índice trocado (repmoraes: Clientes=101, Indústrias=100) apagar
         por `indice` removeria a linha da OUTRA tela, e uma linha do V1 com `indice` NULL nunca seria
         apagada e ficaria duplicada ao lado da nova. Achado do `dba` ao provar contra o schema real. */
      const atuais = await client.query(
        "SELECT ctid::text AS pos, descricao FROM user_menu_superior WHERE grupo = $1",
        [codigo],
      );
      const enviadas = new Set(novas.map((n) => n.chave));
      const apagar: string[] = [];
      for (const l of atuais.rows as Array<{
        pos: string;
        descricao: string;
      }>) {
        const k = chaveDaDescricao(l.descricao);
        if (k && (enviadas.has(k) || k.startsWith("sec."))) apagar.push(l.pos);
      }
      if (apagar.length) {
        await client.query(
          "DELETE FROM user_menu_superior WHERE grupo = $1 AND ctid::text = ANY($2::text[])",
          [codigo, apagar],
        );
      }
      for (const n of novas) {
        const t = telaDoCatalogo(n.chave)!;
        await client.query(
          `INSERT INTO user_menu_superior
             (grupo, indice, opcao, descricao, invisivel, incluir, modificar, excluir, porsenha)
           VALUES ($1, $2, $2, $3, $4, $5, $6, $7, false)`,
          [
            codigo,
            t.indiceV1,
            t.descricaoV1,
            !n.ver,
            n.incluir,
            n.modificar,
            n.excluir,
          ],
        );
      }
    });
    invalidarCachePermissoes();
    res.json({ success: true, total: novas.length });
  } catch (error: any) {
    console.error("❌ [USERS] salvar permissões:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}
