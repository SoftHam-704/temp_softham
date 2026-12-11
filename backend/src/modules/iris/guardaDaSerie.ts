import { brl, decimalBR } from "../../shared/formatoBR";

/* ============================================================================
   A GUARDA DA CURVA SOBREPOSTA — a narrativa não afirma número fora do payload.

   ── O que aconteceu (10/11/2026) ──────────────────────────────────────────
   Na primeira pergunta da curva, a IRIS escreveu o total da indústria com UM CENTAVO a mais
   (a tool devolveu ...553,15; o texto saiu ...553,16) e, no diagnóstico anterior, inventou
   o total do cliente em outras indústrias. Instrução no prompt e na descrição da tool não
   bastou: o número que sai do modelo é digitado pelo modelo.

   Estrutura governa, instrução não. Para a resposta do modo `serie_mensal`:
     1. todo valor em dinheiro, percentual e contagem do TEXTO é conferido contra o conjunto de
        números que o payload da tool carrega (totais, meses, participação) MAIS os payloads
        das outras tools do mesmo turno (número legítimo de outra tool não pode derrubar a
        narrativa);
     2. se QUALQUER número do texto não estiver nesse conjunto, o texto inteiro é trocado pela
        leitura determinística montada com o próprio payload — a IRIS perde o estilo naquele
        turno, o REP não perde a verdade;
     3. a tabela que o modelo digitou no texto (`tabela-do-texto`) sai: os números dela também
        passaram pelo modelo, e o gráfico já traz a série exata.

   ── O que a conferência enxerga (parecer do revisor, 11/11/2026) ──────────
   Não só `R$ <n>`: também `<n> reais`, valor negativo, `US$` (nunca vem do payload), escala por
   extenso (`5,4 milhões`, `50 mil`, `2 mi`), `<n>%`/`por cento`/`pontos percentuais`, contagens
   (`30 compras`, `9 vezes`, `doze pedidos`) e número solto com separador de milhar ou vírgula
   decimal. NÃO enxerga: ano (`2026`), data (`31/10`), código (`cadastro 161`), CNPJ/CPF — número
   inteiro sem unidade nunca é conferido.
   ============================================================================ */

export interface SerieMensalPayload {
  modo?: string;
  periodo?: { de?: string; ate?: string };
  industria?: { nome?: string };
  cliente?: { nome?: string; cliente_id?: number };
  totais?: {
    industria?: { valor?: number; pedidos?: number };
    cliente?: { valor?: number; pedidos?: number };
    participacao_pct?: number | null;
  };
  meses?: Array<{
    industria_total?: number;
    industria_pedidos?: number;
    cliente_valor?: number;
    cliente_pedidos?: number;
  }>;
}

/** A chave de comparação: valor absoluto com 2 casas (`R$ -50,00` e `R$ 50,00` são o mesmo número). */
export const chave = (n: number) => Math.abs(n).toFixed(2);

export interface NumerosPermitidos {
  dinheiro: Set<string>;
  percentual: Set<string>;
  contagens: Set<number>;
  /** O que a série diz sobre meses, por padrão de frase (ver `PadroesDeMeses`). */
  meses: PadroesDeMeses;
  /** Inteiros que OUTRA tool do turno trouxe: valem como contagem de meses em qualquer padrão. */
  mesesExtra: Set<number>;
  /** Contagem de clientes/lojas/cadastros: só inteiros de OUTRAS tools (o payload é de UM cliente). */
  entidades: Set<number>;
  /** União de tudo (chaves de 2 casas) — para número solto sem unidade. */
  todos: Set<string>;
}

/** Todo número que aparece (como número ou dentro de texto) nos payloads de OUTRAS tools do turno. */
function numerosGenericos(fontes: unknown[]): number[] {
  const achados: number[] = [];
  const visitar = (v: unknown, fundo: number) => {
    if (achados.length > 20000 || fundo > 8) return;
    if (typeof v === "number") {
      if (Number.isFinite(v)) achados.push(v);
    } else if (typeof v === "string") {
      for (const t of v.matchAll(/\d+(?:[.,]\d+)*/g)) {
        const n = paraNumero(t[0]);
        if (Number.isFinite(n)) achados.push(n);
      }
    } else if (Array.isArray(v)) {
      for (const x of v) visitar(x, fundo + 1);
    } else if (v && typeof v === "object") {
      for (const x of Object.values(v as Record<string, unknown>))
        visitar(x, fundo + 1);
    }
  };
  for (const f of fontes) visitar(f, 0);
  return achados;
}

