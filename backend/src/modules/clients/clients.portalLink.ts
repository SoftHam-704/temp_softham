import type { Request, Response } from "express";
import type { QueryResultRow } from "pg";
import { ehTenantDoServidor, schemaAtual } from "../../config/tenant";
import { db } from "../../shared/db";
// SÓ as duas peças puras do link (cripto e interruptor); nada do envelope público (o teste de arquitetura trava a lista).
import { novoToken, resumoDoToken } from "../portal-pub/portal-pub.link";
import {
  linkDoPortalNoBanco,
  portalAbertoPara,
  ponteDoPortalPresente,
} from "../portal-pub/portal-pub.interruptores";

/**
 * LINK DO PORTAL DO LOJISTA, lado do REP (F4 do war game `portal-lojista`, D-PL-02). Rotas autenticadas e presas à CARTEIRA
 * (`router.param("id", exigirClienteNaCarteira)` em `clients.routes.ts`: cliente fora da carteira = 404 idêntico ao inexistente).
 *
 *  - gerar: token de 128 bits; no banco SÓ o resumo SHA-256 + validade + quem emitiu; devolve o link UMA vez, no fragmento
 *    (`/portal#<token>`), sem schema e sem `?t=`. `portal_clientes.cli_codigo` é UNIQUE (R-PL-16): «gerar novo» é UPSERT da MESMA
 *    linha (o resumo antigo some na hora = o link antigo morre), nunca uma segunda linha;
 *  - revogar: `revogado_em = now()` e `ativo = false`, idempotente;
 *  - estado: o servidor manda os textos prontos (a tela só exibe); nunca devolve o token.
 * O portal desligado neste tenant (`portalAbertoPara`) = 404: as colunas do link só existem onde o banco foi preparado (F1).
 *
 * F6 (parecer do revisor):
 *  - achado 2: o portal só conta como ligado onde o BANCO tem a ponte do pedido (rev. 6) e o link da F1
 *    (`ponteDoPortalPresente`); sem ela, as rotas respondem «não está ligado» (falha fechada). E a contagem de pedidos do
 *    estado roda FORA da transação de «Revogar»: uma consulta que falhasse dentro dela abortava a transação e o COMMIT virava
 *    ROLLBACK em silêncio (revogar «mentia»);
 *  - achado 4: o estado diz o que mede de fato (`uso_txt`: último uso do link, que agora inclui as consultas, e os pedidos
 *    enviados pelo portal «desde sempre»), nunca «o cliente ainda não usou»;
 *  - achado 9: o link LEGADO do V1 (a coluna `token`, uuid) segue a mesma sorte: «Revogar» põe `ativo = false`; «Gerar» troca
 *    o `token` por um uuid novo (o link antigo do V1 não volta a abrir).
 *
 * F6, 2º parecer (achado 3; decisão do Hamilton, 26/11/2026: revogar é ação de SEGURANÇA): «Revogar» funciona mesmo com o
 * portal DESLIGADO ou sem a ponte do pedido: exige só que o link da F1 exista no banco (`linkRevogavel`). Assim, um link que
 * vazou e foi fechado durante o incidente não volta a abrir quando o portal for religado. «Gerar», estado e status seguem
 * falhando FECHADOS (`portalPronto`); o público segue 404 com o portal desligado.
 */

/** Validade do link novo (D-PL-02): 180 dias. */
export const VALIDADE_DO_LINK_EM_DIAS = 180;

const FUSO = "America/Sao_Paulo";

/** Quem executa a consulta: o pool do request ou a conexão de uma transação (a releitura depois de escrever fica no primário). */
interface Leitor {
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: QueryResultRow[] }>;
}

type EstadoDoLink = "sem_link" | "ativo" | "vencido" | "revogado";

interface LinhaDoLink {
  estado: EstadoDoLink;
  valido_ate: string | null;
  revogado_em: string | null;
  ultimo_acesso: string | null;
}

