/**
 * Limite de taxa por chave, em memória (processo único). Extraído do antigo `bi-link` (removido em 03/11/2026; regra da casa:
 * helper em `shared/` na 1ª reutilização). `criarLimiteTaxa({ limite, janelaMs })` devolve `excedeu(chave)`: registra a
 * tentativa e diz se passou do teto (`> limite` na janela).
 *
 * CUSTO FIXO POR CHAMADA (F6 do war game `portal-lojista`, achado 1 do revisor, 26/11/2026). A versão anterior guardava o
 * horário de TODA tentativa (inclusive das recusadas) e filtrava o vetor inteiro a cada chamada: uma rajada de um IP só ficava
 * quadrática e segurava o laço de eventos do processo do REP. Agora:
 *  - JANELA DESLIZANTE APROXIMADA por DOIS CONTADORES (o da janela atual e o da anterior; a anterior pesa pela fração dela que
 *    ainda cai nos últimos `janelaMs`). Escolhida sobre o balde de fichas porque mantém o contrato de sempre («no máximo
 *    `limite` na janela»), e sobre o vetor de horários porque é O(1) em tempo e em memória por chave. A janela de cada chave
 *    começa na 1ª tentativa dela (não no relógio): uma rajada curta cai inteira numa janela só e o resultado é EXATO; quem
 *    atravessa a fronteira é contado pela estimativa (nunca deixa passar mais que `limite` numa janela fixa);
 *  - RECUSADA NÃO CONTA: passou do teto, responde `true` sem somar nada (nem custo, nem memória). Quem martela não estende a
 *    própria punição, mas também não ganha nada: só volta a passar quando a janela anda;
 *  - LIMPEZA AMORTIZADA, sem timer (nada segura o processo): no máximo uma varredura por janela, dentro de uma chamada, apaga
 *    as chaves sem tentativa há duas janelas; e um teto de chaves (`maxChaves`) apaga a mais antiga quando enche.
 */
export interface OpcoesDoLimite {
  limite: number;
  janelaMs?: number;
  /** teto de chaves em memória (padrão 100 mil); cheio, a chave mais antiga sai */
  maxChaves?: number;
}

interface Contagem {
  /** início da janela atual desta chave (ms) */
  inicio: number;
  /** tentativas ACEITAS na janela atual */
  atual: number;
  /** tentativas ACEITAS na janela anterior */
  anterior: number;
}

export const MAX_CHAVES_DO_LIMITE = 100_000;

export function criarLimiteTaxa({
  limite,
  janelaMs = 60_000,
  maxChaves = MAX_CHAVES_DO_LIMITE,
}: OpcoesDoLimite) {
  const chaves = new Map<string | number, Contagem>();
  let ultimaVarredura = 0;

  /** Apaga as chaves paradas há duas janelas. Roda no máximo uma vez por janela: O(1) amortizado por chamada. */
  function varrer(agora: number): void {
    if (agora - ultimaVarredura < janelaMs) return;
    ultimaVarredura = agora;
    for (const [k, c] of chaves) {
      if (agora - c.inicio >= 2 * janelaMs) chaves.delete(k);
    }
  }

  return {
    excedeu(chave: string | number, agora = Date.now()): boolean {
      varrer(agora);
      let c = chaves.get(chave);
      if (!c) {
        if (chaves.size >= maxChaves) {
          const maisAntiga = chaves.keys().next().value;
          if (maisAntiga !== undefined) chaves.delete(maisAntiga);
        }
        c = { inicio: agora, atual: 0, anterior: 0 };
        chaves.set(chave, c);
      }
      const decorrido = Math.max(0, agora - c.inicio);
      if (decorrido >= 2 * janelaMs) {
        c.inicio = agora;
        c.anterior = 0;
        c.atual = 0;
      } else if (decorrido >= janelaMs) {
        c.inicio += janelaMs;
        c.anterior = c.atual;
        c.atual = 0;
      }
      const fracaoDaAnterior = 1 - Math.max(0, agora - c.inicio) / janelaMs;
      const estimativa = c.anterior * fracaoDaAnterior + c.atual;
      if (estimativa + 1 > limite) return true; // recusada: nada é somado
      c.atual++;
      return false;
    },
    /** Só para teste. */
    zerar(): void {
      chaves.clear();
      ultimaVarredura = 0;
    },
    /** Só para teste: quantas chaves estão em memória. */
    get tamanho(): number {
      return chaves.size;
    },
  };
}
