/**
 * CURADORIA: pesa as candidatas, rebaixa o que já foi mostrado na conversa, ordena e separa os cartões complementares
 * (até 3, com peso mínimo) do resto (`explorar`). Nada é inventado: sem candidata acima do piso, a lista é vazia.
 */
import type { Descoberta } from "../engine/types";
import type { Candidata } from "./tipos";
import { CARTOES_MAXIMOS, PESO_MINIMO_DO_CARTAO } from "./pisos";
import { pesoDe, REBAIXE_DA_REPETIDA } from "./pontuacao";

export interface Curadas {
  /** Até 3 cartões complementares, do maior peso para o menor. */
  descobertas: Descoberta[];
  /** O resto (peso positivo), para a UI oferecer "explorar mais". */
  explorar: Descoberta[];
}

/** Id estável: lente + foco do pedido + período. O mesmo achado em outra pergunta tem o mesmo id. */
export const idDe = (lente: string, foco: string, de: number, ate: number) =>
  `${lente}|${foco}|${de}-${ate}`;

const ORDEM_DAS_LENTES = [
  "comparacao_justa",
  "quem_explica",
  "dependencia",
  "encolhendo_em_silencio",
  "largou_marcas",
  "relogio_de_recompra",
];

const LENTES_DE_AGIR_AGORA: string[] = [
  "encolhendo_em_silencio",
  "largou_marcas",
  "relogio_de_recompra",
];

export function curar(candidatas: Candidata[], jaMostradas: readonly string[] = []): Curadas {
  const vistas = new Set(jaMostradas);
  const pesadas = candidatas.map((c) => {
    const repetida = vistas.has(c.id);
    const base = pesoDe(c);
    const { surpresa: _s, dinheiro: _d, comFoco: _f, ...resto } = c;
    void _s;
    void _d;
    void _f;
    const d: Descoberta = {
      ...resto,
      peso: repetida ? Math.round(base * REBAIXE_DA_REPETIDA * 1000) / 1000 : base,
    };
    return { d, repetida };
  });
  const ordem = (a: { d: Descoberta }, b: { d: Descoberta }) =>
    b.d.peso - a.d.peso ||
    ORDEM_DAS_LENTES.indexOf(a.d.lente) - ORDEM_DAS_LENTES.indexOf(b.d.lente) ||
    a.d.id.localeCompare(b.d.id);
  pesadas.sort(ordem);

  const elegiveis = pesadas.filter((x) => x.d.peso >= PESO_MINIMO_DO_CARTAO);
  let escolhidas = elegiveis.slice(0, CARTOES_MAXIMOS);
  // Alerta NOVO nunca fica de fora por causa da memória: ocupa o lugar da repetida de menor peso.
  for (const novo of elegiveis.filter((x) => !x.repetida && x.d.tom === "alerta")) {
    if (escolhidas.includes(novo)) continue;
    const idx = escolhidas.map((x) => x.repetida).lastIndexOf(true);
    if (idx >= 0)
      escolhidas = [...escolhidas.slice(0, idx), ...escolhidas.slice(idx + 1), novo].sort(ordem);
  }
  // PRIORIDADE: 1 das vagas é reservada a "agir agora". Se alguma passou nos pisos e nenhuma está entre as escolhidas, a de
  // maior peso entra no lugar da HISTÓRICA de menor peso; a comparação justa em tom alerta nunca cede a vaga.
  const agir = (x: { d: Descoberta }) => LENTES_DE_AGIR_AGORA.includes(x.d.lente);
  const melhorAgir = elegiveis.find(agir);
  if (melhorAgir && !escolhidas.some(agir)) {
    const cedem = escolhidas.filter(
      (x) => !agir(x) && !(x.d.lente === "comparacao_justa" && x.d.tom === "alerta"),
    );
    const sai = cedem[cedem.length - 1];
    if (sai)
      escolhidas = escolhidas
        .filter((x) => x !== sai)
        .concat(melhorAgir)
        .sort(ordem);
  }
  const ficaram = new Set(escolhidas);
  return {
    descobertas: escolhidas.map((x) => x.d),
    explorar: pesadas.filter((x) => !ficaram.has(x) && x.d.peso > 0).map((x) => x.d),
  };
}