const portalDesligado = (res: Response): void => {
  res.status(404).json({
    success: false,
    codigo: "PORTAL_DESLIGADO",
    message: "O portal do lojista não está ligado nesta empresa.",
  });
};

/**
 * O portal está ligado AQUI? Interruptor + schema na lista (ambiente) E a ponte no banco (F6, achado 2). Falha FECHADA: sem
 * ponte (ou se a conferência falhar), desligado.
 */
async function portalPronto(req: Request): Promise<boolean> {
  const schema = schemaAtual();
  /* O portal PÚBLICO resolve o link só na empresa do servidor (o token não carrega a empresa): link gerado em outra empresa
     não abriria. Para ela o portal segue desligado até o público ser preparado por empresa. */
  if (!ehTenantDoServidor(schema)) return false;
  if (!portalAbertoPara(schema)) return false;
  try {
    return await ponteDoPortalPresente(db(req), schema);
  } catch (e) {
    console.error(
      "❌ [CLIENTS] portal-link (ponte):",
      e instanceof Error ? e.message : e,
    );
    return false;
  }
}

/**
 * «Revogar» pode rodar AQUI? Só o link da F1 no banco (`portal_clientes.token_resumo`), sem o interruptor nem a ponte (F6, 2º
 * parecer, achado 3): o `UPDATE` só fecha. Falhou a conferência: não revoga e diz «não está ligado» (nunca «revogado» sem
 * revogar).
 */
async function linkRevogavel(req: Request): Promise<boolean> {
  try {
    return await linkDoPortalNoBanco(db(req), schemaAtual());
  } catch (e) {
    console.error(
      "❌ [CLIENTS] portal-link (link no banco):",
      e instanceof Error ? e.message : e,
    );
    return false;
  }
}

/** Estado do link do cliente (sem o token), calculado NO BANCO (o relógio é um só). */
async function lerEstado(cx: Leitor, cliente: number): Promise<LinhaDoLink> {
  const r = await cx.query(
    `SELECT CASE
              WHEN token_resumo IS NULL THEN 'sem_link'
              WHEN revogado_em IS NOT NULL OR ativo IS NOT TRUE THEN 'revogado'
              WHEN expira_em IS NULL OR expira_em <= now() THEN 'vencido'
              ELSE 'ativo' END AS estado,
            to_char(expira_em AT TIME ZONE '${FUSO}', 'DD/MM/YYYY') AS valido_ate,
            to_char(revogado_em AT TIME ZONE '${FUSO}', 'DD/MM/YYYY') AS revogado_em,
            to_char(ultimo_acesso AT TIME ZONE '${FUSO}', 'DD/MM/YYYY "às" HH24:MI') AS ultimo_acesso
       FROM portal_clientes
      WHERE cli_codigo = $1`,
    [cliente],
  );
  const l = r.rows[0];
  if (!l)
    return {
      estado: "sem_link",
      valido_ate: null,
      revogado_em: null,
      ultimo_acesso: null,
    };
  return {
    estado: l.estado as EstadoDoLink,
    valido_ate: l.valido_ate ?? null,
    revogado_em: l.revogado_em ?? null,
    ultimo_acesso: l.ultimo_acesso ?? null,
  };
}

/**
 * Quantos pedidos o lojista deste cliente já enviou pelo portal, desde sempre. F6 (achado 2): roda SEMPRE fora de transação de
 * escrita (nunca aborta uma gravação); falhou, a contagem sai `null` («não medido») e o erro fica no log.
 */
