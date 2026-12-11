/**
 * FECHAMENTO DO MÊS — os ajudantes puros de calendário e de centavo (F9a, 28/11/2026). Saíram de `fechamento.derivados.ts`
 * SEM mudança de conteúdo quando o plano (`fechamento.plano.ts`) virou o segundo usuário deles: uma conta só, dois
 * arquivos (regra da casa: helper compartilhado na 1ª repetição, nunca a cópia).
 *
 * Ym = ano×12 + mês−1 (o do BI). Datas sempre AAAA-MM-DD.
 */
import { diaDoEnesimoDiaUtil } from "../../shared/diasUteis";

export const p2 = (n: number) => String(n).padStart(2, "0");
export const ymDe = (ano: number, mes: number) => ano * 12 + (mes - 1);
export const anoDo = (ym: number) => Math.floor(ym / 12);
export const mesDo = (ym: number) => (ym % 12) + 1;
export const ymDaData = (iso: string) =>
  ymDe(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));
export const diaDaData = (iso: string) => Number(iso.slice(8, 10));
export const isoDe = (ym: number, dia: number) =>
  `${anoDo(ym)}-${p2(mesDo(ym))}-${p2(dia)}`;
export const rotuloMes = (ym: number) => `${p2(mesDo(ym))}/${anoDo(ym)}`;
export const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const dataBrAno = (iso: string) =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Centavos com meio-centavo para CIMA (afastando do zero), como o `round(numeric, 2)` do banco que o BI usa. O ingênuo
 * `Math.round(v * 100)` erra a borda: a soma exata de nov/25 até 24/11 é 2.654.326,435, o BI mostra ,44 e o float dava
 * 265432643,49999997 centavos → ,43 (medido no gabarito da F1). `toFixed(3)` na escala do centavo absorve o ruído do
 * float sem mexer em valor real.
 */
export const arred2 = (v: number) =>
  (Math.sign(v) * Math.round(Number((Math.abs(v) * 100).toFixed(3)))) / 100;

export const somaArred = (xs: readonly number[]) =>
  arred2(xs.reduce((s, x) => s + x, 0));

/** O N-ésimo dia útil de um mês, como data (null = N ≤ 0, antes do dia 1). */
export function pontoDoMes(ym: number, n: number): string | null {
  const d = diaDoEnesimoDiaUtil(anoDo(ym), mesDo(ym), n);
  return d <= 0 ? null : isoDe(ym, d);
}

/** `iso` + `n` dias (AAAA-MM-DD). */
export function somaDias(iso: string, n: number): string {
  const d = new Date(
    Date.UTC(
      Number(iso.slice(0, 4)),
      Number(iso.slice(5, 7)) - 1,
      Number(iso.slice(8, 10)) + n,
    ),
  );
  return d.toISOString().slice(0, 10);
}

/** Dias corridos de `de` até `ate` (AAAA-MM-DD). */
export const diasEntre = (de: string, ate: string) =>
  Math.round(
    (Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) /
      86_400_000,
  );

/** Soma do valor das vendas com data entre `de` e `ate` (inclusive). */
export function somaEntre(
  vendas: ReadonlyArray<{ data: string; valor: number }>,
  de: string,
  ate: string,
): number {
  let s = 0;
  for (const v of vendas) if (v.data >= de && v.data <= ate) s += v.valor;
  return s;
}

export const variacaoPct = (atual: number, base: number): number | null =>
  base > 0 ? (atual / base - 1) * 100 : null;

/** O mínimo de uma cotação da fila para a regra de quais contam (o `DocumentoDaFila` cabe aqui). */
interface CotacaoQueConta {
  pedido: string;
  loja: { id: number };
  industria: { id: number };
  data: string;
  valor: number;
  compraParcial?: { saldo: number };
}

/**
 * As cotações de uma linha que CONTAM no valor do motivo (F3): a MESMA cotação copiada em duas lojas da rede (mesma
 * indústria, mesma data, mesmo valor — achado do plano de 24/11) conta uma vez; na mesma loja e indústria vale a MAIOR
 * (revisão ou complemento não soma); lojas e indústrias diferentes somam. F6: a comprada em parte vale o SALDO. Recebe as
 * cotações da maior para a menor (a ordem da linha) e devolve, por loja × indústria, a que vale (a 1ª no empate). F9a: o
 * motivo (`montarFila`) e o «quanto costuma virar» do plano somam ESTA lista — uma regra só.
 */
export function cotacoesQueContam<T extends CotacaoQueConta>(
  cotacoes: readonly T[],
): T[] {
  const copias = new Set<string>();
  const maior = new Map<string, T>();
  const vale = (c: T) => c.compraParcial?.saldo ?? c.valor;
  for (const c of cotacoes) {
    const copia = `${c.industria.id}|${c.data}|${Math.round(c.valor * 100)}`;
    if (copias.has(copia)) continue;
    copias.add(copia);
    const k = `${c.loja.id}|${c.industria.id}`;
    const atual = maior.get(k);
    if (!atual || vale(c) > vale(atual)) maior.set(k, c);
  }
  return [...maior.values()];
}

/** O valor com que uma cotação conta (o saldo, se comprada em parte; F6). */
export const valorQueConta = (c: CotacaoQueConta) =>
  c.compraParcial?.saldo ?? c.valor;

/**
 * D-17 (F2.0b): a META e a EQUIPE são direitos diferentes. `gestor` = enxerga a carteira inteira (vendedor por loja, plano
 * por vendedor); a meta da empresa só vai a quem tem o PAPEL de gestor, e o servidor só LÊ as metas (`metas !== null`) para
 * ele. Então «vê a meta» = `gestor` com metas lidas: um operador «livre» pelo interruptor tem `gestor` e `metas = null`.
 * Todo ramo de META (motivo, retrato, aferição, textos) passa por aqui; os de EQUIPE seguem por `gestor`.
 */
export function veMetaDaEntrada(e: {
  gestor: boolean;
  metas: readonly unknown[] | null;
}): boolean {
  return e.gestor && e.metas !== null;
}

/** O mesmo direito, lido no resultado pronto: o retrato só ganha a chave `meta` (mesmo `null`) para quem vê a meta. */
export function veMetaDoPronto(p: {
  escopo: string;
  retrato: object | null;
}): boolean {
  return p.escopo === "gestor" && !!p.retrato && "meta" in p.retrato;
}
