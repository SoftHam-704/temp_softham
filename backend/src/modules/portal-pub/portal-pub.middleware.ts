/**
 * `comLink(nome, leitura)`: a ÚNICA porta da rota pública. É um ENVELOPE de handler (nenhuma rota do portal existe sem ele) e
 * faz, nesta ordem (cada passo barra antes do próximo):
 *  1. interruptor + schema na lista (senão 404, como se a rota não existisse);
 *  2. cabeçalhos de segurança e remoção de qualquer CORS (a rota só serve a própria origem; sem cookies);
 *  3. limite por IP e bloqueio de IP que errou o link em série;
 *  4. UMA transação SOMENTE LEITURA (semáforo + `statement_timeout`), e DENTRO dela:
 *     a. token do cabeçalho `X-Portal-Token` (NUNCA da query: URL vai para log e Referer) → `resolverLink`;
 *     b. limite por LINK (sempre vale, mesmo que o IP seja forjável);
 *     c. a leitura da rota, que só recebe `{ cx, link }`.
 * Resolver o link na MESMA transação da leitura poupa conexão, semáforo e idas ao banco (cada uma custa ~30 ms no cluster).
 * Sem link resolvido a leitura nunca roda.
 *
 * F3: `comEnvio(nome, envio)` é a porta do ENVIO da cotação (a única rota que grava). Mesmos passos 1 a 3 e, ANTES de qualquer
 * SQL, a guarda de escrita do pedido (`exigirEscritaDoPortal`: escrita ligada + schema na lista; NP-7). O link é resolvido
 * DENTRO da transação de gravação (`abrirLink`), com o limite por link e o limite próprio de envio.
 *
 * F6 (parecer do revisor): token SEM FORMATO é recusado antes de pegar vaga do semáforo ou conexão (achado 10); as 2 rotas POST
 * passam por `antesDoCorpo` (interruptor + IP) ANTES de o JSON ser lido (achado 1); a 1ª consulta de cada transação confere
 * que o banco tem a ponte do pedido (achado 2: sem ela, 404 como desligado); e a leitura bem-sucedida marca o USO do link
 * (achado 4) DEPOIS de responder, numa escrita curta separada, atrás da guarda de escrita, no máximo 1 vez por hora por link.
 *
 * F6, 2º parecer do revisor (`PARECER-REVISOR-2.md`):
 *  - achado 1: token COM formato e inventado não custa mais a transação: a TRIAGEM (`triarToken`) pergunta numa consulta leve,
 *    avulsa, se o link existe, ANTES de abrir a transação (fila própria de 1: todos os tokens inventados juntos ocupam no
 *    máximo 1 vaga do semáforo). Link já resolvido há pouco nem passa pela triagem (`linksVistos`). Mesmo 410 e a mesma
 *    contagem de link inválido por IP; e a chave do IP é o /64 em IPv6 (`chaveDoIp`);
 *  - achado 4: a marca de uso é por RESUMO do token (o «Gerar novo» reusa a linha e o `linkId`: o link novo não herda a marca);
 *  - achado 6: a ponte é conferida ANTES do formato do token: com o portal ligado e o banco sem a ponte, todo pedido recebe o
 *    MESMO 404 (malformado ou não).
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { PoolClient } from "pg";
import { env } from "../../config/env";
import {
  escritaDoPortalAberta,
  exigirEscritaDoPortal,
} from "../orders/pedido.portal";
import { marcarUsoDoLinkNaLeitura } from "../orders/pedido.repositorio";
import { erroPublico } from "./portal-pub.cotacao";
import {
  consultaDeTriagem,
  emEscritaDoPortal,
  emLeituraDoPortal,
} from "./portal-pub.db";
import {
  portalAbertoPara,
  ponteDoPortalPresente,
  type ExecutorDeConsulta,
} from "./portal-pub.interruptores";
import {
  chaveDoIp,
  ipBloqueado,
  limitadores,
  registrarLinkInvalido,
} from "./portal-pub.limites";
import {
  linkPodeExistir,
  resolverLink,
  resumoDoToken,
  tokenTemFormato,
} from "./portal-pub.link";
import { ErroPortal, type ContextoDoLink } from "./portal-pub.tipos";

export const CABECALHO_DO_TOKEN = "x-portal-token";

/** Registro de falha SÓ no servidor (o público recebe mensagem fixa). Nunca inclui token. */
export function registrarFalha(onde: string, e: unknown): void {
  console.error(
    `❌ [portal-pub] ${onde}: ${e instanceof Error ? e.message : "erro"}`,
  );
}

/** Responde um `ErroPortal` (ou o genérico 500, para qualquer outra coisa). */
export function responderErro(res: Response, e: unknown, onde: string): void {
  const doContrato = e instanceof ErroPortal ? e : erroPublico(e);
  const erro = doContrato ?? new ErroPortal("ERRO_INTERNO");
  if (!doContrato) registrarFalha(onde, e);
  if (erro.esperarSegundos !== undefined) {
    res.setHeader("Retry-After", String(erro.esperarSegundos));
  }
  res.status(erro.status).json(erro.corpo());
}

