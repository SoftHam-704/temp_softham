/**
 * Funções PURAS da viagem (F2 da revisão do itinerário, 04/12/2026). A tela marca clientes; daqui saem as cidades que
 * entram na viagem e o link do Google Maps. A ORDEM das cidades marcadas e os km são do servidor (`/roteiros/trajeto`,
 * o mesmo vizinho mais próximo + 2-opt dos roteiros): a fórmula não tem cópia na tela.
 */

export interface ParadaDaViagem {
  ordem: number;
  cidade: string;
  uf: string;
  cidadeId: number;
  lat: number;
  lon: number;
}

export interface ClienteDaViagem {
  clienteId: number;
  nome: string;
  cidadeId: number;
  cidade: string;
  uf: string;
  situacao: string;
  emRisco: boolean;
  diasParado: number | null;
  ultimaCompra: string | null;
  valorEmRisco: number;
  motivo: string;
  telefone: string | null;
}

/** D-R4 (Hamilton, 04/12/2026): entram marcados só os clientes em risco; em dia e «nunca comprou» ficam desmarcados. */
export function marcadosIniciais(clientes: ClienteDaViagem[]): Set<number> {
  return new Set(clientes.filter((c) => c.emRisco).map((c) => c.clienteId));
}

/**
 * As cidades com pelo menos um cliente marcado, a de MAIS marcados primeiro (empate: a ordem do roteiro). É o pedido
 * para `/roteiros/trajeto`: o servidor fixa a primeira como âncora e ordena o resto (vizinho mais próximo + 2-opt).
 * Os km e a ordem vêm de lá — a fórmula de distância mora só no servidor.
 */
export function cidadesParaOTrajeto(
  paradas: ParadaDaViagem[],
  clientes: ClienteDaViagem[],
  marcados: Set<number>,
): number[] {
  const porCidade = new Map<number, number>();
  for (const c of clientes)
    if (marcados.has(c.clienteId)) porCidade.set(c.cidadeId, (porCidade.get(c.cidadeId) ?? 0) + 1);
  return paradas
    .map((p, i) => ({ id: p.cidadeId, n: porCidade.get(p.cidadeId) ?? 0, i }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.id);
}

/** As paradas na ordem do trajeto calculado, renumeradas 1, 2, 3… (o número do pino e da folha é o da VIAGEM). */
export function paradasNaOrdem<P extends ParadaDaViagem>(paradas: P[], ordem: number[]): P[] {
  const porId = new Map(paradas.map((p) => [p.cidadeId, p]));
  return ordem
    .map((id) => porId.get(id))
    .filter((p): p is P => p !== undefined)
    .map((p, i) => ({ ...p, ordem: i + 1 }));
}

/** Quantas cidades o link do Google Maps leva. O Google aceita poucas paradas num link; passou disso, corta e avisa. */
export const MAX_PARADAS_NO_MAPS = 10;

/**
 * O link do Google Maps com as CIDADES da viagem, na ordem (nunca nome de cliente: o link sai do RepOne e vai para o
 * Google). O representante sai de onde estiver: o Maps começa pela localização dele quando o link não tem origem.
 */
export function linkGoogleMaps(paradas: ParadaDaViagem[]): {
  url: string | null;
  cortadas: number;
} {
  if (!paradas.length) return { url: null, cortadas: 0 };
  const levadas = paradas.slice(0, MAX_PARADAS_NO_MAPS);
  const destinos = levadas.map((p) => encodeURIComponent(`${p.cidade} - ${p.uf}, Brasil`));
  return {
    /* `dir//`: o primeiro trecho vazio é a ORIGEM em branco — o Maps pede o ponto de partida ou usa a localização. */
    url: `https://www.google.com/maps/dir//${destinos.join("/")}`,
    cortadas: paradas.length - levadas.length,
  };
}

/** «parado há 245 dias», «há 1 dia», ou «nunca comprou». */
export function textoParado(c: Pick<ClienteDaViagem, "diasParado">): string {
  if (c.diasParado === null) return "nunca comprou";
  return `há ${c.diasParado} ${c.diasParado === 1 ? "dia" : "dias"}`;
}

/** AAAA-MM-DD → DD/MM/AAAA (sem fuso). */
export function dataBR(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}
