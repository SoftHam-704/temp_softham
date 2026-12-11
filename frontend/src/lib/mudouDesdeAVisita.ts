/**
 * "O que mudou desde que você olhou" — a diferença entre a fila de hoje e a da última visita de OUTRO dia.
 *
 * Puro e sem relógio: quem chama passa a foto de agora e o dia. A foto guardada é só um instantâneo leve (id, nome,
 * situação e valor de cada cliente em risco) no navegador de quem olha — nada vai ao servidor.
 *
 * Duas fotos por usuário: `hoje` (a última deste dia) e `anterior` (a última de um dia ANTERIOR). Abrir a janela cinco
 * vezes no mesmo dia compara sempre com ontem, não consigo mesmo — por isso a regra de rotação abaixo.
 *
 * Honestidade: a fila vem cortada pelo `limite` do servidor. Se qualquer das duas fotos está INCOMPLETA, quem está
 * "ausente" pode só ter caído fora do corte — então não se afirma nada (devolve `null`), em vez de inventar saída.
 */

export interface ItemVisto {
  id: number;
  nome: string;
  estado: string;
  valor: number;
}

export interface Foto {
  /** Dia da foto, ISO "AAAA-MM-DD" (calendário de quem olha). */
  dia: string;
  itens: ItemVisto[];
  /** A lista tinha todos os clientes em risco (nenhum ficou de fora do corte). */
  completa: boolean;
}

export interface Armazenado {
  v: 1;
  hoje: Foto;
  anterior: Foto | null;
}

export interface Mudanca {
  /** Dia da foto de comparação. */
  desde: string;
  entraram: ItemVisto[];
  sairam: ItemVisto[];
  mudaram: Array<{ id: number; nome: string; de: string; para: string; valor: number }>;
  /** Quantos dos que mudaram passaram a PERDIDO (a mudança que mais importa). */
  viraramPerdidos: number;
  valorEntraram: number;
  valorSairam: number;
  semMudanca: boolean;
}

export function compararFotos(antes: Foto, agora: Foto): Mudanca {
  const a = new Map(antes.itens.map((i) => [i.id, i]));
  const b = new Map(agora.itens.map((i) => [i.id, i]));
  const entraram = agora.itens.filter((i) => !a.has(i.id)).sort((x, y) => y.valor - x.valor);
  const sairam = antes.itens.filter((i) => !b.has(i.id)).sort((x, y) => y.valor - x.valor);
  const mudaram = agora.itens
    .filter((i) => a.has(i.id) && a.get(i.id)!.estado !== i.estado)
    .map((i) => ({
      id: i.id,
      nome: i.nome,
      de: a.get(i.id)!.estado,
      para: i.estado,
      valor: i.valor,
    }))
    .sort((x, y) => y.valor - x.valor);
  return {
    desde: antes.dia,
    entraram,
    sairam,
    mudaram,
    viraramPerdidos: mudaram.filter((m) => m.para === "PERDIDO").length,
    valorEntraram: entraram.reduce((s, i) => s + i.valor, 0),
    valorSairam: sairam.reduce((s, i) => s + i.valor, 0),
    semMudanca: entraram.length === 0 && sairam.length === 0 && mudaram.length === 0,
  };
}

/**
 * Regra de rotação + comparação. Devolve o que gravar e a mudança (ou `null` quando não há base confiável: primeira
 * visita, ou alguma das fotos incompleta).
 */
export function avaliarVisita(
  guardado: Armazenado | null,
  atual: Foto,
): { proximo: Armazenado; mudanca: Mudanca | null } {
  if (!guardado) return { proximo: { v: 1, hoje: atual, anterior: null }, mudanca: null };
  const mesmoDia = guardado.hoje.dia === atual.dia;
  const base = mesmoDia ? guardado.anterior : guardado.hoje;
  const proximo: Armazenado = {
    v: 1,
    hoje: atual,
    anterior: mesmoDia ? guardado.anterior : guardado.hoje,
  };
  if (!base || !base.completa || !atual.completa) return { proximo, mudanca: null };
  return { proximo, mudanca: compararFotos(base, atual) };
}

/** Valida o que veio do navegador (pode estar velho, corrompido ou de outra versão): inválido = como se não houvesse. */
export function lerGuardado(bruto: string | null): Armazenado | null {
  if (!bruto) return null;
  try {
    const o = JSON.parse(bruto) as Partial<Armazenado>;
    const fotoOk = (f: unknown): f is Foto =>
      !!f &&
      typeof (f as Foto).dia === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test((f as Foto).dia) &&
      typeof (f as Foto).completa === "boolean" &&
      Array.isArray((f as Foto).itens) &&
      (f as Foto).itens.every(
        (i) =>
          typeof i?.id === "number" &&
          typeof i?.nome === "string" &&
          typeof i?.estado === "string" &&
          typeof i?.valor === "number",
      );
    if (o.v !== 1 || !fotoOk(o.hoje) || !(o.anterior === null || fotoOk(o.anterior))) return null;
    return { v: 1, hoje: o.hoje, anterior: o.anterior ?? null };
  } catch {
    return null;
  }
}

const ROTULO: Record<string, string> = {
  SANGRANDO: "Sangrando",
  ENCOLHENDO: "Encolhendo",
  ATRASADO: "Atrasado",
  PERDIDO: "Perdido",
};
export const rotuloDeEstado = (e: string): string => ROTULO[e] ?? e;

/** Hoje no calendário de quem olha (local, não UTC: depois das 21h em Brasília o dia UTC já é o seguinte). */
export function hojeLocalIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Dias inteiros entre dois dias ISO (UTC: sem fuso para o dia "andar"). */
export function diasEntre(deIso: string, ateIso: string): number {
  const t = (s: string) =>
    Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(ateIso) - t(deIso)) / 86_400_000);
}

const brlCurto = (n: number) =>
  Math.abs(n).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** A frase da faixa: o que mudou, em palavras do REP. */
export function textoMudanca(m: Mudanca, hoje: string): string {
  const dias = diasEntre(m.desde, hoje);
  const quando =
    dias === 1 ? "ontem" : `há ${dias} dias (${m.desde.slice(8, 10)}/${m.desde.slice(5, 7)})`;
  const cab = `Desde a sua última visita, ${quando}:`;
  if (m.semMudanca) return `${cab} nada mudou na fila.`;
  const partes: string[] = [];
  if (m.entraram.length > 0)
    partes.push(
      `${plural(m.entraram.length, "cliente entrou", "clientes entraram")} em risco (${brlCurto(m.valorEntraram)})`,
    );
  if (m.sairam.length > 0)
    partes.push(
      `${plural(m.sairam.length, "saiu", "saíram")} da lista (${brlCurto(m.valorSairam)})`,
    );
  if (m.viraramPerdidos > 0)
    partes.push(`${plural(m.viraramPerdidos, "passou", "passaram")} a Perdido`);
  const outras = m.mudaram.length - m.viraramPerdidos;
  if (outras > 0) partes.push(`${plural(outras, "mudou", "mudaram")} de situação`);
  return `${cab} ${partes.join(", ")}.`;
}
