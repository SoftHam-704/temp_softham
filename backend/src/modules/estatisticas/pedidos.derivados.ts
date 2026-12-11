/**
 * MAPA DE PEDIDOS — o resumo e a frase de leitura que saíram da tela (E2 dos Mapas, 21/11/2026). Funções PURAS,
 * portadas literalmente de `frontend/src/lib/mapaPedidos.ts` (`resumirPedidos`, `leituraPedidos`, `estaParado`); o
 * oráculo de paridade (`__tests__/pedidos.derivados.test.ts`) é a cópia congelada do código antigo. A tela só exibe
 * (lei da casa: a tela nunca calcula).
 *
 * O resumo vale sobre a LISTA ENTREGUE do período (a mesma que a janela recebe), nunca sobre a busca/filtro da tela.
 * O limite de "parado" (7, 15 ou 30 dias) é escolha do REP na janela e não refaz a consulta: o servidor devolve o resumo
 * dos três limites juntos, da mesma lista — nenhuma ida a mais ao banco.
 *
 * 🔴 O ALERTA DE "PARADO" SÓ VALE ONDE O FATURAMENTO É BAIXADO. Medido no laboratório: 99% dos pedidos ficam em P para
 * sempre (os F são um punhado). Ali, "em aberto há 269 dias" não é indústria parada — é baixa que ninguém dá. Por isso
 * `faturamento_registrado` (parte de F ≥ 20%, com volume mínimo) decide: sem ele, a frase diz isso em palavras e NÃO
 * aponta pedido parado.
 */

export interface LinhaPedido {
  pedido: string;
  industria_id: number;
  industria: string;
  data: string;
  situacao: "P" | "F" | string;
  oc: string | null;
  cliente_id: number;
  cliente: string;
  vendedor: string | null;
  itens: number;
  qtd: number;
  bruto: number;
  ipi: number;
  liquido: number;
  faturado_em: string | null;
  nf: string | null;
  /** Só pedido P: dias desde a data do pedido até a última venda da base. */
  dias_aberto: number | null;
}

/** Os limites de "em aberto há mais de N dias" que a janela oferece (a escolha do REP). */
export const LIMITES_ABERTO = [7, 15, 30] as const;

/** Parte mínima de pedidos faturados (F) para o alerta de "parado" fazer sentido, e volume mínimo para medir. */
export const PARTE_MINIMA_FATURADA = 0.2;
export const VOLUME_MINIMO = 20;

export const estaParado = (l: LinhaPedido, limiteDias: number): boolean =>
  l.situacao === "P" && l.dias_aberto !== null && l.dias_aberto >= limiteDias;

export interface ResumoPedidos {
  total: number;
  /** O faturamento é baixado aqui? Só então "em aberto há N dias" quer dizer indústria parada. */
  faturamento_registrado: boolean;
  /** Parte de pedidos faturados (0–1). */
  parte_faturada: number;
  liquido: number;
  em_aberto: { n: number; valor: number };
  faturados: { n: number; valor: number };
  parados: { n: number; valor: number; mais_antigo: LinhaPedido | null };
  sem_itens: number;
}

export function resumirPedidos(
  linhas: LinhaPedido[],
  limiteDias: number,
): ResumoPedidos {
  const r: ResumoPedidos = {
    total: linhas.length,
    faturamento_registrado: true,
    parte_faturada: 0,
    liquido: 0,
    em_aberto: { n: 0, valor: 0 },
    faturados: { n: 0, valor: 0 },
    parados: { n: 0, valor: 0, mais_antigo: null },
    sem_itens: 0,
  };
  for (const l of linhas) {
    r.liquido += l.liquido;
    if (l.itens === 0) r.sem_itens++;
    if (l.situacao === "P") {
      r.em_aberto.n++;
      r.em_aberto.valor += l.liquido;
    } else if (l.situacao === "F") {
      r.faturados.n++;
      r.faturados.valor += l.liquido;
    }
    if (estaParado(l, limiteDias)) {
      r.parados.n++;
      r.parados.valor += l.liquido;
      if (
        !r.parados.mais_antigo ||
        (l.dias_aberto ?? 0) > (r.parados.mais_antigo.dias_aberto ?? 0)
      )
        r.parados.mais_antigo = l;
    }
  }
  r.parte_faturada = r.total === 0 ? 0 : r.faturados.n / r.total;
  // poucos pedidos não dão base para dizer que o faturamento não é baixado: aí vale o alerta normal
  r.faturamento_registrado =
    r.total < VOLUME_MINIMO || r.parte_faturada >= PARTE_MINIMA_FATURADA;
  return r;
}

