/** Complementos de apresentação da casca (não fazem parte do contrato do motor). */
import type { Descoberta, LenteId, Resposta } from "../engine/types";

/** Nome de cada lente em português. O id nunca aparece na tela. */
export const LENTE_NOME: Record<LenteId, string> = {
  comparacao_justa: "Comparação justa",
  quem_explica: "Quem explica a variação",
  dependencia: "Dependência",
  encolhendo_em_silencio: "Encolhendo em silêncio",
  largou_marcas: "Largou marcas",
  relogio_de_recompra: "Relógio de recompra",
  oportunidade: "Oportunidade",
  conquista: "Conquista",
  qualidade_do_dado: "Qualidade do dado",
};

/** Estado da consulta que a casca precisa desenhar. */
export type EstadoTela = "carregando" | "pronto" | "erro";

export type Confianca = Resposta["confianca"];
export type Tom = Descoberta["tom"];
