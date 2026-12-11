/**
 * PONTE EM CASCATA (waterfall) da variação por indústria — PURO e SEM consulta nova: deriva da MESMA tabela de indústrias
 * (realizado atual × mesmos dias da base) que alimenta `industrias.movimento`. Regras:
 *  - barra inicial = total da base; uma barra por indústria com o DELTA (R$ atual − R$ base); barra final = total atual;
 *  - as `INDUSTRIAS_NA_PONTE` maiores por |delta| têm barra própria; o resto soma em "Outras (k indústrias)";
 *  - indústria sem base (entrou do zero) entra com delta = atual e a nota "nova no recorte";
 *  - tom: alta = ok; queda ≥ `LIMIAR_DE_TOM` (10%) do valor da BASE DA PRÓPRIA indústria = danger; queda menor = neutro (cinza,
 *    o sinal já está no número). Terracota nunca é "ruim";
 *  - a ponte FECHA: base + Σ deltas (inclusive Outras) = atual, em centavos exatos. Tudo é feito em CENTAVOS inteiros. Com a
 *    tabela completa, "Outras" soma as linhas que sobraram (a conferência é real: totais × linhas); com a tabela cortada
 *    (há mais indústrias do que linhas), "Outras" é o RESTANTE dos totais e o cartão declara isso.
 */
import { LIMIAR_DE_TOM } from "../descobertas/pisos";
import type { Interativo, Tone, Widget } from "../engine/types";
import { brlShort, int } from "../engine/format";
import { curtoComSinalNaMetrica, curtoNaMetrica, FMT_DA_METRICA } from "./metrica";
import type { Metrica } from "./tipos";
import type { TabelaComVariacao } from "./tipos";

/** Barras de indústria da ponte (as maiores por |delta|); acima disso a ponte deixa de caber na altura do piso de tela. */
export const INDUSTRIAS_NA_PONTE = 6;

export interface PassoDaPonte {
  tipo: "base" | "industria" | "outras" | "atual";
  /** Nome exibido: com "(inativa)" e, nas Outras, a contagem. */
  nome: string;
  /** Id do cadastro (só indústria com cadastro único): é a chave do clique-para-filtrar. */
  industriaId: number | null;
  /** R$: o total (base/atual) ou o delta da indústria. */
  valor: number;
  tom: Tone;
  /** Vendas atuais e na base desta barra (nas Outras, a soma do grupo). */
  atual: number;
  anterior: number;
  /** Entrou do zero: vendeu agora e não vendia na base. */
  semBase: boolean;
  /** Delta ÷ delta total (%), null quando o delta total é zero; base da barra ÷ base total (%), null sem base. */
  pctDoDelta: number | null;
  partBase: number | null;
  /** Quantas indústrias a barra reúne (1 nas barras de indústria). */
  quantas: number;
}

export interface Ponte {
  passos: PassoDaPonte[];
  /** Totais declarados do recorte (R$). */
  base: number;
  atual: number;
  /** atual − base. */
  delta: number;
  /** base + Σ deltas das barras = atual, em centavos exatos. */
  fecha: boolean;
  /** (atual − base) − Σ deltas, em R$ (0 quando fecha). */
  folga: number;
  /** A tabela de origem devolveu só as maiores: "Outras" é o restante dos totais. */
  cortada: boolean;
  /** Indústrias no recorte (a contagem da tabela) e quantas ganharam barra própria. */
  industrias: number;
  listadas: number;
}

const cent = (v: number) => Math.round(v * 100);
const reais = (c: number) => c / 100;
const porNome = (a: string, b: string) => a.localeCompare(b, "pt-BR");

export function tomDoDelta(deltaC: number, baseC: number): Tone {
  if (deltaC === 0) return "muted";
  if (deltaC > 0) return "ok";
  return baseC > 0 && -deltaC >= LIMIAR_DE_TOM * baseC - 1e-9 ? "danger" : "muted";
}

interface Parcela {
  nome: string;
  id: number | null;
  ac: number;
  bc: number;
  dc: number;
}