const brlCurto = (n: number) =>
  Math.abs(n).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
const int = (n: number) => n.toLocaleString("pt-BR");

/** As peças (soma das quantidades) do mesmo recorte: total, em aberto, faturados e parados (E3a). Peça é medida aditiva. */
export interface PecasDoResumo {
  total: number;
  em_aberto: number;
  faturados: number;
  parados: number;
}

export function pecasDoResumo(
  linhas: LinhaPedido[],
  limiteDias: number,
): PecasDoResumo {
  const r: PecasDoResumo = { total: 0, em_aberto: 0, faturados: 0, parados: 0 };
  for (const l of linhas) {
    const q = Math.round(l.qtd);
    r.total += q;
    if (l.situacao === "P") r.em_aberto += q;
    else if (l.situacao === "F") r.faturados += q;
    if (estaParado(l, limiteDias)) r.parados += q;
  }
  return r;
}

/** Quais das 3 métricas a frase mede: Valores (padrão, como sempre), Peças ou Pedidos. */
export type MetricaDaLeitura = "valores" | "pecas" | "pedidos";

/** A conclusão em uma frase: o total e o que está parado em aberto (fatos medidos, nada projetado). */
export function leituraPedidos(
  r: ResumoPedidos,
  limiteDias: number,
  metrica: MetricaDaLeitura = "valores",
  pecas?: PecasDoResumo,
): string {
  if (r.total === 0) return "Nenhum pedido neste recorte.";
  /* o que vai entre parênteses acompanha a métrica: R$ (padrão), peças, ou nada (em Pedidos a contagem de pedidos já é a conta) */
  const entre = (reais: number, pc: number | undefined) =>
    metrica === "valores"
      ? ` (${brlCurto(reais)})`
      : metrica === "pecas"
        ? ` (${int(pc ?? 0)} peças)`
        : "";
  const partes = [
    `${int(r.total)} ${r.total === 1 ? "pedido" : "pedidos"}${entre(r.liquido, pecas?.total)}.`,
  ];
  if (!r.faturamento_registrado) {
    const pct = (r.parte_faturada * 100).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    });
    partes.push(
      `Só ${pct}% está marcado como faturado: aqui o faturamento quase não é baixado, por isso não aponto pedido parado.`,
    );
  } else if (r.parados.n > 0) {
    const a = r.parados.mais_antigo;
    partes.push(
      `${int(r.parados.n)} ${r.parados.n === 1 ? "está em aberto" : "estão em aberto"} há mais de ${limiteDias} dias, sem faturar${entre(r.parados.valor, pecas?.parados)}` +
        (a
          ? `; o mais antigo é o ${a.pedido} de ${a.cliente}, há ${a.dias_aberto} dias.`
          : "."),
    );
  } else if (r.em_aberto.n > 0) {
    partes.push(
      `${int(r.em_aberto.n)} em aberto, nenhum há mais de ${limiteDias} dias. Nada parado.`,
    );
  } else {
    partes.push("Nenhum pedido em aberto: tudo faturado.");
  }
  if (r.sem_itens > 0)
    partes.push(
      `${int(r.sem_itens)} ${r.sem_itens === 1 ? "pedido está" : "pedidos estão"} sem nenhum item.`,
    );
  return partes.join(" ");
}

export type ResumoComLeitura = ResumoPedidos & {
  /** A frase de abertura da janela para este limite. */
  leitura: string;
  /** As peças do recorte (E3a): total, em aberto, faturados e parados. */
  pecas: PecasDoResumo;
  /** A mesma frase medida em Peças e em Pedidos (E3a); em Valores é `leitura`. */
  leituras: { pecas: string; pedidos: string };
};

/** O resumo e a frase de cada limite de "parado" que a janela oferece, da MESMA lista (uma só leitura do banco). */
export function resumosDaLista(
  linhas: LinhaPedido[],
): Record<string, ResumoComLeitura> {
  const out: Record<string, ResumoComLeitura> = {};
  for (const limite of LIMITES_ABERTO) {
    const r = resumirPedidos(linhas, limite);
    const pecas = pecasDoResumo(linhas, limite);
    out[String(limite)] = {
      ...r,
      leitura: leituraPedidos(r, limite),
      pecas,
      leituras: {
        pecas: leituraPedidos(r, limite, "pecas", pecas),
        pedidos: leituraPedidos(r, limite, "pedidos", pecas),
      },
    };
  }
  return out;
}