async function contarEnviados(
  cx: Leitor,
  cliente: number,
): Promise<number | null> {
  try {
    const r = await cx.query(
      `SELECT count(*)::int AS n FROM pedidos WHERE ped_cliente = $1 AND ped_canal_criacao = 'v2_portal'`,
      [cliente],
    );
    return Number(r.rows[0]?.n ?? 0);
  } catch (e) {
    console.error(
      "❌ [CLIENTS] portal-link (contagem):",
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

/** O texto que a tela mostra, pronto (a tela não monta frase nem conta data). */
function textoDoEstado(l: LinhaDoLink): string {
  switch (l.estado) {
    case "ativo":
      return `Link ativo. Vale até ${l.valido_ate}.`;
    case "vencido":
      return `O link venceu em ${l.valido_ate}. Gere um novo para o cliente voltar a acessar.`;
    case "revogado":
      return `O link foi revogado${l.revogado_em ? ` em ${l.revogado_em}` : ""}. O cliente não consegue mais abrir; gere um novo se quiser liberar de novo.`;
    default:
      return "Este cliente ainda não tem link do portal.";
  }
}

/**
 * F6 (achado 4): o que se sabe do USO do link, pronto. `ultimo_acesso` é gravado no envio e nas consultas (no máximo 1 vez por
 * hora, e só com a gravação de pedidos ligada): sem ele, «nenhum uso registrado» (nunca «o cliente ainda não usou»). Os pedidos
 * enviados contam o cliente inteiro, de todos os links que ele já teve.
 */
function textoDoUso(
  ultimoAcesso: string | null,
  enviados: number | null,
): string {
  const uso = ultimoAcesso
    ? `Último uso do link: ${ultimoAcesso}.`
    : "Nenhum uso deste link registrado até agora.";
  if (!enviados) return uso;
  return `${uso} ${enviados} ${enviados === 1 ? "pedido enviado" : "pedidos enviados"} pelo portal por este cliente (desde sempre).`;
}

function montarEstado(l: LinhaDoLink, enviados: number | null) {
  const comLink = l.estado !== "sem_link";
  return {
    estado: l.estado,
    texto: textoDoEstado(l),
    valido_ate: comLink ? l.valido_ate : null,
    ultimo_acesso: comLink ? l.ultimo_acesso : null,
    pedidos_enviados: comLink ? enviados : null,
    uso_txt: comLink ? textoDoUso(l.ultimo_acesso, enviados) : null,
  };
}

async function corpoDoEstado(cx: Leitor, cliente: number) {
  const l = await lerEstado(cx, cliente);
  return montarEstado(
    l,
    l.estado === "sem_link" ? null : await contarEnviados(cx, cliente),
  );
}

const erroGenerico = (res: Response, rotulo: string, e: unknown): void => {
  console.error(`❌ [CLIENTS] ${rotulo}:`, e instanceof Error ? e.message : e);
  res.status(500).json({
    success: false,
    message: "Não foi possível concluir agora. Tente de novo.",
  });
};

// ─── GET /clients/portal-lojista/status ─────────────────────────────────────────
/** A tela pergunta se o portal está ligado NESTE tenant (nunca o nome do schema). */
export async function portalLojistaStatusHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const ligado = await portalPronto(req);
  /* `revogavel`: o banco tem o link da F1, então «Revogar» funciona mesmo com o portal desligado (revogar é ação de segurança). */
  res.json({
    success: true,
    data: { ligado, revogavel: ligado || (await linkRevogavel(req)) },
  });
}

// ─── GET /clients/:id/portal-link ───────────────────────────────────────────────
export async function estadoDoPortalLinkHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!(await portalPronto(req))) return portalDesligado(res);
  try {
    res.json({
      success: true,
      data: await corpoDoEstado(db(req), Number(req.params["id"])),
    });
  } catch (e) {
    erroGenerico(res, "portal-link (estado)", e);
  }
}

