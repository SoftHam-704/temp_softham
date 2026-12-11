/**
 * AFIRMAÇÃO DE AUSÊNCIA NA NARRATIVA ("nenhum cliente…", "não há clientes…").
 *
 * Rede ampla e sem acento/caixa: uma ausência afirmada é a frase mais cara que
 * a IRIS escreve quando ninguém mediu. Puro.
 */
import { normalizar } from "./assuntos";

const AUSENCIA: RegExp[] = [
  // "nenhuma indústria bateu a meta" não é ausência de CLIENTES: exige o
  // substantivo de cliente/resultado perto de "nenhum" (medido em 27/10:
  // a versão solta rebaixou a resposta de meta, que não tinha nada de errado).
  /\bnenhum[a]?s?\b(?:\s+\w+){0,3}?\s+(?:clientes?|compradores?|lojas?|redes?|resultados?|ocorrencias?|registros?)\b/u,
  /\bninguem\b/u,
  /\bzero\s+(?:clientes?|resultados?|ocorrencias?)/u,
  /\bsem\s+(?:nenhum\s+)?(?:clientes?|resultados?|ocorrencias?)\b/u,
  /\bnao\s+(?:tenho|ha|existem?|encontrei|identifiquei|achei|localizei|vejo|encontramos|identificamos|foram\s+encontrad\w+|foi\s+encontrad\w+)\b.{0,60}\b(?:clientes?|resultados?|ocorrencias?|casos?)\b/u,
  /\bnao\s+(?:ha|tem|existe|existem)\s+(?:cliente|clientes|ninguem)/u,
];

export function afirmaAusencia(texto: string): boolean {
  const n = normalizar(texto);
  return AUSENCIA.some((re) => re.test(n));
}