export type Leitura = (
  cx: PoolClient,
  link: ContextoDoLink,
  req: Request,
) => Promise<unknown>;

/** Interruptor + cabeçalhos + IP bloqueado (sem banco, custo fixo). */
function porteiro(req: Request, res: Response): string {
  if (!portalAbertoPara(env.TENANT_SCHEMA)) {
    throw new ErroPortal("NAO_ENCONTRADO");
  }
  res.removeHeader("Access-Control-Allow-Origin");
  res.removeHeader("Access-Control-Allow-Credentials");
  res.removeHeader("Access-Control-Expose-Headers");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  const ip = chaveDoIp(req.ip);
  const espera = ipBloqueado(ip);
  if (espera !== null) throw new ErroPortal("MUITAS_REQUISICOES", espera);
  return ip;
}

/** Passos 1 a 3 (sem banco): barram antes de gastar uma conexão. Toda chamada custa O(1) aqui, inclusive a recusada. */
function antesDoBanco(req: Request, res: Response): void {
  const ip = porteiro(req, res);
  if (limitadores().porIp.excedeu(ip)) {
    throw new ErroPortal("MUITAS_REQUISICOES", 60);
  }
}

/**
 * F6 (achado 1): as 2 rotas POST, ANTES do parser do corpo. Interruptor, IP bloqueado e um teto PRÓPRIO por IP para POST: o
 * `POST /cotacao` com corpo `{}` nunca chega a «link inválido» (barra na guarda ou na entrada), então não conta para o
 * bloqueio do IP; este teto é o que segura a rajada. Erro sai pelo mesmo `responderErro`.
 */
export function antesDoCorpo(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  try {
    const ip = porteiro(req, res);
    if (limitadores().cotacaoPorIp.excedeu(ip)) {
      throw new ErroPortal("MUITAS_REQUISICOES", 60);
    }
    next();
  } catch (e) {
    responderErro(res, e, "antes-do-corpo");
  }
}

function tokenDo(req: Request): string | undefined {
  const bruto = req.headers[CABECALHO_DO_TOKEN];
  return Array.isArray(bruto) ? undefined : bruto;
}

/** F6 (achado 10): token sem formato é link inválido SEM banco: não pega vaga do semáforo, conexão nem transação. */
function exigirFormatoDoToken(
  req: Request,
  token: string | undefined,
): asserts token is string {
  if (!tokenTemFormato(token)) {
    registrarLinkInvalido(chaveDoIp(req.ip));
    throw new ErroPortal("LINK_INVALIDO");
  }
}

/**
 * F6 (achado 2): sem a ponte do pedido no banco deste schema, o portal está desligado (o mesmo 404). F6, 2º parecer (achado 6):
 * também ANTES do token (pela porta da triagem; a resposta fica guardada e quase nunca vai ao banco), para que o portal ligado
 * num banco sem a ponte responda o MESMO 404 a qualquer token, malformado ou não.
 */
async function exigirPonte(cx: ExecutorDeConsulta): Promise<void> {
  if (!(await ponteDoPortalPresente(cx, env.TENANT_SCHEMA))) {
    throw new ErroPortal("NAO_ENCONTRADO");
  }
}

/* ============================ triagem do token (F6, 2º parecer, achado 1) ============================ */

/** Link resolvido há pouco dispensa a triagem por este tempo (a transação confere tudo de novo, sempre). */
const LINK_VISTO_MS = 10 * 60_000;
/** Teto da memória dos links vistos (cheia, sai o mais antigo): o lixo nunca entra aqui, só link que resolveu. */
const MAX_LINKS_VISTOS = 10_000;
const linksVistos = new Map<string, number>();

function lembrarLinkVisto(resumo: string, agora = Date.now()): void {
  linksVistos.delete(resumo);
  if (linksVistos.size >= MAX_LINKS_VISTOS) {
    const maisAntigo = linksVistos.keys().next().value;
    if (maisAntigo !== undefined) linksVistos.delete(maisAntigo);
  }
  linksVistos.set(resumo, agora + LINK_VISTO_MS);
}

/**
 * A TRIAGEM: o token (com formato) tem link vivo? Link resolvido há pouco passa direto; o resto pergunta numa consulta leve e
 * avulsa (`linkPodeExistir`, pela porta da triagem), ANTES de abrir a transação. Não existe = o MESMO 410 de sempre e conta
 * para o bloqueio do IP, sem transação e sem ocupar mais que a vaga da triagem.
 */
async function triarToken(req: Request, token: string): Promise<void> {
  const resumo = resumoDoToken(token);
  if ((linksVistos.get(resumo) ?? 0) > Date.now()) return;
  if (!(await linkPodeExistir(consultaDeTriagem, token, env.TENANT_SCHEMA))) {
    registrarLinkInvalido(chaveDoIp(req.ip));
    throw new ErroPortal("LINK_INVALIDO");
  }
}

