/**
 * INTERRUPTORES DO PORTAL DO LOJISTA (F2 do war game `war-games/portal-lojista/`). Mesmo padrão de
 * `orders/pedido.interruptores.ts`: UMA fonte da verdade, lida a cada chamada (não congelada no import), falha FECHADA.
 *
 *  - `PORTAL_LOJISTA_ENABLED` — só `"true"` liga. Desligado, o `app.ts` nem carrega o módulo (as rotas não existem: 404).
 *  - `PORTAL_TENANTS` — lista (separada por vírgula) de NOMES EXATOS de schema onde o portal pode abrir. Ausente, vazia ou só
 *    com lixo = nenhum. Sem curinga: `*`, `%` e padrões são descartados.
 *
 * Este arquivo não importa nada pesado de propósito: o `app.ts` o lê SEM carregar o resto do módulo.
 */

/** Nome de schema aceito na lista: minúsculas, dígitos e `_`. Curinga e espaço nunca entram. */
const NOME_DE_SCHEMA = /^[a-z0-9_]+$/;

export const portalLojistaLigado = (): boolean =>
  process.env["PORTAL_LOJISTA_ENABLED"] === "true";

/** Os schemas autorizados, em ordem de declaração, sem repetição. */
export function tenantsDoPortal(): string[] {
  const bruto = process.env["PORTAL_TENANTS"] ?? "";
  const nomes = bruto
    .split(",")
    .map((s) => s.trim())
    .filter((s) => NOME_DE_SCHEMA.test(s));
  return [...new Set(nomes)];
}

export const tenantTemPortal = (schema: string): boolean =>
  tenantsDoPortal().includes(schema);

/** Interruptor ligado E o schema na lista: a única pergunta que a montagem e cada requisição fazem. */
export const portalAbertoPara = (schema: string): boolean =>
  portalLojistaLigado() && tenantTemPortal(schema);

/* ============================== a ponte no banco ============================== */

/**
 * F6 (achado 2 do revisor): o portal só abre onde o BANCO está preparado — a ponte do pedido na rev. 6 (o canal `v2_portal` e
 * a origem `portal` aceitos pelos CHECKs) e o link da F1 (`portal_clientes.token_resumo`). Sem ela, «Revogar» chegou a
 * responder «revogado» sem revogar (a contagem de pedidos falhava dentro da transação e o COMMIT virava ROLLBACK). Falha
 * FECHADA: faltou qualquer peça, o portal fica desligado neste schema (público = 404; REP = «não está ligado»), e o servidor
 * avisa no log. Só catálogo do PostgreSQL (não depende de permissão de leitura do `information_schema`).
 */
const SQL_DO_LINK = `EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = $1 AND t.relname = 'portal_clientes' AND a.attname = 'token_resumo' AND NOT a.attisdropped)`;

const SQL_DA_PONTE = `SELECT
   EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = $1 AND t.relname = 'pedidos' AND k.conname = 'ck_pedidos_canal_criacao'
              AND pg_get_constraintdef(k.oid) LIKE '%''v2_portal''%') AS canal,
   EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = $1 AND t.relname = 'pedido_evento' AND k.conname = 'ck_pedido_evento_origem'
              AND pg_get_constraintdef(k.oid) LIKE '%''portal''%') AS evento,
   ${SQL_DO_LINK} AS link`;

/** Resposta da ponte guardada por schema: presente vale 5 min; ausente, 30 s (quem aplicar a migração não espera muito). */
const PONTE_PRESENTE_MS = 5 * 60_000;
const PONTE_AUSENTE_MS = 30_000;
const ponteVista = new Map<string, { pronta: boolean; ate: number }>();

export interface ExecutorDeConsulta {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
}

/** A ponte e o link existem NESTE schema? (consulta o catálogo; o resultado fica guardado por pouco tempo) */
export async function ponteDoPortalPresente(
  cx: ExecutorDeConsulta,
  schema: string,
  agora = Date.now(),
): Promise<boolean> {
  const vista = ponteVista.get(schema);
  if (vista && vista.ate > agora) return vista.pronta;
  const l = (await cx.query(SQL_DA_PONTE, [schema])).rows[0] as
    { canal?: unknown; evento?: unknown; link?: unknown } | undefined;
  const pronta = l?.canal === true && l?.evento === true && l?.link === true;
  if (!pronta) {
    console.error(
      `❌ [portal-pub] o portal está ligado para «${schema}», mas o banco não tem a ponte do pedido (rev. 6) ou o link da F1: o portal fica FECHADO neste schema até a migração ser aplicada.`,
    );
  }
  ponteVista.set(schema, {
    pronta,
    ate: agora + (pronta ? PONTE_PRESENTE_MS : PONTE_AUSENTE_MS),
  });
  return pronta;
}

/**
 * F6, 2º parecer (achado 3, decisão do Hamilton de 26/11/2026: revogar é ação de SEGURANÇA): o link da F1 existe neste schema
 * (`portal_clientes.token_resumo`)? É o que o «Revogar» do REP precisa para funcionar com o portal DESLIGADO ou sem a ponte do
 * pedido (o `UPDATE` só fecha). Sem guardar a resposta: é ação rara do REP, e a migração aplicada vale na hora.
 */
export async function linkDoPortalNoBanco(
  cx: ExecutorDeConsulta,
  schema: string,
): Promise<boolean> {
  const l = (await cx.query(`SELECT ${SQL_DO_LINK} AS link`, [schema]))
    .rows[0] as { link?: unknown } | undefined;
  return l?.link === true;
}

/** Só para teste: esquece o que foi visto da ponte. */
export function esquecerPonteParaTeste(): void {
  ponteVista.clear();
}
