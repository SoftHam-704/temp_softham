/**
 * O escopo do filtro global numa rotina — PURO. Junta o `FiltroGlobal` ao recorte (`recorteDe`) e às janelas padrão, e
 * entrega o que as consultas e os textos precisam: as dimensões como `Filtros` (por id), as faixas de datas do recorte
 * (M = meses, A = realizado, P = base) e os rótulos. Sem filtro de período (R1) as faixas NÃO são usadas: as consultas
 * seguem as janelas de sempre, e os rótulos daqui são exatamente os de `janelasDe`.
 */
import type { Filtros } from "../chart/spec";
import { monthLabel, monthName } from "../engine/format";
import { diasNoMes, lerDia, ymDe, type Dia } from "../descobertas/tempo";
import type { FiltroGlobal } from "../filtros/tipos";
import {
  brData,
  diasEntre,
  isoDe,
  recorteDe,
  somaDias,
  type Faixa,
  type Janelas,
  type RecorteGlobal,
} from "./periodo";

export interface RotulosDoEscopo {
  /** "12 meses" (padrão) ou o recorte: "2026", "Janeiro, Março/2025"… */
  curto: string;
  /** Janela de meses ("Nov/2025 a Out/2026"). */
  periodo: string;
  /** Realizado ("Nov/2025 a 20/10/2026") e a base ("Nov/2024 a 20/10/2025"). */
  realizado: string;
  anterior: string;
  /** "até 20/10/2026" (padrão) ou "no período". */
  ate: string;
  /** "mesmos dias do ano anterior" (padrão) ou "mesmos dias do período base". */
  vsBase: string;
  /** "mesmos dias do ano anterior, <base>" (padrão) ou "mesmos dias do período base, <base>". */
  baseCurta: string;
}

export interface Escopo {
  filtro: FiltroGlobal;
  recorte: RecorteGlobal;
  /** O filtro tem anos e/ou meses (R2); senão vale o padrão de 12 meses (R1). */
  comPeriodo: boolean;
  /** Nenhum dia do recorte está antes do "dados até". */
  vazio: boolean;
  /** Só as dimensões, por id (vão para `onde()`). */
  dimensoes: Filtros;
  /** Campos de dimensão presentes no filtro, na ordem em que `aplicarFiltroGlobal` os lista. */
  camposDeDimensao: string[];
  /** Faixas do recorte: meses inteiros (com o pedido futuro do mês), realizado (principal) e base. */
  M: Faixa[];
  A: Faixa[];
  P: Faixa[];
  /** O último mês do recorte é o mês aberto (vai só até o "dados até"). */
  parcial: boolean;
  /** Dias de cada lado (realizado × base). */
  dias: { atual: number; anterior: number };
  /** Ano das metas (R4): o ano principal do filtro ou o do "dados até". */
  anoDasMetas: number;
  rotulos: RotulosDoEscopo;
}

const ordenar = <T>(xs: T[] | undefined) => (xs?.length ? xs : undefined);

/** As dimensões do filtro global como `Filtros` (ids/colunas cruas). */
export function dimensoesDe(g: FiltroGlobal): Filtros {
  const d: Filtros = {};
  const ind = ordenar(g.industria);
  if (ind) d.industriaId = ind;
  const cli = ordenar(g.cliente);
  if (cli) d.cliente = cli;
  const ven = ordenar(g.vendedor);
  if (ven) d.vendedorId = ven;
  const uf = ordenar(g.uf);
  if (uf) d.uf = uf;
  const rede = ordenar(g.rede);
  if (rede) d.rede = rede;
  const linha = ordenar(g.linha);
  if (linha) d.linha = linha;
  return d;
}
export const CAMPOS_DE_DIMENSAO = [
  "industria",
  "cliente",
  "vendedor",
  "uf",
  "rede",
  "linha",
] as const;