/** O link do token, dentro da transação que já está aberta; inválido conta para o bloqueio do IP. */
async function linkDaRequisicao(
  req: Request,
  cx: Pick<PoolClient, "query">,
  token: string,
): Promise<ContextoDoLink> {
  await exigirPonte(cx);
  const link = await resolverLink(cx, token);
  if (!link) {
    linksVistos.delete(resumoDoToken(token)); // revogado/vencido desde a última vez: volta a passar pela triagem
    registrarLinkInvalido(chaveDoIp(req.ip));
    throw new ErroPortal("LINK_INVALIDO");
  }
  lembrarLinkVisto(link.tokenResumo);
  if (limitadores().porLink.excedeu(link.linkId)) {
    throw new ErroPortal("MUITAS_REQUISICOES", 60);
  }
  return link;
}

/* ============================ uso do link (F6, achado 4) ============================ */

/** Uma marca de uso por link por hora: o banco confere de novo (`ultimo_acesso` de mais de 1 hora), aqui só se poupa a ida. */
const INTERVALO_DO_USO_MS = 60 * 60_000;
/** Marca que falhou (banco ocupado, réplica…): tenta de novo só depois disto, nunca a cada leitura. */
const ESPERA_APOS_FALHA_MS = 5 * 60_000;
/** Chave = o RESUMO do token (F6, 2º parecer, achado 4): «Gerar novo» reusa a linha (e o `linkId`); o link novo é outra chave. */
const proximaMarca = new Map<string, number>();
let usoVarridoEm = 0;

/**
 * Marca o USO do link numa leitura que deu certo, FORA do caminho crítico (a resposta já saiu): escrita curta e separada
 * (`emEscritaDoPortal`: mesmo semáforo, primário, `statement_timeout`), atrás da GUARDA de escrita do portal (escrita do
 * pedido desligada = não grava nada, NP-7), no máximo 1 vez por hora por link. Falhou, só loga: a leitura não cai por isso.
 * A transação da leitura continua SOMENTE LEITURA.
 */
export async function marcarUsoDaLeitura(
  link: ContextoDoLink,
  agora = Date.now(),
): Promise<void> {
  if ((proximaMarca.get(link.tokenResumo) ?? 0) > agora) return;
  if (!escritaDoPortalAberta(env.TENANT_SCHEMA)) return;
  if (agora - usoVarridoEm >= INTERVALO_DO_USO_MS) {
    usoVarridoEm = agora;
    for (const [resumo, ate] of proximaMarca)
      if (ate <= agora) proximaMarca.delete(resumo);
  }
  proximaMarca.set(link.tokenResumo, agora + INTERVALO_DO_USO_MS);
  try {
    await emEscritaDoPortal((cx) =>
      marcarUsoDoLinkNaLeitura(cx, link.linkId, link.tokenResumo),
    );
  } catch (e) {
    proximaMarca.set(link.tokenResumo, agora + ESPERA_APOS_FALHA_MS);
    registrarFalha("uso-do-link", e);
  }
}

/** Só para teste: esquece as marcas de uso já feitas. */
export function esquecerUsoParaTeste(): void {
  proximaMarca.clear();
  usoVarridoEm = 0;
}

/** Só para teste: esquece os links já vistos (todo token volta a passar pela triagem). */
export function esquecerLinksVistosParaTeste(): void {
  linksVistos.clear();
}

export function comLink(nome: string, leitura: Leitura): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    let lido: ContextoDoLink | undefined;
    try {
      antesDoBanco(req, res);
      await exigirPonte(consultaDeTriagem); // 2º parecer, achado 6: antes do token (o mesmo 404 para qualquer token)
      const token = tokenDo(req);
      exigirFormatoDoToken(req, token);
      await triarToken(req, token); // 2º parecer, achado 1: token inventado morre aqui, sem transação
      const corpo = await emLeituraDoPortal(async (cx) => {
        const link = await linkDaRequisicao(req, cx, token);
        const r = await leitura(cx, link, req);
        lido = link;
        return r;
      });
      res.json(corpo);
    } catch (e) {
      responderErro(res, e, nome);
      return;
    }
    if (lido) await marcarUsoDaLeitura(lido); // depois da resposta: nunca derruba nem atrasa a leitura
  };
}

export type Envio = (
  req: Request,
  abrirLink: (cx: Pick<PoolClient, "query">) => Promise<ContextoDoLink>,
) => Promise<{ status: number; corpo: unknown }>;

export function comEnvio(nome: string, envio: Envio): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      antesDoBanco(req, res);
      exigirEscritaDoPortal(env.TENANT_SCHEMA); // NP-7: antes de qualquer SQL
      await exigirPonte(consultaDeTriagem);
      const token = tokenDo(req);
      exigirFormatoDoToken(req, token);
      await triarToken(req, token);
      const r = await envio(req, async (cx) => {
        const link = await linkDaRequisicao(req, cx, token);
        if (limitadores().envioPorLink.excedeu(link.linkId)) {
          throw new ErroPortal("MUITAS_REQUISICOES", 600);
        }
        return link;
      });
      res.status(r.status).json(r.corpo);
    } catch (e) {
      responderErro(res, e, nome);
    }
  };
}
