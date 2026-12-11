/**
 * A BASE PARCIAL do comparativo anual, POR INDÚSTRIA (Hamilton, 11/11/2026 — "caminho 1").
 *
 * O cartão "2026 contra 2025" faz a conta certa sobre o que o banco tem. Mas se indústrias RELEVANTES do ano corrente
 * só começaram a vender no meio do ano anterior, o "+94,6%" mede a chegada delas, não o crescimento. O número literal
 * continua (está certo); o que faltava era CONTEXTO: quem começou depois e quanto dá, nas MESMAS indústrias e nos
 * MESMOS meses cheios dos dois anos.
 *
 * Tudo aqui é PURO (datas em texto ISO `YYYY-MM-DD`, sem banco, sem relógio) e GENÉRICO: nada de tenant, empresa,
 * indústria ou data fixa. As linhas por indústria vêm do SQL (`SQL_BASE_POR_INDUSTRIA` em `panoramaDoDia.ts`).
 *
 * ── Início de cada indústria ─────────────────────────────────────────────────────────────────────────────────────
 * Data do primeiro pedido válido (P/F, com item, data >= 1990) DESSA indústria.
 *
 * ── Gatilho (base parcial) ───────────────────────────────────────────────────────────────────────────────────────
 * Alguma indústria RELEVANTE tem início depois de 01/02 do ano anterior e dentro do recorte do ano anterior.
 * RELEVANTE = participação mínima de `PARTICIPACAO_MINIMA` (2%) nas vendas do ano corrente até o recorte: indústria minúscula
 * não dispara o aviso. Folga: abrir em janeiro ou no 1º de fevereiro não conta. Nenhuma indústria assim → sem `base`, e
 * a saída do cartão é IDÊNTICA à de sempre.
 *
 * ── Comparável ───────────────────────────────────────────────────────────────────────────────────────────────────
 * Por indústria: só os meses CHEIOS do ano anterior depois do início dela (início no dia 1 = o próprio mês; início até
 * 01/01 do ano anterior = o ano todo; a folga de 01/02 é só do GATILHO) e os MESMOS meses do ano corrente, até o fim do recorte (o último mês cortado no mesmo dia nos
 * dois anos). Entram só as indústrias com venda no ano anterior dentro do recorte; as que só venderam no ano corrente
 * ficam de fora e são CONTADAS à parte (`fora_do_comparavel`, só indústrias ativas, com o R$ vendido).
 */

/** Participação mínima (nas vendas do ano corrente) para uma indústria "tardia" justificar o aviso. */
export const PARTICIPACAO_MINIMA = 0.02;

/**
 * Nomes de indústria no texto do cartão: DESLIGADO (Hamilton ainda não confirmou — o cartão anual é do escritório
 * inteiro, sem filtro de carteira). Ligar é decisão dele; a função já aceita (`decidirBase(..., { exibirNomes })`).
 */
export const EXIBIR_NOMES_DE_INDUSTRIA = false;

/** Uma linha do SQL: vendas de uma indústria num mês de um dos dois anos (já cortadas no recorte). */
export interface CelulaDoSql {
  nome: string | null;
  inicio: string;
  inativa: boolean;
  ano: "atual" | "anterior";
  mes: number;
  valor: number;
}

/** Uma linha por indústria, com as vendas mês a mês dos dois anos (índice 0 = janeiro). */
export interface LinhaDaIndustria {
  nome: string | null;
  /** Primeiro pedido válido da indústria (`YYYY-MM-DD`). */
  inicio: string;
  /** Cadastro inativo (`for_tipo2 = 'I'`): só a CONTAGEM de "ficaram de fora" a ignora. */
  inativa: boolean;
  /** Vendas do ano corrente por mês, até o recorte. */
  mes_atual: number[];
  /** Vendas do ano anterior por mês, até o recorte equivalente. */
  mes_anterior: number[];
}

/** Agrupa as células do SQL por indústria (a chave é o início + o nome: o SQL já traz uma indústria por grupo). */
export function linhasDasCelulas(
  celulas: Array<CelulaDoSql & { ind: number | string }>,
): LinhaDaIndustria[] {
  const mapa = new Map<string, LinhaDaIndustria>();
  for (const c of celulas) {
    const chave = String(c.ind);
    let l = mapa.get(chave);
    if (!l) {
      l = {
        nome: c.nome,
        inicio: c.inicio,
        inativa: c.inativa,
        mes_atual: Array(12).fill(0),
        mes_anterior: Array(12).fill(0),
      };
      mapa.set(chave, l);
    }
    if (c.mes >= 1 && c.mes <= 12) {
      (c.ano === "atual" ? l.mes_atual : l.mes_anterior)[c.mes - 1] += c.valor;
    }
  }
  return [...mapa.values()];
}

const soma = (v: number[]) => v.reduce((s, x) => s + x, 0);

/**
 * O primeiro mês CHEIO do comparável (1–13; 13 = nenhum no ano). A folga do GATILHO (01/02) NÃO vale aqui:
 * início até 01/01 do ano anterior = o ano todo; início no dia 1 de um mês = o próprio mês; qualquer outro dia = o
 * mês seguinte. Ex.: 01/02 → fevereiro; 20/01 e 31/01 → fevereiro; 01/01 → janeiro.
 */
