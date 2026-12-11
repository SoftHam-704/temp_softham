import dotenv from "dotenv";
import path from "path";

/**
 * Carrega env em 2 camadas. ORDEM IMPORTA: dotenv não sobrescreve chave já presente
 * em process.env, e `dados/.env` (compartilhado com o backend V1) também define
 * PORT=3001 — então o `.env` deste serviço tem que ser lido PRIMEIRO pra vencer.
 *  1. `backend/.env` (o que é específico deste serviço — PORT, TENANT_SCHEMA).
 *  2. `dados/.env` (fonte ÚNICA de segredos do V2 — DB_ e JWT_; nunca duplicar/commitar aqui).
 */
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../dados/.env") });
/**
 * 3. `<raiz-do-produto>/.env` — é ONDE O SERVIDOR guarda (`/home/jelastic/ROOT/repone/.env`,
 *    padrão da frota). Em produção `__dirname` é `backend/dist/config`, então `../../..`
 *    cai na raiz do produto. Sem esta camada o backend sobe e MORRE com "variáveis
 *    obrigatórias ausentes" — as duas de cima só existem no ambiente local.
 */
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const REQUIRED = [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "JWT_SECRET",
  "TENANT_SCHEMA",
  "MASTER_DB_NAME",
  "MASTER_DB_USER",
  "MASTER_DB_PASSWORD",
] as const;

function readEnv() {
  const missing = REQUIRED.filter(
    (key) => !process.env[key] || process.env[key] === "",
  );
  if (missing.length > 0) {
    // Falha CEDO — casca fina não sobe pela metade.
    console.error(
      "❌ [env] Variáveis obrigatórias ausentes:",
      missing.join(", "),
    );
    console.error(
      "   Verifique dados/.env (segredos) e backend/.env (PORT/TENANT_SCHEMA).",
    );
    process.exit(1);
  }

  return {
    PORT: Number(process.env.PORT) || 3002,
    NODE_ENV: process.env.NODE_ENV || "development",
    DB_HOST: process.env.DB_HOST!,
    DB_PORT: Number(process.env.DB_PORT),
    DB_NAME: process.env.DB_NAME!,
    DB_USER: process.env.DB_USER!,
    DB_PASSWORD: process.env.DB_PASSWORD!,
    JWT_SECRET: process.env.JWT_SECRET!,
    // Expiração do token (já existe em dados/.env; default defensivo se um dia faltar).
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "24h",
    // Schema do tenant do laboratório local (porteiro 2). Em produção futura, o V2
    // resolve o schema por requisição (multi-tenant); a casca fina fixa 1 tenant.
    TENANT_SCHEMA: process.env.TENANT_SCHEMA!,
    /* PORTEIRO EXCLUSIVO DO V2 — `salesmasters_master.public.representacao`.
     * Banco DIFERENTE do tenant, por isso pool próprio (ver config/db.ts).
     * Até 2026-08-23 o V2 resolvia o tenant no `public` do próprio banco,
     * por não existir porteiro dele. */
    MASTER_DB_NAME: process.env.MASTER_DB_NAME!,
    MASTER_DB_USER: process.env.MASTER_DB_USER!,
    MASTER_DB_PASSWORD: process.env.MASTER_DB_PASSWORD!,
    /* 🔴 HOST/PORT DO MASTER — declarados e IGNORADOS até 2026-09-14.
       O `.env` trazia `MASTER_DB_HOST` e `MASTER_DB_PORT`, e o `db.ts` conectava
       o pool do master com `env.DB_HOST` (o host do TENANT). Hoje não muda nada:
       os dois bancos moram na mesma máquina e os valores são idênticos. Mas quem
       apontasse o master para outro host acharia que configurou — e o pool
       continuaria indo para o lugar errado, em silêncio.

       O fallback é EXPLÍCITO de propósito: mesma máquina é o caso comum, e
       obrigar a declarar duas vezes convida ao esquecimento. O que não pode é o
       valor declarado ser ignorado. */
    MASTER_DB_HOST: process.env.MASTER_DB_HOST || process.env.DB_HOST!,
    MASTER_DB_PORT: Number(process.env.MASTER_DB_PORT || process.env.DB_PORT),
    // Lista configurável de `usuario` (lowercase) com role superadmin — NUNCA por
    // substring solta (herança ruim #3 do V1: "nome contém hamilton"). Default só
    // cobre o lab; produção define via env quando o control-plane V2 nascer.
    SUPERADMIN_USERS: (process.env.SUPERADMIN_USERS || "hamilton")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    // Superadmin por CÓDIGO do usuário (`user_nomes.codigo`) — a flag MAIS explícita
    // possível sem DDL: imune a `usuario` NULL (caso real do lab: o registro do
    // Hamilton tem `usuario` vazio, então a lista por nome nunca casa), a homônimos
    // e a troca de nome. Vazio por padrão: conceder superadmin é decisão de Hamilton
    // (gate da Fase 1 — "como representar role no schema"). Ex.: SUPERADMIN_CODES=6
    SUPERADMIN_CODES: (process.env.SUPERADMIN_CODES || "")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0),
  };
}

export const env = readEnv();
export type Env = ReturnType<typeof readEnv>;
