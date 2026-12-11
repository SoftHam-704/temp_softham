/**
 * IDEMPOTÊNCIA das gravações em lote (FIN item 3, 03/11/2026).
 *
 * O cliente manda uma chave por tentativa de gravar (`chave_idempotencia`). Repetir a MESMA chave com o MESMO corpo
 * (duplo clique, reenvio por rede instável, F5) devolve o resultado da primeira vez e NÃO grava de novo; chave igual
 * com corpo diferente é recusada (409). Se a primeira ainda está em andamento, a repetição espera por ela.
 *
 * LIMITE HONESTO (a validar pelo Hamilton): a memória é DO PROCESSO. Vale para duplo clique e reenvio com o servidor
 * de pé, mas se o processo reiniciar entre a gravação e o reenvio a chave é esquecida. Idempotência durável exige uma
 * tabela (DDL), que esta missão não pode criar; proposta no relatório. Só sucesso é lembrado: falha deixa tentar de novo.
 */
import { createHash } from "node:crypto";

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CHAVES = 2000;

type Entrada = {
  hash: string;
  expira: number;
  pronto: Promise<unknown>;
};
const memoria = new Map<string, Entrada>();

export const chaveValida = (c: unknown): c is string =>
  typeof c === "string" && /^[A-Za-z0-9_-]{8,100}$/.test(c);

export const hashDoCorpo = (corpo: unknown) =>
  createHash("sha256").update(JSON.stringify(corpo)).digest("hex");

function limpar(agora: number) {
  for (const [k, e] of memoria) if (e.expira <= agora) memoria.delete(k);
  while (memoria.size >= MAX_CHAVES) {
    const mais_antiga = memoria.keys().next().value;
    if (mais_antiga === undefined) break;
    memoria.delete(mais_antiga);
  }
}

export class ChaveEmConflito extends Error {}

/**
 * Executa `fn` uma única vez por (escopo + chave). `repetido` = true quando devolveu o resultado de uma execução anterior.
 * `escopo` deve incluir rota e usuário (uma chave de um usuário nunca colide com a de outro).
 */
export async function executarUmaVez<T>(
  escopo: string,
  chave: string,
  hash: string,
  fn: () => Promise<T>,
  agora = Date.now(),
): Promise<{ resultado: T; repetido: boolean }> {
  const k = `${escopo}|${chave}`;
  const existente = memoria.get(k);
  if (existente && existente.expira > agora) {
    if (existente.hash !== hash)
      throw new ChaveEmConflito(
        "Esta chave de envio já foi usada com outros dados. Recarregue a tela e tente de novo.",
      );
    return { resultado: (await existente.pronto) as T, repetido: true };
  }
  limpar(agora);
  const pronto = fn();
  memoria.set(k, { hash, expira: agora + TTL_MS, pronto });
  try {
    return { resultado: await pronto, repetido: false };
  } catch (e) {
    memoria.delete(k); // falhou: nada foi gravado, pode tentar de novo
    throw e;
  }
}

/** só para testes */
export const _limparIdempotencia = () => memoria.clear();
