/**
 * ABA EQUIPE — cálculo e widgets PUROS (sem consulta, sem relógio). A consulta devolve UM cliente por linha (quem comprou
 * nos últimos `MESES_DA_BASE_DA_CARTEIRA` meses, com a última compra); aqui nasce a classificação, que é a regra de negócio e
 * por isso fica fora do SQL, onde dá para testá-la com fixtures (os números moram em `pisos.ts`):
 *  - INATIVO = a última compra está a MAIS de `DIAS_PARA_INATIVO` dias do "dados até" (180 dias ainda é ativo; 181 é inativo);
 *  - BASE = quem comprou nos últimos `MESES_DA_BASE_DA_CARTEIRA` meses até o "dados até" (ativos + inativos); quem comprou antes não conta;
 *  - COBERTURA da carteira = ativos ÷ base da carteira;
 *  - carteira de dono que NÃO cumpre metas (o coringa legado, ex.: x99) sai das barras com aviso, mas o cliente continua
 *    sendo cliente: o KPI geral conta todos (e diz isso).
 */
import { int, pct } from "../engine/format";
import type { Widget } from "../engine/types";
import {
  CLIENTES_MINIMOS_NA_CARTEIRA,
  DIAS_PARA_INATIVO,
  MESES_DA_BASE_DA_CARTEIRA,
} from "../descobertas/pisos";
import { lerDia, type Dia } from "../descobertas/tempo";
import { diasEntre, somaDias, umAnoAntes } from "./periodo";
import type { ClienteDaCarteira } from "./tipos";

/** Primeiro dia da base: o dia seguinte ao mesmo dia de `MESES_DA_BASE_DA_CARTEIRA` meses antes (sem repetir o dia). */
export function inicioDaBase(ud: Dia): Dia {
  let d = ud;
  for (let i = 0; i < MESES_DA_BASE_DA_CARTEIRA / 12; i++) d = umAnoAntes(d);
  return somaDias(d, 1);
}

/** Dias corridos entre a última compra e o "dados até" (compra no próprio dia = 0). */
export const diasSemComprar = (ult: Dia, ud: Dia): number => diasEntre(ult, ud) - 1;

/** Inativo: MAIS de `DIAS_PARA_INATIVO` dias sem comprar (exatamente 180 ainda é ativo). */
export const estaInativo = (ult: Dia, ud: Dia): boolean =>
  diasSemComprar(ult, ud) > DIAS_PARA_INATIVO;

export interface CarteiraCalculada {
  id: number;
  nome: string;
  ativos: number;
  inativos: number;
  /** ativos + inativos. */
  base: number;
  /** Ativos ÷ base (0..100). */
  cobertura: number;
}
export interface TotalDaCarteira {
  base: number;
  ativos: number;
  inativos: number;
  /** Inativos ÷ base inteira (0..100); null sem base. */
  pctInativos: number | null;
}
export interface ResultadoDaCarteira {
  /** TODOS os clientes da base (inclui quem é de carteira que não cumpre metas e quem não tem carteira). */
  geral: TotalDaCarteira;
  /** As carteiras que aparecem nas barras (dono cumpre metas), da maior base para a menor. */
  carteiras: CarteiraCalculada[];
  /** O que as barras somam (a soma das carteiras exibidas). */
  nasBarras: TotalDaCarteira;
  /** Clientes de carteiras de dono que não cumpre metas (o coringa): ficam fora das barras. */
  foraDeMetas: { clientes: number; carteiras: number };
  /** Clientes sem vendedor de carteira: viram a última barra neutra ("Sem carteira"), fora do título e da leitura de carteira. */
  semCarteira: number;
  /** Os mesmos clientes, separados em ativos e inativos (ativos + inativos = `semCarteira`). */
  semCarteiraTipos: { ativos: number; inativos: number };
}

const total = (ativos: number, inativos: number): TotalDaCarteira => ({
  base: ativos + inativos,
  ativos,
  inativos,
  pctInativos: ativos + inativos > 0 ? (inativos / (ativos + inativos)) * 100 : null,
});