/**
 * O que a série sustenta sobre MESES, separado POR PADRÃO de frase (um conjunto único para todo "N meses" desculpava
 * contagem inventada: "5 meses sem comprar" passava só porque 5 era o tamanho de uma sequência de alta):
 *   · `pausas`            comprimento EXATO de cada pausa do cliente (meses seguidos sem compra) → "ficou N meses sem comprar";
 *   · `pausasDeVenda`     idem para a indústria → "N meses sem vender";
 *   · `corridasDeCompra`  comprimento EXATO de cada sequência de meses com compra → "comprou N meses seguidos";
 *   · `corridasDeVenda`   idem para a indústria;
 *   · `altas` / `quedas`  N variações consecutivas (qualquer N de 1 até o tamanho da sequência real, nas duas séries):
 *                         "cresceu N meses seguidos" / "caiu N meses seguidos". Meses ENVOLVIDOS (n + 1) NÃO entram:
 *                         "cresceu 7 meses seguidos" não vale por existir uma sequência de 6 variações;
 *   · `comCompra` / `semCompra` / `comVenda` / `semVenda`  contagens totais → "comprou em N dos M meses", "N meses sem compra";
 *   · `total`             `meses.length` → o M de "N dos M meses" e "curva de M meses".
 */
export interface PadroesDeMeses {
  total: number;
  comCompra: number;
  semCompra: number;
  comVenda: number;
  semVenda: number;
  pausas: Set<number>;
  pausasDeVenda: Set<number>;
  corridasDeCompra: Set<number>;
  corridasDeVenda: Set<number>;
  altas: Set<number>;
  quedas: Set<number>;
}

function comprimentosDeCorridas(vals: boolean[]): number[] {
  const r: number[] = [];
  let n = 0;
  for (let i = 0; i <= vals.length; i++) {
    if (i < vals.length && vals[i]) n++;
    else {
      if (n > 0) r.push(n);
      n = 0;
    }
  }
  return r;
}

export function padroesDeMeses(
  lista: NonNullable<SerieMensalPayload["meses"]>,
): PadroesDeMeses {
  const ind = lista.map((m) => m.industria_total ?? 0);
  const cli = lista.map((m) => m.cliente_valor ?? 0);
  const com = (v: number[]) => v.filter((x) => x > 0).length;
  const ate = (alvo: Set<number>, runs: number[]) => {
    for (const n of runs) for (let k = 1; k <= n; k++) alvo.add(k);
  };
  const altas = new Set<number>();
  const quedas = new Set<number>();
  for (const serie of [ind, cli]) {
    ate(
      altas,
      comprimentosDeCorridas(serie.slice(1).map((v, i) => v > serie[i])),
    );
    ate(
      quedas,
      comprimentosDeCorridas(serie.slice(1).map((v, i) => v < serie[i])),
    );
  }
  return {
    total: lista.length,
    comCompra: com(cli),
    semCompra: lista.length - com(cli),
    comVenda: com(ind),
    semVenda: lista.length - com(ind),
    pausas: new Set(comprimentosDeCorridas(cli.map((v) => !(v > 0)))),
    pausasDeVenda: new Set(comprimentosDeCorridas(ind.map((v) => !(v > 0)))),
    corridasDeCompra: new Set(comprimentosDeCorridas(cli.map((v) => v > 0))),
    corridasDeVenda: new Set(comprimentosDeCorridas(ind.map((v) => v > 0))),
    altas,
    quedas,
  };
}

/** O texto termina em "<número> dos/das/de" — o que vem agora é o M de "N dos M meses"? */
function terminaEmNDosM(antes: string): boolean {
  return new RegExp(
    String.raw`(?:\d{1,2}|${PALAVRA_NUMERICA})\s+(?:dos|das|de)\s+(?:os\s+|as\s+)?$`,
    "iu",
  ).test(antes);
}

/**
 * Confere "N meses" PELO PADRÃO da frase. `antes`/`depois` = o texto em volta do "N meses". Ordem:
 *   0. logo depois de "dos/de os/das" é o M de "N dos M meses" → tem de ser o total de meses;
 *   1. "N meses sem comprar/compra/pedido…" (ou pausa/parado) → pausas exatas (ou contagem de meses sem compra);
 *      "sem vender/venda" → pausas da indústria;
 *   2. "N meses seguidos/consecutivos" → pela família do verbo da frase: alta (cresceu, subiu…), queda (caiu…),
 *      compra (comprou), venda (vendeu); sem verbo, qualquer sequência real;
 *   3. verbo de alta/queda na frase ("nos últimos 4 meses cresceu todo mês") → altas/quedas;
 *   4. "vendeu em N meses" → meses com venda da indústria; "comprou em N meses" → meses com compra do cliente;
 *   5. sem padrão ("uma curva de 10 meses") → total, ou uma contagem total de meses (com/sem compra, com/sem venda).
 * `extra` = inteiros que OUTRA tool do turno trouxe (fatos dela, valem em qualquer padrão).
 */
