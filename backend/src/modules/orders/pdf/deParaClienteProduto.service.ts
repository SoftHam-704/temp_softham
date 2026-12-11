import type { Request } from "express";
import { db } from "../../../shared/db";
import type { DeParaResolvidoParaPrevia } from "./previaPedidoPdf";

/* ============================================================================
   DE-PARA cliente × produto — a correção humana que vira cadastro.

   O matcher casa 125 de 128 códigos na amostra real. Os 3 que sobram, e os
   ambíguos futuros, precisam de decisão humana — e essa decisão tem que ser
   REUTILIZÁVEL, senão o REP corrige o mesmo código todo mês.

   ── ⚠️ O BANCO É A FONTE ÚNICA DA NORMALIZAÇÃO ────────────────────────────
   Decisão de Hamilton (2026-08-26), depois de duas propostas e uma recusa do
   `dba`: *"PostgreSQL é a fonte única. O backend enviará o código bruto e
   consultará a função SQL; não normalizará em JS."*

   Não é preciosismo. Foi MEDIDO: `toUpperCase()` do JS faz full case mapping e
   EXPANDE (`ß`→`SS`, ligadura `ﬁ`→`FI`); `upper()` do Postgres é 1-para-1, e
   **nenhuma collation reproduz expansão**. Enquanto existirem dois
   normalizadores, eles divergem em algum caractere — e a divergência aparece
   como "o produto existe e o sistema não acha".

   Por isso, aqui:
     · na ESCRITA, mandamos `codigo_externo_bruto` e a coluna GERADA calcula;
     · na LEITURA, o WHERE chama `fn_normalizar_codigo_externo($1)` com o BRUTO.
   **Este arquivo não tem uma linha de normalização.** Se você for tentado a
   escrever `.toUpperCase()` aqui, leia de novo o parágrafo acima.

   ── O QUE O BANCO GARANTE, E ESTE CÓDIGO NÃO REFAZ ────────────────────────
   `uq_de_para_ativo`  → um ativo por (cliente, indústria, código normalizado)
   FK composta         → produto pertence à indústria da chave
   `ON DELETE RESTRICT`→ produto/cliente com de-para não é excluível
   CHECKs              → revogação coerente, bruto e normalizado não vazios
   Conferir de novo em JS seria duplicar regra: o banco recusa, nós traduzimos
   o código do erro para uma resposta honesta.

   ── QUEM PODE (Hamilton, PDF-D-07c) ───────────────────────────────────────
   *"qualquer usuário que opera o sistema"* — não só o REP. Quem encontra o
   código novo é quem está operando; barrar viraria gargalo sem reduzir erro.
   A autoria (`criado_por`/`revogado_por`, FK real) é o que preserva a
   responsabilidade.
   ============================================================================ */

/** Códigos de erro do Postgres que este serviço traduz. */
const PG_UNIQUE = "23505";
const PG_FK = "23503";
const PG_CHECK = "23514";

export interface DeParaRegistro {
  deParaId: string;
  cliCodigo: number;
  industriaId: number;
  codigoExternoBruto: string;
  /** Calculado pelo BANCO. Nunca escrito pela aplicação. */
  codigoExternoNormalizado: string;
  produtoId: number;
  produtoCodigo: string | null;
  produtoNome: string | null;
  criadoEm: string;
  criadoPor: number;
  criadoPorNome: string | null;
  revogadoEm: string | null;
  revogadoPor: number | null;
  revogadoPorNome: string | null;
  motivo: string | null;
}

export class DeParaFalha extends Error {
  constructor(
    public readonly code:
      | "CHAVE_JA_TEM_ATIVO"
      | "PRODUTO_DE_OUTRA_INDUSTRIA"
      | "REFERENCIA_INEXISTENTE"
      | "DADO_INVALIDO"
      | "NAO_ENCONTRADO"
      | "JA_REVOGADO",
    message: string,
    public readonly statusCode: 400 | 404 | 409,
  ) {
    super(message);
  }
}

