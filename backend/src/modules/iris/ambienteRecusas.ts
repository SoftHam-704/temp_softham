/**
 * Recusas dos construtores de objeto da IRIS — o `return null` deixa de ser mudo.
 *
 * Por que existe: quando um bloco do painel não aparece ("2 de 6 vazios"), só havia hipótese — o construtor
 * devolvia `null` sem dizer QUAL guarda recusou nem POR QUÊ. Agora cada recusa vira UMA linha de log e um contador,
 * com o motivo classificado:
 *
 *   · `payload_inesperado` — a tool entregou uma forma que o construtor não reconhece. É defeito de CONTRATO e é o que
 *     se procura: sai como `warn`.
 *   · `fora_do_escopo`     — o dado é de outro tipo de resposta (ex.: retorno em lote, outro escopo de tool). Esperado.
 *   · `vazio_legitimo`     — a pergunta foi respondida e não há o que desenhar (ex.: ninguém cadastrou a meta). Esperado.
 *
 * REGRA DE PRIVACIDADE: o log leva só a FORMA do payload (nomes de campo e o tipo de cada um), NUNCA valores — um
 * `cliente.nome` ou um valor em reais não pode ir parar no log.
 *
 * O comportamento dos construtores NÃO muda: quem recusava continua devolvendo `null`, pelas mesmas condições.
 */

export type TipoRecusa =
  "payload_inesperado" | "fora_do_escopo" | "vazio_legitimo";

const contagem = new Map<string, number>();

/** A forma de um valor: `{ campo: "tipo" }` — nunca o conteúdo. Rasa de propósito (um nível). */
export function formaDe(v: unknown): unknown {
  if (v === null) return "null";
  if (Array.isArray(v)) return `array[${v.length}]`;
  if (typeof v !== "object") return typeof v;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    out[k] =
      x === null ? "null" : Array.isArray(x) ? `array[${x.length}]` : typeof x;
  }
  return out;
}

/**
 * Registra a recusa e devolve `null` (para ser usada como `return recusar(...)`).
 * `detalhe` deve conter só forma/tipos — passe pelo `formaDe` qualquer objeto vindo da tool.
 */
export function recusar(
  construtor: string,
  guarda: string,
  tipo: TipoRecusa,
  detalhe?: Record<string, unknown>,
): null {
  const chave = `${construtor}.${guarda}`;
  contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
  const linha =
    `[IRIS-OBJETO] ${construtor} recusou: guarda=${guarda} tipo=${tipo}` +
    (detalhe ? ` forma=${JSON.stringify(detalhe)}` : "");
  if (tipo === "payload_inesperado") console.warn(linha);
  else console.info(linha);
  return null;
}

/** Recusas desde o início do processo, por `construtor.guarda`. */
export function recusasAcumuladas(): Record<string, number> {
  return Object.fromEntries(contagem);
}

/** Só para testes. */
export function zerarRecusas(): void {
  contagem.clear();
}