export function confereMeses(
  valor: number,
  antes: string,
  depois: string,
  p: PadroesDeMeses,
  extra: Set<number> = new Set(),
): boolean {
  if (!Number.isInteger(valor)) return false;
  if (extra.has(valor)) return true;
  if (terminaEmNDosM(antes)) return valor === p.total;
  const dep = depois.toLowerCase();
  const frase = (
    (antes.split(/[.;!?\n]/).pop() ?? "") +
    " " +
    (depois.split(/[.;!?\n]/)[0] ?? "")
  ).toLowerCase();
  if (/^\s*(?:de\s+)?sem\s+vend/.test(dep)) {
    return p.pausasDeVenda.has(valor) || valor === p.semVenda;
  }
  if (/^\s*(?:de\s+)?(?:sem\s|pausa|parad|inativ|zerad)/.test(dep)) {
    return p.pausas.has(valor) || valor === p.semCompra;
  }
  const alta = /cresc|sub(?:iu|ir|iram)|aument|em alta|evolu/.test(frase);
  const queda = /ca(?:iu|ir|íram)|diminu|recu(?:ou|aram)|em queda|encolh/.test(
    frase,
  );
  const compra = /compr/.test(frase);
  const venda = /vend/.test(frase);
  if (
    /^\s*(?:seguidos|seguidas|consecutivos|consecutivas|em sequ[eê]ncia)/.test(
      dep,
    )
  ) {
    if (alta || queda) {
      return (alta && p.altas.has(valor)) || (queda && p.quedas.has(valor));
    }
    if (compra) return p.corridasDeCompra.has(valor);
    if (venda) return p.corridasDeVenda.has(valor);
    return [
      p.altas,
      p.quedas,
      p.pausas,
      p.corridasDeCompra,
      p.corridasDeVenda,
    ].some((c) => c.has(valor));
  }
  if (alta || queda) {
    return (alta && p.altas.has(valor)) || (queda && p.quedas.has(valor));
  }
  if (venda && !compra) return valor === p.comVenda || valor === p.total;
  if (compra && !venda) return valor === p.comCompra || valor === p.total;
  return [p.total, p.comCompra, p.semCompra, p.comVenda, p.semVenda].includes(
    valor,
  );
}

export function numerosPermitidos(
  dados: SerieMensalPayload,
  outrasTools: unknown[] = [],
): NumerosPermitidos {
  const dinheiro = new Set<string>();
  const percentual = new Set<string>();
  const contagens = new Set<number>();
  const mesesExtra = new Set<number>();
  const entidades = new Set<number>();
  const todos = new Set<string>();
  const din = (v: unknown) => {
    if (typeof v === "number" && Number.isFinite(v)) {
      dinheiro.add(chave(v));
      todos.add(chave(v));
    }
  };
  const ped = (v: unknown) => {
    if (typeof v === "number" && Number.isFinite(v)) {
      contagens.add(Math.abs(v));
      todos.add(chave(v));
    }
  };
  din(dados.totais?.industria?.valor);
  din(dados.totais?.cliente?.valor);
  ped(dados.totais?.industria?.pedidos);
  ped(dados.totais?.cliente?.pedidos);
  const p = dados.totais?.participacao_pct;
  if (typeof p === "number") {
    percentual.add(chave(p));
    todos.add(chave(p));
  }
  const lista = dados.meses ?? [];
  const meses = padroesDeMeses(lista);
  for (const m of lista) {
    din(m.industria_total);
    din(m.cliente_valor);
    ped(m.industria_pedidos);
    ped(m.cliente_pedidos);
  }
  /* Outras tools do mesmo turno: o modelo viu esses números, são legítimos em qualquer papel. */
  for (const n of numerosGenericos(outrasTools)) {
    dinheiro.add(chave(n));
    percentual.add(chave(n));
    todos.add(chave(n));
    if (Number.isInteger(n)) {
      contagens.add(Math.abs(n));
      mesesExtra.add(Math.abs(n));
      entidades.add(Math.abs(n));
    }
  }
  /* Zero é sempre derivável (mês sem compra). */
  dinheiro.add("0.00");
  percentual.add("0.00");
  contagens.add(0);
  mesesExtra.add(0);
  entidades.add(0);
  todos.add("0.00");
  return {
    dinheiro,
    percentual,
    contagens,
    meses,
    mesesExtra,
    entidades,
    todos,
  };
}

