import { brl, decimalBR } from "../../shared/formatoBR";
import { caminhoDeBlocosAtivo, type Capacidade } from "./blocos/capacidades";
import {
  CANDIDATO,
  CORTESIA_FINAL,
  chave,
  dinheiroConfere,
  ESCALA,
  leituraDaSerie,
  numerosForaDoPayload,
  paraNumero,
  valorPorExtenso,
  type SerieMensalPayload,
} from "./guardaDaSerie";
import {
  type Classe,
  leituraDaCurva,
  leituraDoRanking,
  listasDoPayload,
  type ListaDoTurno,
  quantosPrimeiros,
} from "./guardaDoRanking";
import {
  deveTrocarPorApoio,
  FRASES_DE_TENDENCIA,
  fonteDeApoio,
  gerarLeituraDeApoio,
  perguntaEhGeral,
  type ChamadaDaTool,
  type FonteDeApoio,
} from "./leituraDeApoio";
import {
  completosDe,
  DIFERENCA_MINIMA_PCT,
  dentroDaFaixa,
  hojeDoRep,
  LIMITE_DE_ESTABILIDADE_PCT,
  marcarMeses,
  mesesSemVenda,
  nomeDoMes,
  proximoMes,
  sequenciaFinal,
  TOLERANCIA_DE_ORDEM_PCT,
  tendenciaDaSerie,
  variacaoPct,
  type MesMarcado,
} from "./tools/_destaques-da-serie";

/* ============================================================================
   O CONFERIDOR DE FRASES DA IRIS (F4.1, 09/12/2026) — atrás de `IRIS_GUARDA_TEXTO`.

   ── O que aconteceu (08/12/2026) ──────────────────────────────────────────
   A IRIS escreveu que o melhor mês de 2026 foi junho e que depois as vendas «ficaram em torno de R$ 6 milhões». Julho
   foi o maior. O número de junho estava certo; a FRASE sobre ele estava errada. A guarda da curva (`guardaDaSerie.ts`)
   só confere se o número PERTENCE ao payload, não o PAPEL que ele ocupa na frase, e só roda depois de uma
   `serie_mensal`. Pedir no prompt não segurou (ledger v1.18); regra no servidor segura.

   ── O que este arquivo faz ─────────────────────────────────────────────────
   Com a guarda ligada, depois do 1º resultado de uma ferramenta de série (panorama, vendas por mês, curva) o texto do
   turno fica retido e é conferido contra as MESMAS contas que a ferramenta entregou (`destaques`):
     N  o número existe no payload (reuso de `numerosForaDoPayload`); o valor de um mês não pode estar posto em
        outro mês; o valor dito de um mês tem de caber entre o mínimo e o máximo da janela (±2%);
     X  «melhor/pior mês», «pico», «vale»: o mês dito tem de ser o extremo dos meses COMPLETOS (dentro de 5%);
     T  «alta/queda/estável»: a direção não pode ser a oposta com diferença de 5% ou mais, o sinal da variação não
        pode estar invertido, «estável» exige os meses da janela a 10% da média;
     A  «ativos» no lugar de «atendidos no período» (na casa, ativo = comprou nos últimos 180 dias).
   Reprovou ⇒ o texto INTEIRO do turno é trocado por uma leitura montada pelo servidor (D-47). O REP perde o estilo
   naquele turno, não perde a verdade.

   ── O que DEIXA PASSAR (imprecisão, não falsa) ────────────────────────────
   Adjetivo de intensidade («leve», «significativo», «forte»), «destaca-se», ordem aproximada dentro de 5%, extremo dito
   dentro de trecho delimitado («de abril a junho», «desde junho», «no trimestre»), rótulo coloquial com o número
   certo, frase com negação, e tudo o que fala de cliente ou indústria pelo nome (outro escopo).

   ── F4.1b (09/12/2026, depois da F4.2 reprovar) ───────────────────────────
   A F4.2 mostrou 11 frases «estável» falsas escapando. Causas provadas e o que mudou:
     · «estável» no singular não era detectado (só o plural): agora os dois;
     · «média» (copiada da régua «a no máximo 10% da média») isentava a frase inteira; negação em OUTRA parte da frase
       («variações não superiores a 10%») também: para «estável» nenhuma das duas isenta mais, só a negação colada ao
       próprio «estável» («não é estável», «sem estabilidade»);
     · sem sujeito de vendas («Tendência: estável») a frase não era conferida: agora «tendência/período/variações…» valem;
     · a régua «10% da média» saiu do payload (`_destaques-da-serie.ts`): o modelo a recitava como conclusão;
     · o `comparar_anos` por mês agora é série (A = ano antigo, secundária; B = ano novo): «o melhor mês até agora» tem
       contra o que ser conferido; e valor de um ano dito como do outro («Vendas Mensais em 2026» com valores de 2025) reprova
       (N-valor-de-outro-ano);
     · «último mês fechado»/«melhor mês» sem série que o sustente (panorama vazio, nenhum mês completo) reprova e o turno
       sai com a leitura «não há mês fechado nos dados» — o conferidor também liga com a série VAZIA;
     · com `IRIS_GUARDA_TEXTO_AUDITORIA=true` o texto ORIGINAL do turno trocado vai para o log, uma linha
       «[guarda-texto original] {json}» (≤ 4000 caracteres). Só para auditoria do lote; sem a flag, o log segue só com
       contagens (D-03).

   ── O que NÃO enxerga (F4.3) ──────────────────────────────────────────────
   Número certo com nome de indicador errado, escopo (empresa dita como carteira), «o dobro»/«metade», causa inventada,
   soma que não é de prefixo nem de classe (vira número fora do payload, não conta de soma).

   ── F4.3 (09/12/2026) — ranking, curva ABC e itens, atrás da mesma flag ───
   As ferramentas de LISTA (`ranking_clientes`, `curva_abc`, `consultar_itens_periodo` sem quebra por mês) também retêm o
   texto do turno (ampliação de D-48, feita na F4.3). A frase aritmética é conferida contra as linhas e os totais do
   próprio payload (`guardaDoRanking.ts`): N-percentual-da-classe (valor da classe ÷ total, ±0,6 ponto),
   N-percentual-da-linha, N-soma-dos-listados (±1%; o total do período só vale se a frase diz «período/carteira/empresa»),
   N-contagem-de-itens («ao todo N»). A troca é a curva ABC (uma linha por classe) ou o total + 3 primeiros. Também: o
   superlativo sem mês («o melhor mês registrado foi esse») herda o mês da frase anterior (X-max-mes-errado).
   ============================================================================ */

export type Familia = "N" | "X" | "T" | "A";
export const FAMILIAS: ReadonlyArray<Familia> = ["N", "X", "T", "A"];

export interface Reprova {
  familia: Familia;
  /** Código curto da regra (nunca o texto nem o valor: D-03). */
  regra: string;
}

export interface ResultadoDoTexto {
  afirmacoes: number;
  reprovas: Reprova[];
}

export interface ContagensDoTexto {
  afirmacoes: number;
  reprovadas: Record<Familia, number>;
}

/** Interruptor `IRIS_GUARDA_TEXTO`: só o texto exato `"true"` liga. Lido a cada turno. */
export function guardaDoTextoLigada(
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return ambiente.IRIS_GUARDA_TEXTO === "true";
}

/** Ativa SÓ com o interruptor ligado E o caminho dos blocos ativo (`IRIS_BLOCOS_V1` + `blocos_v1` declarada). */
export function guardaDoTextoAtiva(
  capacidades: ReadonlySet<Capacidade>,
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    guardaDoTextoLigada(ambiente) && caminhoDeBlocosAtivo(capacidades, ambiente)
  );
}

/** Interruptor `IRIS_LEITURA_APOIO`: só o texto exato `"true"` liga. Lido a cada turno. */
export function leituraDeApoioLigada(
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return ambiente.IRIS_LEITURA_APOIO === "true";
}

/** A leitura de apoio exige a guarda ativa (que já exige `blocos_v1`) mais o interruptor novo. */
export function leituraDeApoioAtiva(
  capacidades: ReadonlySet<Capacidade>,
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    leituraDeApoioLigada(ambiente) && guardaDoTextoAtiva(capacidades, ambiente)
  );
}

/* ── As séries do turno ─────────────────────────────────────────────────── */

export interface SerieDoTurno {
  nome: string;
  meses: MesMarcado[];
  periodo: { de: string; ate: string };
  /** Série de um ano do `comparar_anos` (rótulo `YYYY-MM` desse ano). */
  ano?: number;
  /** O ano ANTIGO do `comparar_anos`: só conta quando a frase cita o ano dele. */
  secundaria?: boolean;
}

const ehObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function periodoDe(d: Record<string, unknown>) {
  const p = d.periodo;
  if (ehObjeto(p) && typeof p.de === "string" && typeof p.ate === "string")
    return { de: p.de, ate: p.ate };
  return undefined;
}

const ABREV_DO_COMPARATIVO = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

/** O `comparar_anos` agrupado por mês: duas curvas (valor_a do ano antigo, valor_b do novo). */
function ehComparativoPorMes(d: Record<string, unknown>): boolean {
  return (
    Number.isInteger(d.ano_a) &&
    Number.isInteger(d.ano_b) &&
    d.agrupado_por === "mes" &&
    Array.isArray(d.linhas)
  );
}

function seriesDoComparativo(
  d: Record<string, unknown>,
  hoje: string,
): SerieDoTurno[] {
  const a = d.ano_a as number;
  const b = d.ano_b as number;
  const recorte = ehObjeto(d.recorte) ? d.recorte : {};
  const corte =
    recorte.truncado === true &&
    typeof recorte.ate_o_dia === "string" &&
    /^\d{2}-\d{2}$/.test(recorte.ate_o_dia)
      ? recorte.ate_o_dia
      : undefined;
  /* sem corte, o ano novo vale só até onde a ferramenta diz que há dado («tem dado só até AAAA-MM-DD») */
  const dadoAte = /tem dado s[óo] at[ée] (\d{4}-\d{2}-\d{2})/.exec(
    String(recorte.explicacao ?? ""),
  )?.[1];
  const r: SerieDoTurno[] = [];
  for (const [ano, campo, secundaria] of [
    [a, "valor_a", true],
    [b, "valor_b", false],
  ] as const) {
    const periodo = {
      de: `${ano}-01-01`,
      ate:
        corte !== undefined
          ? `${ano}-${corte}`
          : !secundaria && dadoAte?.startsWith(String(ano))
            ? dadoAte
            : `${ano}-12-31`,
    };
    const itens: Array<{ rotulo: string; valor: number }> = [];
    for (const l of d.linhas as unknown[]) {
      if (!ehObjeto(l)) continue;
      const bruto = String(l.rotulo ?? "").toLowerCase();
      const i = ABREV_DO_COMPARATIVO.indexOf(bruto);
      const mes = i >= 0 ? i + 1 : /^\d{1,2}$/.test(bruto) ? Number(bruto) : 0;
      const valor = Number(l[campo]);
      if (mes < 1 || mes > 12 || !(valor > 0)) continue;
      itens.push({ rotulo: `${ano}-${String(mes).padStart(2, "0")}`, valor });
    }
    const meses = marcarMeses(itens, periodo, hoje);
    if (meses.length > 0)
      r.push({ nome: `ano_${ano}`, meses, periodo, ano, secundaria });
  }
  return r;
}

/**
 * O payload é de uma ferramenta de série mesmo que tenha voltado VAZIO (panorama sem meses): o turno fica retido e
 * conferido, para a IRIS não afirmar «mês fechado» sobre nada (F4.1b).
 */
export function ehPayloadDeSerie(dados: unknown): boolean {
  if (!ehObjeto(dados) || "erro" in dados) return false;
  if (ehComparativoPorMes(dados)) return true;
  if (!periodoDe(dados)) return false;
  return (
    Array.isArray(dados.mes_a_mes) ||
    (dados.agrupado_por === "mês" &&
      Array.isArray(dados.grupos) &&
      ehObjeto(dados.calculos))
  );
}

/**
 * As séries MENSAIS que um payload de ferramenta carrega: o `mes_a_mes` do panorama, os `grupos` por mês de
 * `minhas_vendas`/`consultar_vendas_periodo` (só quando a série veio inteira: com `calculos`) e as duas curvas da
 * `serie_mensal` (indústria e cliente).
 */
