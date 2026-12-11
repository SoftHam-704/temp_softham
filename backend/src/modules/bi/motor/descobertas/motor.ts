/**
 * O MOTOR DE DESCOBERTAS: dado o pedido (`ChartSpec`), roda as lentes aplicáveis em paralelo, dentro de um orçamento
 * de tempo, e entrega os cartões curados. PURO em relação a I/O: a fonte (banco ou dados sintéticos) é injetada.
 *
 * Para acrescentar uma lente basta pôr um `LenteDef` em `LENTES`. As três de "agir agora" (encolhendo em silêncio, largou
 * marcas, relógio de recompra) só enxergam cliente e indústria ATIVOS e leem 18 meses até o "dados até".
 */
import type { Descoberta } from "../engine/types";
import type { Ym } from "../data/load";
import { curar } from "./curadoria";
import { comparacaoJusta } from "./lente-comparacao";
import { dependencia } from "./lente-dependencia";
import { encolhendoEmSilencio } from "./lente-encolhendo";
import { largouMarcas } from "./lente-largou";
import { relogioDeRecompra } from "./lente-relogio";
import { baseDaDecomposicao, dimsLivres, quemExplica } from "./lente-quem-explica";
import { MESES_DO_USUAL, MESES_MAXIMOS_PARA_GRUPO, ORCAMENTO_MS } from "./pisos";
import { calendarioDe } from "./tempo";
import type { Candidata, ContextoDeLente, FonteDeDescobertas, Foco, LenteDef } from "./tipos";
import type { ChartSpec } from "../chart/spec";

/** Registro extensível de lentes (ordem = ordem de desempate). */
export const LENTES: LenteDef[] = [
  comparacaoJusta,
  quemExplica,
  dependencia,
  encolhendoEmSilencio,
  largouMarcas,
  relogioDeRecompra,
];

export interface SaidaDoMotor {
  descobertas: Descoberta[];
  explorar: Descoberta[];
}
const lista = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;

/** O foco do pedido: indústria(s)/cliente(s) filtrados (e, para a chave, UF e vendedor). */
export function focoDe(spec: ChartSpec, nomes: Map<number, string> = new Map()): Foco {
  const f = spec.filtros;
  const ind = [...(f.industria ?? [])].sort();
  const cli = [...(f.cliente ?? [])].sort((a, b) => a - b);
  const uf = [...(f.uf ?? [])].sort();
  const ven = [...(f.vendedor ?? [])].sort();
  const nomeCli = cli.map((c) => nomes.get(c) ?? `cliente ${c}`);
  const partes = [
    ind.length ? `de ${lista(ind)}` : "",
    cli.length ? `do cliente ${lista(nomeCli)}` : "",
    uf.length ? `em ${lista(uf)}` : "",
    ven.length ? `do vendedor ${lista(ven)}` : "",
  ].filter(Boolean);
  const filtros = [
    ind.length ? `indústria: ${ind.join(", ")}` : "",
    cli.length ? `cliente: ${nomeCli.join(", ")}` : "",
    uf.length ? `UF: ${uf.join(", ")}` : "",
    ven.length ? `vendedor: ${ven.join(", ")}` : "",
  ].filter(Boolean);
  return {
    industria: ind,
    cliente: cli,
    rotulo: partes.length ? partes.join(", ") : null,
    chave: [
      `i=${ind.join("|")}`,
      `c=${cli.join("|")}`,
      `u=${uf.join("|")}`,
      `v=${ven.join("|")}`,
    ].join(";"),
    filtrosTxt: filtros.join(" • "),
  };
}

export interface OpcoesDoMotor {
  jaMostradas?: readonly string[];
  orcamentoMs?: number;
  lentes?: LenteDef[];
  /** Log discreto de falha (sem valores). */
  avisar?: (lente: string, erro: unknown) => void;
}