/** `1.234.567,99` → 1234567.99; `4.1` → 4.1 (ponto decimal); data (`31.10.2026`) → NaN. */
export function paraNumero(tok: string): number {
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(tok)) {
    return Number(tok.replace(/\./g, "").replace(",", "."));
  }
  if (/^\d+,\d+$/.test(tok)) return Number(tok.replace(",", "."));
  if (/^\d+\.\d+$/.test(tok)) return Number(tok);
  if (/^\d+$/.test(tok)) return Number(tok);
  return NaN;
}

const PALAVRAS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
  cento: 100,
  duzentos: 200,
  trezentos: 300,
  quatrocentos: 400,
  quinhentos: 500,
  seiscentos: 600,
  setecentos: 700,
  oitocentos: 800,
  novecentos: 900,
};
const alt = (nomes: string[]) =>
  nomes.sort((a, b) => b.length - a.length).join("|");
const UNIDADES = alt([
  "um",
  "uma",
  "dois",
  "duas",
  "tres",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
]);
const DEZ_A_DEZENOVE = alt([
  "dez",
  "onze",
  "doze",
  "treze",
  "quatorze",
  "catorze",
  "quinze",
  "dezesseis",
  "dezessete",
  "dezoito",
  "dezenove",
]);
const DEZENAS = alt([
  "vinte",
  "trinta",
  "quarenta",
  "cinquenta",
  "sessenta",
  "setenta",
  "oitenta",
  "noventa",
]);
const CENTENAS = alt([
  "cento",
  "duzentos",
  "trezentos",
  "quatrocentos",
  "quinhentos",
  "seiscentos",
  "setecentos",
  "oitocentos",
  "novecentos",
]);
/* Número por extenso COMPOSTO lido inteiro: `sessenta e seis`, `cento e vinte e três`, `vinte e um`. */
const PALAVRA_NUMERICA =
  `(?:(?:${CENTENAS})(?:\\s+e\\s+(?:(?:${DEZENAS})(?:\\s+e\\s+(?:${UNIDADES}))?|${DEZ_A_DEZENOVE}|${UNIDADES}))?` +
  `|(?:${DEZENAS})(?:\\s+e\\s+(?:${UNIDADES}))?|${DEZ_A_DEZENOVE}|${UNIDADES}|cem)`;
/** `sessenta e seis` → 66 (soma das partes). */
export function valorPorExtenso(txt: string): number {
  return txt
    .toLowerCase()
    .split(/\s+e\s+/)
    .reduce((s, p) => s + (PALAVRAS[p.trim()] ?? 0), 0);
}
const SUFIXOS =
  "por cento|%|pontos? percentuais?|p\\.p\\.|milh(?:ão|ões|ao|oes)|bilh(?:ão|ões|ao|oes)|mil|mi|bi|" +
  "reais|real|d[óo]lares?|pedidos?|compras?|vezes|ind[úu]strias?|marcas?|notas?|" +
  "clientes?|lojas?|cadastros?|compradores?|meses";
/* [moeda] número-ou-palavra [unidade]. Lookbehind/lookahead de letra/dígito: `algum` não é `um`,
   `milhas` não é `mil`. */