/* O SELECT é um só: a listagem, a criação e a revogação devolvem o MESMO
   shape. Contrato divergente entre rotas irmãs é o tipo de detalhe que a tela
   descobre em produção. */
const SELECT_BASE = `
  SELECT d.de_para_id::text            AS de_para_id,
         d.cli_codigo, d.industria_id,
         d.codigo_externo_bruto, d.codigo_externo_normalizado,
         d.produto_id,
         p.pro_codprod                 AS produto_codigo,
         p.pro_nome                    AS produto_nome,
         d.criado_em, d.criado_por,
         uc.nome                       AS criado_por_nome,
         d.revogado_em, d.revogado_por,
         ur.nome                       AS revogado_por_nome,
         d.motivo
    FROM ped_de_para_cliente_produto d
    LEFT JOIN cad_prod   p  ON p.pro_id = d.produto_id
    LEFT JOIN user_nomes uc ON uc.codigo = d.criado_por
    LEFT JOIN user_nomes ur ON ur.codigo = d.revogado_por
`;

function mapear(r: any): DeParaRegistro {
  return {
    deParaId: r.de_para_id,
    cliCodigo: r.cli_codigo,
    industriaId: r.industria_id,
    codigoExternoBruto: r.codigo_externo_bruto,
    codigoExternoNormalizado: r.codigo_externo_normalizado,
    produtoId: r.produto_id,
    produtoCodigo: r.produto_codigo ?? null,
    produtoNome: r.produto_nome ?? null,
    criadoEm: r.criado_em,
    criadoPor: r.criado_por,
    criadoPorNome: r.criado_por_nome ?? null,
    revogadoEm: r.revogado_em ?? null,
    revogadoPor: r.revogado_por ?? null,
    revogadoPorNome: r.revogado_por_nome ?? null,
    motivo: r.motivo ?? null,
  };
}

/** Traduz o erro do banco para uma falha que a tela sabe explicar. */
function traduzir(e: any): never {
  if (e?.code === PG_UNIQUE) {
    throw new DeParaFalha(
      "CHAVE_JA_TEM_ATIVO",
      "Já existe um de-para ATIVO para este cliente, indústria e código. " +
        "Revogue o atual antes de criar outro.",
      409,
    );
  }
  if (e?.code === PG_FK) {
    /* A FK composta é a que impede produto de outra indústria — e é a mais
       provável aqui, porque as outras (cliente, usuário) vêm de contexto
       resolvido no servidor. */
    if (String(e.constraint ?? "").includes("produto_da_industria")) {
      throw new DeParaFalha(
        "PRODUTO_DE_OUTRA_INDUSTRIA",
        "O produto escolhido não pertence à indústria informada.",
        400,
      );
    }
    throw new DeParaFalha(
      "REFERENCIA_INEXISTENTE",
      "Cliente, produto ou usuário informado não existe.",
      400,
    );
  }
  if (e?.code === PG_CHECK) {
    throw new DeParaFalha(
      "DADO_INVALIDO",
      "Código externo vazio ou sem nenhum caractere aproveitável.",
      400,
    );
  }
  throw e;
}

export interface CriarDeParaInput {
  cliCodigo: number;
  industriaId: number;
  /** COMO O CLIENTE ESCREVEU. Não normalize — o banco faz. */
  codigoExternoBruto: string;
  produtoId: number;
  criadoPor: number;
}

export async function criarDePara(
  req: Request,
  input: CriarDeParaInput,
): Promise<DeParaRegistro> {
  try {
    /* ⚠️ DUAS queries, não um CTE `WITH novo AS (INSERT...)` + SELECT.
       Descoberto na prova ao vivo: no Postgres o SELECT de um CTE de escrita
       enxerga o snapshot ANTERIOR à inserção — a linha existe, o INSERT
       funciona, e o SELECT devolve zero linhas. O 500 vinha daí, com o
       registro JÁ gravado (o teste seguinte acusou duplicata).
       O `RETURNING` do INSERT dá o id; o SELECT enriquece depois. */
    const inserido = await db(req).query(
      `INSERT INTO ped_de_para_cliente_produto
         (cli_codigo, industria_id, codigo_externo_bruto, produto_id, criado_por)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING de_para_id`,
      [
        input.cliCodigo,
        input.industriaId,
        input.codigoExternoBruto,
        input.produtoId,
        input.criadoPor,
      ],
    );
    const { rows } = await db(req).query(
      `${SELECT_BASE} WHERE d.de_para_id = $1::bigint`,
      [inserido.rows[0].de_para_id],
    );
    return mapear(rows[0]);
  } catch (e) {
    return traduzir(e);
  }
}