const avisoPadrao = (lente: string, erro: unknown) =>
  console.warn(
    `[descobertas] lente ${lente} falhou: ${erro instanceof Error ? erro.name : "erro"}`,
  );

/** Roda as lentes aplicáveis (em paralelo, dentro do orçamento) e devolve as candidatas ainda sem curadoria. */
export async function coletarCandidatas(
  spec: ChartSpec,
  fonte: FonteDeDescobertas,
  opcoes: OpcoesDoMotor = {},
): Promise<Candidata[]> {
  const de: Ym | undefined = spec.filtros.de;
  const ate: Ym | undefined = spec.filtros.ate;
  if (de == null || ate == null || de > ate) return [];
  const lentes = (opcoes.lentes ?? LENTES).filter((l) => l.aplicaQuando(spec));
  if (!lentes.length) return [];
  const avisar = opcoes.avisar ?? avisoPadrao;

  const candidatas: Candidata[] = [];
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<void>((ok) => {
    temporizador = setTimeout(ok, opcoes.orcamentoMs ?? ORCAMENTO_MS);
  });

  const trabalho = (async () => {
    const [ultimoDia, nomes, hoje] = await Promise.all([
      fonte.ultimoDia(),
      spec.filtros.cliente?.length
        ? fonte.nomesDeClientes(spec.filtros.cliente)
        : new Map<number, string>(),
      fonte.hoje ? fonte.hoje() : Promise.resolve(undefined),
    ]);
    const cal = calendarioDe(de, ate, ultimoDia, hoje);
    if (!cal) return;
    const de0 = Math.min(...cal.bases.map((b) => b.de), ate - MESES_DO_USUAL);
    // Cada leitura é uma consulta própria, preguiçosa e memoizada: só roda se uma lente a pede, e todas andam em paralelo.
    const dims = dimsLivres(spec).filter((x) => x !== "grupo" || cal.n <= MESES_MAXIMOS_PARA_GRUPO);
    const baseDec = baseDaDecomposicao(cal, spec.comparar);
    const memo = <T>(f: () => Promise<T>) => {
      let p: Promise<T> | undefined;
      return () => (p ??= f());
    };
    const agora = cal.ultimoDia
      ? { ref: cal.ultimoDia, porCliente: !!spec.filtros.cliente?.length }
      : null;
    const ctx: ContextoDeLente = {
      spec,
      cal,
      fonte,
      foco: focoDe(spec, nomes),
      serie: memo(() => fonte.serie(spec, de0, ate, cal.corte)),
      decomposicao: memo(async () =>
        baseDec && dims.length
          ? fonte.decomposicao(spec, { atual: cal.atual, base: baseDec, corte: cal.corte, dims })
          : [],
      ),
      topClientes: memo(() => fonte.topClientes(spec, de, ate)),
      futuros: memo(() => fonte.futuros(spec)),
      // Agir agora: sem "dados até" não há "hoje" para medir ritmo, silêncio ou ciclo — a lente se cala.
      encolhendo: memo(async () => (agora ? fonte.encolhendo(spec, agora) : [])),
      largou: memo(async () => (agora ? fonte.largou(spec, agora) : [])),
      relogio: memo(async () => (agora ? fonte.relogio(spec, agora) : [])),
    };
    await Promise.allSettled(
      lentes.map(async (l) => {
        try {
          const c = await l.executar(ctx);
          if (c) candidatas.push(c);
        } catch (e) {
          avisar(l.id, e);
        }
      }),
    );
  })().catch((e) => avisar("motor", e));

  await Promise.race([trabalho, estouro]);
  clearTimeout(temporizador);
  // Uma cópia: o que chegar depois do orçamento não entra.
  return [...candidatas];
}

export async function descobrir(
  spec: ChartSpec,
  fonte: FonteDeDescobertas,
  opcoes: OpcoesDoMotor = {},
): Promise<SaidaDoMotor> {
  return curar(await coletarCandidatas(spec, fonte, opcoes), opcoes.jaMostradas ?? []);
}
