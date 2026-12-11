/**
 * PORTA SOMBRA — Fase 1: a costura mascarar → montar → varrer.
 *
 * É o único caminho por onde uma pergunta pode virar corpo de envio: primeiro
 * o mascarador, depois a montagem do corpo, depois a varredura sobre o corpo
 * FINAL. Se a varredura achar documento, não há corpo — `bloqueado_doc`, zero
 * envio. Falha FECHADA, ao contrário do resto da porta (que falha aberta):
 * na dúvida sobre documento, o que não sai é o pacote, nunca a resposta ao REP.
 *
 * As dependências são injetáveis SÓ para a prova negativa: o teste troca o
 * mascarador por identidade e a varredura por "sempre ok" e mostra que o
 * teste de integração enxerga a diferença. Em produção ninguém as troca.
 *
 * Fase 1: o corpo aqui é provisório (só a pergunta). O envelope real —
 * endpoint, modelo, dimensões — nasce na Fase 3 e passa por esta mesma costura.
 */
import { mascararDocumentos, type ResultadoDaMascara } from "./mascara";
import { varrerDocumento, type ResultadoDaVarredura } from "./varreDocumento";

export interface Dependencias {
  readonly mascarar: (texto: string) => ResultadoDaMascara;
  readonly varrer: (corpo: string) => ResultadoDaVarredura;
  readonly montar: (pergunta: string) => string;
}

export const DEPENDENCIAS_REAIS: Dependencias = {
  mascarar: mascararDocumentos,
  varrer: varrerDocumento,
  montar: (pergunta) => JSON.stringify({ pergunta }),
};

export type PreparoDoEnvio =
  | { readonly bloqueado_doc: false; readonly corpo: string; readonly n_mascaras: number }
  | { readonly bloqueado_doc: true; readonly n_mascaras: number };

export function prepararParaEnvio(
  pergunta: string,
  deps: Dependencias = DEPENDENCIAS_REAIS,
): PreparoDoEnvio {
  const m = deps.mascarar(pergunta);
  const corpo = deps.montar(m.texto);
  if (!deps.varrer(corpo).limpo) return { bloqueado_doc: true, n_mascaras: m.n_mascaras };
  return { bloqueado_doc: false, corpo, n_mascaras: m.n_mascaras };
}
