import { CONSTANTES_DO_DICIONARIO } from "./constantes";
import type { EntradaDoDicionario, TextoDoDicionario } from "./tipos";

/** `{NOME}` em maiúsculas, dígitos e sublinhado. */
export const PADRAO_DE_MARCADOR = /\{([A-Z][A-Z0-9_]*)\}/g;

/** Número no jeito da casa (pt-BR): 180 → "180", 1,5 → "1,5", 2000 → "2.000". */
export const numeroPtBr = (n: number): string =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: 4 });

/** Os marcadores `{NOME}` que o texto traz, sem repetição. */
export const marcadoresDe = (texto: string): string[] => [
  ...new Set([...texto.matchAll(PADRAO_DE_MARCADOR)].map((m) => m[1]!)),
];

/**
 * Preenche cada `{NOME}` com a constante real. Marcador sem constante LANÇA: um texto com chave aberta nunca chega à tela
 * (o teste do dicionário pega antes).
 */
export function resolverTexto(
  texto: string,
  constantes: Readonly<Record<string, number>> = CONSTANTES_DO_DICIONARIO,
): string {
  return texto.replace(PADRAO_DE_MARCADOR, (_, nome: string) => {
    const v = constantes[nome];
    if (v === undefined) throw new Error(`Marcador sem constante no dicionário: {${nome}}`);
    return numeroPtBr(v);
  });
}

/** Os textos que o usuário lê (o que NÃO é interno), em ordem. `origem` e `pendencias` ficam de fora de propósito. */
export function textosVisiveis(e: Pick<TextoDoDicionario, keyof TextoDoDicionario>): string[] {
  return [
    e.titulo,
    e.oQueMostra,
    ...e.comoLer,
    ...e.colunas.flatMap((c) => [c.nome, c.significado]),
    ...e.medidas,
    ...e.cuidados,
  ];
}

/** A entrada pronta para a tela: marcadores preenchidos, sem os campos internos. */
export function resolverEntrada(
  e: EntradaDoDicionario,
  constantes: Readonly<Record<string, number>> = CONSTANTES_DO_DICIONARIO,
): TextoDoDicionario {
  const r = (t: string) => resolverTexto(t, constantes);
  return {
    id: e.id,
    aba: e.aba,
    tipo: e.tipo,
    titulo: r(e.titulo),
    oQueMostra: r(e.oQueMostra),
    comoLer: e.comoLer.map(r),
    colunas: e.colunas.map((c) => ({ nome: r(c.nome), significado: r(c.significado) })),
    medidas: e.medidas.map(r),
    cuidados: e.cuidados.map(r),
  };
}