export const CANDIDATO = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<moeda>US\\$|R\\$)\\s*-?\\s*)?` +
    `(?<n>\\d+(?:[.,]\\d+)*|${PALAVRA_NUMERICA}(?![\\p{L}\\d]))` +
    `(?:\\s*(?<suf>${SUFIXOS})(?![\\p{L}\\d]))?`,
  "giu",
);
/** `7 dos 10 meses`, `7 de 10 meses`, `seis dos dez meses` (dígitos ou por extenso). */
const MESES_DOS_MESES = new RegExp(
  String.raw`(?<![\p{L}\d])(?<a>\d{1,2}|${PALAVRA_NUMERICA})\s+(?:dos|de)\s+(?:os\s+)?(?:\d{1,2}|${PALAVRA_NUMERICA})\s+meses(?![\p{L}\d])`,
  "giu",
);
/** O que vem logo antes de um inteiro grande e o marca como CÓDIGO/documento (nunca como quantia). */
const CONTEXTO_DE_CODIGO =
  /(?<!\p{L})(?:c[óo]d(?:igo)?|cadastro|cnpj|cpf|cep|nf-?e?|nota|fiscal|pedido|n[º°o]|n\.|id|tel(?:efone)?|fone|celular|whats\w*|protocolo|contrato|s[ée]rie|lote|matr[íi]cula)\s*[:#.]?\s*$/iu;
/** Verbo/substantivo de valor logo antes: só aí um inteiro de 8/11/14 dígitos é lido como quantia. */
const CONTEXTO_DE_VALOR =
  /(?:comprou|vendeu|faturou|gastou|movimentou|somou|total|valor|vendas|compras|receita|faturamento|fez)\s*(?:de\s*)?$/i;
export const ESCALA: Array<[RegExp, number]> = [
  [/^milh/, 1e6],
  [/^bilh/, 1e9],
  [/^mil$/, 1e3],
  [/^mi$/, 1e6],
  [/^bi$/, 1e9],
];

/* ── ARREDONDAMENTO (07/12/2026) ─────────────────────────────────────────
   "R$ 1,2 mi" é 1.234.567,50 dito como se fala. Vale o arredondamento NA CASA ESCRITA, com duas travas: pelo menos
   2 algarismos significativos ("2 milhões" cobriria de 1,5 a 2,5 milhões) e no máximo 5% de diferença. Sem
   "mil/mi/bi", só se perdoam os centavos omitidos. Valor escrito COM centavos continua exato. */
const TETO_DE_ARREDONDAMENTO = 0.05;
export function dinheiroConfere(
  permitidos: Set<string>,
  escrito: string,
  valor: number,
  multiplicador = 1,
): boolean {
  const alvo = Math.abs(valor * multiplicador);
  if (permitidos.has(chave(alvo))) return true;
  const casas = /,(\d+)$|^\d+\.(\d{1,2})$/.exec(escrito);
  const nCasas = casas ? (casas[1] ?? casas[2]!).length : 0;
  const significativos = escrito.replace(/\D/g, "").replace(/^0+/, "").length;
  let folga: number;
  if (multiplicador > 1) {
    if (/^\p{L}/u.test(escrito) || significativos < 2) return false;
    folga = (multiplicador * 10 ** -nCasas) / 2;
  } else {
    if (nCasas > 0 || alvo < 1000) return false;
    folga = 0.999;
  }
  for (const k of permitidos) {
    const v = Number(k);
    const d = Math.abs(v - alvo);
    if (d <= folga && d <= v * TETO_DE_ARREDONDAMENTO) return true;
  }
  return false;
}

/** Os números do texto que NÃO estão no payload (lista vazia = texto limpo). */
export function numerosForaDoPayload(
  texto: string,
  dados: SerieMensalPayload,
  outrasTools: unknown[] = [],
): string[] {
  const ok = numerosPermitidos(dados, outrasTools);
  const fora: string[] = [];
  /* "em 7 dos 10 meses": o primeiro número não leva a unidade colada; é conferido como número de meses. */
  for (const m of texto.matchAll(MESES_DOS_MESES)) {
    const a = m.groups!.a;
    const valor = /^\p{L}/u.test(a) ? valorPorExtenso(a) : Number(a);
    /* "comprou em 7 dos 10 meses": vendeu → meses com venda da indústria; comprou (ou sem verbo) → meses com compra. */
    const clausula = (
      texto
        .slice(Math.max(0, m.index! - 80), m.index!)
        .split(/[.;!?\n]/)
        .pop() ?? ""
    ).toLowerCase();
    const contagens = /vend/.test(clausula)
      ? [ok.meses.comVenda]
      : /compr/.test(clausula)
        ? [ok.meses.comCompra]
        : [ok.meses.comCompra, ok.meses.comVenda];
    if (!contagens.includes(valor) && !ok.mesesExtra.has(valor))
      fora.push(m[0].trim());
  }
  for (const m of texto.matchAll(CANDIDATO)) {
    const { moeda, n, suf } = m.groups as {
      moeda?: string;
      n: string;
      suf?: string;
    };
    const sufixo = suf?.toLowerCase();
    const ehPalavra = /^\p{L}/u.test(n);
    const valor = ehPalavra ? valorPorExtenso(n) : paraNumero(n);
    if (!Number.isFinite(valor)) continue;
    const escala = sufixo ? ESCALA.find(([re]) => re.test(sufixo)) : undefined;

    let confere = true;
    if (moeda === "US$" || (sufixo && /^d[óo]lar/.test(sufixo))) {
      confere = false; // o payload é todo em reais
    } else if (sufixo && /^(?:%|por cento|pontos?|p\.p\.)/.test(sufixo)) {
      confere = ok.percentual.has(chave(valor));
    } else if (escala) {
      confere = dinheiroConfere(ok.dinheiro, n, valor, escala[1]);
    } else if (sufixo && /^real|^reais/.test(sufixo)) {
      confere = dinheiroConfere(ok.dinheiro, n, valor);
    } else if (sufixo && /^meses$/.test(sufixo)) {
      /* "em 7 dos 10 meses": o número de meses só vale se o payload o sustenta (meses[].length etc.). */
      const depoisDe = texto.slice(
        m.index! + m[0].length,
        m.index! + m[0].length + 60,
      );
      const antesDe = texto.slice(Math.max(0, m.index! - 80), m.index!);
      confere = confereMeses(valor, antesDe, depoisDe, ok.meses, ok.mesesExtra);
    } else if (
      sufixo &&
      /^(?:clientes?|lojas?|cadastros?|compradores?)$/.test(sufixo)
    ) {
      /* O payload é de UM cliente: "um cliente"/"1 cliente" é ele; outra contagem só se uma OUTRA tool a trouxe. */
      if (valor === 1) continue;
      confere = Number.isInteger(valor) && ok.entidades.has(valor);
    } else if (sufixo) {
      if (ehPalavra && valor === 1) continue; // "um pedido"/"uma compra": artigo, não contagem
      confere = Number.isInteger(valor) && ok.contagens.has(valor);
    } else if (moeda) {
      confere = dinheiroConfere(ok.dinheiro, n, valor);
    } else {
      /* Sem moeda nem unidade: só conta o que PARECE valor (milhar ou vírgula decimal). Inteiro solto
         é ano, código, dia — nunca conferido. CNPJ/CPF/data colada (`…/0001`, `…-00`) também não. */
      if (ehPalavra) continue;
      const depois = texto.slice(
        m.index! + m[0].length,
        m.index! + m[0].length + 2,
      );
      if (/^[-/]\d/.test(depois)) continue;
      if (/^\d{5,}$/.test(n)) {
        /* Inteiro GRANDE sem separador nem unidade ("comprou 5400000 em outras marcas"): é dinheiro/quantidade, salvo
           código (cadastro, CNPJ/CPF/CEP, nota, telefone…). 8, 11 e 14 dígitos podem ser CEP/CPF/CNPJ: só valem como
           quantia com verbo de valor logo antes. Ano, data e ordinal de lista nunca chegam aqui (menos de 5 dígitos). */
        const antes = texto.slice(Math.max(0, m.index! - 24), m.index!);
        if (CONTEXTO_DE_CODIGO.test(antes)) continue;
        if ([8, 11, 14].includes(n.length) && !CONTEXTO_DE_VALOR.test(antes))
          continue;
        confere = ok.todos.has(chave(valor));
      } else {
        if (!/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$|^\d+,\d+$/.test(n)) continue;
        confere = ok.todos.has(chave(valor));
      }
    }
    if (!confere) fora.push(m[0].trim());
  }
  return fora;
}

/** A primeira frase da leitura: totais da indústria no período. */
function manchetePadrao(dados: SerieMensalPayload): string {
  const ind = dados.industria?.nome ?? "a indústria";
  const ti = dados.totais?.industria;
  const de = dados.periodo?.de;
  const ate = dados.periodo?.ate;
  const periodo = de && ate ? ` entre ${de} e ${ate}` : "";
  return `${ind} vendeu ${brl(ti?.valor ?? 0)} em ${ti?.pedidos ?? 0} pedidos${periodo}.`;
}

/** A leitura montada só com o payload — o que a IRIS diria se não pudesse errar o número. */
export function leituraDaSerie(dados: SerieMensalPayload): string {
  const cli = dados.cliente?.nome ?? "o cliente";
  const cod =
    typeof dados.cliente?.cliente_id === "number"
      ? ` (código ${dados.cliente.cliente_id})`
      : "";
  const tc = dados.totais?.cliente;
  const p = dados.totais?.participacao_pct;
  return (
    `${manchetePadrao(dados)} ` +
    `${cli}${cod} comprou ${brl(tc?.valor ?? 0)} em ${tc?.pedidos ?? 0} pedidos` +
    (typeof p === "number"
      ? `, ${decimalBR(p)}% das vendas da indústria.`
      : ".") +
    ` A curva mostra um cadastro só, mês a mês.`
  );
}

/** Cortesia padrão de fim de resposta ("Se precisar de mais detalhes ... estou à disposição!" ou "... é só avisar!"). */
export const CORTESIA_FINAL =
  /(?:^|\s)(?:Se (?:precisar|quiser|desejar|tiver)[^.!?\n]*?(?:(?:estou|fico|estarei|à disposição|disponível)[^.!?\n]*|é\s+só\s+(?:me\s+)?(?:avisar|pedir|chamar|falar)\b[^.!?\n]*)|(?:Estou|Fico) à disposição[^.!?\n]*|(?<=^|[.!?]\s{1,3})é\s+só\s+(?:me\s+)?(?:avisar|pedir|chamar|falar))[.!]?\s*$/i;

const TITULO_MARCADO =
  /^(?:#{1,6}\s+\S|(?:\*\*|__)[^*_\n]{2,60}(?:\*\*|__):?$)/;

/** Linha que ANUNCIA algo: `# Título`, `**Título**` ou linha curta, sem pontuação final nem dígito. */
const ehTituloSimples = (t: string) =>
  t.length >= 3 &&
  t.length <= 60 &&
  !/[.!?;,]$/.test(t) &&
  !/\d/.test(t) &&
  !/^[-*•]\s/.test(t);

