/**
 * Dias úteis — a RÉGUA ÚNICA da casa (D-PF-02, Hamilton, 25/11/2026: "dia útil desconta feriado nacional, no sistema
 * todo"). É o número que transforma uma falta em um plano ("faltam R$ 40 mil em 9 dias úteis, R$ 4,4 mil por dia") e o
 * que define o "mesmo ponto" de um mês no outro (Fechamento do mês).
 *
 * ── Por que mora DENTRO do motor do BI ────────────────────────────────────
 * O motor do BI é espelhado byte a byte no frontend (D-12 do war game bi-janela-mdi; `MANIFESTO-DO-MOTOR.json` e
 * `contrato.test.ts` no painel) e não pode importar de `shared/`. Para a aba Metas e o Mapa de Metas contarem o MESMO dia
 * útil que a IRIS e o Fechamento (decisão pós-F1, 25/11/2026), a régua veio para cá e `shared/diasUteis.ts` só a
 * reexporta: uma conta na casa inteira, back e front. Este arquivo é PURO (sem banco, sem import) — é o que o espelho
 * exige.
 *
 * ── Trazido do V1 (2026-08-28), com o cálculo isolado ─────────────────────
 * Origem: `calcDiasUteisRestantes` dentro de `iris/tools/meta-atual.ts`. Lá mora colado na tool; aqui é peça própria,
 * porque é aritmética de calendário com casos de borda e merece teste sem banco.
 *
 * ── Dia útil = segunda a sexta, MENOS os feriados NACIONAIS ───────────────
 * Até 25/11/2026 a casa contava só segunda a sexta, por uma objeção certa: feriado MUNICIPAL varia por cidade, e uma
 * tabela chutada erraria com cara de precisão. O feriado NACIONAL não tem esse problema: é lei, igual em todo lugar, e
 * se calcula (os móveis saem da Páscoa) — sem tabela, sem DDL, sem dependência externa. A F0 do Fechamento mediu o
 * custo de ignorá-lo: em novembro/2026 (dois feriados nacionais em dia de semana) o "mesmo ponto" de outubro andava um
 * dia e a comparação ia de −12% para −15,7% (`war-games/plano-fechamento/outputs/F0-medicoes.md` §3). Feriado
 * municipal e estadual continuam FORA, de propósito — o nome do campo nas respostas diz "sem feriados municipais".
 *
 * Carnaval (segunda e terça) e Corpus Christi são ponto facultativo na lei federal, mas o comércio para: entram, por
 * decisão (missão F1 do Fechamento). O Dia da Consciência Negra (20/11) é nacional desde 2024 (Lei 14.759/2023).
 *
 * ── Uma conta, duas perguntas ─────────────────────────────────────────────
 * Havia DUAS implementações com o mesmo nome e semânticas diferentes (a da IRIS, que contava o próprio dia, e a do BI,
 * que conta DEPOIS do "dados até"). A conta agora é uma só (`contarDiasUteis`, intervalo fechado); as duas perguntas
 * ficam com nomes que dizem o que contam:
 *   · `diasUteisRestantes(ano, mes, hoje)` — a partir de HOJE (inclusive): quem pergunta é o relógio, e o dia de hoje
 *     ainda está aberto para trabalhar;
 *   · `diasUteisDepoisDe(ano, mes, dia)` — DEPOIS do dia `dia`: quem pergunta é o "dados até", e esse dia já está
 *     consumido na venda (é a do BI: aba Metas, Mapa de Metas).
 */