export function mesInicialDoComparavel(
  inicio: string,
  anoAnterior: number,
): number {
  if (inicio <= `${anoAnterior}-01-01`) return 1;
  const [, m, d] = partes(inicio);
  return d === 1 ? m : m + 1;
}

export interface BaseParcial {
  /** Início da indústria relevante que começou primeiro depois do começo do ano anterior (`YYYY-MM-DD`). */
  inicio: string;
  /** Quantas indústrias relevantes têm o primeiro pedido registrado depois do começo do ano anterior. */
  industrias_tardias: number;
  /** Até 2 nomes (vindos do banco) — SÓ com `EXIBIR_NOMES_DE_INDUSTRIA` ligada; senão, vazio. */
  nomes: string[];
  /**
   * Indústrias ATIVAS (`for_tipo2 <> 'I'`) com venda no ano corrente que ficaram FORA do comparável inteiras: sem venda
   * no ano anterior no recorte, ou sem nenhum mês cheio depois do início. `valor` = o que venderam no ano corrente.
   */
  fora_do_comparavel: { industrias: number; valor: number };
  /** O número comparável, calculado no servidor. */
  comparavel: {
    /** Quantas indústrias entraram no comparável. */
    industrias: number;
    valor_a: number;
    valor_b: number;
    variacao_pct: number | null;
  };
}

function partes(iso: string): [number, number, number] {
  const [a, m, d] = iso.split("-").map(Number);
  return [a, m, d];
}

/** O mesmo dia um ano antes (29/02 → 28/02), como `(data - interval '1 year')` no Postgres. */
export function umAnoAntes(iso: string): string {
  const [a, m, d] = partes(iso);
  const dia = m === 2 && d === 29 ? 28 : d;
  return `${a - 1}-${String(m).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Variação em % com uma casa — a MESMA conta do cartão (`variacao_pct`), `null` sem base. */
export function variacaoPct(anterior: number, atual: number): number | null {
  return anterior > 0
    ? Math.round(((atual - anterior) / anterior) * 1000) / 10
    : null;
}

/** `YYYY-MM-DD` → `dd/mm/aaaa`. */
export function dataBR(iso: string): string {
  const [a, m, d] = partes(iso);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${a}`;
}

/**
 * Decide a base parcial a partir das linhas por indústria. `hoje` = o "hoje da base". Devolve `null` quando NÃO há o
 * problema (e a saída do cartão fica idêntica à de sempre).
 */
export function decidirBase(
  linhas: LinhaDaIndustria[],
  hoje: string,
  opcoes: { exibirNomes?: boolean } = {},
): BaseParcial | null {
  const exibirNomes = opcoes.exibirNomes ?? EXIBIR_NOMES_DE_INDUSTRIA;
  const [anoHoje] = partes(hoje);
  const anoAnterior = anoHoje - 1;
  const fimAnterior = umAnoAntes(hoje);
  const mesFimAnterior = partes(fimAnterior)[1];
  const total = linhas.map((l) => ({
    l,
    atual: soma(l.mes_atual),
    anterior: soma(l.mes_anterior),
    m0: mesInicialDoComparavel(l.inicio, anoAnterior),
  }));
  const totalAtual = total.reduce((s, x) => s + x.atual, 0);
  if (!(totalAtual > 0)) return null;

  const tardias = total
    .filter(
      (x) =>
        x.atual / totalAtual >= PARTICIPACAO_MINIMA &&
        x.l.inicio > `${anoAnterior}-02-01` &&
        x.l.inicio <= fimAnterior,
    )
    .sort((a, b) =>
      a.l.inicio < b.l.inicio ? -1 : a.l.inicio > b.l.inicio ? 1 : 0,
    );
  if (tardias.length === 0) return null;

  const entram = total.filter((x) => x.anterior > 0 && x.m0 <= mesFimAnterior);
  const anterior = entram.reduce(
    (s, x) => s + soma(x.l.mes_anterior.slice(x.m0 - 1)),
    0,
  );
  const atual = entram.reduce(
    (s, x) => s + soma(x.l.mes_atual.slice(x.m0 - 1)),
    0,
  );
  const fora = total.filter(
    (x) =>
      x.atual > 0 &&
      !x.l.inativa &&
      !(x.anterior > 0 && x.m0 <= mesFimAnterior),
  );
  return {
    inicio: tardias[0].l.inicio,
    industrias_tardias: tardias.length,
    nomes: exibirNomes
      ? tardias
          .slice(0, 2)
          .map((x) => (x.l.nome ?? "").trim())
          .filter(Boolean)
      : [],
    fora_do_comparavel: {
      industrias: fora.length,
      valor: fora.reduce((s, x) => s + x.atual, 0),
    },
    comparavel: {
      industrias: entram.length,
      valor_a: anterior,
      valor_b: atual,
      variacao_pct: variacaoPct(anterior, atual),
    },
  };
}
