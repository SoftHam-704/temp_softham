/**
 * Link assinado RepOne → Customers (PartsCRM): como alguém do RepOne ENTRA no CRM sem senha própria.
 *
 * CONTRATO (decidido com Hamilton em 21/10/2026; o primeiro gestor da RO é o Rodrigo Odon):
 *   · o RepOne EMITE, para um usuário já logado e com sessão ativa, um token JWS compacto assinado em Ed25519 (`alg: "EdDSA"`);
 *     a chave PRIVADA só existe no servidor do RepOne; o Customers só tem a PÚBLICA e só consegue VERIFICAR;
 *   · o token vive no máximo 60 s e é de USO ÚNICO (`jti`): o Customers grava o `jti` ao consumir e recusa o segundo uso;
 *   · o token vai no FRAGMENTO da URL (`/entrar#t=…`), que o navegador não manda ao servidor nem para logs nem para o Referer;
 *   · o token carrega só ids: `sub` = id da pessoa no RepOne (`user_nomes.codigo`, é o `id_repone` no Customers) e `emp` = CNPJ da
 *     empresa (14 dígitos, é a chave do tenant em `tenants_crm`). Nada de nome, e-mail, papel nem senha;
 *   · o papel do RepOne NÃO vira nível de acesso no Customers (medido: 7 de 11 usuários da RO têm `master`): quem entra é a pessoa
 *     que o gestor do Customers liberou (`ativo`), com o nível que lá foi dado.
 *
 * `verificarLink` é a implementação de REFERÊNCIA do que o Customers precisa fazer (e é o que os testes cobrem); o Customers a
 * reimplementa do lado dele seguindo as MESMAS regras. Sem dependência externa: só `node:crypto`.
 */
import {
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

export const ISSUER = "repone-v2";
export const AUDIENCE = "partscrm";
/** Audiência do BI (produto `repone-bi`): mesmo contrato, outro destinatário — um token de uma audiência não vale na outra. */
export const AUDIENCIA_BI = "repone-bi";
export const VERSAO = 1;
/** Vida máxima de um link, em segundos. O emissor usa menos (`VALIDADE_PADRAO_S`); o verificador RECUSA mais que isto. */
export const VALIDADE_MAXIMA_S = 60;
export const VALIDADE_PADRAO_S = 45;
/** Tolerância de relógio entre os dois servidores, em segundos (só para `nbf`/`iat` no futuro). */
export const TOLERANCIA_RELOGIO_S = 5;

export interface LinkClaims {
  iss: string;
  aud: string;
  sub: string;
  emp: string;
  iat: number;
  nbf: number;
  exp: number;
  jti: string;
  v: number;
}

const b64u = (b: Buffer | string): string =>
  Buffer.from(b).toString("base64url");
const lerB64u = (s: string): Buffer => Buffer.from(s, "base64url");

/** Aceita PEM (texto) ou o PEM em base64 (como fica numa linha de .env). */
export function lerChavePrivada(bruto: string): KeyObject {
  const t = bruto.trim();
  const pem = t.includes("BEGIN")
    ? t
    : Buffer.from(t, "base64").toString("utf8");
  return createPrivateKey(pem);
}
export function lerChavePublica(bruto: string): KeyObject {
  const t = bruto.trim();
  const pem = t.includes("BEGIN")
    ? t
    : Buffer.from(t, "base64").toString("utf8");
  return createPublicKey(pem);
}

export interface Emitido {
  token: string;
  jti: string;
  exp: number;
}

export function emitirLink(
  chavePrivada: KeyObject,
  kid: string,
  sub: string,
  emp: string,
  agoraS: number = Math.floor(Date.now() / 1000),
  validadeS: number = VALIDADE_PADRAO_S,
  audiencia: string = AUDIENCE,
): Emitido {
  if (!/^\d{1,18}$/.test(sub))
    throw new Error("sub deve ser o id numérico da pessoa");
  if (!/^\d{14}$/.test(emp))
    throw new Error("emp deve ser o CNPJ com 14 dígitos");
  if (!(validadeS > 0 && validadeS <= VALIDADE_MAXIMA_S))
    throw new Error(`validade deve estar entre 1 e ${VALIDADE_MAXIMA_S} s`);
  const jti = randomUUID();
  const claims: LinkClaims = {
    iss: ISSUER,
    aud: audiencia,
    sub,
    emp,
    iat: agoraS,
    nbf: agoraS,
    exp: agoraS + validadeS,
    jti,
    v: VERSAO,
  };
  const cab = b64u(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid }));
  const corpo = b64u(JSON.stringify(claims));
  const assinatura = sign(null, Buffer.from(`${cab}.${corpo}`), chavePrivada);
  return { token: `${cab}.${corpo}.${b64u(assinatura)}`, jti, exp: claims.exp };
}