/**
 * A tabela/lista que o modelo digitou sai do texto, mas o título que a anunciava ficava
 * ("Vendas Mensais" sozinho no fim). Tira o título que ficou SEM CORPO (fim do texto ou
 * seguido de outro título) e a cortesia final. Título com parágrafo embaixo é conteúdo: fica.
 * Linha curta sem marcação só vale como título se estiver isolada num bloco (linha em branco
 * antes) — frase final sem ponto colada ao parágrafo não é tocada. Números nunca são mexidos.
 *
 * A linha final terminada em ":" ("Vendas mensais:") é o anúncio de uma tabela que saiu; só é
 * apagada quando HOUVE tabela digitada (`tabelaDigitada`, padrão `true`). Sem tabela removida,
 * "Pontos de atenção:" é cabeçalho legítimo e fica.
 */
export function limparRestosDaTabela(
  texto: string,
  opcoes: { tabelaDigitada?: boolean } = {},
): string {
  const tabelaDigitada = opcoes.tabelaDigitada !== false;
  const t0 = texto.replace(CORTESIA_FINAL, "").replace(/\s+$/, "");
  const linhas = t0.split("\n");
  const vazia = (l: string) => l.trim() === "";
  const titulo = (i: number) => {
    const t = linhas[i].trim();
    if (!tabelaDigitada && t.endsWith(":")) return false;
    if (TITULO_MARCADO.test(t)) return true;
    /* Linha curta sem marcação só é título órfão se uma tabela digitada FOI removida; sem tabela é conteúdo. */
    return (
      tabelaDigitada && ehTituloSimples(t) && (i === 0 || vazia(linhas[i - 1]))
    );
  };
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (vazia(linhas[i]) || !titulo(i)) continue;
    let j = i + 1;
    while (j < linhas.length && vazia(linhas[j])) j++;
    if (j >= linhas.length || TITULO_MARCADO.test(linhas[j].trim()))
      linhas[i] = "";
  }
  const limpo = linhas
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return tabelaDigitada
    ? limpo.replace(/(?:^|\n)[^\n.]{3,60}:[ \t]*$/, "").trim()
    : limpo;
}

