/* Parte PURA de `data/load.ts` do repone-bi: tipos do dataset e o calendário em meses (`Ym`). `parseWorkbook`/`loadDefault`
   (modo planilha: xlsx + import.meta.env) NÃO vieram — o servidor nunca lê planilha. */
export type Ym = number; // y*12 + (m-1)
export const ym = (y: number, m: number): Ym => y * 12 + (m - 1);
export const ymY = (v: Ym) => Math.floor(v / 12);
export const ymM = (v: Ym) => (v % 12) + 1;

export interface CivilDate {
  y: number;
  m: number;
  d: number;
  t: number;
} // t = UTC ms
export interface Order {
  id: number;
  date: CivilDate;
  ym: Ym;
  cli: number;
  cliente: string;
  indId: number;
  industria: string;
  vendedor: string;
  sit: string;
  bruto: number;
  liq: number;
  sale: boolean;
}
export interface Item {
  ped: number;
  ym: Ym;
  cli: number;
  cod: string;
  produto: string;
  grupo: string;
  industria: string;
  qtd: number;
  bruto: number;
  liq: number;
}
export interface Client {
  cod: number;
  nome: string;
  uf: string;
  cidade: string;
  vendedor: string;
  ativo: boolean;
  segmento: string;
}
export interface ConvTurn {
  turno: number;
  hora: string;
  autor: "usuario" | "iris";
  camada?: string;
  confianca?: string;
  texto: string;
  widgets?: string;
  abas?: string;
  usaSistema?: boolean;
  usaExterna?: boolean;
  usaInferencia?: boolean;
}
export interface Acao {
  turno: number;
  ordem: number;
  rotulo: string;
  icone: string;
  efeito: string;
}
export interface Benchmark {
  indicador: string;
  periodo: string;
  valor: number | null;
  unidade: string;
  fonte: string;
  obs: string;
}
export interface Regra {
  id: string;
  tema: string;
  texto: string;
}
export interface CasoEscala {
  caso: number;
  situacao: string;
  cliente: string;
  valor: number;
  quemDecide: string;
  urgencia: string;
}
export interface Esperada {
  pergunta: string;
  valor: string;
  como: string;
}
export interface Meta {
  ano: number;
  mes: number;
  industria: string;
  valor: number;
}

export interface Contexto {
  [k: string]: string | undefined;
  cliente?: string;
  cliente_codigo?: string;
  periodo_inicio?: string;
  periodo_fim?: string;
  usuario?: string;
  perfil?: string;
  assistente?: string;
  plano?: string;
  frase?: string;
  status?: string;
}
export interface Dataset {
  orders: Order[];
  items: Item[];
  clients: Client[];
  industrias: string[];
  metas: Meta[];
  benchmark: Benchmark[];
  regras: Regra[];
  casos: CasoEscala[];
  conversa: ConvTurn[];
  contexto: Contexto;
  acoes: Acao[];
  esperadas: Esperada[];
  leiame: [string, string][];
  fileName: string;
  sheets: string[];
  raw: ArrayBuffer | Uint8Array;
}

/** Excel serial or Date → civil date, read in UTC so the month never slips. */
export function toCivil(v: unknown): CivilDate | null {
  let t: number;
  if (typeof v === "number") t = Math.round((v - 25569) * 86400000);
  else if (v instanceof Date) t = Date.UTC(v.getFullYear(), v.getMonth(), v.getDate());
  else if (typeof v === "string") {
    const br = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (br) t = Date.UTC(+br[3]!, +br[2]! - 1, +br[1]!);
    else if (iso) t = Date.UTC(+iso[1]!, +iso[2]! - 1, +iso[3]!);
    else return null;
  } else return null;
  const d = new Date(t);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), t };
}