export type MotivoRecusa =
  | "formato"
  | "algoritmo"
  | "chave_desconhecida"
  | "assinatura"
  | "emissor"
  | "audiencia"
  | "versao"
  | "campos"
  | "validade"
  | "expirado"
  | "ainda_nao_valido";

export type Verificacao =
  { ok: true; claims: LinkClaims } | { ok: false; motivo: MotivoRecusa };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Regras que o CUSTOMERS aplica, nesta ordem. `jti` já usado NÃO é checado aqui (exige o banco do Customers): é o passo seguinte
 * dele — inserir o `jti` numa tabela com chave única e recusar se já existir, de forma atômica.
 */
export function verificarLink(
  token: string,
  chavesPublicas: Record<string, KeyObject>,
  agoraS: number = Math.floor(Date.now() / 1000),
  audiencia: string = AUDIENCE,
): Verificacao {
  if (typeof token !== "string" || token.length > 2048)
    return { ok: false, motivo: "formato" };
  const partes = token.split(".");
  if (partes.length !== 3 || partes.some((p) => !/^[A-Za-z0-9_-]+$/.test(p)))
    return { ok: false, motivo: "formato" };
  let cab: { alg?: unknown; typ?: unknown; kid?: unknown };
  let claims: Partial<LinkClaims>;
  try {
    cab = JSON.parse(lerB64u(partes[0]).toString("utf8"));
    claims = JSON.parse(lerB64u(partes[1]).toString("utf8"));
  } catch {
    return { ok: false, motivo: "formato" };
  }
  // só EdDSA: nunca "none", nunca HS256 (um segredo compartilhado deixaria o Customers EMITIR links)
  if (cab.alg !== "EdDSA") return { ok: false, motivo: "algoritmo" };
  const chave =
    typeof cab.kid === "string" ? chavesPublicas[cab.kid] : undefined;
  if (!chave) return { ok: false, motivo: "chave_desconhecida" };
  let assinaturaOk = false;
  try {
    assinaturaOk = verify(
      null,
      Buffer.from(`${partes[0]}.${partes[1]}`),
      chave,
      lerB64u(partes[2]),
    );
  } catch {
    assinaturaOk = false;
  }
  if (!assinaturaOk) return { ok: false, motivo: "assinatura" };

  if (claims.iss !== ISSUER) return { ok: false, motivo: "emissor" };
  if (claims.aud !== audiencia) return { ok: false, motivo: "audiencia" };
  if (claims.v !== VERSAO) return { ok: false, motivo: "versao" };
  const { sub, emp, iat, nbf, exp, jti } = claims;
  if (
    typeof sub !== "string" ||
    !/^\d{1,18}$/.test(sub) ||
    typeof emp !== "string" ||
    !/^\d{14}$/.test(emp) ||
    typeof jti !== "string" ||
    !UUID.test(jti) ||
    !Number.isInteger(iat) ||
    !Number.isInteger(nbf) ||
    !Number.isInteger(exp)
  )
    return { ok: false, motivo: "campos" };
  const i = iat as number,
    n = nbf as number,
    e = exp as number;
  if (e - i <= 0 || e - i > VALIDADE_MAXIMA_S)
    return { ok: false, motivo: "validade" };
  if (agoraS >= e) return { ok: false, motivo: "expirado" };
  if (Math.max(i, n) > agoraS + TOLERANCIA_RELOGIO_S)
    return { ok: false, motivo: "ainda_nao_valido" };
  return { ok: true, claims: claims as LinkClaims };
}