interface ObjetoMinimo {
  id?: string;
  kind?: string;
  payload?: Record<string, unknown>;
}

/**
 * Aplica a guarda ao ambiente da ponte quando a resposta é a curva sobreposta.
 * Devolve objetos e manchete (a primeira frase do texto também carrega número do modelo).
 * `outrasTools` = payloads das OUTRAS tools do mesmo turno (números legítimos delas não trocam a narrativa).
 */
export function aplicarGuardaDaSerie<T extends ObjetoMinimo>(
  objetos: T[],
  focusStatement: string | undefined,
  dados: unknown,
  outrasTools: unknown[] = [],
): { objetos: T[]; focusStatement: string | undefined; trocou: boolean } {
  const d = dados as SerieMensalPayload | null;
  if (
    d?.modo !== "serie_mensal" ||
    !objetos.some((o) => o.id === "curva-sobreposta")
  ) {
    return { objetos, focusStatement, trocou: false };
  }
  let trocou = false;
  const tabelaDigitada = objetos.some((o) => o.id === "tabela-do-texto");
  const saida = objetos.flatMap((o): T[] => {
    if (o.id === "tabela-do-texto") {
      trocou = true;
      return [];
    }
    if (o.kind !== "narrativa") return [o];
    const texto = String(
      (o.payload as { text?: string } | undefined)?.text ?? "",
    );
    if (numerosForaDoPayload(texto, d, outrasTools).length === 0) {
      const limpo = limparRestosDaTabela(texto, { tabelaDigitada });
      return limpo === texto
        ? [o]
        : [{ ...o, payload: { ...o.payload, text: limpo } }];
    }
    trocou = true;
    return [{ ...o, payload: { ...o.payload, text: leituraDaSerie(d) } }];
  });
  const foco =
    focusStatement &&
    numerosForaDoPayload(focusStatement, d, outrasTools).length > 0
      ? manchetePadrao(d)
      : focusStatement;
  if (foco !== focusStatement) trocou = true;
  return { objetos: saida, focusStatement: foco, trocou };
}