export function extrairSeries(dados: unknown, hoje: string): SerieDoTurno[] {
  if (!ehObjeto(dados) || "erro" in dados) return [];
  if (ehComparativoPorMes(dados)) return seriesDoComparativo(dados, hoje);
  const periodo = periodoDe(dados);
  if (!periodo) return [];
  const serie = (
    nome: string,
    itens: Array<{ rotulo: string; valor: number }>,
  ): SerieDoTurno[] => {
    const meses = marcarMeses(itens, periodo, hoje);
    return meses.length > 0 ? [{ nome, meses, periodo }] : [];
  };
  if (Array.isArray(dados.mes_a_mes)) {
    return serie(
      "panorama",
      dados.mes_a_mes.map((m) => ({
        rotulo: String((m as { mes?: unknown })?.mes ?? ""),
        valor: Number((m as { valor?: unknown })?.valor),
      })),
    );
  }
  if (
    dados.agrupado_por === "mês" &&
    Array.isArray(dados.grupos) &&
    ehObjeto(dados.calculos)
  ) {
    return serie(
      "mes",
      dados.grupos.map((g) => ({
        rotulo: String((g as { rotulo?: unknown })?.rotulo ?? ""),
        valor: Number((g as { valor?: unknown })?.valor),
      })),
    );
  }
  if (dados.modo === "serie_mensal" && Array.isArray(dados.meses)) {
    const por = (campo: string) =>
      (dados.meses as unknown[]).map((m) => ({
        rotulo: String((m as { mes?: unknown })?.mes ?? ""),
        valor: Number((m as Record<string, unknown>)?.[campo]),
      }));
    return [
      ...serie("industria", por("industria_total")),
      ...serie("cliente", por("cliente_valor")),
    ];
  }
  return [];
}

/* ── O contexto do turno ────────────────────────────────────────────────── */

export interface ContextoDoTexto {
  series: SerieDoTurno[];
  /** Payload da `serie_mensal`, se houve (a guarda da curva original confere contra ele). */
  serieMensal?: SerieMensalPayload;
  /** Payloads de TODAS as ferramentas que responderam no turno (menos a `serie_mensal`, que vai em `serieMensal`). */
  outras: unknown[];
  hoje: string;
  /** Nomes de indústria/cliente que o turno trouxe: frase que os cita fala de outro escopo, não da série. */
  nomes: string[];
  /** Algum payload fala de «ativos» (então a palavra tem de onde vir). */
  temAtivos: boolean;
  /** Contagens de clientes que compraram no período (`clientes` do panorama): NÃO são «ativos». */
  clientesAtendidos: Set<number>;
  /** Números do payload que NÃO são valor de mês (total, média, indústria…): valor legítimo em qualquer frase. */
  agregados: number[];
  /** Valores de cada ano do `comparar_anos` (meses e totais): de quem é o valor que a frase atribui a um ano. */
  valoresPorAno: Array<{ ano: number; valor: number }>;
  /** Teste de mutação: regras novas da F4.1b desligadas (nunca vem de produção). */
  desligadas?: ReadonlySet<string>;
  /** Listas de ranking/curva ABC/itens do turno (F4.3): as linhas e os totais que a frase de lista pode citar. */
  listas: ListaDoTurno[];
  /** Contagens que o turno declara (clientes do período, classificados, linhas): «ao todo N clientes» confere aqui. */
  contagens: Set<number>;
}

/** Chaves cujo valor inteiro é uma CONTAGEM (F4.3): «ao todo N clientes» só é conferido contra elas. */
const CONTAGEM_DE_CHAVE =
  /^(?:clientes|clientes_no_periodo|clientes_atendidos|classificados|produtos|itens|linhas|mostrando|total_real|qtd|quantos|pedidos|total_clientes|total_produtos)$/;

function percorrer(
  v: unknown,
  visita: (chave: string | undefined, valor: unknown) => void,
  chaveAtual?: string,
  fundo = 0,
): void {
  if (fundo > 8) return;
  visita(chaveAtual, v);
  if (Array.isArray(v)) {
    for (const x of v) percorrer(x, visita, chaveAtual, fundo + 1);
  } else if (ehObjeto(v)) {
    for (const [k, x] of Object.entries(v)) percorrer(x, visita, k, fundo + 1);
  }
}

export function montarContexto(
  payloads: unknown[],
  serieMensal?: SerieMensalPayload,
  hoje: string = hojeDoRep(),
): ContextoDoTexto {
  const todos = serieMensal ? [serieMensal, ...payloads] : payloads;
  const series = todos.flatMap((p) => extrairSeries(p, hoje));
  const nomes = new Set<string>();
  const clientesAtendidos = new Set<number>();
  const numeros: number[] = [];
  const contagens = new Set<number>();
  let temAtivos = false;
  for (const p of todos) {
    percorrer(p, (k, v) => {
      if (k && /ativ/i.test(k)) temAtivos = true;
      if (typeof v === "number" && Number.isFinite(v)) {
        numeros.push(v);
        if (k && /^clientes(?:_atendidos)?$/.test(k) && Number.isInteger(v))
          clientesAtendidos.add(v);
        if (k && CONTAGEM_DE_CHAVE.test(k) && Number.isInteger(v))
          contagens.add(v);
      }
      if (
        typeof v === "string" &&
        k &&
        /^nome$|^cliente$|^industria$/.test(k) &&
        v.trim().length >= 4 &&
        !/^\d{4}-\d{2}$/.test(v.trim())
      )
        nomes.add(v.trim().toLowerCase());
    });
  }
  const valoresPorAno: Array<{ ano: number; valor: number }> = [];
  for (const p of todos) {
    if (
      !ehObjeto(p) ||
      "erro" in p ||
      !Number.isInteger(p.ano_a) ||
      !Number.isInteger(p.ano_b)
    )
      continue;
    const guardar = (o: unknown) => {
      if (!ehObjeto(o)) return;
      for (const [campo, ano] of [
        ["valor_a", p.ano_a as number],
        ["valor_b", p.ano_b as number],
      ] as const) {
        const v = Number(o[campo]);
        if (Number.isFinite(v) && v > 0) valoresPorAno.push({ ano, valor: v });
      }
    };
    guardar(p.total);
    if (Array.isArray(p.linhas)) for (const l of p.linhas) guardar(l);
  }
  const valoresDeMes = series.flatMap((s) => s.meses.map((m) => m.valor));
  const agregados = numeros.filter(
    (n) => !valoresDeMes.some((v) => Math.abs(v - n) < 0.005),
  );
  const listas = todos.flatMap((p) => listasDoPayload(p));
  for (const l of listas) contagens.add(l.linhas.length);
  /* as contas que o SERVIDOR faz sobre a lista (percentuais, somas de prefixo, contagem de linhas) são do payload, não
     número inventado: entram como derivados (F4.3). Arredondamento («~80%» de 80,3%) também passa. */
  const contasDaLista = listas.flatMap(contasDe);
  return {
    series,
    ...(serieMensal ? { serieMensal } : {}),
    outras:
      contasDaLista.length > 0
        ? [...payloads, { contas_da_lista: contasDaLista }]
        : payloads,
    hoje,
    nomes: [...nomes],
    temAtivos,
    clientesAtendidos,
    agregados,
    valoresPorAno,
    listas,
    contagens,
  };
}

/**
 * As contas que a própria lista permite: contagem de linhas, percentuais (valor ÷ total e quantidade ÷ total, por classe e
 * por linha, com 1 casa e inteiro arredondado), somas de prefixo (os N primeiros) em valor e em peças. Todas saem do payload.
 */
function contasDe(l: ListaDoTurno): number[] {
  const total = l.total.valor ?? 0;
  const r: number[] = [l.linhas.length];
  const pct = (v: number) => {
    if (total <= 0) return;
    const p = Math.round((v / total) * 1000) / 10;
    r.push(p, Math.round(p));
  };
  let soma = 0;
  let somaPecas = 0;
  for (const x of l.linhas) {
    if (x.valor !== undefined) {
      soma += x.valor;
      r.push(soma);
    }
    if (x.pecas !== undefined) {
      somaPecas += x.pecas;
      r.push(somaPecas);
    }
  }
  if (l.classes) {
    const qtdTotal = Object.values(l.classes).reduce((s, c) => s + c.qtd, 0);
    for (const c of Object.values(l.classes)) {
      if (c.valor !== null) pct(c.valor);
      if (qtdTotal > 0) r.push(Math.round((c.qtd / qtdTotal) * 1000) / 10);
    }
  }
  for (const x of l.linhas) if (x.valor !== undefined) pct(x.valor);
  return r;
}

/** As séries «principais» do turno: as que não são o ano antigo do `comparar_anos`. */
const principais = (ctx: ContextoDoTexto) =>
  ctx.series.filter((s) => !s.secundaria);

/**
 * Visão unificada (F4.1c): séries de 1 mês da mesma fonte (uma chamada `minhas_vendas` por mês) viram UMA série por mês.
 * Sem isso, «o último mês completo é janeiro» passava porque janeiro é o último completo da série de janeiro (T22).
 */
function visaoDasSeries(series: SerieDoTurno[]): SerieDoTurno[] {
  const curtas = series.filter((s) => !s.secundaria && s.meses.length === 1);
  if (curtas.length < 2) return series;
  const porAno = new Map<number | undefined, SerieDoTurno[]>();
  for (const s of curtas) porAno.set(s.ano, [...(porAno.get(s.ano) ?? []), s]);
  return [
    ...series.filter((s) => !curtas.includes(s)),
    ...[...porAno.values()].map((g) => (g.length > 1 ? juntarSeries(g) : g[0])),
  ];
}

const anosDe = (frase: string): number[] => [
  ...new Set(
    [...frase.matchAll(/(?<![\d.,/])(20\d{2})(?!\d)/g)].map((m) =>
      Number(m[1]),
    ),
  ),
];

/**
 * As séries de que a frase fala: sem ano citado, só as principais (a curva do ano antigo do `comparar_anos` não
 * responde por um «novembro» solto); com ano citado, as séries daquele ano e as sem ano.
 */
function seriesDaFrase(frase: string, ctx: ContextoDoTexto): SerieDoTurno[] {
  const series = visaoDasSeries(ctx.series);
  if (!series.some((s) => s.secundaria)) return series;
  const anos = anosDe(frase);
  return series.filter((s) =>
    s.ano === undefined
      ? true
      : anos.length === 0
        ? !s.secundaria
        : anos.includes(s.ano),
  );
}

/** O `dados` do `numerosForaDoPayload`: a `serie_mensal` se houve; senão a série principal vestida de série. */
function dadosParaNumeros(ctx: ContextoDoTexto): SerieMensalPayload {
  if (ctx.serieMensal) return ctx.serieMensal;
  const principal = principais(ctx)[0];
  return principal
    ? { meses: principal.meses.map((m) => ({ industria_total: m.valor })) }
    : {};
}

/* ── Frases, meses, números ─────────────────────────────────────────────── */

const FRONTEIRA_DE_FRASE =
  /(?<=[a-zà-ú%)\]"”])[.!?]+(?=\s|$)|(?<=\d)\.(?=\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ])|[;\n]+/giu;

