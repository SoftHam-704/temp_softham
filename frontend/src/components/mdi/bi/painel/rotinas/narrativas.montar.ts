/**
 * Montagem da faixa de narrativas de uma aba (F10). A fonte é injetada (banco em produção, dublê nos testes). Cada leitura
 * é ISOLADA: falha (ou estouro do orçamento) numa delas vira linha de log e só aquele detector some; a faixa nunca derruba
 * a aba. As leituras reaproveitam as consultas das próprias abas (mesmo SQL, mesmo resultado em memória na rodada).
 */
import type { FiltroGlobal } from "../filtros/tipos";
import { escopoDe } from "./escopo";
import { conferirNarrativa } from "./conferencia";
import {
  DETECTORES_DA_ABA,
  detectarConcentracao,
  detectarParticipacao,
  detectarPico,
  detectarSemComprar,
  detectarTicket,
  ordenarNarrativas,
  type ContextoDeNarrativa,
  type DetectorId,
} from "./narrativas";
import { janelasDe } from "./periodo";
import type { FonteDeRotinas, Narrativa, RotinaId } from "./tipos";

/** Tempo máximo que a rotina espera pela faixa: passou disso, a aba sai sem ela (nunca atrasa o resto). */
export const ORCAMENTO_DAS_NARRATIVAS_MS = 5_000;

function semIndustria(f: FiltroGlobal): FiltroGlobal {
  const resto = { ...f };
  delete resto.industria;
  return resto;
}

/** Roda uma leitura sem deixá-la derrubar a faixa: erro vira `null` e uma linha no log (sem valor nem nome). */
async function isolada<T>(nome: string, leitura: () => Promise<T>): Promise<T | null> {
  try {
    return await leitura();
  } catch (e) {
    console.warn(`[narrativas] leitura ${nome} falhou: ${e instanceof Error ? e.name : "erro"}`);
    return null;
  }
}

/** As narrativas da aba (já conferidas e ordenadas: atenção primeiro). Vazio = nada passou no piso. */
export async function montarNarrativas(
  id: RotinaId,
  fonte: FonteDeRotinas,
  filtro: FiltroGlobal,
  origem: string,
): Promise<Narrativa[]> {
  const detectores = DETECTORES_DA_ABA[id];
  if (!detectores?.length) return [];
  const k = await fonte.contexto();
  if (!k.ultimoDia) return [];
  const j = janelasDe(k.ultimoDia, k.hoje);
  const esc = escopoDe(filtro, j);
  if (esc.vazio) return [];
  const c: ContextoDeNarrativa = { esc, origem, dadosAte: j.rotulos.dadosAte };
  const quer = (d: DetectorId) => detectores.includes(d);
  // Ticket e participação só falam com UMA indústria no filtro (a média geral é a do recorte sem o filtro de indústria).
  const umaIndustria = filtro.industria?.length === 1;
  const escGeral = escopoDe(semIndustria(filtro), j);

  const [resumoInd, resumoGeral, nomes, clientes, serie, semComprar] = await Promise.all([
    umaIndustria && (quer("ticket") || quer("participacao"))
      ? isolada("resumo da indústria", () => fonte.resumo(j, esc))
      : null,
    umaIndustria && (quer("ticket") || quer("participacao"))
      ? isolada("resumo geral", () => fonte.resumo(j, escGeral))
      : null,
    umaIndustria && (quer("ticket") || quer("participacao"))
      ? isolada("nome da indústria", () => fonte.categorias(j, "industria", esc))
      : null,
    quer("concentracao") ? isolada("clientes", () => fonte.categorias(j, "cliente", esc)) : null,
    quer("pico") ? isolada("série mensal", () => fonte.serieMensal(j, esc)) : null,
    quer("sem_comprar") && fonte.clientesSemComprar
      ? isolada("clientes sem comprar", () => fonte.clientesSemComprar!(j, esc))
      : null,
  ]);

  const out: Array<Narrativa | null> = [];
  const nome = nomes?.[0]?.l;
  if (resumoInd && resumoGeral && nome) {
    const ind = { nome, resumo: resumoInd };
    const geral = { resumo: resumoGeral };
    if (quer("ticket")) out.push(detectarTicket(ind, geral, c));
    if (quer("participacao")) out.push(detectarParticipacao(ind, geral, c));
  }
  if (quer("concentracao") && clientes) out.push(detectarConcentracao(clientes, c));
  if (quer("pico") && serie) out.push(detectarPico(serie, c));
  if (quer("sem_comprar") && semComprar) out.push(detectarSemComprar(semComprar, c));

  // Frase sem origem, sem declaração do filtro ou com número que não bate NÃO vai para a tela: some, com linha no log.
  const conferidas = out
    .filter((n): n is Narrativa => n != null)
    .filter((n) => {
      const conf = conferirNarrativa(n, filtro);
      if (!conf.ok) console.warn(`[narrativas] ${n.id} descartada: ${conf.falhas.join("; ")}`);
      return conf.ok;
    });
  return ordenarNarrativas(conferidas);
}

/** A faixa com orçamento de tempo e rede de segurança: nunca lança, nunca passa de `ORCAMENTO_DAS_NARRATIVAS_MS`. */
export async function narrativasSemRisco(
  id: RotinaId,
  fonte: FonteDeRotinas,
  filtro: FiltroGlobal,
  origem: string,
  orcamentoMs = ORCAMENTO_DAS_NARRATIVAS_MS,
): Promise<Narrativa[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<Narrativa[]>((resolve) => {
    timer = setTimeout(() => {
      console.warn(
        `[narrativas] ${id}: estourou o orçamento de ${orcamentoMs} ms; aba sem a faixa`,
      );
      resolve([]);
    }, orcamentoMs);
  });
  try {
    return await Promise.race([
      montarNarrativas(id, fonte, filtro, origem).catch((e: unknown) => {
        console.warn(`[narrativas] ${id} falhou: ${e instanceof Error ? e.name : "erro"}`);
        return [] as Narrativa[];
      }),
      estouro,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