// ─── POST /clients/:id/portal-link ──────────────────────────────────────────────
export async function gerarPortalLinkHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!(await portalPronto(req))) return portalDesligado(res);
  const emissor = req.user?.userId;
  if (!Number.isSafeInteger(emissor)) {
    res.status(401).json({ success: false, message: "Sessão inválida." });
    return;
  }
  try {
    const cliente = Number(req.params["id"]);
    const token = novoToken();
    /* UMA instrução: `antes` lê o link que existia (só para avisar «o anterior parou»); o upsert troca o resumo, a validade e o
       emissor da MESMA linha e zera a revogação. O token em claro nunca entra no SQL, só o resumo. F6 (achado 9): o `token`
       legado do V1 (uuid) também é trocado, por um aleatório do banco: um link antigo do V1 não volta a abrir com o `ativo` novo. */
    const r = await db(req).query(
      `WITH antes AS (
         SELECT (token_resumo IS NOT NULL AND ativo IS TRUE AND revogado_em IS NULL
                 AND expira_em IS NOT NULL AND expira_em > now()) AS vigente
           FROM portal_clientes WHERE cli_codigo = $1
       ), novo AS (
         INSERT INTO portal_clientes (cli_codigo, token, token_resumo, expira_em, emitido_por, ativo, revogado_em)
         VALUES ($1, gen_random_uuid(), $2, now() + make_interval(days => $4::int), $3, TRUE, NULL)
         ON CONFLICT (cli_codigo) DO UPDATE
            SET token = gen_random_uuid(), token_resumo = EXCLUDED.token_resumo, expira_em = EXCLUDED.expira_em,
                emitido_por = EXCLUDED.emitido_por, ativo = TRUE, revogado_em = NULL,
                ultimo_acesso = NULL
         RETURNING expira_em
       )
       SELECT to_char(novo.expira_em AT TIME ZONE '${FUSO}', 'DD/MM/YYYY') AS valido_ate,
              COALESCE((SELECT vigente FROM antes), FALSE) AS substituiu
         FROM novo`,
      [cliente, resumoDoToken(token), emissor, VALIDADE_DO_LINK_EM_DIAS],
    );
    const l = r.rows[0] as { valido_ate: string; substituiu: boolean };
    res.setHeader("Cache-Control", "no-store");
    res.status(201).json({
      success: true,
      data: {
        link: `/portal#${token}`,
        valido_ate: l.valido_ate,
        substituiu: l.substituiu === true,
        texto: l.substituiu
          ? `Link novo gerado. Vale até ${l.valido_ate}. O link anterior deixou de funcionar.`
          : `Link novo gerado. Vale até ${l.valido_ate}.`,
        /* o estado já pronto (a tela não relê: a réplica de leitura pode estar atrasada): link novo, nunca usado */
        estado: montarEstado(
          {
            estado: "ativo",
            valido_ate: l.valido_ate,
            revogado_em: null,
            ultimo_acesso: null,
          },
          null,
        ),
      },
    });
  } catch (e) {
    erroGenerico(res, "portal-link (gerar)", e);
  }
}

// ─── DELETE /clients/:id/portal-link ────────────────────────────────────────────
export async function revogarPortalLinkHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!(await linkRevogavel(req))) return portalDesligado(res); // F6, 2º parecer: nem interruptor nem ponte (só fecha)
  try {
    const cliente = Number(req.params["id"]);
    /* Idempotente: revoga só o que ainda não está revogado e guarda a PRIMEIRA hora; sem link, não escreve nada. F6 (achado 9):
       `ativo = false` também, para o link legado do V1 (a mesma linha) morrer junto. A releitura do estado roda na MESMA
       transação (primário: a resposta já mostra o estado novo, mesmo com réplica atrasada), mas a CONTAGEM de pedidos fica FORA
       dela, depois do COMMIT (achado 2: uma consulta que falha dentro da transação desfazia a revogação em silêncio). */
    const l = await db(req).transaction(async (cx) => {
      await cx.query(
        `UPDATE portal_clientes
            SET revogado_em = COALESCE(revogado_em, now()), ativo = FALSE
          WHERE cli_codigo = $1 AND token_resumo IS NOT NULL AND (revogado_em IS NULL OR ativo IS TRUE)`,
        [cliente],
      );
      return lerEstado(cx, cliente);
    });
    const enviados =
      l.estado === "sem_link" ? null : await contarEnviados(db(req), cliente);
    res.json({ success: true, data: montarEstado(l, enviados) });
  } catch (e) {
    erroGenerico(res, "portal-link (revogar)", e);
  }
}