const diaDe = (iso: string): Dia => lerDia(iso)!;
const ultimoIncluido = (f: Faixa): Dia => somaDias(diaDe(f.ateExclusivo), -1);

/** Estende a faixa até o fim do mês do último dia (o mês aberto conta também o pedido com data futura, como o motor). */
function ateFimDoMes(f: Faixa): Faixa {
  const u = ultimoIncluido(f);
  const fim = u.d === diasNoMes(u.y, u.m) ? u : { y: u.y, m: u.m, d: diasNoMes(u.y, u.m) };
  return { de: f.de, ateExclusivo: isoDe(somaDias(fim, 1)) };
}

/** "Nov/2025 a 20/10/2026", "Jan/2026" ou "Jan/2026 a Mar/2026"; várias faixas separadas por "; ". */
export function rotuloDeFaixas(fs: Faixa[]): string {
  return fs
    .map((f) => {
      const ini = diaDe(f.de);
      const fim = ultimoIncluido(f);
      const fimDoMes = fim.d === diasNoMes(fim.y, fim.m);
      if (ini.d === 1 && fimDoMes)
        return ymDe(ini) === ymDe(fim)
          ? monthLabel(ymDe(ini))
          : `${monthLabel(ymDe(ini))} a ${monthLabel(ymDe(fim))}`;
      return `${monthLabel(ymDe(ini))} a ${brData(fim)}`;
    })
    .join("; ");
}

const dias = (fs: Faixa[]) => fs.reduce((s, f) => s + diasEntre(diaDe(f.de), ultimoIncluido(f)), 0);

const lista = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;
export const nomesDosMeses = (ms: number[]) => lista(ms.map((m) => monthName(m)!));

export function escopoDe(filtro: FiltroGlobal, j: Janelas): Escopo {
  const recorte = recorteDe(filtro, j.ultimoDia);
  const comPeriodo = !!filtro.anos?.length || !!filtro.meses?.length;
  const dimensoes = dimensoesDe(filtro);
  const camposDeDimensao = CAMPOS_DE_DIMENSAO.filter((k) => filtro[k]?.length);
  const A = recorte.principal;
  const P = recorte.base;
  const M = recorte.principal.map(ateFimDoMes);
  const meses = filtro.meses?.length ? nomesDosMeses(filtro.meses) : "";
  let rotulos: RotulosDoEscopo;
  let parcial = j.parcial;
  let nDias = j.dias;
  if (!comPeriodo) {
    rotulos = {
      curto: "12 meses",
      periodo: j.rotulos.periodo,
      realizado: j.rotulos.realizado,
      anterior: j.rotulos.anterior,
      ate: `até ${j.rotulos.dadosAte}`,
      vsBase: "mesmos dias do ano anterior",
      baseCurta: `mesmos dias do ano anterior, ${j.rotulos.anterior}`,
    };
  } else {
    const anterior = rotuloDeFaixas(P) || "sem base";
    const curto =
      recorte.anoPrincipal != null
        ? meses
          ? `${meses}/${recorte.anoPrincipal}`
          : String(recorte.anoPrincipal)
        : `${meses} dos últimos 12 meses`;
    rotulos = {
      curto,
      periodo: rotuloDeFaixas(M),
      realizado: rotuloDeFaixas(A),
      anterior,
      ate: "no período",
      vsBase: "mesmos dias do período base",
      baseCurta: `mesmos dias do período base, ${anterior}`,
    };
    const ultima = A[A.length - 1];
    parcial = !!ultima && ultima.ateExclusivo === isoDe(somaDias(j.ultimoDia, 1)) && j.parcial;
    nDias = { atual: dias(A), anterior: dias(P) };
  }
  return {
    filtro,
    recorte,
    comPeriodo,
    vazio: recorte.vazio,
    dimensoes,
    camposDeDimensao,
    M,
    A,
    P,
    parcial,
    dias: nDias,
    anoDasMetas: recorte.anoPrincipal ?? j.ano,
    rotulos,
  };
}
