/**
 * SQL do envio do pedido à indústria (F10e-3). Toda função recebe a conexão da transação (`cx`). A tabela é `pedido_envio`
 * (F10e-2); as regras de ciclo moram no BANCO (gatilhos): aqui só se escreve o que ele aceita.
 */
import { colunaExiste } from "../../../shared/catalogo";
import type { Cx, Linha } from "../pedido.repositorio";
import { ErroPedido } from "../pedido.tipos";

const q = async (
  cx: Cx,
  sql: string,
  params: unknown[] = [],
): Promise<Linha[]> => (await cx.query(sql, params)).rows as Linha[];

/** Passados estes minutos sem desfecho, um `enviando` é abandono (spec §4.3.4): vale como «incerto». */
export const MINUTOS_DE_ABANDONO = 2;

export const COLUNAS_DO_ENVIO = `env_id::text AS id, env_pedido, env_industria::text AS industria, env_meio, env_finalidade,
  env_estado, env_user_id::text AS user_id, env_user_nome, env_versao_pedido::text AS versao,
  env_hash_conteudo, env_hash_documento, env_remetente, env_para, env_cco, env_provedor_id, env_aceito_por,
  env_erro_codigo, env_erro_texto, env_idem_chave::text AS chave,
  to_char(env_criado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS criado_em,
  to_char(env_desfecho_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS desfecho_em,
  (env_estado = 'enviando' AND env_criado_em < now() - interval '${MINUTOS_DE_ABANDONO} minutes') AS abandonado,
  (SELECT t.trn_destinatarios FROM pedido_transmissao t WHERE t.trn_envio_id = env_id) AS entregues,
  (SELECT COALESCE((e.evt_diff ->> 'destinatarios_nao_conferidos') = 'true', false) FROM pedido_transmissao t JOIN pedido_evento e ON e.evt_id = t.trn_evento_id WHERE t.trn_envio_id = env_id) AS nao_conferidos`;

export async function lerEnvioPorChave(
  cx: Cx,
  userId: number,
  chave: string,
): Promise<Linha | null> {
  const r = await q(
    cx,
    `SELECT ${COLUNAS_DO_ENVIO} FROM pedido_envio WHERE env_user_id = $1 AND env_idem_chave = $2::uuid`,
    [userId, chave],
  );
  return r[0] ?? null;
}

export async function lerEnvio(
  cx: Cx,
  id: string,
  travar = false,
): Promise<Linha | null> {
  const r = await q(
    cx,
    `SELECT ${COLUNAS_DO_ENVIO} FROM pedido_envio WHERE env_id = $1::uuid ${travar ? "FOR UPDATE" : ""}`,
    [id],
  );
  return r[0] ?? null;
}

export async function listarEnviosDoPedido(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT ${COLUNAS_DO_ENVIO},
            (SELECT t.trn_canal FROM pedido_transmissao t WHERE t.trn_envio_id = env_id) AS canal
       FROM pedido_envio WHERE env_pedido = $1 AND env_industria = $2
      ORDER BY env_criado_em DESC, env_id`,
    [pedido, industria],
  );
}

/** Transmissões anotadas à mão (sem envio): entram no histórico do pedido. */
export async function transmissoesManuais(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT t.trn_canal AS canal, t.trn_destinatarios AS destinatarios, t.trn_observacao AS observacao,
            e.evt_user_nome AS por,
            to_char(e.evt_quando AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS em
       FROM pedido_transmissao t JOIN pedido_evento e ON e.evt_id = t.trn_evento_id
      WHERE e.evt_pedido = $1 AND e.evt_industria = $2 AND t.trn_envio_id IS NULL
      ORDER BY e.evt_id DESC`,
    [pedido, industria],
  );
}