export function calcularPonte(t: TabelaComVariacao, topo = INDUSTRIAS_NA_PONTE): Ponte {
  const baseC = cent(t.totalAnterior);
  const atualC = cent(t.totalAtual);
  const deltaC = atualC - baseC;
  const cortada = t.linhas.length < t.n;
  const parcelas = t.linhas.map((x): Parcela => ({
    nome: `${x.l}${x.ativa ? "" : " (inativa)"}`,
    id: x.industriaId ?? null,
    ac: cent(x.atual),
    bc: cent(x.anterior),
    dc: cent(x.atual) - cent(x.anterior),
  }));
  // As maiores por |delta| (empate: a de maior venda atual, depois o nome); delta zero não ganha barra.
  const listadas = parcelas
    .filter((x) => x.dc !== 0)
    .sort((a, b) => Math.abs(b.dc) - Math.abs(a.dc) || b.ac - a.ac || porNome(a.nome, b.nome))
    .slice(0, topo);
  const resto = parcelas.filter((x) => !listadas.includes(x));
  const soma = (xs: Parcela[], k: "ac" | "bc" | "dc") => xs.reduce((s, x) => s + x[k], 0);
  // Tabela completa: Outras = as linhas que sobraram. Cortada: o RESTANTE dos totais (inclui o que a tabela não trouxe).
  const outras = cortada
    ? {
        ac: atualC - soma(listadas, "ac"),
        bc: baseC - soma(listadas, "bc"),
        dc: deltaC - soma(listadas, "dc"),
        k: t.n - listadas.length,
        algumMovimento: true,
      }
    : {
        ac: soma(resto, "ac"),
        bc: soma(resto, "bc"),
        dc: soma(resto, "dc"),
        k: resto.length,
        algumMovimento: resto.some((x) => x.dc !== 0),
      };
  const mostraOutras = outras.k > 0 && (outras.dc !== 0 || outras.algumMovimento);

  const parteDoDelta = (dc: number) => (deltaC !== 0 ? (dc / deltaC) * 100 : null);
  const parteDaBase = (bc: number) => (baseC > 0 ? (bc / baseC) * 100 : null);
  const passos: PassoDaPonte[] = [
    {
      tipo: "base",
      nome: "Base",
      industriaId: null,
      valor: reais(baseC),
      tom: "muted",
      atual: reais(baseC),
      anterior: reais(baseC),
      semBase: false,
      pctDoDelta: null,
      partBase: baseC > 0 ? 100 : null,
      quantas: 0,
    },
    ...listadas.map((x): PassoDaPonte => ({
      tipo: "industria",
      nome: x.nome,
      industriaId: x.id,
      valor: reais(x.dc),
      tom: tomDoDelta(x.dc, x.bc),
      atual: reais(x.ac),
      anterior: reais(x.bc),
      semBase: x.bc === 0,
      pctDoDelta: parteDoDelta(x.dc),
      partBase: parteDaBase(x.bc),
      quantas: 1,
    })),
    ...(mostraOutras
      ? [
          {
            tipo: "outras" as const,
            nome: `Outras (${int(outras.k)} ${outras.k === 1 ? "indústria" : "indústrias"})`,
            industriaId: null,
            valor: reais(outras.dc),
            tom: tomDoDelta(outras.dc, outras.bc),
            atual: reais(outras.ac),
            anterior: reais(outras.bc),
            semBase: false,
            pctDoDelta: parteDoDelta(outras.dc),
            partBase: parteDaBase(outras.bc),
            quantas: outras.k,
          },
        ]
      : []),
    {
      tipo: "atual",
      nome: "Atual",
      industriaId: null,
      valor: reais(atualC),
      tom: "muted",
      atual: reais(atualC),
      anterior: reais(baseC),
      semBase: false,
      pctDoDelta: null,
      partBase: null,
      quantas: 0,
    },
  ];
  const somaDeltas = soma(listadas, "dc") + (mostraOutras ? outras.dc : 0);
  return {
    passos,
    base: reais(baseC),
    atual: reais(atualC),
    delta: reais(deltaC),
    // Cada indústria chega arredondada ao centavo e os totais vêm de outra soma: 1 centavo por barra é arredondamento.
    fecha: Math.abs(baseC + somaDeltas - atualC) <= listadas.length + (mostraOutras ? 1 : 0) + 1,
    folga: reais(deltaC - somaDeltas),
    cortada,
    industrias: t.n,
    listadas: listadas.length,
  };
}

