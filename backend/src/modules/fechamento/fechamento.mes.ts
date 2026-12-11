/**
 * FECHAMENTO DO MÊS FECHADO (F11, 01/12/2026) — o mês que acabou continua consultável.
 *
 * Hamilton (30/11): «o app recomeça do zero amanhã, precisamos repensar isso: o representante pode não ter tempo de analisar
 * o fechamento no último dia do mês». Levantamento: war-games/plano-fechamento/outputs/F11-levantamento-mes-fechado.md.
 *
 *  · `GET /fechamento?mes=AAAA-MM` pede um mês ANTERIOR ao de hoje (até 12 atrás); o servidor calcula com «hoje» = o último
 *    dia daquele mês (`lerFechamentoCompleto(..., { hoje })` já sabe), e o plano ganha o título «O que ficou de novembro
 *    para dezembro» no lugar de «O que fazer agora» (as listas são o que ATRAVESSA a virada);
 *  · o mês anterior fica SEMPRE disponível (seletor da janela) e vira o padrão nos 5 primeiros dias úteis do mês;
 *  · do dia 1 ao 5º dia útil a home mostra «Novembro fechou em R$ …, 95% da meta» no lugar do sinal do mês corrente.
 *
 * Tudo aqui é PURO (sem I/O): datas AAAA-MM-DD e texto pronto. A leitura do banco é do controller.
 */
import { contarDiasUteis, ultimoDiaDoMes } from "../../shared/diasUteis";
import type { FechamentoPronto } from "./fechamento.derivados";
import { brlCurto } from "./fechamento.plano";
import { dataBrAno, p2 } from "./fechamento.util";

/** O mês fechado vira o padrão da janela até este dia útil do mês seguinte (inclusive). */
export const DIAS_UTEIS_DO_MES_FECHADO_NO_PADRAO = 5;
/** Quantos meses para trás se pode pedir. */
export const MESES_PARA_TRAS = 12;

const NOMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export interface MesFechado {
  ano: number;
  mes: number;
  /** AAAA-MM */
  chave: string;
  /** o último dia do mês (AAAA-MM-DD): o «hoje» do cálculo */
  ultimoDia: string;
  /** «novembro» */
  nome: string;
  /** «novembro/2026» */
  rotulo: string;
}

export function mesFechadoDe(ano: number, mes: number): MesFechado {
  const ult = ultimoDiaDoMes(ano, mes);
  return {
    ano,
    mes,
    chave: `${ano}-${p2(mes)}`,
    ultimoDia: `${ano}-${p2(mes)}-${p2(ult)}`,
    nome: NOMES[mes - 1] ?? String(mes),
    rotulo: `${NOMES[mes - 1] ?? mes}/${ano}`,
  };
}

const ymDe = (ano: number, mes: number) => ano * 12 + (mes - 1);

/** O mês anterior ao de `hoje` (AAAA-MM-DD). */
export function mesAnteriorDe(hoje: string): MesFechado {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  return mes === 1 ? mesFechadoDe(ano - 1, 12) : mesFechadoDe(ano, mes - 1);
}

/** O mês seguinte ao fechado (para o título «…para dezembro»). */
export function mesSeguinteA(m: MesFechado): MesFechado {
  return m.mes === 12
    ? mesFechadoDe(m.ano + 1, 1)
    : mesFechadoDe(m.ano, m.mes + 1);
}

export type PedidoDeMes =
  | { tipo: "corrente" }
  | { tipo: "fechado"; mes: MesFechado }
  | { tipo: "invalido"; mensagem: string };

/**
 * O `?mes=` do request. Ausente ou vazio = o mês corrente. Aceita só `AAAA-MM`, anterior ao mês de `hoje` e dentro de
 * `MESES_PARA_TRAS` meses; qualquer outra coisa é um erro em português (400), nunca um mês chutado.
 */