/** Um feriado nacional: a data (AAAA-MM-DD) e o nome. */
export interface FeriadoNacional {
  data: string;
  nome: string;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (ano: number, mes: number, dia: number) => `${ano}-${p2(mes)}-${p2(dia)}`;

/** Último dia (inclusive) de um mês (1..12). Aritmética em UTC: sem fuso no meio. */
export const ultimoDiaDoMes = (ano: number, mes: number): number =>
  new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Domingo de Páscoa (calendário gregoriano; algoritmo de Meeus/Jones/Butcher). */
export function pascoa(ano: number): { mes: number; dia: number } {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return { mes, dia };
}

/** A data `desloc` dias depois (ou antes) da Páscoa, em ISO. */
function relativaAPascoa(ano: number, desloc: number): string {
  const p = pascoa(ano);
  const t = new Date(Date.UTC(ano, p.mes - 1, p.dia + desloc));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

const cacheDeFeriados = new Map<number, FeriadoNacional[]>();

/** Os feriados nacionais do ano (fixos + móveis), em ordem de data. */
export function feriadosNacionais(ano: number): FeriadoNacional[] {
  const hit = cacheDeFeriados.get(ano);
  if (hit) return hit;
  const fixos: Array<[number, number, string]> = [
    [1, 1, "Confraternização Universal"],
    [4, 21, "Tiradentes"],
    [5, 1, "Dia do Trabalho"],
    [9, 7, "Independência do Brasil"],
    [10, 12, "Nossa Senhora Aparecida"],
    [11, 2, "Finados"],
    [11, 15, "Proclamação da República"],
    [12, 25, "Natal"],
  ];
  const lista: FeriadoNacional[] = fixos.map(([m, d, nome]) => ({ data: iso(ano, m, d), nome }));
  if (ano >= 2024) lista.push({ data: iso(ano, 11, 20), nome: "Consciência Negra" });
  lista.push(
    { data: relativaAPascoa(ano, -48), nome: "Carnaval (segunda)" },
    { data: relativaAPascoa(ano, -47), nome: "Carnaval (terça)" },
    { data: relativaAPascoa(ano, -2), nome: "Sexta-feira Santa" },
    { data: relativaAPascoa(ano, 60), nome: "Corpus Christi" },
  );
  lista.sort((x, y) => x.data.localeCompare(y.data));
  cacheDeFeriados.set(ano, lista);
  return lista;
}

/** O dia é feriado nacional? (nome do feriado ou null) */
export function feriadoNacional(ano: number, mes: number, dia: number): string | null {
  const alvo = iso(ano, mes, dia);
  return feriadosNacionais(ano).find((f) => f.data === alvo)?.nome ?? null;
}

/** Segunda a sexta e não é feriado nacional. */
export function ehDiaUtil(ano: number, mes: number, dia: number): boolean {
  const dow = new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return feriadoNacional(ano, mes, dia) === null;
}

/**
 * A CONTA (a única): dias úteis de `deDia` a `ateDia`, os DOIS inclusive, dentro do mês. Fora do mês é cortado;
 * intervalo vazio = 0.
 */
export function contarDiasUteis(ano: number, mes: number, deDia: number, ateDia: number): number {
  const ini = Math.max(1, deDia);
  const fim = Math.min(ultimoDiaDoMes(ano, mes), ateDia);
  let n = 0;
  for (let d = ini; d <= fim; d++) if (ehDiaUtil(ano, mes, d)) n++;
  return n;
}

/**
 * O DIA do N-ésimo dia útil do mês — o "mesmo ponto" de um mês no outro (N = dias úteis já corridos no mês de
 * referência). `n <= 0` = 0 (nenhum dia útil corrido: o ponto é antes do dia 1); mês com menos de `n` dias úteis = o
 * último dia do mês (o mês inteiro).
 */
export function diaDoEnesimoDiaUtil(ano: number, mes: number, n: number): number {
  if (n <= 0) return 0;
  const ultimo = ultimoDiaDoMes(ano, mes);
  let k = 0;
  for (let d = 1; d <= ultimo; d++) if (ehDiaUtil(ano, mes, d) && ++k === n) return d;
  return ultimo;
}

/**
 * Dias úteis DEPOIS do dia `dia` até o fim do mês — a pergunta do "dados até" (o dia `dia` já está consumido na venda).
 */
export function diasUteisDepoisDe(ano: number, mes: number, dia: number): number {
  return contarDiasUteis(ano, mes, dia + 1, ultimoDiaDoMes(ano, mes));
}

/**
 * Quantos dias úteis restam do dia de hoje até o fim do mês de referência.
 *
 * Três casos, e os três importam:
 *  · **mês corrente** — conta de HOJE (inclusive) até o último dia;
 *  · **mês futuro** — conta o mês inteiro (nada foi consumido ainda);
 *  · **mês passado** — zero. Não há o que planejar no que já fechou.
 *
 * `hoje` é injetável para o teste não depender do calendário da máquina — a lição de `dataISO`, onde um teste
 * dependente do relógio passou verde numa mutação que deveria ter matado. Os componentes de `hoje` são os LOCAIS.
 */
export function diasUteisRestantes(ano: number, mes: number, hoje: Date = new Date()): number {
  const hy = hoje.getFullYear();
  const hm = hoje.getMonth() + 1;
  if (hy === ano && hm === mes)
    return contarDiasUteis(ano, mes, hoje.getDate(), ultimoDiaDoMes(ano, mes)); // mês corrente: a partir de hoje
  if (hy * 12 + hm < ano * 12 + mes) return contarDiasUteis(ano, mes, 1, ultimoDiaDoMes(ano, mes)); // mês futuro: o mês inteiro
  return 0; // mês passado: nada a planejar
}

/** Rótulo da régua, para as respostas dizerem o que contaram. */
export const REGUA_DE_DIAS_UTEIS =
  "dias úteis: segunda a sexta, descontados os feriados nacionais (feriado estadual e municipal não entram)";

/** A mesma régua, curta, para os textos de tela que já dizem "dias úteis" ao lado. */
export const REGUA_CURTA = "segunda a sexta, descontados os feriados nacionais";
