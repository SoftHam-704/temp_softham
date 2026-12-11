/**
 * A GUARDA DE MEDIÇÃO — o selo de fato só vale para o que uma ferramenta MEDIU.
 *
 * Decide, de forma pura, o que fazer com o turno depois que o laço terminou:
 *   ok                              segue como hoje;
 *   reexecutar-com-cardapio-cheio   uma (e só uma) nova rodada com a medidora
 *                                   no cardápio;
 *   nao-mediu                       saída fixa, sem selo de fato, sem cartões;
 *   sem-selo                        texto INTACTO, sem selo de fato, com uma
 *                                   linha neutra de rodapé.
 *
 * `IRIS_GUARDA_MEDICAO=off` desliga TUDO (rollback e prova negativa).
 */
import {
  ASSUNTOS,
  assuntoDaPergunta,
  medeAssunto,
  type Assunto,
} from "./assuntos";
import { afirmaAusencia } from "./ausencia";

export const LINHA_SEM_RISCO =
  "Esta resposta não usou a análise de risco de clientes.";

export const TEXTO_NAO_MEDIU = `Não consegui medir isso agora. Tente: "${ASSUNTOS.risco.sugestao}"`;

export type AcaoGuarda =
  "ok" | "reexecutar-com-cardapio-cheio" | "nao-mediu" | "sem-selo";

export interface EntradaGuarda {
  pergunta: string;
  ferramentasOferecidas: string[];
  ferramentasChamadas: string[];
  textoFinal: string;
  comSelo?: boolean;
  /** Já houve a reexecução desta pergunta? (no máximo UMA, sem laço) */
  jaReexecutou?: boolean;
}

export interface DecisaoGuarda {
  acao: AcaoGuarda;
  motivo: string;
  assunto: Assunto | null;
}

export function guardaLigada(): boolean {
  return (process.env.IRIS_GUARDA_MEDICAO ?? "").trim().toLowerCase() !== "off";
}

/** Ferramentas que NÃO contam como "ferramenta de dados chamada". */
const NAO_E_DADO = new Set(["registrar_lacuna"]);

/**
 * Pedido de esclarecimento legítimo: o texto termina em "?" e NÃO afirma nada
 * (sem número, sem ausência, no máximo uma frase curta antes da pergunta).
 * "Não tenho clientes assim, quer outro período?" é afirmação com "?" colado.
 */
export function ehEsclarecimento(texto: string): boolean {
  const t = texto.trim();
  if (!t.endsWith("?")) return false;
  if (afirmaAusencia(t) || /\d/.test(t)) return false;
  const sem = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/\b(?:tudo|todos|todas|ninguem|nenhum\w*|em dia|saudavel)\b/i.test(sem))
    return false;
  const frases = t.split(/(?<=[.!?])\s+/).filter(Boolean);
  const afirmativas = frases.filter((f) => !f.trim().endsWith("?"));
  /* Sem nenhuma afirmativa, ou uma só que é abertura de pergunta ("Para
     responder, preciso saber…"): qualquer outra afirmação colada ao "?" é
     afirmação, não esclarecimento. */
  const ABERTURA = /^(?:[\wÀ-ÿ]+,\s*)?(?:para|preciso|antes|so)\b/iu;
  return (
    afirmativas.length === 0 ||
    (afirmativas.length === 1 &&
      afirmativas[0].trim().length <= 90 &&
      ABERTURA.test(afirmativas[0].trim()))
  );
}

export function decidirGuarda(e: EntradaGuarda): DecisaoGuarda {
  const medidora = ASSUNTOS.risco.ferramenta;
  const oferecida = e.ferramentasOferecidas.includes(medidora);
  const mediu = e.ferramentasChamadas.some((t) => medeAssunto(t, "risco"));
  const dados = e.ferramentasChamadas.filter((t) => !NAO_E_DADO.has(t));

  /* O assunto vem SÓ da pergunta (alta precisão). Nada de adivinhar pelo texto
     da resposta: detectar ausência em texto livre é uma corrida sem fim, e o
     que a guarda protege é o SELO, não a prosa. Fora do assunto: nunca age. */
  const assunto = assuntoDaPergunta(e.pergunta);
  if (assunto !== "risco") {
    return { acao: "ok", motivo: "assunto sem medidora designada", assunto };
  }
  if (mediu) {
    return { acao: "ok", motivo: "ferramenta medidora chamada", assunto };
  }
  /* Outra ferramenta de DADOS respondeu: o texto fica INTACTO. Só se retira o
     selo de fato (e o carimbo "consultei o banco") e se acrescenta uma linha
     neutra: a resposta é dessa ferramenta, não da análise de risco. */
  if (dados.length > 0) {
    return {
      acao: "sem-selo",
      motivo: "outra ferramenta de dados respondeu; sem análise de risco",
      assunto,
    };
  }
  // Nenhuma ferramenta de dados: esclarecimento legítimo é preservado.
  if (ehEsclarecimento(e.textoFinal)) {
    return {
      acao: "ok",
      motivo: "esclarecimento preservado: nada foi afirmado",
      assunto,
    };
  }
  if (!oferecida && !e.jaReexecutou) {
    return {
      acao: "reexecutar-com-cardapio-cheio",
      motivo: "assunto de risco sem a ferramenta medidora no cardápio",
      assunto,
    };
  }
  return {
    acao: "nao-mediu",
    motivo: "assunto de risco sem ferramenta de dados chamada",
    assunto,
  };
}