/** Envio abandonado (`enviando` há mais de 2 min) vira `incerto`, e libera o índice de «em curso». */
export async function marcarAbandonados(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<number> {
  const r = await cx.query(
    `UPDATE pedido_envio
        SET env_estado = 'incerto', env_erro_codigo = 'EMAIL_SEM_DESFECHO',
            env_erro_texto = 'O envio ficou sem resposta registrada: confira a cópia na sua caixa e diga se o e-mail saiu.',
            env_desfecho_em = now()
      WHERE env_pedido = $1 AND env_industria = $2 AND env_estado = 'enviando'
        AND env_criado_em < now() - interval '${MINUTOS_DE_ABANDONO} minutes'`,
    [pedido, industria],
  );
  return r.rowCount ?? 0;
}

/** Trava (até o COMMIT) as reservas de e-mail deste usuário: a contagem do limite por hora e o INSERT viram uma decisão só. */
export async function travarLimiteDoUsuario(
  cx: Cx,
  userId: number,
): Promise<void> {
  // schema + usuário, como `travarChaveDeEnvio`: dois tenants com o mesmo id de usuário não se travam um ao outro
  await cx.query(
    `SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':envio-email:' || $1::text, 0))`,
    [userId],
  );
}

/** O formato (preset resolvido) com que o envio foi montado: o hash do documento só se compara com o MESMO formato. */
export async function lerFormatoDoEnvio(
  cx: Cx,
  id: string,
): Promise<unknown | null> {
  const r = await q(
    cx,
    `SELECT env_fotografia -> 'formato' AS f FROM pedido_envio WHERE env_id = $1::uuid`,
    [id],
  );
  return (r[0] as { f?: unknown } | undefined)?.f ?? null;
}

/** R-3: a entrada do hash GRAVADA no envio (fotografia + formato + origem dos logotipos), para dizer O QUE mudou depois. */
export async function lerEntradaDoEnvio(
  cx: Cx,
  id: string,
): Promise<Record<string, unknown> | null> {
  const r = await q(
    cx,
    `SELECT env_fotografia AS f FROM pedido_envio WHERE env_id = $1::uuid`,
    [id],
  );
  const f = (r[0] as { f?: unknown } | undefined)?.f;
  return f && typeof f === "object" ? (f as Record<string, unknown>) : null;
}

export async function contarEnviosDaHora(
  cx: Cx,
  userId: number,
): Promise<number> {
  const r = await q(
    cx,
    `SELECT count(*)::text AS n FROM pedido_envio
      WHERE env_user_id = $1 AND env_meio = 'email' AND env_criado_em > now() - interval '1 hour'`,
    [userId],
  );
  return Number.parseInt(r[0]!.n!, 10);
}

export interface EnvioParaReservar {
  userId: number;
  userNome: string;
  pedido: string;
  industria: number;
  meio: "email" | "whatsapp" | "manual";
  /** `enviando` (e-mail) ou `registrado` (WhatsApp/outro meio) */
  estado: "enviando" | "registrado";
  chave: string | null;
  versao: number;
  hashConteudo: string;
  hashDocumento: string;
  fotografia: unknown;
  remetente: string | null;
  para: string[] | null;
  cco: string[] | null;
  /** R-4: `simulado:<modo>` já na reserva (modo simulado), para o «Confirmei: saiu» depois de um T2 falho não virar envio real */
  provedorId?: string | null;
  /** Raspa R2: `cliente` = a cópia ao cliente (só e-mail; NUNCA transmite — o CHECK e o gatilho do banco já a distinguem). Padrão `industria`. */
  finalidade?: "industria" | "cliente";
}

/** Reserva (e-mail) ou registro (manual) do envio. Devolve o `env_id`. `registrado` já nasce com o desfecho. */
export async function inserirEnvio(
  cx: Cx,
  e: EnvioParaReservar,
): Promise<string> {
  const r = await q(
    cx,
    `INSERT INTO pedido_envio (env_pedido, env_industria, env_meio, env_finalidade, env_estado, env_user_id, env_user_nome,
                               env_idem_chave, env_versao_pedido, env_hash_conteudo, env_hash_documento, env_fotografia,
                               env_remetente, env_para, env_cco, env_provedor_id, env_desfecho_em)
     VALUES ($1, $2, $3, $16::varchar, $4::varchar, $5, $6, $7::uuid, $8, $9, $10, $11::jsonb, $12, $13::text[], $14::text[], $15::varchar,
             CASE WHEN $4::varchar = 'enviando' THEN NULL ELSE now() END)
     RETURNING env_id::text AS id`,
    [
      e.pedido,
      e.industria,
      e.meio,
      e.estado,
      e.userId,
      e.userNome,
      e.chave,
      e.versao,
      e.hashConteudo,
      e.hashDocumento,
      JSON.stringify(e.fotografia),
      e.remetente,
      e.para,
      e.cco,
      e.provedorId ?? null,
      e.finalidade ?? "industria",
    ],
  );
  return r[0]!.id!;
}

/**
 * Grava o desfecho. `de` = estado em que o envio TEM de estar (0 linhas = outra transação já decidiu).
 * `incerto -> aceito` (usuário) conserva o código/texto do «incerto» (o gatilho exige): por isso eles não vão no SET.
 */
export async function gravarDesfecho(
  cx: Cx,
  id: string,
  de: "enviando" | "incerto",
  d:
    | {
        estado: "aceito";
        por: "provedor" | "usuario";
        provedorId: string | null;
      }
    | { estado: "recusado" | "incerto"; codigo: string; texto: string },
): Promise<boolean> {
  const r =
    d.estado === "aceito"
      ? await cx.query(
          `UPDATE pedido_envio SET env_estado = 'aceito', env_aceito_por = $3, env_provedor_id = COALESCE($4, env_provedor_id), env_desfecho_em = now()
            WHERE env_id = $1::uuid AND env_estado = $2`,
          [id, de, d.por, d.provedorId],
        )
      : await cx.query(
          `UPDATE pedido_envio SET env_estado = $3, env_erro_codigo = $4, env_erro_texto = $5, env_desfecho_em = now()
            WHERE env_id = $1::uuid AND env_estado = $2`,
          [id, de, d.estado, d.codigo, d.texto],
        );
  return (r.rowCount ?? 0) === 1;
}

/** Trava a linha do cabeçalho (serializa com editores e outros envios) e devolve a versão atual. */
export async function travarCabecalho(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<number | null> {
  const r = await q(
    cx,
    `SELECT ped_versao::text AS v FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2 FOR UPDATE`,
    [pedido, industria],
  );
  return r[0] ? Number.parseInt(r[0].v!, 10) : null;
}

export interface SmtpDoUsuario {
  server: string | null;
  porta: string | null;
  usuario: string | null;
  email: string | null;
  tls: boolean;
  ssl: boolean;
  cifra: Buffer | null;
}

/** A configuração de e-mail do usuário do TOKEN (nunca do corpo da requisição). A senha sai só como `bytea` cifrado. */
export async function lerSmtpDoUsuario(
  cx: Cx,
  userId: number,
): Promise<SmtpDoUsuario | null> {
  // N-1: sem a coluna da cifra (o `softhamdev` de hoje) o envio por e-mail não existe: 503 de REP, nunca 42703
  if (
    !(await colunaExiste(
      cx.query.bind(cx),
      "parametros",
      "par_emailsenha_cifra",
    ))
  ) {
    throw new ErroPedido(
      "ENVIO_POR_EMAIL_INDISPONIVEL",
      "O envio de pedido por e-mail ainda não está disponível neste ambiente.",
      503,
    );
  }
  const r = await cx.query(
    `SELECT par_emailserver AS server, par_emailporta::text AS porta, par_emailuser AS usuario, par_email AS email,
            COALESCE(par_emailtls, false) AS tls, COALESCE(par_emailssl, false) AS ssl,
            par_emailsenha_cifra AS cifra
       FROM parametros WHERE par_usuario = $1 ORDER BY par_id LIMIT 1`,
    [userId],
  );
  const l = r.rows[0] as
    | {
        server: string | null;
        porta: string | null;
        usuario: string | null;
        email: string | null;
        tls: boolean;
        ssl: boolean;
        cifra: Buffer | null;
      }
    | undefined;
  return l ?? null;
}

/** E-mail do cadastro da indústria (campo único; pode trazer mais de um endereço separado por `;`/`,`). */
export async function emailDaIndustria(
  cx: Cx,
  industria: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT NULLIF(btrim(for_email), '') AS e FROM fornecedores WHERE for_codigo = $1`,
    [industria],
  );
  return r[0]?.e ?? null;
}
