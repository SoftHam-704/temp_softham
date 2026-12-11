// ─── Cliente Storin (S3-compatível, SaveInCloud) do bucket `iris-corpus` ────────
// Portado do V1 (RepOne/backend/src/shared/corpus/storin.ts), adaptado pro V2:
//  · SDK carregado de forma PREGUIÇOSA via `import()` dinâmico — ESM/CJS-safe e
//    NUNCA derruba o boot: se o pacote faltar ou a nuvem oscilar, quem chama
//    (irisCorpus.ts) cai no fallback de disco.
//  · Config por .env (Hamilton preenche — hook bloqueia editar .env via Claude):
//      IRIS_CORPUS_BUCKET, IRIS_CORPUS_ENDPOINT, IRIS_CORPUS_REGION,
//      IRIS_CORPUS_ACCESS_KEY, IRIS_CORPUS_SECRET_KEY
//  · Este cliente é EXCLUSIVO do `iris-corpus`. NUNCA aponta pro `softham-corpus`
//    (bucket do V1 em produção — intocável). Segredos só no .env, nunca no git.
//
// ROBUSTEZ (ADR-0016, "Observação de robustez", 2026-07-11): as env vars são lidas
// de forma LAZY (dentro de env(), a cada chamada) — NÃO no topo do módulo. Assim,
// se este módulo for importado ANTES do dotenv carregar (script/worker/ordem de
// import), o `storinEnabled()` ainda enxerga as credenciais quando de fato usadas —
// mata na raiz o "fallback silencioso pro disco por ordem de import".

/** Lê as credenciais do ambiente NO MOMENTO DO USO (lazy — imune a ordem de import). */
function env() {
  return {
    endpoint: process.env.IRIS_CORPUS_ENDPOINT,
    region: process.env.IRIS_CORPUS_REGION || "us-east-1",
    bucket: process.env.IRIS_CORPUS_BUCKET,
    access: process.env.IRIS_CORPUS_ACCESS_KEY,
    secret: process.env.IRIS_CORPUS_SECRET_KEY,
  };
}

/** Só há Storin se as 4 credenciais + o bucket existirem no ambiente. A presença
    real do SDK é verificada no 1º get (import dinâmico); se faltar, o get lança e
    quem chama cai no disco — por isso este check é só de env (rápido, síncrono). */
export function storinEnabled(): boolean {
  const e = env();
  return !!(e.endpoint && e.bucket && e.access && e.secret);
}

export function corpusBucket(): string | undefined {
  return env().bucket;
}

let _mod: any | null = null;
let _client: any | null = null;
let _clientKey: string | null = null; // reconstrói o client se o alvo (endpoint/bucket/cred) mudar

async function client(): Promise<any> {
  const e = env();
  const key = `${e.endpoint}|${e.region}|${e.access}`;
  if (!_client || _clientKey !== key) {
    // import() dinâmico: funciona em ESM e CJS (tsx/node). Se o pacote não estiver
    // instalado, rejeita aqui e o chamador trata (fallback pro disco).
    _mod = _mod || (await import("@aws-sdk/client-s3"));
    _client = new _mod.S3Client({
      endpoint: e.endpoint,
      region: e.region,
      forcePathStyle: true,
      credentials: { accessKeyId: e.access!, secretAccessKey: e.secret! },
    });
    _clientKey = key;
  }
  return _client;
}

/** Lê o corpo textual (utf-8) de uma key do bucket. Lança se a key não existir ou
    a nuvem falhar — o chamador (irisCorpus.ts) captura e cai no fallback. */
export async function getText(key: string): Promise<string> {
  const c = await client();
  const obj = await c.send(
    new _mod.GetObjectCommand({ Bucket: env().bucket, Key: key }),
  );
  const s = (await obj.Body.transformToString("utf-8")) as string;
  return (s || "").trim();
}

/** Lê + faz parse de um JSON do bucket (ex.: manifest.json). */
export async function getJson<T = unknown>(key: string): Promise<T> {
  return JSON.parse(await getText(key)) as T;
}