/** Classifica os clientes da base e agrega por carteira. Cliente com última compra fora da janela da base não entra. */
export function calcularCarteira(
  clientes: readonly ClienteDaCarteira[],
  ud: Dia,
): ResultadoDaCarteira {
  const ini = inicioDaBase(ud);
  const dentro = (d: Dia) => diasEntre(ini, d) >= 1 && diasEntre(d, ud) >= 1;
  const porCarteira = new Map<number, { nome: string; ativos: number; inativos: number }>();
  const fora = new Set<number>();
  let foraClientes = 0;
  let semCarteira = 0;
  let semAtivos = 0;
  let semInativos = 0;
  let ativos = 0;
  let inativos = 0;
  for (const c of clientes) {
    const ult = lerDia(c.ult);
    if (!ult || !dentro(ult)) continue;
    const inativo = estaInativo(ult, ud);
    if (inativo) inativos++;
    else ativos++;
    if (c.carteiraId == null) {
      semCarteira++;
      if (inativo) semInativos++;
      else semAtivos++;
      continue;
    }
    if (!c.cumpre) {
      foraClientes++;
      fora.add(c.carteiraId);
      continue;
    }
    const e = porCarteira.get(c.carteiraId) ?? { nome: c.carteira, ativos: 0, inativos: 0 };
    if (inativo) e.inativos++;
    else e.ativos++;
    porCarteira.set(c.carteiraId, e);
  }
  const carteiras = [...porCarteira.entries()]
    .map(([id, e]): CarteiraCalculada => {
      const base = e.ativos + e.inativos;
      return { id, ...e, base, cobertura: (e.ativos / base) * 100 };
    })
    .sort((a, b) => b.base - a.base || a.nome.localeCompare(b.nome, "pt-BR") || a.id - b.id);
  return {
    geral: total(ativos, inativos),
    carteiras,
    nasBarras: total(
      carteiras.reduce((s, x) => s + x.ativos, 0),
      carteiras.reduce((s, x) => s + x.inativos, 0),
    ),
    foraDeMetas: { clientes: foraClientes, carteiras: fora.size },
    semCarteira,
    semCarteiraTipos: { ativos: semAtivos, inativos: semInativos },
  };
}

/* ── Texto ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** "RICARDO SCHAFIRSTEIN" → "Ricardo"; "R.O CONSULT" → "R.O"; "x99" → "x99" (só nome todo em maiúsculas é reescrito). */
export function primeiroNome(nome: string): string {
  const p = nome.trim().split(/\s+/)[0] ?? "";
  return /^[A-ZÀ-Ý]{3,}$/.test(p) ? p.charAt(0) + p.slice(1).toLocaleLowerCase("pt-BR") : p;
}

const um = (v: number) => pct(v, false);
const inteiro = (v: number) => `${Math.round(v)}%`;

/** O que o cartão diz de ativo e inativo e de onde vem a base (sempre escrito, no cartão e no aviso). */
export const REGRA_DA_CARTEIRA = `Inativo = cliente que comprou nos últimos ${MESES_DA_BASE_DA_CARTEIRA} meses, mas está há mais de ${DIAS_PARA_INATIVO} dias sem comprar; ativo = comprou nos últimos ${DIAS_PARA_INATIVO} dias. Base = ativos + inativos. Só clientes e indústrias ativos (a carteira é o "agir agora" do vendedor).`;

/** A frase do alerta: quantos clientes passaram do limite sem comprar (derivada da constante, nunca digitada). */
export const fraseDoAlerta = (inativos: number): string =>
  inativos > 0
    ? `${int(inativos)} ${inativos === 1 ? "cliente passou" : "clientes passaram"} de ${DIAS_PARA_INATIVO} dias sem comprar.`
    : `Nenhum cliente passou de ${DIAS_PARA_INATIVO} dias sem comprar.`;

/** Carteira com o % de inativos ACIMA do corte vermelho da faixa: é quem o representante precisa olhar primeiro. */
export const acimaDaFaixa = (c: CarteiraCalculada, corte: number | undefined): boolean =>
  corte != null && c.base > 0 && (c.inativos / c.base) * 100 > corte;

/** A conta do KPI com o denominador à vista, e o que ela daria dividindo só pelos ativos. */
export function contaDosInativos(t: TotalDaCarteira): string[] {
  const out = [
    `Conta: inativos ÷ base inteira (ativos + inativos): ${int(t.inativos)} ÷ ${int(t.base)} = ${t.pctInativos == null ? "—" : um(t.pctInativos)}.`,
  ];
  if (t.ativos > 0)
    out.push(
      `Dividir só pelos ativos daria ${um((t.inativos / t.ativos) * 100)} (${int(t.inativos)} ÷ ${int(t.ativos)}): a conta da casa usa a base inteira.`,
    );
  return out;
}

export const avisoDeCarteirasForaDeMetas = (f: ResultadoDaCarteira["foraDeMetas"]) =>
  `${int(f.clientes)} ${f.clientes === 1 ? "cliente" : "clientes"} de carteiras que não cumprem metas ficaram de fora das barras (entram no total do indicador).`;
/** O rótulo da última barra neutra: os clientes sem vendedor de carteira. */
export const ROTULO_SEM_CARTEIRA = "Sem carteira";

/* ── Widgets ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** "Camila 49/73 = 67%": quem é a carteira e a cobertura escrita no próprio rótulo da barra. */
export const rotuloDaCarteira = (c: CarteiraCalculada) =>
  `${primeiroNome(c.nome)} ${int(c.ativos)}/${int(c.base)} = ${inteiro(c.cobertura)}`;