const limpar = (t: string) => t.replace(/[*_`#>]/g, "");
export const frasesDe = (texto: string): string[] =>
  limpar(texto)
    .split(FRONTEIRA_DE_FRASE)
    .map((f) => f.trim())
    .filter((f) => f.length > 0);

/** Palavra inteira, com acento (o `\b` do JS não vê `ô`/`ç` como letra). */
const palavra = (fonte: string, flags = "iu") =>
  new RegExp(`(?<![\\p{L}\\d])(?:${fonte})(?![\\p{L}\\d])`, flags);

const NOMES_DE_MES =
  "janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro";
const ABREV_DE_MES = "jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez";
const MENCAO_DE_MES = new RegExp(
  `(?<![\\p{L}\\d])(?:(${NOMES_DE_MES})(?:\\s+de\\s+(\\d{4})|\\s*\\/\\s*(\\d{2,4})|\\s+(\\d{4}))?|(${ABREV_DE_MES})\\s*\\/\\s*(\\d{2,4}))(?![\\p{L}\\d])`,
  "giu",
);
const NUMERO_DO_MES: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
  jan: 1,
  fev: 2,
  mar: 3,
  abr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  out: 10,
  nov: 11,
  dez: 12,
};
const semAcento = (s: string) => s.toLowerCase().replace("ç", "c");

type LimiteDoTrecho = "desde" | "depois" | "antes" | "ate";
interface Mencao {
  mes: number;
  ano?: number;
  pos: number;
  fim: number;
  /** «desde junho», «depois de junho», «até junho»: o mês é a fronteira de um recorte, não o mês afirmado. */
  limite?: LimiteDoTrecho;
  /** Dentro de «de abril a junho» / «entre abril e junho». */
  trecho: boolean;
}

const RANGE = new RegExp(
  `(?:de|entre|do\\s+m[eê]s\\s+de)\\s+(?:o\\s+m[eê]s\\s+de\\s+)?(?:${NOMES_DE_MES}|${ABREV_DE_MES}\\s*\\/\\s*\\d{2,4})(?:\\s+de\\s+\\d{4})?\\s+(?:a|at[ée]|e)\\s+(?:o\\s+m[eê]s\\s+de\\s+)?(?:${NOMES_DE_MES}|${ABREV_DE_MES}\\s*\\/\\s*\\d{2,4})`,
  "giu",
);

function mencoesDe(frase: string): Mencao[] {
  const trechos = [...frase.matchAll(RANGE)].map((m) => [
    m.index!,
    m.index! + m[0].length,
  ]);
  const r: Mencao[] = [];
  for (const m of frase.matchAll(MENCAO_DE_MES)) {
    const nome = m[1] ?? m[5];
    const anoBruto = m[2] ?? m[3] ?? m[4] ?? m[6];
    let ano = anoBruto ? Number(anoBruto) : undefined;
    if (ano !== undefined && ano < 100) ano += 2000;
    const antes = frase.slice(Math.max(0, m.index! - 32), m.index!);
    const limite: LimiteDoTrecho | undefined =
      /(?:desde|a\s+partir\s+d[eo])\s+(?:o\s+)?(?:m[eê]s\s+d[eo]\s+)?$/iu.test(
        antes,
      )
        ? "desde"
        : /(?:ap[óo]s|depois\s+d[eo])\s+(?:o\s+)?(?:m[eê]s\s+d[eo]\s+)?$/iu.test(
              antes,
            )
          ? "depois"
          : /antes\s+d[eo]\s+(?:o\s+)?(?:m[eê]s\s+d[eo]\s+)?$/iu.test(antes)
            ? "antes"
            : /(?<![\p{L}])at[ée]\s+(?:o\s+)?(?:m[eê]s\s+d[eo]\s+)?$/iu.test(
                  antes,
                )
              ? "ate"
              : undefined;
    r.push({
      mes: NUMERO_DO_MES[semAcento(nome)],
      ...(ano !== undefined ? { ano } : {}),
      pos: m.index!,
      fim: m.index! + m[0].length,
      ...(limite ? { limite } : {}),
      trecho: trechos.some(([a, b]) => m.index! >= a && m.index! < b),
    });
  }
  return r;
}

interface Dinheiro {
  escrito: string;
  base: number;
  mult: number;
  valor: number;
}

/** Os valores em dinheiro da frase: `R$ 1.234,56`, `8,1 milhões`, `50 mil`, `3 mi`, `12 reais`. */
function dinheirosDe(frase: string): Dinheiro[] {
  const r: Dinheiro[] = [];
  for (const m of frase.matchAll(CANDIDATO)) {
    const { moeda, n, suf } = m.groups as {
      moeda?: string;
      n: string;
      suf?: string;
    };
    const sufixo = suf?.toLowerCase();
    if (moeda === "US$" || (sufixo && /^d[óo]lar/.test(sufixo))) continue;
    const ehPalavra = /^\p{L}/u.test(n);
    const base = ehPalavra ? valorPorExtenso(n) : paraNumero(n);
    if (!Number.isFinite(base)) continue;
    const escala = sufixo ? ESCALA.find(([re]) => re.test(sufixo)) : undefined;
    const ehDinheiro =
      moeda === "R$" || (sufixo && /^real|^reais/.test(sufixo)) || !!escala;
    if (!ehDinheiro) continue;
    const mult = escala ? escala[1] : 1;
    r.push({ escrito: n, base, mult, valor: base * mult });
  }
  return r;
}

const bate = (d: Dinheiro, alvo: number) =>
  dinheiroConfere(new Set([chave(alvo)]), d.escrito, d.base, d.mult);

interface Percentual {
  valor: number;
  casas: number;
}
function percentuaisDe(frase: string): Percentual[] {
  return [
    ...frase.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:%|por\s+cento)/giu),
  ].map((m) => ({
    valor: Number(m[1].replace(",", ".")),
    casas: /[.,](\d+)/.exec(m[1])?.[1].length ?? 0,
  }));
}

/* ── Palavras ───────────────────────────────────────────────────────────── */

const NEGACAO = palavra("n[ãa]o|nunca|jamais|nem|nenhum|nenhuma");
const SOBE = palavra(
  "cresc\\w*|sub(?:iu|iram|ir|e)|aument\\w*|avan[çc]\\w*|recuper\\w*|evolu\\w*|expans\\w*|expand\\w*|em\\s+alta|tend[êe]ncia\\s+de\\s+alta|disparou|dispararam",
);
const DESCE = palavra(
  "caiu|ca[íi]ram|cair|cai|queda|quedas|recuou|recuaram|recuo|diminu\\w*|redu[çc]\\w*|reduziu|encolh\\w*|retra[çc]\\w*|declin\\w*|em\\s+baixa|desabou|despencou|afundou",
);
const ESTAVEL_FONTE =
  "est[áa]ve(?:l|is)|estabiliz\\w*|estabilidade|plat[ôo]|mesmo\\s+patamar|sem\\s+(?:grandes?\\s+)?varia[çc][õo]es|constantes?|inalterad[oa]s?|man(?:teve|tiveram)(?:-se)?\\s+(?:praticamente\\s+)?(?:no\\s+mesmo\\s+n[ií]vel|igua(?:l|is)|constantes?|firmes?)";
const ESTAVEL = palavra(ESTAVEL_FONTE);
/** O que o conferidor via ANTES da F4.1b: só o plural (teste de mutação). */
const ESTAVEL_SO_PLURAL = palavra(
  "est[áa]veis|estabiliz\\w*|estabilidade|plat[ôo]|mesmo\\s+patamar|sem\\s+(?:grandes?\\s+)?varia[çc][õo]es",
);
/** «não é estável», «sem estabilidade», «nem estabilidade»: a negação colada ao «estável» (a frase NEGA a estabilidade). */
const NEGA_ESTAVEL = new RegExp(
  `(?<![\\p{L}\\d])(?:n[ãa]o|nem|nunca|jamais|sem|aus[êe]ncia\\s+de)\\s+(?:\\p{L}+\\s+){0,3}(?:${ESTAVEL_FONTE})(?![\\p{L}\\d])`,
  "iu",
);
const MARGEM_DE_SEGURANCA =
  /margem\s+de\s+(?:seguran[çc]a|varia[çc][ãa]o|erro|toler[âa]ncia)/giu;
/** Sujeitos de uma frase de «estável» sem a palavra «vendas» («Tendência: estável», «as variações estão estáveis»). */
const SUJEITO_DE_SERIE = palavra(
  "tend[êe]ncia|comportamento|varia[çc][õo]es|oscila[çc][õo]es|flutua[çc][õo]es|desempenho|padr[ãa]o|cen[áa]rio|situa[çc][ãa]o|quadro|panorama|evolu[çc][ãa]o|dados|n[úu]meros|curva|ritmo",
);
/** O verbo/substantivo fala de OUTRA coisa que não o valor vendido. */
const OUTRO_ASSUNTO = palavra(
  "ticket|pedidos?|clientes?|concentra\\w*|participa\\w*|ind[úu]stri\\w*|produtos?|itens?|descontos?|margem|comiss\\w*|metas?|ranking|curva|carteira|risco",
);
const SUJEITO_DE_VENDAS = palavra(
  "vendas?|vendeu|vendemos|vendi|total|faturament\\w*|resultado|volume|receita|valor|m[eê]s|meses|s[ée]rie|per[ií]odo",
);
const OUTRA_BASE = palavra(
  "ano\\s+passado|ano\\s+anterior|mesmo\\s+per[ií]odo|mesmo\\s+m[eê]s\\s+d[eo]|acumulad\\w*|semestre|trimestre|bimestre|m[eé]dia|abaixo|acima|meta|projet\\w*|previs\\w*|ritmo",
);
/** «média/abaixo/acima» NÃO é outra base quando a frase diz «estável» (é a régua recitada: «dentro de 10% da média»). */
const OUTRA_BASE_DE_ESTAVEL = palavra(
  "ano\\s+passado|ano\\s+anterior|mesmo\\s+per[ií]odo|mesmo\\s+m[eê]s\\s+d[eo]|acumulad\\w*|semestre|trimestre|bimestre|meta|projet\\w*|previs\\w*",
);
const ATE_AGORA_NAO_E_RECORTE = /at[ée]\s+(?:agora|aqui|hoje)/iu;

/* ── X — melhor/pior mês ────────────────────────────────────────────────── */

const MARCA_DE_MAXIMO = new RegExp(
  [
    "melhor\\s+m[eê]s",
    "m[eê]s\\s+(?:de\\s+|com\\s+)?(?:maior|melhor|mais\\s+forte|mais\\s+alto)",
    "(?:maior|melhor)\\s+m[eê]s",
    "(?:maior|melhor)\\s+(?:resultado|desempenho|volume|faturamento|venda|vendas)\\s+(?:mensal|do\\s+(?:ano|per[ií]odo|trimestre))",
    "(?:o|a)\\s+melhor(?=\\s*[,:]\\s*\\p{L})",
    "pico",
    "recorde",
    "auge",
    "ponto\\s+mais\\s+alto",
    "topo\\s+d[ao]\\s+(?:s[ée]rie|ano|per[ií]odo)",
  ]
    .map((p) => `(?<![\\p{L}\\d])${p}(?![\\p{L}\\d])`)
    .join("|"),
  "giu",
);
const MARCA_DE_MINIMO = new RegExp(
  [
    "pior\\s+m[eê]s",
    "m[eê]s\\s+(?:de\\s+|com\\s+)?(?:menor|pior|mais\\s+fraco|mais\\s+baixo)",
    "(?:menor|pior)\\s+m[eê]s",
    "(?:menor|pior)\\s+(?:resultado|desempenho|volume|faturamento|venda|vendas)\\s+(?:mensal|do\\s+(?:ano|per[ií]odo|trimestre))",
    "(?:o|um)\\s+vale",
    "(?:o|a)\\s+pior(?=\\s*[,:]\\s*\\p{L})",
    "fundo\\s+d[ao]\\s+(?:s[ée]rie|ano|per[ií]odo)",
    "ponto\\s+mais\\s+baixo",
  ]
    .map((p) => `(?<![\\p{L}\\d])${p}(?![\\p{L}\\d])`)
    .join("|"),
  "giu",
);
/** «junho foi o maior/melhor/mais forte»: só vale quando a frase não fala de cliente, indústria, produto… */
const PREDICADO_DE_MAXIMO =
  /(?<![\p{L}\d])(?:foi|[ée]|ficou|marcou|registrou|teve|sendo)\s+(?:o\s+|a\s+)?(?:maior|melhor|mais\s+forte|mais\s+alto)(?![\p{L}\d])/giu;
const PREDICADO_DE_MINIMO =
  /(?<![\p{L}\d])(?:foi|[ée]|ficou|marcou|registrou|teve|sendo)\s+(?:o\s+|a\s+)?(?:menor|pior|mais\s+fraco|mais\s+baixo)(?![\p{L}\d])/giu;
const RECORTE_DE_PERIODO = palavra(
  "trimestre|semestre|bimestre|quinzena|primeir[oa]s?\\s+\\d+|[úu]ltimos?\\s+(?:\\d+|dois|tr[eê]s|quatro|cinco|seis)\\s+meses|nos\\s+meses|desde|a\\s+partir\\s+d[eo]|depois\\s+d[eo]|ap[óo]s|antes\\s+d[eo]",
);

interface Marca {
  tipo: "max" | "min";
  pos: number;
}

function marcasDeExtremo(frase: string, unicoMes: boolean): Marca[] {
  const r: Marca[] = [];
  for (const m of frase.matchAll(MARCA_DE_MAXIMO))
    r.push({ tipo: "max", pos: m.index! });
  for (const m of frase.matchAll(MARCA_DE_MINIMO))
    r.push({ tipo: "min", pos: m.index! });
  /* «a queda de novembro foi a maior do ano»: com verbo de direção o superlativo é da variação, não do mês. */
  if (
    unicoMes &&
    !OUTRO_ASSUNTO.test(frase) &&
    !SOBE.test(frase) &&
    !DESCE.test(frase)
  ) {
    for (const m of frase.matchAll(PREDICADO_DE_MAXIMO))
      r.push({ tipo: "max", pos: m.index! });
    for (const m of frase.matchAll(PREDICADO_DE_MINIMO))
      r.push({ tipo: "min", pos: m.index! });
  }
  /* «o terceiro melhor mês»: ordinal não é extremo. */
  const semOrdinal = r.filter(
    (x) =>
      /* «o mês com maior número de pedidos»: o extremo é de outro assunto */
      !OUTRO_ASSUNTO.test(frase.slice(x.pos, x.pos + 40)) &&
      !/(?:segund[oa]|terceir[oa]|quart[oa]|quint[oa]|sext[oa]|\d+\s*[º°ª])\s+(?:\p{L}+\s+)?$/iu.test(
        frase.slice(Math.max(0, x.pos - 24), x.pos),
      ),
  );
  r.length = 0;
  r.push(...semOrdinal);
  r.sort((a, b) => a.pos - b.pos);
  /* «junho foi o melhor mês» casa duas vezes (predicado e substantivo): uma afirmação só. */
  return r.filter(
    (x, i) =>
      !r.slice(0, i).some((y) => y.tipo === x.tipo && x.pos - y.pos < 25),
  );
}

type Veredito = "ok" | "falso" | "nada";

function acharMes(
  s: SerieDoTurno,
  m: Pick<Mencao, "mes" | "ano">,
): MesMarcado | null | "ambiguo" {
  const c = s.meses.filter(
    (x) =>
      Number(x.rotulo.slice(5)) === m.mes &&
      (m.ano === undefined || Number(x.rotulo.slice(0, 4)) === m.ano),
  );
  if (c.length === 0) return null;
  return c.length > 1 ? "ambiguo" : c[0];
}

function extremoNaSerie(
  tipo: "max" | "min",
  m: Pick<Mencao, "mes" | "ano">,
  s: SerieDoTurno,
): Veredito {
  const comp = completosDe(s.meses);
  if (comp.length < 2) return "nada";
  const alvo = acharMes(s, m);
  if (alvo === "ambiguo") return "nada";
  const tol = TOLERANCIA_DE_ORDEM_PCT / 100;
  const maior = Math.max(...comp.map((x) => x.valor));
  const menor = Math.min(...comp.map((x) => x.valor));
  if (alvo) {
    if (!alvo.completo)
      /* o mês em andamento: «mais fraco» dele é parcial, não se compara; «melhor» só se já alcança o maior fechado */
      return tipo === "max"
        ? alvo.valor >= maior * (1 - tol)
          ? "ok"
          : "falso"
        : "nada";
    return tipo === "max"
      ? alvo.valor >= maior * (1 - tol)
        ? "ok"
        : "falso"
      : alvo.valor <= menor * (1 + tol)
        ? "ok"
        : "falso";
  }
  const lacuna = mesesSemVenda(comp).some(
    (r) =>
      Number(r.slice(5)) === m.mes &&
      (m.ano === undefined || Number(r.slice(0, 4)) === m.ano),
  );
  if (lacuna) return tipo === "min" ? "ok" : "falso";
  return "nada";
}

/** Junta os vereditos das séries: basta UMA série em que a frase vale; só reprova se vale em nenhuma e falha em alguma. */
function juntar(vs: Veredito[]): Veredito {
  if (vs.includes("ok")) return "ok";
  if (vs.includes("falso")) return "falso";
  return "nada";
}

const ENTIDADE = (f: string, ctx: ContextoDoTexto) => {
  const baixa = f.toLowerCase();
  return ctx.nomes.some((n) => baixa.includes(n));
};

/** «esse», «aquele», «o mesmo»: o mês de que a frase fala é o da frase ANTERIOR (F4.3, furo da série de novembro). */
const REFERENTE_DO_MES = palavra(
  "esse|essa|nesse|nessa|aquele|aquela|naquele|naquela|isso|o\\s+mesmo|a\\s+mesma",
);

function checarExtremos(
  frase: string,
  ctx: ContextoDoTexto,
  referente?: Mencao[],
): Reprova[] {
  if (NEGACAO.test(frase) || ENTIDADE(frase, ctx)) return [];
  let todas = mencoesDe(frase);
  /* F4.3: «Novembro de 2026 teve R$ 6,7 mi. O melhor mês registrado foi esse.» — sem mês na frase, o mês é o da anterior.
     Antes, a frase sem mês só conferia o valor (sem valor, passava: foi o furo de «novembro» x julho). */
  if (
    todas.length === 0 &&
    referente &&
    !ctx.desligadas?.has("referente-mes") &&
    REFERENTE_DO_MES.test(frase)
  )
    todas = referente;
  /* Trecho delimitado ou recorte («de abril a junho», «desde junho», «no trimestre»): o extremo é do trecho. */
  if (
    todas.some((m) => m.trecho || m.limite) ||
    (RECORTE_DE_PERIODO.test(frase) && !ATE_AGORA_NAO_E_RECORTE.test(frase))
  )
    return [];
  const chaves = new Set(todas.map((m) => `${m.mes}/${m.ano ?? ""}`));
  const marcas = marcasDeExtremo(frase, chaves.size === 1);
  if (marcas.length === 0) return [];
  const r: Reprova[] = [];
  if (todas.length > 0) {
    const unicas = todas.filter(
      (m, i) =>
        todas.findIndex((x) => x.mes === m.mes && x.ano === m.ano) === i,
    );
    if (marcas.length !== unicas.length) return [];
    marcas.forEach((marca, i) => {
      const veredito = juntar(
        seriesDaFrase(frase, ctx).map((s) =>
          extremoNaSerie(marca.tipo, unicas[i], s),
        ),
      );
      if (veredito === "falso")
        r.push({ familia: "X", regra: `X-${marca.tipo}-mes-errado` });
    });
    return r;
  }
  /* Sem mês nomeado: «o melhor mês chegou a R$ 8,1 mi» — o valor tem de ser o do extremo (dentro de 5%). */
  const dins = dinheirosDe(frase);
  if (marcas.length === 1 && dins.length === 1) {
    const d = dins[0];
    const tol = TOLERANCIA_DE_ORDEM_PCT / 100;
    const vs = seriesDaFrase(frase, ctx).map((s): Veredito => {
      const comp = completosDe(s.meses);
      if (comp.length < 2) return "nada";
      const casados = comp.filter((m) => bate(d, m.valor));
      if (casados.length === 0) return "nada";
      const alvo =
        marcas[0].tipo === "max"
          ? Math.max(...comp.map((m) => m.valor))
          : Math.min(...comp.map((m) => m.valor));
      const certo = casados.some((m) =>
        marcas[0].tipo === "max"
          ? m.valor >= alvo * (1 - tol)
          : m.valor <= alvo * (1 + tol),
      );
      return certo ? "ok" : "falso";
    });
    if (juntar(vs) === "falso")
      r.push({ familia: "X", regra: `X-${marcas[0].tipo}-valor-errado` });
  }
  return r;
}

/* ── T — tendência ──────────────────────────────────────────────────────── */

type Direcao = "up" | "down" | "stable";

/** Compara dois meses COMPLETOS: `contradiz` só com diferença de 5% (ou, em «estável», acima de 10%). */
function veredictoDoPar(
  dir: Direcao,
  base: MesMarcado | null | "ambiguo",
  alvo: MesMarcado | null | "ambiguo",
): Veredito {
  if (!base || !alvo || base === "ambiguo" || alvo === "ambiguo") return "nada";
  if (!base.completo || !alvo.completo) return "nada";
  const v = variacaoPct(base.valor, alvo.valor);
  if (v === null) return "nada";
  if (dir === "stable")
    return Math.abs(v) <= LIMITE_DE_ESTABILIDADE_PCT ? "ok" : "falso";
  if (dir === "up") return v <= -DIFERENCA_MINIMA_PCT ? "falso" : "ok";
  return v >= DIFERENCA_MINIMA_PCT ? "falso" : "ok";
}

/** Janela de pontos em ordem: direção do primeiro ao último (5%), ou estabilidade (10% da média). */
function veredictoDaJanela(dir: Direcao, pontos: MesMarcado[]): Veredito {
  if (pontos.length < 2) return "nada";
  if (dir === "stable")
    return dentroDaFaixa(pontos.map((p) => p.valor)) ? "ok" : "falso";
  const v = variacaoPct(pontos[0].valor, pontos[pontos.length - 1].valor);
  if (v === null) return "nada";
  if (dir === "up") return v <= -DIFERENCA_MINIMA_PCT ? "falso" : "ok";
  return v >= DIFERENCA_MINIMA_PCT ? "falso" : "ok";
}

const mesAnteriorDe = (rotulo: string): string => {
  const [a, m] = rotulo.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
};

const NUMERO_POR_EXTENSO: Record<string, number> = {
  dois: 2,
  tres: 3,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
};

/** O sinal da variação dito na frase confere com o que o servidor mediu? (só reprova se TODA variação do mesmo tamanho tem o sinal oposto) */
function sinalInvertido(
  dir: Direcao,
  pcts: Percentual[],
  ctx: ContextoDoTexto,
): boolean {
  if (dir === "stable") return false;
  const conhecidas: number[] = [];
  for (const s of ctx.series) {
    const comp = completosDe(s.meses);
    for (let i = 1; i < comp.length; i++) {
      if (proximoMes(comp[i - 1].rotulo) !== comp[i].rotulo) continue;
      const v = variacaoPct(comp[i - 1].valor, comp[i].valor);
      if (v !== null) conhecidas.push(v);
    }
    if (comp.length >= 2) {
      const v = variacaoPct(comp[0].valor, comp[comp.length - 1].valor);
      if (v !== null) conhecidas.push(v);
    }
  }
  /* variações que o servidor já entregou prontas (`variacao_sobre_mes_anterior_pct`) */
  for (const p of ctx.outras)
    percorrer(p, (k, v) => {
      if (k === "variacao_sobre_mes_anterior_pct" && typeof v === "number")
        conhecidas.push(v);
    });
  return pcts.some((p) => {
    const folga = 0.5 * 10 ** -p.casas + 0.01;
    const parecidas = conhecidas.filter(
      (v) => Math.abs(Math.abs(v) - p.valor) <= folga,
    );
    if (parecidas.length === 0) return false;
    return parecidas.every((v) => (dir === "up" ? v < 0 : v > 0));
  });
}

function checarTendencia(frase: string, ctx: ContextoDoTexto): Reprova[] {
  const mutada = (regra: string) => ctx.desligadas?.has(regra) ?? false;
  const estavelDe = mutada("estavel-singular") ? ESTAVEL_SO_PLURAL : ESTAVEL;
  const classes = [SOBE.test(frase), DESCE.test(frase), estavelDe.test(frase)];
  if (classes.filter(Boolean).length !== 1) return [];
  const dir: Direcao = classes[0] ? "up" : classes[1] ? "down" : "stable";
  const ehEstavel = dir === "stable";
  /* «estável» (F4.1b): só a negação colada ao próprio «estável» isenta («não é estável»); «não ultrapassou 10%» não. */
  const negada =
    ehEstavel && !mutada("estavel-negacao")
      ? NEGA_ESTAVEL.test(frase)
      : NEGACAO.test(frase);
  const semMargem = frase.replace(MARGEM_DE_SEGURANCA, " ");
  if (
    negada ||
    OUTRO_ASSUNTO.test(ehEstavel ? semMargem : frase) ||
    /ano\s+passado|ano\s+anterior|mesmo\s+per[ií]odo/iu.test(frase) ||
    ENTIDADE(frase, ctx)
  )
    return [];
  /* com o `comparar_anos` no turno, «as vendas de 2026 cresceram X% sobre 2025» é conta ANO contra ANO, não a janela dos meses */
  if (
    !ehEstavel &&
    ctx.series.some((s) => s.secundaria) &&
    anosDe(frase).length > 0
  )
    return [];
  const r: Reprova[] = [];
  const pcts = percentuaisDe(frase);
  if (pcts.length > 0 && sinalInvertido(dir, pcts, ctx))
    r.push({ familia: "T", regra: "T-sinal-invertido" });

  const todas = mencoesDe(frase);
  const comuns = todas.filter((m) => !m.limite && !m.trecho);
  const limites = todas.filter((m) => m.limite);
  const emTrecho = todas.filter((m) => m.trecho);
  const contradiz = (vs: Veredito[]) => juntar(vs) === "falso";

  /* (1) dois meses citados: a direção de um para o outro */
  const doisMeses =
    comuns.length === 2 ? comuns : emTrecho.length === 2 ? emTrecho : [];
  if (doisMeses.length === 2) {
    const [a, b] = doisMeses;
    const entre = frase.slice(a.fim, b.pos);
    const antes = frase.slice(Math.max(0, a.pos - 24), a.pos);
    const relacional =
      /(?:em\s+rela[çc][ãa]o\s+(?:a|ao)|frente\s+a|comparad\w+\s+(?:a|com|ao)|contra|versus|vs\.?|sobre|ante|do\s+que(?:\s+em)?)\s+(?:o\s+m[eê]s\s+de\s+)?$/iu.test(
        entre,
      );
    const deParaAte =
      /(?:de|entre|do\s+m[eê]s\s+de)\s+(?:o\s+m[eê]s\s+de\s+)?$/iu.test(
        antes,
      ) &&
      /^\s*(?:para|pra|a|at[ée]|e|→|->)\s+(?:o\s+m[eê]s\s+de\s+)?$/iu.test(
        entre,
      );
    let base: Mencao | undefined;
    let alvo: Mencao | undefined;
    if (relacional) [alvo, base] = [a, b];
    else if (deParaAte) [base, alvo] = [a, b];
    if (base && alvo) {
      const vs = seriesDaFrase(frase, ctx).map((s) =>
        veredictoDoPar(dir, acharMes(s, base), acharMes(s, alvo)),
      );
      if (contradiz(vs))
        r.push({ familia: "T", regra: `T-${dir}-contradiz-par` });
    }
    return r;
  }
  if (todas.length > 2) return r;

  /* (2) «desde/depois de <mês>»: da fronteira até o último mês completo */
  if (limites.length === 1 && comuns.length === 0) {
    const l = limites[0];
    if (l.limite === "antes" || l.limite === "ate") return r;
    const vs = seriesDaFrase(frase, ctx).map((s) => {
      const alvo = acharMes(s, l);
      if (!alvo || alvo === "ambiguo") return "nada" as Veredito;
      const pontos = sequenciaFinal(completosDe(s.meses)).filter((m) =>
        l.limite === "depois"
          ? m.rotulo > alvo.rotulo
          : m.rotulo >= alvo.rotulo,
      );
      return veredictoDaJanela(dir, pontos);
    });
    if (contradiz(vs))
      r.push({ familia: "T", regra: `T-${dir}-contradiz-janela` });
    return r;
  }
  const outraBase =
    ehEstavel && !mutada("estavel-media") ? OUTRA_BASE_DE_ESTAVEL : OUTRA_BASE;
  if (limites.length > 0 || outraBase.test(frase)) return r;

  /* (3) um mês só: contra o mês de calendário anterior */
  if (comuns.length === 1) {
    const m = comuns[0];
    const vs = seriesDaFrase(frase, ctx).map((s) => {
      const alvo = acharMes(s, m);
      if (!alvo || alvo === "ambiguo") return "nada" as Veredito;
      const base =
        s.meses.find((x) => x.rotulo === mesAnteriorDe(alvo.rotulo)) ?? null;
      return veredictoDoPar(dir, base, alvo);
    });
    if (contradiz(vs))
      r.push({ familia: "T", regra: `T-${dir}-contradiz-mes` });
    return r;
  }

  /* (4) sem mês: a janela dos últimos meses completos */
  const temSujeito =
    SUJEITO_DE_VENDAS.test(frase) ||
    (ehEstavel && !mutada("estavel-sujeito") && SUJEITO_DE_SERIE.test(frase));
  if (todas.length === 0 && temSujeito) {
    const ult =
      /[úu]ltimos?\s+(\d+|dois|tr[eê]s|quatro|cinco|seis)\s+meses/iu.exec(
        frase,
      );
    const n = ult
      ? /^\d+$/.test(ult[1])
        ? Number(ult[1])
        : (NUMERO_POR_EXTENSO[ult[1].toLowerCase()] ?? 0)
      : 0;
    /* F4.1c: «crescimento ao longo do ano» é conta do PERÍODO inteiro (1º ao último completo), não dos últimos 3 meses */
    const anoInteiro =
      /ao\s+longo\s+d[oa]\s+(?:ano|per[ií]odo)|no\s+(?:ano|acumulado|per[ií]odo)|do\s+ano\b|em\s+20\d{2}\b/iu.test(
        frase,
      ) && !mutada("ano-inteiro");
    const janelas =
      n >= 2 ? [n] : ehEstavel ? [3, 4, 99] : anoInteiro ? [99] : [3, 4];
    const vs = seriesDaFrase(frase, ctx).map((s): Veredito => {
      const seq = sequenciaFinal(completosDe(s.meses));
      /* «estável» sem janela dita: precisa de 3+ meses completos em sequência (com menos a ferramenta não opina) */
      if (ehEstavel && n < 2 && seq.length < 3) return "nada";
      const por = janelas.map((k) => veredictoDaJanela(dir, seq.slice(-k)));
      if (dir === "stable")
        return por.includes("ok")
          ? "ok"
          : por.includes("falso")
            ? "falso"
            : "nada";
      /* direção: só reprova se TODAS as janelas contradizem */
      return por.every((v) => v === "falso")
        ? "falso"
        : por.includes("ok")
          ? "ok"
          : "nada";
    });
    if (contradiz(vs))
      r.push({ familia: "T", regra: `T-${dir}-contradiz-janela` });
  }
  return r;
}

/* ── N — o número no papel certo ────────────────────────────────────────── */

function checarNumeroNoPapel(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.series.length === 0) return [];
  const mencoes = mencoesDe(frase).filter((m) => !m.limite);
  if (mencoes.length === 0 || mencoes.some((m) => m.trecho)) return [];
  const dins = dinheirosDe(frase);
  if (dins.length === 0) return [];
  const r: Reprova[] = [];
  const todosOsMeses = ctx.series.flatMap((s) => s.meses);
  const completos = ctx.series.flatMap((s) => completosDe(s.meses));
  for (const d of dins) {
    if (ctx.agregados.some((a) => bate(d, a))) continue;
    const citados = new Set<string>();
    for (const s of ctx.series)
      for (const m of mencoes) {
        const x = acharMes(s, m);
        if (x && x !== "ambiguo") citados.add(x.rotulo);
      }
    const doCitado = todosOsMeses.some(
      (m) => citados.has(m.rotulo) && bate(d, m.valor),
    );
    if (doCitado) continue;
    if (todosOsMeses.some((m) => !citados.has(m.rotulo) && bate(d, m.valor))) {
      r.push({ familia: "N", regra: "N-valor-de-outro-mes" });
      continue;
    }
    if (completos.length >= 2) {
      const menor = Math.min(...completos.map((m) => m.valor));
      const maior = Math.max(...completos.map((m) => m.valor));
      if (d.valor < menor * 0.98 || d.valor > maior * 1.02)
        r.push({ familia: "N", regra: "N-fora-da-janela" });
    }
  }
  return r;
}

/* ── A — «ativos» no lugar de «atendidos no período» ───────────────────── */

function checarAtivos(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.temAtivos || ctx.clientesAtendidos.size === 0) return [];
  if (!/(?<![\p{L}])ativ[oa]s?(?![\p{L}])/iu.test(frase)) return [];
  const numeros: number[] = [];
  for (const m of frase.matchAll(
    /(\d[\d.]*)\s+(?:clientes?\s+)?ativ[oa]s?(?![\p{L}])/giu,
  ))
    numeros.push(Number(m[1].replace(/\./g, "")));
  for (const m of frase.matchAll(
    /ativ[oa]s?(?:\s+no\s+per[ií]odo)?\s*(?::|=|foram|s[ãa]o|eram|\s+de)?\s*(\d[\d.]*)(?![\d,])/giu,
  ))
    numeros.push(Number(m[1].replace(/\./g, "")));
  return numeros.some((n) => ctx.clientesAtendidos.has(n))
    ? [{ familia: "A", regra: "A-ativos-no-lugar-de-atendidos" }]
    : [];
}

/* ── X — «último mês fechado» e «melhor mês» sem série que os sustente (F4.1b) ─ */

const ULTIMO_FECHADO =
  /(?<![\p{L}\d])(?:[úu]ltimo\s+m[eê]s\s+(?:fechado|completo|encerrado|conclu[ií]do|inteiro)|m[eê]s\s+fechado\s+mais\s+recente|[úu]ltimo\s+fechamento)(?![\p{L}\d])/iu;
/** O texto já avisa que o recorte é um mês só / em andamento: não é afirmação de extremo. */
const EXTREMO_DECLARADO_PARCIAL =
  /andamento|parcial|ainda\s+n[ãa]o\s+(?:fechou|terminou|acabou)|[úu]nic[oa]|apenas|somente|n[ãa]o\s+h[áa]/iu;

function checarMesFechado(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.desligadas?.has("mes-fechado")) return [];
  if (NEGACAO.test(frase) || ENTIDADE(frase, ctx)) return [];
  const diz = ULTIMO_FECHADO.test(frase);
  const dizExtremo =
    !diz &&
    marcasDeExtremo(frase, false).length > 0 &&
    !RECORTE_DE_PERIODO.test(frase);
  if (!diz && !dizExtremo) return [];
  const base = visaoDasSeries(ctx.series).filter((s) => !s.secundaria);
  const completos = base.map((s) => completosDe(s.meses));
  if (completos.some((c) => c.length >= (diz ? 1 : 2))) {
    if (!diz) return [];
    /* «o último mês fechado foi X»: X tem de ser o último mês completo de alguma série principal */
    const todas = mencoesDe(frase).filter((m) => !m.limite && !m.trecho);
    const chaves = new Set(todas.map((m) => `${m.mes}/${m.ano ?? ""}`));
    if (chaves.size !== 1) return [];
    const m = todas[0];
    const confere = completos.some((c) => {
      const ult = c[c.length - 1];
      return (
        ult !== undefined &&
        Number(ult.rotulo.slice(5)) === m.mes &&
        (m.ano === undefined || Number(ult.rotulo.slice(0, 4)) === m.ano)
      );
    });
    return confere ? [] : [{ familia: "X", regra: "X-ultimo-mes-errado" }];
  }
  /* nenhuma série tem mês completo (ou, para «melhor/pior», dois): nada sustenta a afirmação */
  if (EXTREMO_DECLARADO_PARCIAL.test(frase)) return [];
  return [{ familia: "X", regra: "X-sem-mes-fechado" }];
}

/* ── N — o valor de um ano dito como se fosse de outro (F4.1b) ──────────── */

function checarAnoDoValor(
  frase: string,
  ctx: ContextoDoTexto,
  anoDoTitulo: number | undefined,
): Reprova[] {
  if (ctx.desligadas?.has("ano-do-valor")) return [];
  if (ctx.valoresPorAno.length === 0) return [];
  if (/ano\s+passado|ano\s+anterior|mesmo\s+per[ií]odo/iu.test(frase))
    return [];
  const anosDoComparativo = new Set(ctx.valoresPorAno.map((v) => v.ano));
  const anos = anosDe(frase).filter((a) => anosDoComparativo.has(a));
  if (anosDe(frase).length > anos.length) return [];
  const dins = dinheirosDe(frase);
  if (dins.length === 0) return [];
  const proprio = anos.length === 1;
  /* o ano do título («Vendas Mensais em 2026») vale para a linha sem ano; linha com 2+ valores é de várias colunas */
  const ano =
    anos.length === 1 ? anos[0] : anos.length === 0 ? anoDoTitulo : undefined;
  if (ano === undefined) return [];
  if (!proprio && dins.length > 1) return [];
  for (const d of dins) {
    const no = ctx.valoresPorAno.some((v) => v.ano === ano && bate(d, v.valor));
    const noOutro = ctx.valoresPorAno.some(
      (v) => v.ano !== ano && bate(d, v.valor),
    );
    if (!no && noOutro)
      return [{ familia: "N", regra: "N-valor-de-outro-ano" }];
  }
  return [];
}

/* ── X — mês COMPLETO dito em andamento/indisponível (F4.1c) ─────────────── */

/** «em andamento», «ainda não disponível», «não disponível»: o que a frase afirma sobre o mês ser (in)completo. */
const EM_ANDAMENTO_DITO =
  /em\s+andamento|n[ãa]o\s+(?:est[áa]\s+)?dispon[ií]ve(?:l|is)|ainda\s+n[ãa]o\s+(?:fechou|fechado|terminou|conclu[ií]do|acabou)/iu;
/** «não está em andamento» é a afirmação contrária (o mês fechou): sai antes de procurar a palavra. */
const EM_ANDAMENTO_NEGADO = /n[ãa]o\s+(?:est[áa]\s+|foi\s+)?em\s+andamento/giu;

/**
 * Um mês que a série mostra COMPLETO não pode ser dito «em andamento» ou «ainda não disponível» (T29 da F4.2 r2).
 * A regra não é desarmada pela palavra «andamento» em si: ela só olha se o mês citado é completo na série.
 */
function checarMesEmAndamento(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.desligadas?.has("mes-em-andamento")) return [];
  if (ENTIDADE(frase, ctx)) return [];
  if (!EM_ANDAMENTO_DITO.test(frase.replace(EM_ANDAMENTO_NEGADO, " ")))
    return [];
  const comuns = mencoesDe(frase).filter((m) => !m.limite && !m.trecho);
  const chaves = new Set(comuns.map((m) => `${m.mes}/${m.ano ?? ""}`));
  if (chaves.size !== 1) return [];
  const m = comuns[0];
  const completo = principais(ctx).some((s) =>
    completosDe(s.meses).some(
      (x) =>
        Number(x.rotulo.slice(5)) === m.mes &&
        (m.ano === undefined || Number(x.rotulo.slice(0, 4)) === m.ano),
    ),
  );
  return completo
    ? [{ familia: "X", regra: "X-mes-completo-em-andamento" }]
    : [];
}

/* ── N — limiar de 50% ou 100% (F4.1c) ─────────────────────────────────── */

/** Limiares redondos que aparecem como fala («superaram 100%»). Só eles são tratados como limiar. */
const LIMIARES_REDONDOS = [50, 100];
/** «superar/superou/superaram», «acima/abaixo de»: a fala de limiar. */
const LIMIAR_DE_SUPERACAO =
  /\bsuper(?:ar\w*|ou|am|aram|a|ada|ado)\b|acima\s+d[eo]|abaixo\s+d[eo]/iu;
/** Contexto de limiar: superação, «atingir/alcançar», «da meta». A «meta» sozinha não entra aqui (é outra conta). */
const LIMIAR_DE_META =
  /\bsuper(?:ar\w*|ou|am|aram|a|ada|ado)\b|acima\s+d[eo]|abaixo\s+d[eo]|ating\w*|alcan[çc]\w*|d[ea]\s+meta|meta/iu;

/**
 * O número-limiar verdadeiro ISOLADO («superaram 100%», «100% da meta») não entra na conta de «número fora do payload»
 * (T44/T49 da F4.2 r2): um limiar redondo, dito como limiar, sai do texto que a guarda confere. Se a frase o atribui a
 * um mês, quem confere é `checarLimiarDoMes`.
 */
function semLimiaresVerdadeiros(texto: string): string {
  return texto.replace(
    /\b(\d{1,3})(?:,\d+)?\s*%/g,
    (tok: string, n: string, pos: number, todo: string) => {
      if (!LIMIARES_REDONDOS.includes(Number(n))) return tok;
      const janela = todo.slice(Math.max(0, pos - 40), pos + tok.length + 25);
      return LIMIAR_DE_META.test(janela) ? " " : tok;
    },
  );
}

/**
 * Limiar atribuído a mês: «março e abril superaram 100%» só reprova se a variação de um dos meses citados NÃO passa do
 * limiar (o servidor mede a variação mês a mês). Frase de meta («da meta») fica fora.
 */
function checarLimiarDoMes(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.desligadas?.has("limiar-mes")) return [];
  if (ENTIDADE(frase, ctx) || /meta/iu.test(frase)) return [];
  if (!LIMIAR_DE_SUPERACAO.test(frase)) return [];
  const limiares = [...frase.matchAll(/\b(\d{1,3})(?:,\d+)?\s*%/g)]
    .map((m) => Number(m[1]))
    .filter((v) => LIMIARES_REDONDOS.includes(v));
  if (limiares.length !== 1) return [];
  const comuns = mencoesDe(frase).filter((m) => !m.limite && !m.trecho);
  if (comuns.length === 0) return [];
  const variacoes: number[] = [];
  for (const m of comuns)
    for (const s of seriesDaFrase(frase, ctx)) {
      const alvo = acharMes(s, m);
      if (!alvo || alvo === "ambiguo" || !alvo.completo) continue;
      const base = s.meses.find((x) => x.rotulo === mesAnteriorDe(alvo.rotulo));
      if (!base || !base.completo) continue;
      const v = variacaoPct(base.valor, alvo.valor);
      if (v !== null) variacoes.push(v);
    }
  return variacoes.some((v) => v <= limiares[0])
    ? [{ familia: "N", regra: "N-limiar-mes-errado" }]
    : [];
}

/* ── N — aritmética de ranking, curva ABC e itens (F4.3) ────────────────── */

/** Tolerâncias do F4.3: percentual de classe ou linha ±0,6 ponto; soma dos listados ±1% (o que a leitura arredonda). */
const TOLERANCIA_PONTOS = 0.6;
const TOLERANCIA_SOMA = 0.01;
/** «do total», «do valor», «representa», «responde por»: o percentual é PARTE do total (não crescimento). */
const PARTE_DO_TOTAL = palavra(
  "(?:do|da|das|dos|no|na|nas|nos)\\s+(?:total|valor|faturamento|receita|vendas?)|representa\\w*|respond\\w*|particip\\w*|fatia|parcela",
);
/** A frase fala de VALOR (não de quantidade): o percentual de classe é então o do valor. */
const VALOR_DA_FRASE =
  /R\$|(?<![\p{L}\d])(?:valor\w*|faturament\w*|vend\w*|receita\w*|reais|mil|milh\w*|mi)(?![\p{L}\d])/iu;
/** «Curva A», «classe B», «clientes A», «produtos C»: a letra com maiúscula (a minúscula de «clientes a …» não conta). */
const CLASSE_CITADA =
  /(?<![\p{L}\d])(?:curva|classe|clientes|produtos|ind[úu]strias|itens)\s+([ABC])(?![\p{L}\d])/giu;

/** Percentual de classe: com UMA classe citada, o percentual tem de ser o do valor dela ÷ total (ou da quantidade, sem valor). */
function checarPercentualDaClasse(
  frase: string,
  ctx: ContextoDoTexto,
): Reprova[] {
  if (ctx.desligadas?.has("ranking-classe")) return [];
  const comClasses = ctx.listas.filter((l) => l.classes);
  if (
    comClasses.length === 0 ||
    OUTRA_BASE.test(frase) ||
    !PARTE_DO_TOTAL.test(frase)
  )
    return [];
  const letras = new Set(
    [...frase.matchAll(CLASSE_CITADA)]
      .map((m) => m[1])
      .filter((l) => l === l.toUpperCase()),
  );
  if (letras.size !== 1) return [];
  const letra = [...letras][0] as Classe;
  const pcts = percentuaisDe(frase);
  if (pcts.length === 0) return [];
  const valorDaFrase = VALOR_DA_FRASE.test(frase);
  const aceito = (p: number) =>
    comClasses.some((l) => {
      const c = l.classes?.[letra];
      const total = l.total.valor ?? 0;
      /* valor escondido pela carteira: não há o que conferir, então não reprova */
      if (!c || c.valor === null) return true;
      if (total <= 0) return false;
      if (Math.abs(p - (c.valor / total) * 100) <= TOLERANCIA_PONTOS)
        return true;
      const qtdTotal = Object.values(l.classes ?? {}).reduce(
        (s, x) => s + x.qtd,
        0,
      );
      return (
        !valorDaFrase &&
        qtdTotal > 0 &&
        Math.abs(p - (c.qtd / qtdTotal) * 100) <= TOLERANCIA_PONTOS
      );
    });
  return pcts.some((p) => !aceito(p.valor))
    ? [{ familia: "N", regra: "N-percentual-da-classe" }]
    : [];
}

/** Percentual de linha: a frase cita UMA linha pelo nome; o percentual dela tem de ser o do valor ÷ total do payload. */
function checarPercentualDaLinha(
  frase: string,
  ctx: ContextoDoTexto,
): Reprova[] {
  if (ctx.desligadas?.has("ranking-linha")) return [];
  if (OUTRA_BASE.test(frase) || !PARTE_DO_TOTAL.test(frase)) return [];
  const pcts = percentuaisDe(frase);
  if (pcts.length === 0) return [];
  const baixa = frase.toLowerCase();
  for (const l of ctx.listas) {
    const total = l.total.valor ?? 0;
    const citadas = l.linhas.filter(
      (x) =>
        x.rotulo.length >= 4 &&
        x.valor !== undefined &&
        baixa.includes(x.rotulo.toLowerCase()),
    );
    if (citadas.length !== 1 || total <= 0) continue;
    const linha = citadas[0];
    const parte = ((linha.valor ?? 0) / total) * 100;
    const ok = (p: number) =>
      Math.abs(p - parte) <= TOLERANCIA_PONTOS ||
      (linha.pct !== undefined && Math.abs(p - linha.pct) <= TOLERANCIA_PONTOS);
    if (pcts.some((p) => !ok(p.valor)))
      return [{ familia: "N", regra: "N-percentual-da-linha" }];
  }
  return [];
}

const VERBO_DE_SOMA =
  /(?<![\p{L}\d])(?:somar\w*|somou|soma\s+de|totaliz\w*|total\s+de)(?![\p{L}\d])/iu;
/** O total que o texto diz ser do universo (período, carteira, empresa): aí vale o total do payload. */
const PERIODO_DO_TOTAL =
  /(?<![\p{L}\d])(?:per[ií]odo|carteira|empresa|geral|no\s+total|ao\s+todo|da\s+casa|entre|at[ée]|20\d{2})(?![\p{L}\d])/iu;
const PECAS_DITAS =
  /(\d[\d.]*(?:,\d+)?)\s*(?:pe[çc]as|unidades)(?![\p{L}\d])/giu;

const perto = (a: number, b: number) =>
  b > 0 && Math.abs(a - b) <= TOLERANCIA_SOMA * b;

/**
 * Soma/total dito para os listados: o valor (ou as peças) afirmado tem de bater com a soma das linhas, com a das N
 * primeiras («os 3 primeiros somaram…»), com uma linha, ou com o total do payload SÓ quando a frase diz que é o total do
 * período/da carteira. (F4.2: «somaram R$ 73,7 mi» eram o total da empresa, dito como soma das N linhas listadas.)
 */
function checarSomaDosListados(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.desligadas?.has("ranking-soma")) return [];
  if (
    ctx.listas.length === 0 ||
    !VERBO_DE_SOMA.test(frase) ||
    OUTRA_BASE.test(frase)
  )
    return [];
  const reivindicados: Array<{ unidade: "valor" | "pecas"; n: number }> = [
    ...dinheirosDe(frase).map((d) => ({
      unidade: "valor" as const,
      n: d.valor,
    })),
    ...[...frase.matchAll(PECAS_DITAS)].map((m) => ({
      unidade: "pecas" as const,
      n: Number(m[1].replace(/\./g, "").replace(",", ".")),
    })),
  ];
  const primeiros = quantosPrimeiros(frase);
  const periodo = PERIODO_DO_TOTAL.test(frase);
  for (const r of reivindicados) {
    let comparou = false;
    let aceito = false;
    for (const l of ctx.listas) {
      const valores = l.linhas
        .map((x) => x[r.unidade])
        .filter((v): v is number => v !== undefined);
      if (valores.length > 0 && valores.length === l.linhas.length) {
        comparou = true;
        const soma = valores.reduce((s, v) => s + v, 0);
        if (perto(r.n, soma)) aceito = true;
        if (
          primeiros !== undefined &&
          primeiros <= valores.length &&
          perto(
            r.n,
            valores.slice(0, primeiros).reduce((s, v) => s + v, 0),
          )
        )
          aceito = true;
      }
      if (valores.some((v) => perto(r.n, v))) {
        comparou = true;
        aceito = true;
      }
      /* curva ABC: o valor de uma classe é soma válida («os clientes da curva A somam R$ …») */
      if (r.unidade === "valor" && l.classes)
        for (const c of Object.values(l.classes))
          if (c.valor !== null && perto(r.n, c.valor)) {
            comparou = true;
            aceito = true;
          }
      const t = l.total[r.unidade];
      if (t !== undefined) {
        comparou = true;
        if (periodo && perto(r.n, t)) aceito = true;
      }
    }
    if (comparou && !aceito)
      return [{ familia: "N", regra: "N-soma-dos-listados" }];
  }
  return [];
}

/** «ao todo 48 clientes»: a contagem dita tem de existir no payload do turno (linhas, classificados, clientes do período…). */
const CONTAGEM_DITA =
  /(?<![\p{L}\d])(?:ao\s+todo|no\s+total|em\s+total|ao\s+total|total\s+de)\s+(\d[\d.]*)\s+(?:clientes?|produtos?|itens?|ind[úu]strias?|linhas?|registros?)(?![\p{L}\d])/iu;

function checarContagemDeItens(frase: string, ctx: ContextoDoTexto): Reprova[] {
  if (ctx.desligadas?.has("ranking-contagem") || ctx.listas.length === 0)
    return [];
  const m = CONTAGEM_DITA.exec(frase);
  if (!m) return [];
  const n = Number(m[1].replace(/\./g, ""));
  return ctx.contagens.has(n)
    ? []
    : [{ familia: "N", regra: "N-contagem-de-itens" }];
}

function checarListas(frase: string, ctx: ContextoDoTexto): Reprova[] {
  return [
    ...checarPercentualDaClasse(frase, ctx),
    ...checarPercentualDaLinha(frase, ctx),
    ...checarSomaDosListados(frase, ctx),
    ...checarContagemDeItens(frase, ctx),
  ];
}

/* ── O conferidor ───────────────────────────────────────────────────────── */

const MARCA_DE_AFIRMACAO = new RegExp(
  `\\d|${MARCA_DE_MAXIMO.source}|${MARCA_DE_MINIMO.source}|${SOBE.source}|${DESCE.source}|${ESTAVEL.source}`,
  "iu",
);

export interface OpcoesDoConferidor {
  /** Só para teste de mutação: liga um subconjunto das famílias. */
  familias?: ReadonlyArray<Familia>;
  /** Só para teste de mutação: desliga regras da F4.1b/F4.1c pelo nome (estavel-singular, estavel-media, estavel-negacao,
   *  estavel-sujeito, mes-fechado, ano-do-valor, mes-em-andamento, limiar-mes, ano-inteiro). */
  desligar?: ReadonlyArray<string>;
}

export function conferirTexto(
  texto: string,
  contexto: ContextoDoTexto,
  opcoes: OpcoesDoConferidor = {},
): ResultadoDoTexto {
  const ctx: ContextoDoTexto = opcoes.desligar
    ? { ...contexto, desligadas: new Set(opcoes.desligar) }
    : contexto;
  const ligadas = new Set<Familia>(opcoes.familias ?? FAMILIAS);
  const vistas = new Set<string>();
  const reprovas: Reprova[] = [];
  const registrar = (rs: Reprova[]) => {
    for (const x of rs) {
      const k = `${x.familia}:${x.regra}`;
      if (vistas.has(k)) continue;
      vistas.add(k);
      reprovas.push(x);
    }
  };
  if (ligadas.has("N")) {
    const fora = numerosForaDoPayload(
      semLimiaresVerdadeiros(limpar(texto)),
      dadosParaNumeros(ctx),
      ctx.outras,
    );
    if (fora.length > 0)
      registrar([{ familia: "N", regra: "N-fora-do-payload" }]);
  }
  let afirmacoes = 0;
  /* o ano de um título sem valor («Vendas Mensais em 2026:») vale para as linhas seguintes sem ano */
  let anoDoTitulo: number | undefined;
  const anosDoComparativo = new Set(ctx.valoresPorAno.map((v) => v.ano));
  /* os meses citados na frase ANTERIOR (F4.3): o superlativo da frase seguinte pode referir-se a eles */
  let referente: Mencao[] | undefined;
  for (const frase of frasesDe(texto)) {
    if (MARCA_DE_AFIRMACAO.test(frase)) afirmacoes++;
    const anosDaFrase = anosDe(frase);
    if (anosDaFrase.length > 0 && dinheirosDe(frase).length === 0)
      anoDoTitulo =
        anosDaFrase.length === 1 && anosDoComparativo.has(anosDaFrase[0])
          ? anosDaFrase[0]
          : undefined;
    if (ligadas.has("N")) {
      registrar(checarNumeroNoPapel(frase, ctx));
      registrar(checarAnoDoValor(frase, ctx, anoDoTitulo));
      registrar(checarLimiarDoMes(frase, ctx));
      registrar(checarListas(frase, ctx));
    }
    if (ligadas.has("X")) {
      registrar(checarExtremos(frase, ctx, referente));
      registrar(checarMesFechado(frase, ctx));
      registrar(checarMesEmAndamento(frase, ctx));
    }
    if (ligadas.has("T")) registrar(checarTendencia(frase, ctx));
    if (ligadas.has("A")) registrar(checarAtivos(frase, ctx));
    const comuns = mencoesDe(frase).filter((m) => !m.limite && !m.trecho);
    referente = comuns.length > 0 ? comuns : undefined;
  }
  return { afirmacoes, reprovas };
}

export function contagensDe(r: ResultadoDoTexto): ContagensDoTexto {
  const reprovadas: Record<Familia, number> = { N: 0, X: 0, T: 0, A: 0 };
  for (const x of r.reprovas) reprovadas[x.familia]++;
  return { afirmacoes: r.afirmacoes, reprovadas };
}

/* ── A leitura montada pelo servidor (D-47) ─────────────────────────────── */

const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const pctSinal = (v: number) => `${v > 0 ? "+" : ""}${decimalBR(v)}%`;

/** O texto que a leitura troca por si mesma quando não se sustenta (F4.1c): sem número, sem afirmação de mês. */
export const NEUTRO_DA_LEITURA =
  "Não consegui conferir esta leitura com segurança; veja os números nos cartões e na tabela acima.";

/** Junta séries de 1 mês da mesma fonte (uma chamada por mês) numa só, por mês; cada mês guarda o `completo` da sua fonte. */
function juntarSeries(ss: SerieDoTurno[]): SerieDoTurno {
  const porMes = new Map<string, MesMarcado>();
  for (const s of ss)
    for (const m of s.meses) if (!porMes.has(m.rotulo)) porMes.set(m.rotulo, m);
  const meses = [...porMes.values()].sort((a, b) =>
    a.rotulo < b.rotulo ? -1 : a.rotulo > b.rotulo ? 1 : 0,
  );
  const periodo = {
    de: ss.map((s) => s.periodo.de).sort()[0],
    ate: ss.map((s) => s.periodo.ate).sort()[ss.length - 1],
  };
  return { nome: "juntadas", meses, periodo, ano: ss[0].ano };
}

/**
 * A série que a leitura conta (F4.1c): a de MAIOR número de meses completos (empate = a mais recente). Se ela tem
 * menos de 2 meses completos e há várias séries da mesma fonte (uma chamada por mês), juntam-se por mês.
 */
function serieDaLeitura(ctx: ContextoDoTexto): SerieDoTurno | undefined {
  const base = principais(ctx);
  if (base.length === 0) return undefined;
  const cobertura = (s: SerieDoTurno) => completosDe(s.meses).length;
  const ultimoRotulo = (s: SerieDoTurno) =>
    s.meses.reduce((r, m) => (m.rotulo > r ? m.rotulo : r), "");
  const melhor = base.reduce((a, s) => {
    const ca = cobertura(a);
    const cs = cobertura(s);
    if (cs !== ca) return cs > ca ? s : a;
    return ultimoRotulo(s) >= ultimoRotulo(a) ? s : a;
  });
  if (cobertura(melhor) >= 2) return melhor;
  const mesmaFonte = base.filter((s) => s.ano === melhor.ano);
  return mesmaFonte.length > 1 ? juntarSeries(mesmaFonte) : melhor;
}

/**
 * O total e os pedidos SÓ do payload que deu a série escolhida (mesmo período, ou mesmo ano do `comparar_anos`), e
 * só quando batem com a soma dos meses. Sem isso, a leitura usa a soma: não cola total de outra ferramenta (F4.2 T49).
 */
function painelDaSerie(
  s: SerieDoTurno,
  ctx: ContextoDoTexto,
): { total: number; pedidos?: number } {
  const soma = s.meses.reduce((t, m) => t + m.valor, 0);
  for (const p of ctx.outras) {
    if (!ehObjeto(p) || "erro" in p) continue;
    let total: unknown;
    let pedidos: unknown;
    if (ehComparativoPorMes(p)) {
      if (s.ano === undefined || (s.ano !== p.ano_a && s.ano !== p.ano_b))
        continue;
      const tot = ehObjeto(p.total) ? p.total : {};
      total = tot[s.ano === p.ano_b ? "valor_b" : "valor_a"];
    } else {
      const per = periodoDe(p);
      if (
        !per ||
        per.de !== s.periodo.de ||
        per.ate !== s.periodo.ate ||
        typeof p.total !== "number"
      )
        continue;
      total = p.total;
      pedidos = p.pedidos;
    }
    if (typeof total === "number" && Math.abs(total - soma) <= 1)
      return {
        total,
        ...(typeof pedidos === "number" ? { pedidos } : {}),
      };
  }
  return { total: soma };
}

/**
 * A leitura montada só com o payload (frase simples, vocabulário «vendas»): o que a IRIS diria se não pudesse errar
 * o papel do número. Usa a mesma conta da ferramenta, então cada número dela existe no payload.
 *
 * F4.1c: a série é a que cobre o período (não a 1ª); o painel é o do payload da mesma série; a leitura passa pelo
 * PRÓPRIO conferidor (contra a série escolhida) e, se reprova ou sai vazia, vira `NEUTRO_DA_LEITURA`. `comparaMedia`
 * (pergunta de «último mês contra a média do ano») acrescenta a comparação com a média dos meses completos.
 */
export function leituraDoTurno(
  ctx: ContextoDoTexto,
  opcoes: { comparaMedia?: boolean } = {},
): string {
  if (ctx.serieMensal) return leituraDaSerie(ctx.serieMensal);
  const s = serieDaLeitura(ctx);
  if (!s)
    return "A consulta não trouxe vendas mês a mês neste período, então não há mês fechado nem melhor ou pior mês para comentar.";
  const derivados: number[] = [];
  const texto = montarLeitura(s, ctx, opcoes, derivados);
  /* a própria leitura passa no conferidor, contra a série que ela usa; os números derivados (soma, média, variação) são da conta dela */
  const ctxDaLeitura: ContextoDoTexto = {
    ...ctx,
    series: [s],
    outras: [...ctx.outras, { derivados }],
  };
  let confere = false;
  try {
    confere = conferirTexto(texto, ctxDaLeitura).reprovas.length === 0;
  } catch {
    confere = false;
  }
  return confere && texto.trim() !== "" ? texto : NEUTRO_DA_LEITURA;
}

/* ── A leitura montada de ranking, curva ABC e itens (F4.3) ─────────────── */

const REGRAS_DE_LISTA = new Set([
  "N-percentual-da-classe",
  "N-percentual-da-linha",
  "N-soma-dos-listados",
  "N-contagem-de-itens",
]);

/**
 * A leitura que troca a frase reprovada de ranking/ABC/itens: a curva ABC (uma linha por classe, valor e % calculados)
 * quando a reprova é de percentual de classe; senão, o total do período e os 3 primeiros da lista. Passa pelo PRÓPRIO
 * conferidor, contra a lista que usa; reprovada ou vazia, sai `NEUTRO_DA_LEITURA`.
 */
export function leituraDasListas(
  ctx: ContextoDoTexto,
  reprovas: Reprova[],
): string {
  const curva = reprovas.some((r) => r.regra === "N-percentual-da-classe");
  const lista =
    (curva ? ctx.listas.find((l) => l.classes) : undefined) ?? ctx.listas[0];
  if (!lista) return NEUTRO_DA_LEITURA;
  const derivados: number[] = [];
  const texto = lista.classes
    ? leituraDaCurva(lista, derivados)
    : leituraDoRanking(lista);
  /* a própria leitura passa no conferidor, contra a lista que ela usa; os percentuais calculados são da conta dela */
  const ctxDaLeitura: ContextoDoTexto = {
    ...ctx,
    series: [],
    serieMensal: undefined,
    listas: [lista],
    outras: [...ctx.outras, { derivados }],
  };
  let confere = false;
  try {
    confere = conferirTexto(texto, ctxDaLeitura).reprovas.length === 0;
  } catch {
    confere = false;
  }
  return confere && texto.trim() !== "" ? texto : NEUTRO_DA_LEITURA;
}

function montarLeitura(
  s: SerieDoTurno,
  ctx: ContextoDoTexto,
  opcoes: { comparaMedia?: boolean },
  derivados: number[],
): string {
  const completos = completosDe(s.meses);
  const partes: string[] = [];
  const painel = painelDaSerie(s, ctx);
  derivados.push(painel.total);
  partes.push(
    `Entre ${dataBR(s.periodo.de)} e ${dataBR(s.periodo.ate)}, as vendas somaram ${brl(painel.total)}` +
      (typeof painel.pedidos === "number"
        ? ` em ${painel.pedidos} pedidos.`
        : "."),
  );
  if (completos.length === 0)
    partes.push(
      "Ainda não há mês fechado nestes dados, então não há melhor nem pior mês para comparar.",
    );
  if (completos.length >= 2) {
    const melhor = completos.reduce((a, m) => (m.valor > a.valor ? m : a));
    const pior = completos.reduce((a, m) => (m.valor < a.valor ? m : a));
    partes.push(
      `Entre os meses completos, o melhor foi ${nomeDoMes(melhor.rotulo)} (${brl(melhor.valor)}) e o pior, ${nomeDoMes(pior.rotulo)} (${brl(pior.valor)}).`,
    );
  }
  const ultimo = completos[completos.length - 1];
  if (ultimo) {
    const anterior = completos.find(
      (m) => proximoMes(m.rotulo) === ultimo.rotulo,
    );
    /* o `comparar_anos` não entrega a variação mês a mês pronta: sem ela no payload, a leitura não a cita */
    const v =
      anterior && s.ano === undefined
        ? variacaoPct(anterior.valor, ultimo.valor)
        : null;
    if (v !== null) derivados.push(Math.round(v * 10) / 10);
    partes.push(
      `O último mês completo, ${nomeDoMes(ultimo.rotulo)}, vendeu ${brl(ultimo.valor)}` +
        (anterior && v !== null
          ? ` (${pctSinal(Math.round(v * 10) / 10)} sobre ${nomeDoMes(anterior.rotulo)}).`
          : "."),
    );
  }
  /* pergunta «último mês fechado comparado com a média do ano» (F4.1c, item 6): só com 3+ meses completos há base */
  if (opcoes.comparaMedia && ultimo) {
    if (completos.length >= 3) {
      const soma = completos.reduce((t, m) => t + m.valor, 0);
      const media = soma / completos.length;
      const dif = variacaoPct(media, ultimo.valor);
      derivados.push(media);
      if (dif !== null) {
        const arred = Math.round(dif * 10) / 10;
        derivados.push(arred);
        partes.push(
          `A média mensal dos ${completos.length} meses completos é ${brl(media)}; ${nomeDoMes(ultimo.rotulo)} ficou ${pctSinal(arred)} ${arred >= 0 ? "acima" : "abaixo"} dessa média.`,
        );
      }
    } else
      partes.push(
        `Não há base para comparar com a média do ano: são só ${completos.length} meses completos.`,
      );
  }
  const andamento = s.meses.find(
    (m) => !m.completo && m.rotulo >= ctx.hoje.slice(0, 7),
  );
  if (andamento)
    partes.push(
      `${nomeDoMes(andamento.rotulo)} ainda está em andamento (${brl(andamento.valor)} até agora) e fica fora dessas comparações.`,
    );
  const t = tendenciaDaSerie(completos);
  if (FRASES_DE_TENDENCIA[t]) partes.push(FRASES_DE_TENDENCIA[t]);
  return partes.join(" ");
}

/* ── O guarda do chat (no lugar da `criarGuardaDoChat`) ─────────────────── */

export interface GuardaDoChat {
  onTextDelta(texto: string): void;
  /** IRIS-LEITURA-001: o nome e os argumentos de TODA chamada (até a que falhou) decidem se a troca é permitida. */
  onToolCall?(tool: { name: string; input?: unknown }): void;
  onToolResult(t: { name: string; ok: boolean; dados?: unknown }): void;
  finalizar(opcoes?: { enviar?: boolean }): {
    trocou: boolean;
    texto: string;
    contagens?: ContagensDoTexto;
    /** Só quando o CONFERIDOR reprovou: texto ORIGINAL retido e regras (auditoria, `IRIS_GUARDA_TEXTO_AUDITORIA`). */
    original?: string;
    reprovas?: Reprova[];
  };
}

/**
 * IRIS-LEITURA-001 — a leitura gerada passa pelo MESMO conferidor, com os percentuais calculados em `derivados`.
 * Sem série no payload, sem frase ou com reprova, devolve `undefined` e o texto do modelo segue como hoje.
 */
function leituraDeApoioValidada(
  fonte: FonteDeApoio,
  ctx: ContextoDoTexto,
  hoje: string,
): string | undefined {
  const gerada = gerarLeituraDeApoio(fonte, hoje);
  if (!gerada || gerada.texto.trim() === "") return undefined;
  const serie = extrairSeries(fonte.dados, hoje)[0];
  if (!serie) return undefined;
  const ctxDaLeitura: ContextoDoTexto = {
    ...ctx,
    series: [serie],
    serieMensal: undefined,
    listas: [],
    outras: [...ctx.outras, { derivados: gerada.derivados }],
  };
  try {
    return conferirTexto(gerada.texto, ctxDaLeitura).reprovas.length === 0
      ? gerada.texto
      : undefined;
  } catch {
    return undefined;
  }
}

/** Interruptor `IRIS_GUARDA_TEXTO_AUDITORIA`: só o texto exato `"true"` liga. Sem ele o log segue só com contagens (D-03). */
export function auditoriaDoTextoLigada(
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return ambiente.IRIS_GUARDA_TEXTO_AUDITORIA === "true";
}

export const PREFIXO_DA_AUDITORIA = "[guarda-texto original]";
const LIMITE_DA_AUDITORIA = 4000;

/** Uma linha de log com o texto original trocado (truncado a 4000 caracteres) e os códigos das regras. */
export function linhaDeAuditoria(
  original: string,
  reprovas: Reprova[],
): string {
  return `${PREFIXO_DA_AUDITORIA} ${JSON.stringify({
    original: original.slice(0, LIMITE_DA_AUDITORIA),
    truncado: original.length > LIMITE_DA_AUDITORIA,
    reprovas: reprovas.map((r) => `${r.familia}:${r.regra}`),
  })}`;
}

/**
 * Mesma forma da `criarGuardaDoChat`, com o gatilho ampliado (D-48 a): o texto passa direto ATÉ o 1º resultado de uma
 * ferramenta de série (curva sobreposta, panorama, vendas por mês); DEPOIS dele fica retido e só sai conferido
 * (famílias N, X, T, A) — limpo vai inteiro, reprovado é trocado pela leitura montada. Sem ferramenta de série no turno
 * não retém nada.
 */
/** A oferta de ajuda no fim («Se precisar de mais informações…, estou aqui para ajudar!») não afirma nada: sai do texto conferido. */
export function semCortesiaFinal(texto: string): string {
  const t = texto.replace(CORTESIA_FINAL, "").replace(/\s+$/, "");
  return t.trim() === "" ? texto : t;
}

export function criarGuardaDoTexto(
  enviar: (texto: string) => void,
  opcoes: {
    hoje?: string;
    familias?: ReadonlyArray<Familia>;
    /** Pergunta do REP no turno (só para a leitura montada): sem ela, usa o texto retido do próprio modelo. */
    pergunta?: string;
    /** IRIS-LEITURA-001: o chamador só passa `true` quando o interruptor e o caminho dos blocos estão ativos. */
    leituraDeApoio?: boolean;
  } = {},
): GuardaDoChat {
  let serie: SerieMensalPayload | undefined;
  const outras: unknown[] = [];
  const chamadas: ChamadaDaTool[] = [];
  let ativo = false;
  let retido = "";
  let liberado = "";
  let ultimo = "";
  const liberarRetido = (texto: string, enviarAgora: boolean) => {
    const colado = ultimo !== "" && !/\s$/.test(ultimo) && !/^\s/.test(texto);
    const pedaco = colado ? "\n\n" + texto : texto;
    liberado += pedaco;
    if (enviarAgora) enviar(pedaco);
  };
  return {
    onToolCall(tool) {
      chamadas.push({
        nome: tool.name,
        ...(tool.input !== undefined ? { args: tool.input } : {}),
      });
    },
    onTextDelta(texto) {
      if (ativo) retido += texto;
      else {
        liberado += texto;
        enviar(texto);
        if (texto !== "") ultimo = texto;
      }
    },
    onToolResult(t) {
      if (!t.ok) return;
      const modo = (t.dados as { modo?: string } | null)?.modo;
      if (t.name === "consultar_vendas_cruzado" && modo === "serie_mensal") {
        if (serie) outras.push(serie);
        serie = t.dados as SerieMensalPayload;
        ativo = true;
      } else {
        outras.push(t.dados);
        /* F4.3: ranking, curva ABC e itens também retêm o texto (só existe com a guarda ligada: ver `guardaDoTextoAtiva`) */
        if (
          extrairSeries(t.dados, opcoes.hoje ?? hojeDoRep()).length > 0 ||
          ehPayloadDeSerie(t.dados) ||
          listasDoPayload(t.dados).length > 0
        )
          ativo = true;
      }
    },
    finalizar({ enviar: enviarAgora = true } = {}) {
      if (!ativo || retido.trim() === "")
        return { trocou: false, texto: liberado };
      const pendente = retido;
      retido = "";
      let ctx: ContextoDoTexto;
      let resultado: ResultadoDoTexto;
      try {
        ctx = montarContexto(outras, serie, opcoes.hoje);
        resultado = conferirTexto(pendente, ctx, {
          ...(opcoes.familias ? { familias: opcoes.familias } : {}),
        });
      } catch (e) {
        /* Defeito do conferidor nunca derruba o turno: sai o texto como hoje (o stream de antes) e o log diz que falhou. */
        console.log(
          `🛡️ [iris/chat guarda-texto] conferidor falhou sem derrubar o turno: ${e instanceof Error ? e.name : "erro"}`,
        );
        liberarRetido(pendente, enviarAgora);
        return { trocou: false, texto: liberado };
      }
      const trocou = resultado.reprovas.length > 0;
      /* «último mês contra a média» (q9): a pergunta, ou o próprio texto retido quando a pergunta não veio */
      const pergunta = opcoes.pergunta ?? pendente;
      const comparaMedia =
        /m[eé]dia/iu.test(pergunta) && /[úu]ltimo\s+m[eê]s/iu.test(pergunta);
      /* só reprova de lista (F4.3), com ou sem número fora do payload na mesma frase → leitura de ranking/ABC;
         qualquer reprova de série → leitura da série, como antes */
      const soDeLista =
        trocou &&
        ctx.listas.length > 0 &&
        resultado.reprovas.every(
          (r) =>
            REGRAS_DE_LISTA.has(r.regra) || r.regra === "N-fora-do-payload",
        );

      /* IRIS-LEITURA-001: o interruptor é lido pelo chamador; aqui só se usa a fonte quando o turno é elegível. */
      const fonte =
        opcoes.leituraDeApoio === true && perguntaEhGeral(opcoes.pergunta)
          ? fonteDeApoio(chamadas, outras)
          : undefined;
      const leituraApoio = fonte
        ? leituraDeApoioValidada(fonte, ctx, opcoes.hoje ?? hojeDoRep())
        : undefined;

      /* Texto limpo que repete os cartões (ou é um relatório de rótulo:valor): entra a leitura de apoio. Se nenhuma
         frase se sustentar ou o conferidor a reprovar, o texto do modelo sai como hoje. */
      if (
        !trocou &&
        fonte &&
        leituraApoio &&
        deveTrocarPorApoio(pendente, fonte)
      ) {
        liberarRetido(leituraApoio, enviarAgora);
        return {
          trocou: true,
          texto: liberado,
          contagens: contagensDe(resultado),
        };
      }

      /* O conferidor já reprovou: com cartões elegíveis, a leitura nova substitui a `montarLeitura` antiga (que
         repetia o total). Sem leitura válida, o comportamento é exatamente o de antes. */
      liberarRetido(
        trocou
          ? (leituraApoio ??
              (soDeLista
                ? leituraDasListas(ctx, resultado.reprovas)
                : leituraDoTurno(ctx, { comparaMedia })))
          : semCortesiaFinal(pendente),
        enviarAgora,
      );
      return {
        trocou,
        texto: liberado,
        contagens: contagensDe(resultado),
        ...(trocou ? { original: pendente, reprovas: resultado.reprovas } : {}),
      };
    },
  };
}