/**
 * A MESMA guarda para a janela de chat (`POST /iris/chat`, SSE). No chat o texto já sai aos poucos,
 * então: ATÉ a tool `serie_mensal` responder, os trechos passam direto (é a fala que antecede a consulta);
 * DEPOIS dela, o que o modelo escreve fica RETIDO, e em `finalizar()` é conferido — texto limpo vai inteiro,
 * texto com número fora do payload é trocado pela leitura do payload. Sem `serie_mensal` no turno não
 * retém nada (zero efeito nas outras respostas).
 *
 * CONFERIR é separado de ENVIAR (05/12/2026): com o cliente desconectado, `finalizar({ enviar: false })` faz a
 * mesma conferência e devolve o texto, sem escrever nada. `texto` = o que a guarda liberou no turno: a fala de
 * passagem anterior à curva (que NÃO é conferida) mais o trecho retido já conferido (ou a leitura que o trocou).
 * ⚠️ Em turno cancelado ele é PARCIAL: o stream pode ter parado no meio de frase ou de número, e inteiro sem
 * unidade não é conferido. Quem um dia guardar esse texto tem de marcá-lo como interrompido.
 */
export function criarGuardaDoChat(enviar: (texto: string) => void) {
  let serie: SerieMensalPayload | undefined;
  const outras: unknown[] = [];
  let retido = "";
  let liberado = "";
  let ultimo = ""; // último pedaço que passou cru: a leitura/texto retido não pode colar nele
  /* A separação acontece UMA vez, só na fronteira entre o que já saiu e o que sai do retido: os pedaços de passagem
     (antes da série) saem crus e intactos, byte a byte — o provedor corta o stream no meio de palavra e de número. */
  const liberarRetido = (texto: string, enviarAgora: boolean) => {
    const colado = ultimo !== "" && !/\s$/.test(ultimo) && !/^\s/.test(texto);
    const pedaco = colado ? "\n\n" + texto : texto;
    liberado += pedaco;
    if (enviarAgora) enviar(pedaco);
  };
  return {
    onTextDelta(texto: string): void {
      if (serie) retido += texto;
      else {
        liberado += texto;
        enviar(texto);
        if (texto !== "") ultimo = texto;
      }
    },
    onToolResult(t: { name: string; ok: boolean; dados?: unknown }): void {
      if (!t.ok) return;
      const modo = (t.dados as { modo?: string } | null)?.modo;
      if (t.name === "consultar_vendas_cruzado" && modo === "serie_mensal") {
        if (serie) outras.push(serie);
        serie = t.dados as SerieMensalPayload;
      } else {
        outras.push(t.dados);
      }
    },
    /**
     * Confere o texto retido (se houver) e o libera. `trocou` = a leitura do payload substituiu o texto.
     * `enviar: false` (cliente desconectado) confere igual e não chama o envio.
     */
    finalizar({ enviar: enviarAgora = true }: { enviar?: boolean } = {}): {
      trocou: boolean;
      texto: string;
    } {
      if (!serie || retido.trim() === "")
        return { trocou: false, texto: liberado };
      const pendente = retido;
      retido = "";
      const trocou = numerosForaDoPayload(pendente, serie, outras).length > 0;
      liberarRetido(trocou ? leituraDaSerie(serie) : pendente, enviarAgora);
      return { trocou, texto: liberado };
    },
  };
}