/** "+R$ 12,1 mi" / "−R$ 600 mil" (menos U+2212, como no resto do BI). */
export const brlComSinal = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${brlShort(Math.abs(v))}`;

/** O motivo de a barra não filtrar (o tooltip o mostra). */
const MOTIVO_TOTAL = "é o total do recorte: não dá para filtrar por ele.";
const motivoOutras = (nome: string) =>
  `"${nome}" reúne várias indústrias: não dá para filtrar por ele.`;
const MOTIVO_SEM_CADASTRO_UNICO =
  "o nome agrega mais de um cadastro (ou não tem cadastro): filtre pela lista do cabeçalho.";

/** O widget: `rotuloBase` é o rótulo da comparação ("mesmos dias do ano anterior"). */
export function widgetDaPonte(
  p: Ponte,
  o: { titulo: string; rotuloBase: string; metrica?: Metrica },
): Widget {
  const chaves: NonNullable<Interativo["chaves"]> = [];
  const semChave: Record<number, string> = {};
  p.passos.forEach((x, i) => {
    if (x.tipo === "industria" && x.industriaId != null) return void chaves.push(x.industriaId);
    chaves.push(null);
    semChave[i] =
      x.tipo === "outras"
        ? motivoOutras(x.nome)
        : x.tipo === "industria"
          ? MOTIVO_SEM_CADASTRO_UNICO
          : MOTIVO_TOTAL;
  });
  const legenda = [
    `Cada barra é a diferença de vendas da indústria (atual menos a base); a ponte parte da base, soma os deltas e fecha no atual.`,
    "Verde: alta. Vermelho: queda de 10% ou mais da base da própria indústria. Cinza: queda menor.",
    `Mostra as ${INDUSTRIAS_NA_PONTE} maiores variações; as demais somam em Outras.`,
    ...(p.cortada
      ? [
          "A tabela de origem traz só as maiores indústrias: Outras é o restante dos totais, inclusive as que a tabela não trouxe.",
        ]
      : []),
  ].join(" ");
  return {
    kind: "waterfall",
    title: o.titulo,
    passos: p.passos.map((x) => ({
      rotulo: x.tipo === "base" ? `Base: ${o.rotuloBase}` : x.nome,
      tipo: x.tipo === "base" ? "base" : x.tipo === "atual" ? "atual" : "delta",
      valor: x.valor,
      tom: x.tom,
      pctDoDelta: x.pctDoDelta,
      partBase: x.tipo === "base" || x.tipo === "atual" ? null : x.partBase,
      ...(x.semBase && x.tipo === "industria" ? { nota: "nova no recorte" } : {}),
    })),
    legenda,
    interativo: { filtraPor: "industria", chaves, semChave },
    // Só quando a unidade não é R$ (o JSON de valores é o de sempre).
    ...(o.metrica && o.metrica !== "valores" ? { fmt: FMT_DA_METRICA[o.metrica] } : {}),
  };
}

/** A leitura dos números: só aritmética sobre a tabela. */
export function leituraDaPonte(p: Ponte, metrica: Metrica = "valores"): string[] {
  const curto = (v: number) => curtoNaMetrica(metrica, v);
  const comSinal = (v: number) => curtoComSinalNaMetrica(metrica, v);
  if (p.listadas === 0) return ["Nenhuma indústria mudou de valor entre a base e o atual."];
  const deltaDasListadas = p.passos
    .filter((x) => x.tipo === "industria")
    .reduce((s, x) => s + x.valor, 0);
  const outras = p.passos.find((x) => x.tipo === "outras");
  const linhas = [
    `Base ${curto(p.base)}; atual ${curto(p.atual)}; diferença ${comSinal(p.delta)}.`,
    `As ${int(p.listadas)} maiores variações somam ${comSinal(deltaDasListadas)}${
      outras ? `; as outras ${int(outras.quantas)} somam ${comSinal(outras.valor)}` : ""
    }.`,
  ];
  if (!p.fecha)
    linhas.push(`A ponte não fecha: sobram ${comSinal(p.folga)} entre os deltas e o total.`);
  else if (p.folga !== 0)
    linhas.push(
      `Arredondamento: ${comSinal(p.folga)} entre a soma ${metrica === "valores" ? "dos centavos" : "dos valores"} de cada indústria e o total.`,
    );
  return linhas;
}
