/**
 * Consulta de CNPJ com cascata de 3 serviços públicos — porta a lógica do V1
 * (`RepOne/backend/src/modules/auxiliary/auxiliary.routes.ts:209-257`):
 * BrasilAPI → ReceitaWS → cnpj.ws. Extraída pra `shared/` (em vez de morar no
 * controller do módulo `aux`) porque o plano prevê reuso — o form de
 * Cliente/Indústria já chama `/aux/cnpj/:cnpj` no frontend, e qualquer CRUD
 * novo com campo CNPJ (regra do CLAUDE.md — CNPJ é sempre o 1º campo, com
 * pesquisa na Receita) vai precisar da mesma cascata.
 *
 * DECISÃO (não coberta pela spec, sinalizada pra revisão): o V1 só aplicava
 * timeout de 8s nos fallbacks 2 e 3 — a 1ª tentativa (BrasilAPI) usava
 * `fetch` puro, sem AbortController, podendo pendurar indefinidamente se o
 * serviço não responder nem falhar. Aqui as 3 tentativas usam o MESMO timeout
 * de 8s (via AbortController) — fecha esse buraco sem mudar o comportamento
 * observável em caso de sucesso/erro HTTP normal.
 */

/**
 * Validação de dígito verificador — porte do mesmo algoritmo do frontend
 * (`frontend/src/lib/br-format.ts:isValidCNPJ`), pra manter os dois lados
 * coerentes. Nasceu na missão dos 5 catálogos (correção nº5 do Rito,
 * `transportadora.tra_cgc`): o V1 aceitava qualquer string ali, sem
 * validação nenhuma. Aceita string mascarada ou só dígitos.
 */
export function isValidCNPJ(v: string): boolean {
  const cnpj = v.replace(/\D/g, "");
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1+$/.test(cnpj)) return false; // todos os dígitos iguais
  const calc = (base: string, weights: number[]) => {
    const sum = base
      .split("")
      .reduce((acc, n, i) => acc + Number(n) * weights[i], 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calc(cnpj.slice(0, 12), w1);
  const d2 = calc(cnpj.slice(0, 12) + d1, w2);
  return d1 === Number(cnpj[12]) && d2 === Number(cnpj[13]);
}

export interface CnpjInfo {
  cnpj: string;
  razao_social: string | null;
  nome_fantasia: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  email: string | null;
  data_inicio_atividade: string | null;
}

const TIMEOUT_MS = 8000;

/** GET com timeout — nunca deixa a requisição pendurada. `null` em qualquer falha (rede, timeout, abort). */
async function getComTimeout(url: string): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function fromBrasilApi(cnpj: string, d: any): CnpjInfo {
  return {
    cnpj,
    razao_social: d.razao_social ?? null,
    nome_fantasia: d.nome_fantasia ?? null,
    logradouro: d.logradouro ?? null,
    numero: d.numero ?? null,
    complemento: d.complemento ?? null,
    bairro: d.bairro ?? null,
    municipio: d.municipio ?? null,
    uf: d.uf ?? null,
    cep: d.cep ? String(d.cep).replace(/\D/g, "") : null,
    email: d.email ?? null,
    data_inicio_atividade: d.data_inicio_atividade ?? null,
  };
}

function fromReceitaWs(cnpj: string, d: any): CnpjInfo {
  return {
    cnpj,
    razao_social: d.nome ?? null,
    nome_fantasia: d.fantasia ?? null,
    logradouro: d.logradouro ?? null,
    numero: d.numero ?? null,
    complemento: d.complemento ?? null,
    bairro: d.bairro ?? null,
    municipio: d.municipio ?? null,
    uf: d.uf ?? null,
    cep: d.cep ? String(d.cep).replace(/\D/g, "") : null,
    email: d.email ?? null,
    data_inicio_atividade: d.abertura ?? null,
  };
}

function fromCnpjWs(cnpj: string, d: any): CnpjInfo {
  const est = d.estabelecimento || {};
  return {
    cnpj,
    razao_social: d.razao_social ?? null,
    nome_fantasia: d.nome_fantasia ?? est.nome_fantasia ?? null,
    logradouro: est.logradouro ?? null,
    numero: est.numero ?? null,
    complemento: est.complemento ?? null,
    bairro: est.bairro ?? null,
    municipio: est.cidade?.nome ?? null,
    uf: est.estado?.sigla ?? null,
    cep: est.cep ? String(est.cep).replace(/\D/g, "") : null,
    email: est.email ?? null,
    data_inicio_atividade: d.data_inicio_atividade ?? null,
  };
}

/**
 * Consulta os 3 serviços em cascata (para no 1º que responder OK). `null`
 * quando os 3 falharem — o controller decide a mensagem/status HTTP.
 */
export async function consultarCnpj(
  cnpjDigits: string,
): Promise<CnpjInfo | null> {
  // 1) BrasilAPI
  const brasilApi = await getComTimeout(
    `https://brasilapi.com.br/api/cnpj/v1/${cnpjDigits}`,
  );
  if (brasilApi?.ok) {
    const d = await brasilApi.json();
    return fromBrasilApi(cnpjDigits, d);
  }

  // 2) ReceitaWS
  const receitaWs = await getComTimeout(
    `https://receitaws.com.br/v1/cnpj/${cnpjDigits}`,
  );
  if (receitaWs?.ok) {
    const d: any = await receitaWs.json();
    if (d.status !== "ERROR") return fromReceitaWs(cnpjDigits, d);
  }

  // 3) cnpj.ws
  const cnpjWs = await getComTimeout(
    `https://publica.cnpj.ws/cnpj/${cnpjDigits}`,
  );
  if (cnpjWs?.ok) {
    const d = await cnpjWs.json();
    return fromCnpjWs(cnpjDigits, d);
  }

  return null;
}
