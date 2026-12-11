/**
 * Cache curto (60 s) do CUBO de Vendas (E4, Parte A, 21/11/2026; decisão do Hamilton).
 *
 * Ligar Curva ABC, ligar Comparar, mudar a ordenação ou o modo NÃO muda o que vai ao banco — só a análise sobre as
 * linhas. Sem cache, cada uma dessas trocas refazia a consulta (0,5–0,7 s). Mesmo desenho do `lembrar` do BI (60 s por
 * chave; consultas simultâneas iguais dividem a mesma), com teto próprio medido em LINHAS, porque aqui uma entrada pode
 * ter dezenas de milhares delas (o `lembrar` limita por número de entradas, o que não serve a este resultado).
 *
 * A CHAVE tem tudo que muda o resultado do banco: tenant (schema/empresa), quem pede (usuário, perfil, modo pessoal) e a
 * espec que vai ao SQL (linhas, colunas, medidas, filtros — normalizada, `ErroDeEspec` nunca chega aqui). NÃO entra o que
 * só muda a análise (ABC, Comparar, ordenação, medida principal, modo): isso vem fora da espec e é recalculado sobre as
 * linhas em cache. Só resultado BOM fica guardado (erro/recusa lança e nunca entra). Quem lê recebe as linhas
 * congeladas por referência: ninguém as altera (`mapearLinhas` e a análise só leem).
 */
import type { Request } from "express";
import type { EspecCubo } from "./cuboVendas.espec";

export const CUBO_CACHE_MS = 60_000;
/** Entradas e linhas somadas que o cache aceita guardar (rede de segurança de memória). */
export const CUBO_CACHE_TETO = { entradas: 24, linhas: 150_000 } as const;
/** Resultado maior que isto nem entra (uma única entrada não pode devorar o orçamento). */
const LINHAS_MAX_POR_ENTRADA = 60_000;

interface Entrada<T> {
  ate: number;
  linhas: number;
  valor: T;
}
const cache = new Map<string, Entrada<unknown>>();
const emVoo = new Map<string, Promise<unknown>>();

/** Normaliza chaves do objeto (ordem não muda o SQL de filtro) e preserva a ordem de listas (linhas/colunas/medidas a mudam). */
function estavel(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(estavel);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, estavel(x)]),
    );
  return v;
}

/** Chave do cubo: tenant + quem pede + espec do SQL + o dia (o "hoje" do período vira à meia-noite). */
export function chaveDoCubo(req: Request, espec: EspecCubo): string {
  const u = (req.user ?? {}) as Record<string, unknown>;
  const d = new Date();
  const dia = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  return JSON.stringify([
    "cubo",
    u.schema ?? "",
    u.cnpj ?? u.empresaId ?? "",
    u.userId ?? "",
    u.role ?? "",
    (req as unknown as { escopoPessoal?: boolean }).escopoPessoal === true,
    estavel(espec),
    dia,
  ]);
}

function totalDeLinhas(): number {
  let n = 0;
  for (const e of cache.values()) n += e.linhas;
  return n;
}

function guardar(chave: string, valor: unknown, linhas: number): void {
  if (linhas > LINHAS_MAX_POR_ENTRADA) return;
  const agora = Date.now();
  for (const [k, e] of cache) if (e.ate <= agora) cache.delete(k);
  cache.delete(chave);
  while (
    cache.size >= CUBO_CACHE_TETO.entradas ||
    totalDeLinhas() + linhas > CUBO_CACHE_TETO.linhas
  ) {
    const mais_antiga = cache.keys().next().value as string | undefined;
    if (mais_antiga === undefined) break;
    cache.delete(mais_antiga);
  }
  cache.set(chave, { ate: agora + CUBO_CACHE_MS, linhas, valor });
}

/**
 * 60 s por chave; chamadas simultâneas iguais dividem a mesma consulta. `contar` diz quantas linhas o resultado pesa.
 * Se `obter` lançar, nada fica guardado e a falha segue para quem pediu.
 */
export async function lembrarCubo<T>(
  chave: string,
  obter: () => Promise<T>,
  contar: (v: T) => number,
): Promise<T> {
  const hit = cache.get(chave);
  if (hit && hit.ate > Date.now()) return hit.valor as T;
  let voo = emVoo.get(chave) as Promise<T> | undefined;
  if (!voo) {
    voo = obter().finally(() => emVoo.delete(chave));
    emVoo.set(chave, voo);
  }
  const valor = await voo;
  if (!cache.has(chave) || (cache.get(chave)?.ate ?? 0) <= Date.now())
    guardar(chave, valor, contar(valor));
  return valor;
}

/** Só para teste. */
export const zerarCacheDoCubo = (): void => {
  cache.clear();
  emVoo.clear();
};
export const estadoDoCacheDoCubo = () => ({
  entradas: cache.size,
  linhas: totalDeLinhas(),
});
