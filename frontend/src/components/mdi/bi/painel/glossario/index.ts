import type { LenteId } from "../engine/types";
import dados from "./dicionario.json";
import { expandirRegras } from "./regras";
import { resolverEntrada } from "./resolver";
import type { EntradaDoDicionario, TextoDoDicionario } from "./tipos";

export type { EntradaDoDicionario, TextoDoDicionario } from "./tipos";

/** O dicionário inteiro, tipado (o JSON é a fonte do texto; os números saem do código). */
export const DICIONARIO: ReadonlyArray<EntradaDoDicionario> = (dados as EntradaDoDicionario[]).map(
  (e) => ({
    ...e,
    medidas: e.medidas.map(expandirRegras),
  }),
);

const POR_ID = new Map(DICIONARIO.map((e) => [e.id, e]));

/** A entrada crua (com `origem`/`pendencias`, para teste e manutenção). Nunca vai à tela. */
export const entradaBruta = (id: string): EntradaDoDicionario | undefined => POR_ID.get(id);

const CACHE = new Map<string, TextoDoDicionario>();

/** O texto do ⓘ de um id, com os números preenchidos pelas constantes do código. Sem entrada: `undefined`. */
export function textoDoDicionario(id: string | null | undefined): TextoDoDicionario | undefined {
  if (!id) return undefined;
  const pronto = CACHE.get(id);
  if (pronto) return pronto;
  const e = POR_ID.get(id);
  if (!e) return undefined;
  const r = resolverEntrada(e);
  CACHE.set(id, r);
  return r;
}

/** A entrada de cada lente de descoberta (as demais lentes caem na entrada genérica `visao_geral.descoberta_N`). */
const ENTRADA_DA_LENTE: Partial<Record<LenteId, string>> = {
  comparacao_justa: "descoberta.comparacao_justa",
  quem_explica: "descoberta.quem_explica",
  dependencia: "descoberta.dependencia",
  largou_marcas: "descoberta.largou_marcas",
  encolhendo_em_silencio: "clientes.encolhendo_em_silencio",
  relogio_de_recompra: "clientes.relogio_de_recompra",
};

const GENERICA_DA_DESCOBERTA = "visao_geral.descoberta_N";
const PADRAO_DESCOBERTA_N = /^[a-z_]+\.descoberta_\d+$/;

/**
 * O id do dicionário de um cartão da rotina. Cartão que nasce de uma descoberta (`d.lente`) mapeia pela LENTE (o id
 * `descoberta_N` é só a ordem); depois vale o id exato; depois o molde `descoberta_N`. Sem entrada: `undefined` (o ⓘ atual
 * continua).
 */
export function idDoDicionarioDoCartao(c: {
  id: string;
  descoberta?: { lente: LenteId } | undefined;
}): string | undefined {
  const lente = c.descoberta ? ENTRADA_DA_LENTE[c.descoberta.lente] : undefined;
  if (lente && POR_ID.has(lente)) return lente;
  if (POR_ID.has(c.id)) return c.id;
  if (PADRAO_DESCOBERTA_N.test(c.id) || c.descoberta) return GENERICA_DA_DESCOBERTA;
  return undefined;
}