export interface RevogarDeParaInput {
  deParaId: string;
  revogadoPor: number;
  motivo: string;
}

/**
 * Revoga — NUNCA apaga nem sobrescreve.
 *
 * `WHERE revogado_em IS NULL` é o que torna a operação idempotente-segura: uma
 * segunda revogação não sobrescreve autoria nem data da primeira, ela informa
 * que já estava revogado. Update silencioso é o que a spec proíbe (invariante
 * 3): a decisão anterior é histórico, não rascunho.
 */
export async function revogarDePara(
  req: Request,
  input: RevogarDeParaInput,
): Promise<DeParaRegistro> {
  const motivo = input.motivo?.trim();
  if (!motivo) {
    throw new DeParaFalha(
      "DADO_INVALIDO",
      "Informe o motivo da revogação — é ele que explica a decisão para quem vier depois.",
      400,
    );
  }

  try {
    /* Mesmo motivo do INSERT acima: CTE de escrita + SELECT não enxerga a
       própria alteração. UPDATE primeiro, SELECT depois. */
    const alterado = await db(req).query(
      `UPDATE ped_de_para_cliente_produto
          SET revogado_em = now(), revogado_por = $2, motivo = $3
        WHERE de_para_id = $1::bigint
          AND revogado_em IS NULL
        RETURNING de_para_id`,
      [input.deParaId, input.revogadoPor, motivo],
    );
    const rows = alterado.rows[0]
      ? (
          await db(req).query(
            `${SELECT_BASE} WHERE d.de_para_id = $1::bigint`,
            [alterado.rows[0].de_para_id],
          )
        ).rows
      : [];

    if (!rows[0]) {
      /* Distinguir "não existe" de "já revogado" custa um SELECT e evita que a
         tela diga "não encontrado" para algo que está bem ali, revogado. */
      const existe = await db(req).query(
        `SELECT revogado_em FROM ped_de_para_cliente_produto WHERE de_para_id = $1::bigint`,
        [input.deParaId],
      );
      if (!existe.rows[0]) {
        throw new DeParaFalha("NAO_ENCONTRADO", "De-para não encontrado.", 404);
      }
      throw new DeParaFalha(
        "JA_REVOGADO",
        "Este de-para já estava revogado — a decisão original foi preservada.",
        409,
      );
    }
    return mapear(rows[0]);
  } catch (e) {
    if (e instanceof DeParaFalha) throw e;
    return traduzir(e);
  }
}

export interface ListarDeParaFiltro {
  cliCodigo?: number;
  industriaId?: number;
  /** Busca pelo código COMO VEIO — a normalização é feita pelo banco. */
  codigoExterno?: string;
  /** `false` (default) lista só os ativos. */
  incluirRevogados?: boolean;
  limite?: number;
}

export async function listarDePara(
  req: Request,
  filtro: ListarDeParaFiltro = {},
): Promise<DeParaRegistro[]> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filtro.cliCodigo != null) {
    params.push(filtro.cliCodigo);
    where.push(`d.cli_codigo = $${params.length}`);
  }
  if (filtro.industriaId != null) {
    params.push(filtro.industriaId);
    where.push(`d.industria_id = $${params.length}`);
  }
  if (filtro.codigoExterno) {
    /* 🔑 A LINHA QUE CUMPRE A DECISÃO DE HAMILTON: o parâmetro vai BRUTO e
       quem normaliza é a MESMA função que alimenta a coluna gerada. Escrever
       `upper(...)` aqui, ou normalizar no TS antes de chamar, recriaria o
       segundo normalizador que acabamos de eliminar. */
    params.push(filtro.codigoExterno);
    where.push(
      `d.codigo_externo_normalizado = fn_normalizar_codigo_externo($${params.length})`,
    );
  }
  if (!filtro.incluirRevogados) where.push(`d.revogado_em IS NULL`);

  const limite =
    filtro.limite && filtro.limite > 0 ? Math.min(filtro.limite, 500) : 100;

  const { rows } = await db(req).query(
    `${SELECT_BASE}
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY d.revogado_em IS NOT NULL, d.criado_em DESC
     LIMIT ${limite}`,
    params,
  );
  return rows.map(mapear);
}