/** Barras empilhadas, uma carteira por barra: ativos em azul-ardósia, inativos em âmbar (atenção, nunca "ruim"). */
export function widgetDaCarteira(r: ResultadoDaCarteira, titulo: string): Widget {
  const sem = r.semCarteiraTipos;
  const semBase = sem.ativos + sem.inativos;
  // Última barra, em cinza: quem não tem vendedor de carteira (a soma das barras fecha com o indicador).
  const rotuloSem = `${ROTULO_SEM_CARTEIRA} ${int(sem.ativos)}/${int(semBase)} = ${inteiro(semBase > 0 ? (sem.ativos / semBase) * 100 : 0)}`;
  return {
    kind: "bar",
    title: titulo,
    data: [
      ...r.carteiras.map((c) => ({
        label: rotuloDaCarteira(c),
        ativos: c.ativos,
        inativos: c.inativos,
      })),
      ...(semBase > 0 ? [{ label: rotuloSem, ativos: sem.ativos, inativos: sem.inativos }] : []),
    ],
    series: [
      { key: "ativos", name: "Clientes ativos", tone: "muted" },
      { key: "inativos", name: "Clientes inativos", tone: "amber" },
    ],
    fmt: "num",
    horizontal: true,
    stacked: true,
    total: r.nasBarras.base + semBase,
    itens: "clientes",
    ...(semBase > 0 ? { neutros: [rotuloSem] } : {}),
  };
}

/** A tabela por trás das barras: ativos + inativos = base em cada linha e no TOTAL. */
export function tabelaDaCarteira(
  r: ResultadoDaCarteira,
  titulo: string,
  corteDeAlerta?: number,
): Widget {
  const cob = (a: number, b: number) => (b > 0 ? um((a / b) * 100) : "—");
  const sem = r.semCarteiraTipos;
  const semBase = sem.ativos + sem.inativos;
  const t = r.nasBarras;
  return {
    kind: "table",
    title: titulo,
    cols: [
      { label: "Carteira" },
      { label: "Ativos", num: true },
      { label: "Inativos", num: true },
      { label: "Base", num: true },
      { label: "Cobertura (ativos ÷ base)", num: true },
      { label: "Inativos ÷ base", num: true },
    ],
    rows: [
      ...r.carteiras.map((c) => [
        c.nome,
        int(c.ativos),
        int(c.inativos),
        int(c.base),
        cob(c.ativos, c.base),
        `${cob(c.inativos, c.base)}${acimaDaFaixa(c, corteDeAlerta) ? " · acima da faixa" : ""}`,
      ]),
      ...(semBase > 0
        ? [
            [
              ROTULO_SEM_CARTEIRA,
              int(sem.ativos),
              int(sem.inativos),
              int(semBase),
              cob(sem.ativos, semBase),
              cob(sem.inativos, semBase),
            ],
          ]
        : []),
    ],
    total: [
      "TOTAL",
      int(t.ativos + sem.ativos),
      int(t.inativos + sem.inativos),
      int(t.base + semBase),
      cob(t.ativos + sem.ativos, t.base + semBase),
      cob(t.inativos + sem.inativos, t.base + semBase),
    ],
    footnote: REGRA_DA_CARTEIRA,
    wide: true,
  };
}

export function leituraDaCarteira(r: ResultadoDaCarteira, corteDeAlerta?: number): string[] {
  const t = r.nasBarras;
  if (!t.base) return [];
  const out = [
    `${int(t.inativos)} de ${int(t.base)} clientes de carteira estão inativos (${um(t.pctInativos!)}); ${int(t.ativos)} estão ativos.`,
  ];
  const alerta = r.carteiras.filter((c) => acimaDaFaixa(c, corteDeAlerta));
  if (alerta.length)
    out.push(
      `Acima da faixa (mais de ${um(corteDeAlerta!)} de inativos na carteira): ${alerta
        .sort((a, b) => b.inativos / b.base - a.inativos / a.base)
        .map(
          (c) =>
            `${primeiroNome(c.nome)} ${int(c.inativos)} de ${int(c.base)} (${um((c.inativos / c.base) * 100)})`,
        )
        .join("; ")}.`,
    );
  const aptas = r.carteiras.filter((c) => c.base >= CLIENTES_MINIMOS_NA_CARTEIRA);
  if (aptas.length >= 2) {
    const ord = [...aptas].sort(
      (a, b) =>
        a.cobertura - b.cobertura || b.base - a.base || a.nome.localeCompare(b.nome, "pt-BR"),
    );
    const pior = ord[0]!;
    const melhor = ord[ord.length - 1]!;
    out.push(
      `Menor cobertura: ${primeiroNome(pior.nome)} (${int(pior.ativos)} de ${int(pior.base)}, ${um(pior.cobertura)}); maior: ${primeiroNome(melhor.nome)} (${int(melhor.ativos)} de ${int(melhor.base)}, ${um(melhor.cobertura)}).`,
    );
  }
  return out;
}

/** O aviso de que o número da carteira vale para o dono dela, e o do ranking para quem fechou o pedido. */
export const NOTA_VENDEDOR_CARTEIRA =
  "vale como DONO DA CARTEIRA do cliente (o vendedor que cuida dele), não como quem fechou o pedido";
export const NOTA_VENDEDOR_RANKING =
  "vale como AUTOR do pedido (quem fechou a venda), não como dono da carteira";