export function interpretarMes(q: unknown, hoje: string): PedidoDeMes {
  if (q === undefined || q === null || q === "") return { tipo: "corrente" };
  const m = typeof q === "string" ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(q) : null;
  if (!m)
    return {
      tipo: "invalido",
      mensagem: "O mês deve vir como AAAA-MM (por exemplo, 2026-11).",
    };
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const hojeYm = ymDe(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)));
  const pedido = ymDe(ano, mes);
  if (pedido >= hojeYm)
    return {
      tipo: "invalido",
      mensagem:
        "Só os meses já fechados podem ser pedidos; para o mês corrente, não informe o mês.",
    };
  if (hojeYm - pedido > MESES_PARA_TRAS)
    return {
      tipo: "invalido",
      mensagem: `O fechamento guarda os últimos ${MESES_PARA_TRAS} meses.`,
    };
  return { tipo: "fechado", mes: mesFechadoDe(ano, mes) };
}

/**
 * O mês fechado que a janela deve abrir POR PADRÃO: o anterior, enquanto `hoje` está nos 5 primeiros dias úteis do mês
 * (dia 1 de fim de semana conta como zero dia útil e entra). Depois disso, null (a janela abre no mês corrente).
 */
export function fechadoSugerido(hoje: string): MesFechado | null {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  const dia = Number(hoje.slice(8, 10));
  return contarDiasUteis(ano, mes, 1, dia) <=
    DIAS_UTEIS_DO_MES_FECHADO_NO_PADRAO
    ? mesAnteriorDe(hoje)
    : null;
}

/**
 * O plano de um mês FECHADO: o momento «agora/amanhã cedo» não faz sentido (o mês acabou), então o título vira «O que
 * ficou de novembro para dezembro». Não mexe em número nenhum. Sem plano (modo simples), devolve o mesmo objeto.
 */
export function marcarMesFechado(
  data: FechamentoPronto,
  mes: MesFechado,
): FechamentoPronto {
  if (!data.plano) return data;
  const prox = mesSeguinteA(mes);
  return {
    ...data,
    plano: {
      ...data.plano,
      /* o mês acabou: «onde o mês deve chegar» não tem sentido (o cartão de vendido já é o resultado) */
      retrato: {
        ...data.plano.retrato,
        cartoes: data.plano.retrato.cartoes.filter((c) => c.id !== "projecao"),
      },
      momento: {
        tipo: "mes_fechado",
        rotulo: `balanço de ${mes.nome}`,
        titulo: `O que ficou de ${mes.nome} para ${prox.nome}`,
        proximoDiaUtil: null,
        texto:
          `${mes.rotulo} terminou: este é o balanço do mês fechado (dados até ${dataBrAno(mes.ultimoDia)}). ` +
          `As ações são as que atravessam a virada para ${prox.nome}; cotação e recompra mostram a posição de HOJE.`,
      },
    },
  };
}

const pctTxt = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;

export interface SinalDoMesFechado {
  tipo: "mes_fechado";
  /** A linha da home, pronta. */
  texto: string;
  /** A frase inteira (a dica da linha). */
  detalhe: string;
  /** AAAA-MM do mês fechado e o «dados até». */
  mes: string;
  dadosAte: string;
}

/**
 * A linha da home do mês fechado: «Novembro fechou em R$ 6,7 mi, 95% da meta (+1,5% sobre outubro). Veja o balanço.»
 * A META só entra para quem vê a carteira inteira (D-PF-03: o REP não recebe a chave); sem meta, só o vendido e a
 * comparação. Sem retrato (modo simples), null.
 */
export function sinalDoMesFechado(
  data: FechamentoPronto,
  mes: MesFechado,
): SinalDoMesFechado | null {
  const r = data.retrato;
  if (!r) return null;
  const partes: string[] = [
    `${cap(mes.nome)} fechou em ${brlCurto(r.vendido)}`,
  ];
  if (r.meta && r.meta.meta > 0)
    partes[0] += `, ${Math.round(r.meta.pct)}% da meta`;
  const ant = r.mesAnterior;
  if (ant.variacaoPct !== null)
    partes.push(
      `${pctTxt(ant.variacaoPct)} sobre ${NOMES[ant.mes - 1] ?? "o mês anterior"} no mesmo ponto`,
    );
  const texto = `${partes[0]}${partes[1] ? ` (${partes[1]})` : ""}. Veja o balanço.`;
  return {
    tipo: "mes_fechado",
    texto,
    detalhe: `${texto} Dados até ${dataBrAno(r.dadosAte)}.`,
    mes: mes.chave,
    dadosAte: r.dadosAte,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