/**
 * O RESOLVEDOR — o que a prévia do PDF consulta.
 *
 * Devolve o produto que o humano já decidiu para aquele código, ou `null`.
 * A ordem futura da resolução (spec §"Ordem futura"): **primeiro** o de-para
 * exato e ativo no escopo, **depois** o catálogo global. E o resultado declara
 * `regra: "de_para_cliente"` — nunca finge que foi match global.
 */
export async function resolverPeloDePara(
  req: Request,
  cliCodigo: number,
  industriaId: number,
  codigoExternoBruto: string,
): Promise<{
  produtoId: number;
  produtoCodigo: string | null;
  deParaId: string;
} | null> {
  const { rows } = await db(req).query(
    `SELECT d.de_para_id::text AS de_para_id, d.produto_id, p.pro_codprod AS produto_codigo
       FROM ped_de_para_cliente_produto d
       LEFT JOIN cad_prod p ON p.pro_id = d.produto_id
      WHERE d.cli_codigo = $1
        AND d.industria_id = $2
        AND d.codigo_externo_normalizado = fn_normalizar_codigo_externo($3)
        AND d.revogado_em IS NULL
      LIMIT 1`,
    [cliCodigo, industriaId, codigoExternoBruto],
  );
  if (!rows[0]) return null;
  return {
    produtoId: rows[0].produto_id,
    produtoCodigo: rows[0].produto_codigo ?? null,
    deParaId: rows[0].de_para_id,
  };
}

/**
 * Resolve todos os códigos de uma prévia em UMA consulta. Mais importante que
 * economizar round-trip: a função SQL recebe sempre o código bruto e é a única
 * normalizadora. O lote impede que um PDF de 128 linhas execute 128 SELECTs.
 */
export async function resolverLotePeloDePara(
  req: Request,
  cliCodigo: number,
  industriaId: number,
  codigosBrutos: readonly string[],
): Promise<readonly DeParaResolvidoParaPrevia[]> {
  const distintos = [...new Set(codigosBrutos)];
  if (distintos.length === 0) return [];

  const { rows } = await db(req).query<{
    codigo_externo_bruto: string;
    de_para_id: string;
    produto_id: number;
    produto_codigo: string | null;
    produto_nome: string | null;
  }>(
    `WITH codigos_brutos AS (
       SELECT DISTINCT codigo_externo_bruto
         FROM unnest($3::text[]) AS entrada(codigo_externo_bruto)
     )
     SELECT entrada.codigo_externo_bruto,
            d.de_para_id::text AS de_para_id,
            d.produto_id,
            p.pro_codprod AS produto_codigo,
            p.pro_nome AS produto_nome
       FROM codigos_brutos entrada
       JOIN ped_de_para_cliente_produto d
         ON d.cli_codigo = $1
        AND d.industria_id = $2
        AND d.codigo_externo_normalizado = fn_normalizar_codigo_externo(entrada.codigo_externo_bruto)
        AND d.revogado_em IS NULL
       JOIN cad_prod p
         ON p.pro_id = d.produto_id
        AND p.pro_industria = d.industria_id`,
    [cliCodigo, industriaId, distintos],
  );

  return rows.map((linha) => ({
    codigoExternoBruto: linha.codigo_externo_bruto,
    deParaId: linha.de_para_id,
    produto: {
      id: String(linha.produto_id),
      codigo: linha.produto_codigo ?? "",
      descricao: linha.produto_nome ?? "",
    },
  }));
}
