import {
  pedidoTemItensSQL,
  ultimaDataDeVendaSQL,
  vendaAteHojeSQL,
} from "../../shared/pedidoComItens";
import { Request } from "express";
import { db } from "../../shared/db";
import { dataISO } from "../../shared/dataISO";
import { buildIndustryScope } from "../../shared/orderScope";
import { carteiraClienteClause } from "../../shared/carteira";
import type { LeitorSql } from "../../shared/scope";
import { LIMIAR_FRIO_DIAS } from "../../shared/statusCliente";
import {
  agruparRedesEmRisco,
  quantosCobrem,
  sinaisDeRedeSQL,
  type RedeEmRisco,
} from "./redesEmRisco";

/**
 * `churn` — QUEM ESTÁ INDO EMBORA, E QUANTO ISSO CUSTA.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * A DESCOBERTA QUE ORIGINOU ESTE MÓDULO (medida em 2026-08-05)
 * ══════════════════════════════════════════════════════════════════════════
 * Hamilton mandou trocar "cadência de visita" por CHURN: *"o que seria
 * inteligente seria uma análise da carteira e queda em vendas e sugerir
 * visitas baseado em CHURN."* Ele estava certo, e a medição mostrou por quê:
 *
 * **Existem DOIS churns, e eles acontecem com pessoas DIFERENTES.**
 *
 * 1. **Quem SOME.** É o que todo sistema mostra ("sem comprar há 90 dias").
 * 2. **Quem FICA e ENCOLHE.** Continua comprando, no ritmo de sempre — só que
 *    metade. **Nenhum alerta de atraso dispara**, porque ele não está
 *    atrasado. E é aqui que mora o dinheiro:
 *
 *        APAIL ANEL RODOVIARIO — ritmo de 7 dias, comprou há 6 dias
 *        (0,9× do ritmo: perfeitamente em dia)
 *        R$ 272.091 → R$ 51.129 em seis meses. Perdeu R$ 220.962.
 *
 *    No laboratório: **9 clientes caíram mais de 50% E compraram nos últimos
 *    90 dias — R$ 437.139 escorrendo sem nenhum sinal na tela.**
 *
 * Por isso este módulo mede os dois eixos separadamente, e o de VOLUME vem
 * primeiro na ordenação: o silêncio se percebe, a erosão não.
 *
 * ── 🔴 O RITMO É DO CLIENTE, NÃO DO CALENDÁRIO ────────────────────────────
 * "90 dias parado" é grosseiro e a base prova: dos 187 clientes com ritmo
 * mensurável, **60 compram a cada ≤15 dias** e 60 são mensais. Pra um cliente
 * de ritmo 8 dias, 90 dias não é "esfriando" — é luto. Pra um de ritmo 180,
 * é normal. Então o atraso aqui é sempre **RELATIVO**: dias parado ÷ mediana
 * dos intervalos DELE.
 *
 * Mediana, não média: uma compra atípica no meio (feirão, reposição de
 * estoque) desloca a média e não desloca a mediana.
 *
 * ── 🔴 O QUE ESTE MÓDULO SE RECUSA A FAZER ────────────────────────────────
 * **Não inventa risco pra quem não tem histórico.** Dos 759 ativos: 486 nunca
 * compraram e 86 compraram uma ou duas vezes. Esses NÃO são churn — são
 * aquisição, um problema diferente, com conversa diferente. Eles saem
 * rotulados como tal e ficam FORA do ranking de risco. Um score bonito em
 * cima de dois pontos é adivinhação com cara de estatística.
 *
 * ── ⚠️ A ARMADILHA DA DATA (achada aqui) ──────────────────────────────────
 * O pedido `MF002578` está gravado com data **`0202-10-27`** (digitaram 2022,
 * saiu 0202). Um registro só — e sozinho ele fazia a base parecer ter 1.824
 * anos de histórico, envenenando qualquer mediana de intervalo. Por isso todo
 * SELECT daqui carrega `ped_data >= '1990-01-01'`. **A correção do dado é
 * assunto separado** (ver o diário); o código não pode depender dela.
 */

/** O piso de sanidade de data — ver a armadilha no cabeçalho. */
const DATA_MINIMA = "1990-01-01";

/** Pedidos que contam como COMPRA. Domínio fechado, allowlist — nunca
 *  "diferente de" (`P` = pedido em aberto, `F` = faturado — as duas contam).
 *  Hamilton, 2026-08-28: venda = `P` (pedido) ou `F` (faturado), SÓ. O `L` foi retirado das ~30 consultas onde estava como "sinônimo legado de F": medido no lab, ele tem ZERO linhas — era hipótese de migração nunca conferida contra o banco. Constante única em `shared/situacaoPedido.ts`. */
const SITUACOES_COMPRA = "('P','F')";

/**
 * Estados possíveis. **Allowlist fechada** — quem não se encaixa em nenhum
 * não recebe rótulo inventado.
 *
 * A ordem aqui é a ordem de GRAVIDADE, e ela não é óbvia: `SANGRANDO` vem
 * antes de `PERDIDO` de propósito. Quem perdeu já perdeu; quem está sangrando
 * ainda atende o telefone.
 */
export type EstadoChurn =
  /** Ainda compra no ritmo, mas o volume caiu ≥50%. O invisível. */
  | "SANGRANDO"
  /** Volume caiu entre 20% e 50%. */
  | "ENCOLHENDO"
  /** Sumiu: parado ≥3× o ritmo dele, ou há mais de 180 dias (o critério de inativo da casa). */
  | "PERDIDO"
  /** Atrasado: parado entre 1,5× e 3× o ritmo dele (e há no máximo 180 dias). */
  | "ATRASADO"
  /** Comprando no ritmo e no volume. */
  | "SAUDAVEL"
  /** Menos de 3 compras: não dá pra afirmar ritmo nenhum. NÃO é churn. */
  | "SEM_RITMO"
  /** Cadastrado e nunca comprou. NÃO é churn — é aquisição. */
  | "NUNCA_COMPROU";

/** Quanto o volume tem que cair pra virar sinal. */
const QUEDA_GRAVE = 0.5;
const QUEDA_LEVE = 0.2;
/** Quantos "ritmos" de silêncio até virar atraso / perda. */
const ATRASO_ALERTA = 1.5;
const ATRASO_PERDA = 3;
/** Mínimo de compras pra afirmar um ritmo (2 intervalos). */
const COMPRAS_PARA_RITMO = 3;
/** A janela padrão do volume (últimos N dias × os N anteriores) — a da tela e a do Fechamento do mês. */
export const JANELA_PADRAO_DIAS = 180;

export interface ClienteEmRisco {
  clienteId: number;
  nome: string;
  cidade: string | null;
  uf: string | null;
  cidadeId: number | null;
  estado: EstadoChurn;
  /** Mediana dos intervalos entre os DIAS de compra DELE (uma compra por dia, D-PF-05), em dias. Nunca 0. */
  ritmoDias: number | null;
  diasParado: number | null;
  /** diasParado ÷ ritmoDias. 1,0 = está na hora; 3,0 = sumiu. */
  atrasoRelativo: number | null;
  /** Dias distintos com compra (dois pedidos no mesmo dia = uma compra, D-PF-05). */
  compras: number;
  faturamentoTotal: number;
  /** Últimos 180 dias × os 180 anteriores. */
  volumeRecente: number;
  volumeAnterior: number;
  /** Queda percentual do volume (0,5 = caiu metade). Null sem base. */
  quedaVolume: number | null;
  /** R$ que deixaram de entrar no semestre. É por aqui que se ordena. */
  valorEmRisco: number;
  /** A frase que explica o caso — a IRIS fala, não calcula de novo. */
  motivo: string;
  /**
   * Telefone do cadastro (`cli_fone1`), para o botão WhatsApp/ligar da tela. 🔴 SÓ vem quando o chamador pede
   * (`incluirContato`): este objeto também alimenta as tools da IRIS e o roteiro, e telefone de cliente NÃO deve
   * ir para o contexto de um modelo sem necessidade. Fora do pedido, o campo nem existe.
   */
  telefone?: string | null;
  /**
   * Peças (soma das quantidades) e pedidos DISTINTOS do cliente nos últimos `janelaDias` e nos `janelaDias` anteriores — as
   * mesmas duas janelas de `volumeRecente`/`volumeAnterior` (E3a dos Mapas, 21/11/2026). 🔴 SÓ vêm quando o chamador pede
   * (`incluirVolumes`, a janela Carteira em Risco): a IRIS e o roteiro recebem o objeto de sempre, sem estes campos.
   */
  pecasRecente?: number;
  pecasAnterior?: number;
  pedidosRecente?: number;
  pedidosAnterior?: number;
}

export interface AnaliseChurn {
  emRisco: ClienteEmRisco[];
  /** Só com `incluirTodos`: todo cliente ativo do recorte, classificado (inclusive em dia e quem nunca comprou). */
  todos?: ClienteEmRisco[];
  /**
   * 🔴 Redes com 2+ lojas em risco ao mesmo tempo. Ver `redesEmRisco.ts`.
   *
   * Medido em 2026-08-27: 4 redes concentram 44% do risco, e o GRUPO DELLAS
   * sozinho vale 29% — com as duas lojas paradas no MESMO dia. Olhando linha
   * a linha isso desaparece, e o REP vê dois clientes esfriando em vez de uma
   * rede que decidiu parar.
   */
  redes: RedeEmRisco[];
  resumo: {
    ativos: number;
    comRitmo: number;
    semRitmo: number;
    nuncaCompraram: number;
    sangrando: number;
    encolhendo: number;
    atrasados: number;
    perdidos: number;
    saudaveis: number;
    /** Soma do `valorEmRisco` de todo mundo em risco. */
    valorEmRiscoTotal: number;
    /** 🔴 O recorte que só este módulo enxerga. */
    invisivel: { clientes: number; valor: number };
    /**
     * POR ONDE COMEÇAR: quantos clientes, do maior para o menor, cobrem 65%
     * do valor em risco. Medido na carteira real: 11 clientes (66%).
     *
     * Substitui a faixa que não deu para calibrar (ver
     * `carteira-em-risco-por-que-nao-tem-faixa.md`): em vez de dizer se
     * R$ 1,5 mi é muito — pergunta que a métrica não sustenta —, diz o que
     * fazer com ele. `null` quando não há valor a concentrar.
     */
    concentracao: { clientes: number; valor: number } | null;
  };
  referencia: {
    /** O "hoje" da base: o último dia com venda que não está no futuro (teto em `CURRENT_DATE`, D-PF-05). */
    hoje: string;
    janelaDias: number;
    pedidosDescartadosPorData: number;
    /** Clientes em risco na carteira INTEIRA (antes do corte de `limite`). */
    emRiscoTotal: number;
    /** Quantos ficaram de fora da lista entregue. 0 = a lista está completa. */
    emRiscoOcultos: number;
  };
}

/**
 * A CLASSIFICAÇÃO, na ordem que importa. Função pura (testável sem banco).
 *
 * 1. Sem compra / sem ritmo mensurável → NÃO é churn (aquisição / base curta).
 * 2. **PERDIDO antes de SANGRANDO** (correção de 2026-10-19). SANGRANDO é, por definição, quem "ainda compra no
 *    ritmo mas o volume caiu ≥50%" — o invisível. Com o volume avaliado primeiro, quem estava parado há ≥3× o
 *    ritmo (ex.: ritmo de 13 dias, parado há 185) também virava SANGRANDO e ouvia "comprando a cada 13 dias, como
 *    sempre": 14 dos 27 "sangrando" do laboratório (R$ 898 mil) eram, na verdade, perdidos. O invisível de verdade
 *    (atraso < 1,5× o ritmo) NÃO muda — continua sendo o primeiro a ser mostrado.
 * 3. **Parado há mais de 180 dias é inativo** e isso prevalece sobre os demais estados (Hamilton, 04/12/2026, F0-01):
 *    quem tem ritmo longo (197 dias, parado há 194) ouvia "não sumiu: encolheu" sem ter comprado nada no semestre.
 *    A régua é a de `shared/statusCliente.ts` (`LIMIAR_FRIO_DIAS`) e não depende da janela escolhida.
 * 4. Volume ANTES de atraso para o resto: quem encolhe sem sumir é o que nenhuma outra tela mostra.
 */
export function classificarEstado(i: {
  compras: number;
  ritmo: number | null;
  quedaVolume: number | null;
  atrasoRelativo: number | null;
  diasParado: number | null;
}): EstadoChurn {
  if (i.compras === 0) return "NUNCA_COMPROU";
  if (i.ritmo === null || i.compras < COMPRAS_PARA_RITMO) return "SEM_RITMO";
  if (i.atrasoRelativo !== null && i.atrasoRelativo >= ATRASO_PERDA)
    return "PERDIDO";
  if (i.diasParado !== null && i.diasParado > LIMIAR_FRIO_DIAS)
    return "PERDIDO";
  if (i.quedaVolume !== null && i.quedaVolume >= QUEDA_GRAVE)
    return "SANGRANDO";
  if (i.quedaVolume !== null && i.quedaVolume >= QUEDA_LEVE)
    return "ENCOLHENDO";
  if (i.atrasoRelativo !== null && i.atrasoRelativo >= ATRASO_ALERTA)
    return "ATRASADO";
  return "SAUDAVEL";
}

/** "14,2" (vírgula do REP), não "14.2": a frase é lida por gente e falada pela IRIS. */
const vezes = (x: number | null): string =>
  x === null
    ? "?"
    : x.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      });

/** A frase do caso — escrita AQUI pra a IRIS e a tela dizerem a mesma coisa. */
function explicar(c: {
  estado: EstadoChurn;
  ritmoDias: number | null;
  diasParado: number | null;
  atrasoRelativo: number | null;
  quedaVolume: number | null;
  compras: number;
}): string {
  const pct = c.quedaVolume ? Math.round(c.quedaVolume * 100) : 0;
  switch (c.estado) {
    case "SANGRANDO":
      /* «Como sempre» só vale para quem está DENTRO do ritmo. SANGRANDO vai até a faixa de perdido (o volume é avaliado
         antes do atraso), e quem já passou do alerta ouvia «como sempre» parado há 2,4× o ritmo (04/12/2026). */
      if (c.atrasoRelativo !== null && c.atrasoRelativo >= ATRASO_ALERTA) {
        return (
          `O volume caiu ${pct}% no semestre e a compra está atrasada: ritmo de ` +
          `${c.ritmoDias} dias, parado há ${c.diasParado} ` +
          `(${vezes(c.atrasoRelativo)}× o normal dele).`
        );
      }
      return (
        `Comprando a cada ${c.ritmoDias} dias, como sempre — a última foi há ` +
        `${c.diasParado}. Mas o volume caiu ${pct}% no semestre. ` +
        `Não sumiu: encolheu. Nenhum alerta de atraso pegaria este.`
      );
    case "ENCOLHENDO":
      return (
        `Continua comprando, mas ${pct}% menos que no semestre anterior. ` +
        `Vale entender o que mudou antes de virar queda maior.`
      );
    case "PERDIDO":
      /* Perdido pelo prazo, não pelo ritmo: falar em «N× o ritmo» não explicaria nada. */
      if (c.atrasoRelativo === null || c.atrasoRelativo < ATRASO_PERDA) {
        return (
          `Sem comprar há ${c.diasParado} dias: passou de ${LIMIAR_FRIO_DIAS}, ` +
          `o limite de cliente inativo. O ritmo dele era de ${c.ritmoDias} dias.`
        );
      }
      return (
        `Comprava a cada ${c.ritmoDias} dias e está parado há ${c.diasParado} — ` +
        `${vezes(c.atrasoRelativo)}× o ritmo dele. Depois de ${c.compras} ` +
        `compras, esse silêncio não é férias.`
      );
    case "ATRASADO":
      return (
        `Devia ter comprado há uns dias: ritmo de ${c.ritmoDias} dias, parado há ` +
        `${c.diasParado} (${vezes(c.atrasoRelativo)}× o normal dele). ` +
        `Ainda dá pra chegar antes de virar perda.`
      );
    case "SEM_RITMO":
      return (
        `Só ${c.compras} ${c.compras === 1 ? "compra" : "compras"} no histórico — ` +
        `não dá pra dizer qual é o ritmo dele, então não afirmo que está em risco.`
      );
    case "NUNCA_COMPROU":
      return `Cadastrado e nunca comprou. Não é churn — é conquista pendente.`;
    default:
      return `Comprando no ritmo e no volume.`;
  }
}

/**
 * 🔴 FONTE ÚNICA da análise de churn. O endpoint, a IRIS e (em breve) o
 * roteiro leem daqui. Ver a nota do `roteiros.service.ts` sobre por que não
 * existe segunda implementação.
 */
export async function analisarChurn(
  req: Request,
  opcoes: {
    janelaDias?: number;
    limite?: number;
    incluirContato?: boolean;
    /** Acrescenta peças e pedidos por janela (só a tela da Carteira em Risco; a IRIS e o roteiro não pedem). */
    incluirVolumes?: boolean;
    /** A régua aplicada só às compras de UMA indústria (código). O «hoje» continua o da base toda. */
    industriaId?: number;
    /**
     * Só os clientes de UM vendedor (`cli_vendedor`). É um AND a mais sobre o escopo da casa: estreita, nunca alarga.
     * Quem só vê a própria carteira e pede outro vendedor recebe lista vazia. Itinerário de visita (F2, 04/12/2026):
     * o gerente monta a viagem de um vendedor.
     */
    vendedorId?: number;
    /** Devolve também `todos`: cada cliente ativo classificado, em risco ou não (o roteiro mostra a cidade inteira). */
    incluirTodos?: boolean;
  } = {},
): Promise<AnaliseChurn> {
  const janela = Math.min(
    720,
    Math.max(60, Math.trunc(opcoes.janelaDias ?? JANELA_PADRAO_DIAS)),
  );
  const limite = Math.min(500, Math.max(1, Math.trunc(opcoes.limite ?? 100)));

  const casa = await escopoDoChurn(req, janela);
  const { params, escopo } = casa;
  let roster = casa.roster;
  if (opcoes.vendedorId !== undefined) {
    params.push(opcoes.vendedorId);
    roster += " AND c.cli_vendedor = $" + params.length;
  }
  /* Os volumes por janela usam o «hoje» e o escopo próprios; com recorte de indústria não são pedidos. */
  if (opcoes.industriaId !== undefined && opcoes.incluirVolumes)
    throw new Error("volumes e recorte de indústria não andam juntos");
  const paramsDaConsulta = [...params];
  let recorte: string | undefined;
  if (opcoes.industriaId !== undefined) {
    paramsDaConsulta.push(opcoes.industriaId);
    recorte = ` AND p.ped_industria = $${paramsDaConsulta.length}`;
  }
  const sql = sqlDoChurn({
    escopo,
    roster,
    incluirVolumes: opcoes.incluirVolumes,
    industria: recorte,
  });

  // A contagem do lixo de data vai na resposta — o REP tem direito de saber
  // que existe pedido fora do mundo, mesmo que seja um só.
  const sqlLixo = `
    SELECT COUNT(*)::int AS n FROM pedidos
     WHERE ped_situacao IN ${SITUACOES_COMPRA} AND ped_data < DATE '${DATA_MINIMA}'
       AND ${pedidoTemItensSQL("pedidos")}
  `;

  const [{ rows }, lixo, refQ] = await Promise.all([
    db(req).query(sql, paramsDaConsulta),
    db(req).query(sqlLixo),
    db(req).query(
      `SELECT (${ultimaDataDeVendaSQL(`p.ped_situacao IN ${SITUACOES_COMPRA} AND p.ped_data >= DATE '${DATA_MINIMA}'`)})::date AS hoje`,
    ),
  ]);

  const resumo = {
    ativos: rows.length,
    comRitmo: 0,
    semRitmo: 0,
    nuncaCompraram: 0,
    sangrando: 0,
    encolhendo: 0,
    atrasados: 0,
    perdidos: 0,
    saudaveis: 0,
    valorEmRiscoTotal: 0,
    invisivel: { clientes: 0, valor: 0 },
    concentracao: null as { clientes: number; valor: number } | null,
  };

  /* Os sinais de rede ficam FORA de `ClienteEmRisco`: raiz de CNPJ e nome de
     rede são insumo de agrupamento, não informação que a ficha do cliente
     precise carregar. Mapa à parte, consultado só no fim. */
  const sinaisDeRede = new Map<
    number,
    { raizCnpj: string | null; redeLoja: string | null }
  >();
  for (const r of rows as Record<string, unknown>[]) {
    sinaisDeRede.set(Number(r.id), {
      raizCnpj: r.raiz_cnpj === null ? null : String(r.raiz_cnpj),
      redeLoja: r.rede_loja === null ? null : String(r.rede_loja),
    });
  }

  const todos: ClienteEmRisco[] = rows.map((r: Record<string, unknown>) =>
    clienteDaLinhaDoChurn(r, opcoes),
  );
  for (const { estado } of todos) {
    if (estado === "NUNCA_COMPROU") resumo.nuncaCompraram++;
    else if (estado === "SEM_RITMO") resumo.semRitmo++;
    else {
      resumo.comRitmo++;
      if (estado === "SANGRANDO") resumo.sangrando++;
      else if (estado === "ENCOLHENDO") resumo.encolhendo++;
      else if (estado === "ATRASADO") resumo.atrasados++;
      else if (estado === "PERDIDO") resumo.perdidos++;
      else resumo.saudaveis++;
    }
  }
  const EM_RISCO: EstadoChurn[] = [
    "SANGRANDO",
    "ENCOLHENDO",
    "ATRASADO",
    "PERDIDO",
  ];
  const emRisco = todos
    .filter((c) => EM_RISCO.includes(c.estado))
    // Dinheiro primeiro. Empate desempata por gravidade do atraso.
    .sort(
      (a, b) =>
        b.valorEmRisco - a.valorEmRisco ||
        (b.atrasoRelativo ?? 0) - (a.atrasoRelativo ?? 0),
    );

  resumo.valorEmRiscoTotal = emRisco.reduce((s, c) => s + c.valorEmRisco, 0);

  // 🔴 O INVISÍVEL: caiu de volume E está EM DIA com o próprio ritmo. É o
  // recorte que nenhum "sem comprar há 90 dias" alcança, e a razão de ser
  // deste módulo. Medido no laboratório: 9 clientes, R$ 437 mil.
  const invisiveis = emRisco.filter(
    (c) =>
      (c.estado === "SANGRANDO" || c.estado === "ENCOLHENDO") &&
      c.atrasoRelativo !== null &&
      c.atrasoRelativo < ATRASO_ALERTA,
  );
  resumo.invisivel = {
    clientes: invisiveis.length,
    valor: invisiveis.reduce((s, c) => s + c.valorEmRisco, 0),
  };

  /* POR ONDE COMEÇAR. 65% é o corte porque é onde a curva vira: na carteira
     medida, 11 clientes cobrem 66% e o 12º em diante rende pouco por
     telefonema. Não é limiar de alerta — é ponto de partida, e por isso não
     precisa da calibração que a faixa exigia. */
  const concentracao = quantosCobrem(
    emRisco.map((c) => c.valorEmRisco),
    0.65,
  );
  resumo.concentracao = concentracao
    ? { clientes: concentracao.clientes, valor: Math.round(concentracao.valor) }
    : null;

  /* 🔴 AS REDES. Agrupa sobre `emRisco` INTEIRO, não sobre a página: cortar
     antes faria uma rede aparecer pela metade e o total dela mentir. */
  /* No recorte de UMA indústria a loja parada sem queda de valor também conta: «a rede parou na marca» é sobre as
     lojas (04/12/2026; na URBA, 5 das 9 lojas paradas de uma rede tinham R$ 0). A visão geral segue só com valor. */
  const redes = agruparRedesEmRisco(
    emRisco
      .filter((c) => opcoes.industriaId !== undefined || c.valorEmRisco > 0)
      .map((c) => ({
        clienteId: c.clienteId,
        nome: c.nome,
        valorEmRisco: c.valorEmRisco,
        diasParado: c.diasParado,
        raizCnpj: sinaisDeRede.get(c.clienteId)?.raizCnpj ?? null,
        redeLoja: sinaisDeRede.get(c.clienteId)?.redeLoja ?? null,
      })),
  );

  return {
    emRisco: emRisco.slice(0, limite),
    ...(opcoes.incluirTodos ? { todos } : {}),
    redes,
    resumo,
    referencia: {
      /* `dataISO`, não `String().slice(0,10)`: o pg devolve `Date` numa coluna
         date, e o slice entregava "Fri Aug 14" — SEM O ANO. Este campo vira o
         `asOf` que a IRIS cita ao falar de churn (`tools/clientes-em-risco`),
         então a data solta era afirmada ao REP sem ano nenhum.
         Medido em 2026-08-28, junto com o mesmo defeito nas tools portadas. */
      hoje: dataISO(refQ.rows[0]?.hoje) ?? "",
      janelaDias: janela,
      pedidosDescartadosPorData: Number(lixo.rows[0]?.n ?? 0),
      /* 🔴 QUANTOS FICARAM DE FORA da lista entregue.
         `concentracao` e `valorEmRiscoTotal` falam da carteira INTEIRA — é a
         verdade do risco, e cortá-la pelo tamanho da página seria mentir por
         omissão. Mas então a resposta PRECISA dizer que a lista está
         truncada: com `?limite=10` a tela anunciava "11 clientes concentram
         66%" ao lado de uma fila de 10 nomes, e o 11º não existia em lugar
         nenhum. Declarar o corte é o que reconcilia os dois números. */
      emRiscoTotal: emRisco.length,
      emRiscoOcultos: Math.max(0, emRisco.length - limite),
    },
  };
}

/** O recorte da análise (as cláusulas da casa) e os parâmetros dela: `$1` = a janela; o resto, das cláusulas. */
export interface EscopoDoChurn {
  params: unknown[];
  /** Escopo de indústria do operador sobre o HISTÓRICO (`p.ped_industria`). */
  escopo: string;
  /** Quem é da carteira (`c.cli_vendedor`). */
  roster: string;
}

/**
 * O recorte do churn a partir do request — UMA definição: a Carteira em Risco (`analisarChurn`) e o Fechamento do mês
 * (recompra vencendo, F3 de 25/11/2026) montam o escopo por aqui. O Fechamento o monta ANTES de abrir a conexão de
 * leitura (a resolução do escopo não disputa conexão com ela).
 */
export async function escopoDoChurn(
  req: Request,
  janela: number,
): Promise<EscopoDoChurn> {
  const params: unknown[] = [janela];
  const { clause: escopo } = await buildIndustryScope(
    req,
    "p.ped_industria",
    params,
  );

  /* 🔴 O ROSTER — quem entra na análise, corrigido em 2026-08-28.
     Até aqui o `FROM clientes c ... WHERE c.cli_tipopes = 'A'` trazia TODOS os
     clientes ativos do tenant (582 no lab), sem filtro de vendedor nenhum. O
     `buildIndustryScope` acima só recorta o HISTÓRICO de pedidos
     (`p.ped_industria`), não quem é da carteira — então um REP via no churn, e
     no roteiro de visita que se alimenta dele, clientes que nunca foram dele.

     A coluna é `cli_vendedor`, não `ped_vendedor`, e isso é lei escrita:
     BACKLOG-APRENDIZADOS-V1.md:830-834 — *"Quem é dono desse cliente hoje? /
     Churn, inativos, listagem, responsabilidade → c.cli_vendedor, titular
     ATUAL"*. Nasceu de Hamilton reverter 6 handlers em 30/05/2026 depois de
     3 sessões perdidas generalizando o critério errado.

     Escopo de carteira (`escopoDeCarteira`): master/gerência/interruptor desligado vê tudo; REP
     vê o dele; REP SEM vínculo vê NADA (roster ` AND FALSE` → análise vazia coerente, sem erro). */
  const roster = await carteiraClienteClause(req, params, "c.cli_vendedor");
  return { params, escopo, roster };
}

/**
 * A CTE `ped` do churn — o funil de sanidade (allowlist de situação + piso de data + teto de data + pedido com itens +
 * escopo de indústria do operador), UMA COMPRA POR DIA por cliente (D-PF-05). UMA definição: `sqlDoChurn` (Carteira em
 * Risco) e `sqlDosDiasDoChurn` (Fechamento do mês, recompra da REDE, F5 de 25/11/2026) montam a `ped` por aqui.
 * `ate` já vem como ` AND p.ped_data <= DATE '…'` (ou vazio).
 */
function cteDePedDoChurn(escopo: string, ate: string, nome = "ped"): string {
  return `${nome} AS (
      SELECT p.ped_cliente AS cli, p.ped_data::date AS d, SUM(p.ped_totliq) AS v
        FROM pedidos p
       WHERE p.ped_situacao IN ${SITUACOES_COMPRA}
         AND p.ped_data >= DATE '${DATA_MINIMA}'
         AND ${vendaAteHojeSQL("p")}${ate}
         AND ${pedidoTemItensSQL("p")} ${escopo}
       GROUP BY p.ped_cliente, p.ped_data::date
    )`;
}

/**
 * O SQL principal do churn — UMA definição. `analisarChurn` (Carteira em Risco, IRIS, roteiro) e o Fechamento do mês
 * (recompra vencendo, F3 de 25/11/2026) rodam ESTA consulta; ninguém tem segunda conta de ritmo. `ate` existe SÓ para o
 * teste de gabarito congelar a base num dia (é um teto a mais sobre o de `vendaAteHojeSQL`); a produção não o passa.
 */
export function sqlDoChurn(o: {
  escopo: string;
  roster: string;
  incluirVolumes?: boolean;
  ate?: string;
  /**
   * Recorte por UMA indústria (F0-04), como cláusula pronta (` AND p.ped_industria = $n`). Entra no histórico do cliente
   * (ritmo, volume, última compra) e NÃO no «hoje»: numa indústria que parou de vender, o «hoje» recuaria e esconderia
   * o atraso. Sem ela, o SQL é o de sempre.
   */
  industria?: string;
}): string {
  if (o.ate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(o.ate))
    throw new Error("ate inválido");
  const { escopo, roster } = o;
  const ate = o.ate ? ` AND p.ped_data <= DATE '${o.ate}'` : "";
  // Uma consulta só. A CTE `ped` é o funil de sanidade: allowlist de situação
  // + piso de data + TETO de data. Tudo abaixo dela já é dado confiável.
  /* 🔴 D-PF-05 (Hamilton, 25/11/2026) — dois consertos NA FONTE, medidos na F0 do Fechamento
     (`war-games/plano-fechamento/outputs/F0-medicoes.md`, itens 1 e 2; antes × depois em `F3a-antes-depois.md`):
     1. TETO: pedido com data futura fica FORA da `ped` (`vendaAteHojeSQL`). Sem isso, um pedido de 17/12/2026 era o
        `MAX(d)` e virava o "hoje" de todos: a carteira inteira 23 dias mais parada. Cortar só o `ref` (LEAST) não basta:
        a linha futura continuava na `ped` e dava "parado" negativo ao dono dela.
     2. UMA COMPRA POR DIA: a `ped` agrupa por (cliente, dia). Antes cada linha pedido×indústria era uma compra, e dois
        pedidos no mesmo dia davam intervalo 0 → ritmo 0 → `atrasoRelativo` nulo → o cliente NUNCA virava ATRASADO nem
        PERDIDO (as duas maiores lojas da rede do caso de 24/11 apareciam SAUDÁVEL só por isso). O recorte continua o de
        sempre — POR CLIENTE, com o escopo de indústria do operador; `compras` passa a ser dias distintos de compra. */
  /* Peças e pedidos por janela (E3a): uma CTE a mais NA MESMA consulta (nenhuma ida nova ao banco), só quando pedida. */
  const cteVolumes = o.incluirVolumes
    ? `,
    vol AS (
      SELECT p.ped_cliente AS cli,
             COUNT(DISTINCT (p.ped_pedido, p.ped_industria)) FILTER (
               WHERE p.ped_data > (SELECT hoje FROM ref) - $1::int)::int AS ped_rec,
             COUNT(DISTINCT (p.ped_pedido, p.ped_industria)) FILTER (
               WHERE p.ped_data <= (SELECT hoje FROM ref) - $1::int)::int AS ped_ant,
             COALESCE(SUM(i.ite_quant) FILTER (
               WHERE p.ped_data > (SELECT hoje FROM ref) - $1::int), 0)::float8 AS pc_rec,
             COALESCE(SUM(i.ite_quant) FILTER (
               WHERE p.ped_data <= (SELECT hoje FROM ref) - $1::int), 0)::float8 AS pc_ant
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
       WHERE p.ped_situacao IN ${SITUACOES_COMPRA}
         AND p.ped_data >= DATE '${DATA_MINIMA}'
         AND ${vendaAteHojeSQL("p")}${ate}
         AND p.ped_data > (SELECT hoje FROM ref) - ($1::int * 2) ${escopo}
       GROUP BY p.ped_cliente
    )`
    : "";
  const colunasVolumes = o.incluirVolumes
    ? `,
           COALESCE(v.ped_rec, 0)::int          AS ped_rec,
           COALESCE(v.ped_ant, 0)::int          AS ped_ant,
           COALESCE(v.pc_rec, 0)::float8        AS pc_rec,
           COALESCE(v.pc_ant, 0)::float8        AS pc_ant`
    : "";
  const juncaoVolumes = o.incluirVolumes
    ? "LEFT JOIN vol v ON v.cli = c.cli_codigo"
    : "";
  /* Os dois sinais de rede, do helper único (raiz do CNPJ só de CNPJ completo; nome de rede normalizado). */
  const rede = sinaisDeRedeSQL("c");
  return `
    WITH ${
      o.industria
        ? `${cteDePedDoChurn(escopo, ate, "base")},
    ${cteDePedDoChurn(`${escopo}${o.industria}`, ate)},
    ref AS (SELECT MAX(d) AS hoje FROM base),`
        : `${cteDePedDoChurn(escopo, ate)},
    ref AS (SELECT MAX(d) AS hoje FROM ped),`
    }
    gaps AS (
      SELECT cli, d - LAG(d) OVER (PARTITION BY cli ORDER BY d) AS g FROM ped
    ),
    ritmo AS (
      SELECT cli, PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY g) AS med
        FROM gaps WHERE g IS NOT NULL GROUP BY cli
       HAVING COUNT(g) >= ${COMPRAS_PARA_RITMO - 1}
    ),
    hist AS (
      SELECT cli,
             COUNT(*)::int                                  AS compras,
             MAX(d)                                         AS ultima,
             SUM(v)                                         AS total,
             COALESCE(SUM(v) FILTER (
               WHERE d > (SELECT hoje FROM ref) - $1::int), 0)      AS recente,
             COALESCE(SUM(v) FILTER (
               WHERE d <= (SELECT hoje FROM ref) - $1::int
                 AND d >  (SELECT hoje FROM ref) - ($1::int * 2)), 0) AS anterior
        FROM ped GROUP BY cli
    )${cteVolumes}
    SELECT c.cli_codigo::int                    AS id,
           COALESCE(NULLIF(btrim(c.cli_nomred), ''), btrim(c.cli_nome)) AS nome,
           ci.cid_nome                          AS cidade,
           ci.cid_uf                            AS uf,
           ci.cid_codigo::int                   AS cidade_id,
           NULLIF(btrim(c.cli_fone1), '')       AS fone,
           /* Os DOIS sinais de rede. Nenhum sozinho basta, medido em
              2026-08-27: cli_redeloja e digitacao livre e tem erro de
              grafia (GRUPO DELAS x GRUPO DELLAS separava uma loja da
              propria rede); e a raiz do CNPJ nao junta rede cujas lojas
              tem CNPJ de origens diferentes (as duas LONGANA). Juntos se
              cobrem. Normalizacao minima aqui; o agrupamento e em JS.
              (Sem crase neste bloco: ele vive dentro de template literal.)
              As duas expressoes vem do helper UNICO sinaisDeRedeSQL
              (redesEmRisco.ts), o mesmo do Fechamento do mes: a copia que
              morava aqui tinha a barra do espaco engolida pelo template
              literal e trocava a letra s por espaco (F1b, 25/11/2026). */
           ${rede.raizCnpj} AS raiz_cnpj,
           ${rede.redeLoja} AS rede_loja,
           COALESCE(h.compras, 0)::int          AS compras,
           h.ultima                             AS ultima,
           COALESCE(h.total, 0)::float8         AS total,
           COALESCE(h.recente, 0)::float8       AS recente,
           COALESCE(h.anterior, 0)::float8      AS anterior,
           r.med::float8                        AS ritmo,
           ((SELECT hoje FROM ref) - h.ultima)::int AS parado${colunasVolumes}
      FROM clientes c
      LEFT JOIN hist  h  ON h.cli = c.cli_codigo
      ${juncaoVolumes}
      LEFT JOIN ritmo r  ON r.cli = c.cli_codigo
      LEFT JOIN cidades ci ON ci.cid_codigo = c.cli_idcidade
     WHERE c.cli_tipopes = 'A'${roster}
  `;
}

/** Uma linha da consulta do churn → o cliente classificado (a mesma conversão para todos os leitores). */
export function clienteDaLinhaDoChurn(
  r: Record<string, unknown>,
  opcoes: { incluirContato?: boolean; incluirVolumes?: boolean } = {},
): ClienteEmRisco {
  const compras = Number(r.compras) || 0;
  const ritmo = r.ritmo === null ? null : Number(r.ritmo);
  const parado = r.parado === null ? null : Number(r.parado);
  const recente = Number(r.recente) || 0;
  const anterior = Number(r.anterior) || 0;

  // Queda só existe se houve base de comparação. Sem `anterior`, não se
  // afirma nada — nem queda, nem crescimento.
  const quedaVolume =
    anterior > 0 ? Math.max(0, (anterior - recente) / anterior) : null;
  const atrasoRelativo =
    ritmo !== null && ritmo > 0 && parado !== null ? parado / ritmo : null;

  const estado = classificarEstado({
    compras,
    ritmo,
    quedaVolume,
    atrasoRelativo,
    diasParado: parado,
  });

  // Valor em risco = o que deixou de entrar no semestre. Para quem sumiu há
  // tanto tempo que nem `anterior` existe, isso dá 0 — e está CERTO: a
  // perda dele já aconteceu em algum semestre que saiu da janela. Inflar
  // com projeção seria inventar dinheiro.
  const valorEmRisco = Math.max(0, anterior - recente);

  const c: ClienteEmRisco = {
    clienteId: Number(r.id),
    nome: String(r.nome ?? "").trim(),
    cidade: r.cidade ? String(r.cidade).trim() : null,
    uf: r.uf ? String(r.uf).trim() : null,
    cidadeId: r.cidade_id === null ? null : Number(r.cidade_id),
    estado,
    ritmoDias: ritmo === null ? null : Math.round(ritmo),
    diasParado: parado,
    atrasoRelativo:
      atrasoRelativo === null ? null : Math.round(atrasoRelativo * 10) / 10,
    compras,
    faturamentoTotal: Math.round(Number(r.total) || 0),
    volumeRecente: Math.round(recente),
    volumeAnterior: Math.round(anterior),
    quedaVolume:
      quedaVolume === null ? null : Math.round(quedaVolume * 100) / 100,
    valorEmRisco: Math.round(valorEmRisco),
    motivo: "",
    ...(opcoes.incluirContato
      ? { telefone: r.fone === null ? null : String(r.fone) }
      : {}),
    ...(opcoes.incluirVolumes
      ? {
          pecasRecente: Math.round(Number(r.pc_rec) || 0),
          pecasAnterior: Math.round(Number(r.pc_ant) || 0),
          pedidosRecente: Number(r.ped_rec) || 0,
          pedidosAnterior: Number(r.ped_ant) || 0,
        }
      : {}),
  };
  c.motivo = explicar(c);
  return c;
}

/** O ritmo de um cliente ATIVO da carteira, como a Carteira em Risco o calcula — para quem compõe (Fechamento do mês). */
export interface RitmoDoCliente {
  clienteId: number;
  estado: EstadoChurn;
  ritmoDias: number | null;
  diasParado: number | null;
  atrasoRelativo: number | null;
  compras: number;
  /** Último dia de compra (AAAA-MM-DD); null = nunca comprou. */
  ultimaCompra: string | null;
}

/**
 * A MESMA consulta e a MESMA classificação de `analisarChurn`, numa conexão já aberta e numa ida só — para quem lê em
 * sequência (o Fechamento do mês, F3 de 25/11/2026: «recompra vencendo»). Sem telefone, sem volumes, sem a lista do lixo de
 * data: só o ritmo de cada cliente ativo da carteira. `ate` = teto do teste de gabarito (ver `sqlDoChurn`).
 */
export async function lerRitmosDoChurn(
  leitor: LeitorSql,
  e: EscopoDoChurn,
  opcoes: { ate?: string } = {},
): Promise<RitmoDoCliente[]> {
  const { rows } = await leitor.query(
    sqlDoChurn({ escopo: e.escopo, roster: e.roster, ate: opcoes.ate }),
    e.params,
  );
  return rows.map((r) => {
    const c = clienteDaLinhaDoChurn(r);
    return {
      clienteId: c.clienteId,
      estado: c.estado,
      ritmoDias: c.ritmoDias,
      diasParado: c.diasParado,
      atrasoRelativo: c.atrasoRelativo,
      compras: c.compras,
      ultimaCompra: dataISO(r.ultima),
    };
  });
}

/* ── A recompra da REDE (Fechamento do mês, F5 de 25/11/2026) ─────────────────────────────────────────────────────────
   Hamilton aprovou (25/11/2026): no Fechamento, uma rede conta como UM cliente na «recompra vencendo» — o ritmo e o valor
   típico são os da rede, sobre as compras de todas as suas lojas, uma compra por dia. A rede é montada em JS
   (`agruparRedesEmRisco`), então o banco devolve os DIAS da `ped` (a MESMA CTE da Carteira em Risco) e a conta abaixo
   repete, em TS, as CTEs `ref`/`gaps`/`ritmo`/`hist` e a conversão de `clienteDaLinhaDoChurn` — com a MESMA
   classificação (`classificarEstado`). A igualdade é provada cliente a cliente contra `sqlDoChurn` no gabarito só-leitura
   (`fechamento.softhamdev-leitura.integracao.test.ts`): aplicada aos dias de uma loja, esta conta dá o que a Carteira em
   Risco dá. A janela Carteira em Risco NÃO muda (continua por cliente). */

/**
 * Os dias de compra da `ped` do churn (uma linha por cliente × dia), no MESMO recorte da Carteira em Risco: escopo de
 * indústria na `ped` e só os clientes ATIVOS do roster (a carteira de quem pede) — os mesmos parâmetros de
 * `EscopoDoChurn` (`$1` = a janela; `$2`… = as cláusulas). Cada linha leva o «hoje» da `ped` inteira (a CTE `ref`: o
 * maior dia de TODOS os clientes no recorte de indústria, não só os da carteira), como `sqlDoChurn` mede o «parado».
 */
export function sqlDosDiasDoChurn(o: {
  escopo: string;
  roster: string;
  ate?: string;
}): string {
  if (o.ate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(o.ate))
    throw new Error("ate inválido");
  const ate = o.ate ? ` AND p.ped_data <= DATE '${o.ate}'` : "";
  /* `$1` (a janela) não entra na conta dos dias; o `$1::int > 0` só o tipa, para os números das cláusulas (`$2`…)
     continuarem valendo com os mesmos parâmetros. */
  return `
    WITH ${cteDePedDoChurn(o.escopo, ate)},
    ref AS (SELECT MAX(d) AS hoje FROM ped)
    SELECT ped.cli::int AS cli, ped.d::text AS d, COALESCE(ped.v, 0)::float8 AS v,
           (SELECT hoje FROM ref)::text AS hoje
      FROM ped
     WHERE $1::int > 0
       AND ped.cli IN (SELECT c.cli_codigo FROM clientes c WHERE c.cli_tipopes = 'A'${o.roster})
  `;
}

export interface DiaDeCompra {
  clienteId: number;
  /** AAAA-MM-DD */
  data: string;
  /** `SUM(ped_totliq)` do dia (o mesmo valor do volume da Carteira em Risco). */
  valor: number;
}

/** Os dias de compra dos clientes ativos da carteira (a `ped` do churn) e o «hoje» dela, numa conexão já aberta. */
export async function lerDiasDeCompraDoChurn(
  leitor: LeitorSql,
  e: EscopoDoChurn,
  opcoes: { ate?: string } = {},
): Promise<{ hoje: string | null; dias: DiaDeCompra[] }> {
  const { rows } = await leitor.query(
    sqlDosDiasDoChurn({ escopo: e.escopo, roster: e.roster, ate: opcoes.ate }),
    e.params,
  );
  return {
    hoje: rows.length ? String(rows[0]!.hoje).slice(0, 10) : null,
    dias: rows.map((r) => ({
      clienteId: Number(r.cli),
      data: String(r.d).slice(0, 10),
      valor: Number(r.v) || 0,
    })),
  };
}

/** `PERCENTILE_CONT(0.5)` do Postgres (interpolação linear entre os dois do meio). */
function percentilCont50(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * 0.5;
  const i = Math.floor(pos);
  return i + 1 < s.length ? s[i]! + (s[i + 1]! - s[i]!) * (pos - i) : s[i]!;
}

const diasCorridos = (de: string, ate: string) =>
  Math.round(
    (Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) /
      86_400_000,
  );

/**
 * O ritmo de um CONJUNTO de dias de compra (uma loja, ou as lojas de uma rede somadas) — a conta da Carteira em Risco em
 * TS: dois pedidos no mesmo dia (de uma loja ou de lojas diferentes da rede) são UMA compra; ritmo = mediana dos
 * intervalos entre dias (≥ 2 intervalos); parado = «hoje» − última; volume = os últimos `janelaDias` × os anteriores;
 * estado por `classificarEstado`. `hoje` = o «hoje» da `ped` (o maior dia dela, como a CTE `ref`).
 */
export function ritmoDosDiasDeCompra(
  dias: ReadonlyArray<{ data: string; valor: number }>,
  hoje: string,
  janelaDias: number = JANELA_PADRAO_DIAS,
): Omit<RitmoDoCliente, "clienteId"> {
  const porDia = new Map<string, number>();
  for (const d of dias) porDia.set(d.data, (porDia.get(d.data) ?? 0) + d.valor);
  const datas = [...porDia.keys()].sort();
  const compras = datas.length;
  const gaps: number[] = [];
  for (let i = 1; i < datas.length; i++)
    gaps.push(diasCorridos(datas[i - 1]!, datas[i]!));
  const ritmo =
    gaps.length >= COMPRAS_PARA_RITMO - 1 ? percentilCont50(gaps) : null;
  const ultima = compras ? datas[compras - 1]! : null;
  const parado = ultima ? diasCorridos(ultima, hoje) : null;
  let recente = 0;
  let anterior = 0;
  for (const [d, v] of porDia) {
    const idade = diasCorridos(d, hoje);
    if (idade < janelaDias) recente += v;
    else if (idade < janelaDias * 2) anterior += v;
  }
  const quedaVolume =
    anterior > 0 ? Math.max(0, (anterior - recente) / anterior) : null;
  const atrasoRelativo =
    ritmo !== null && ritmo > 0 && parado !== null ? parado / ritmo : null;
  return {
    estado: classificarEstado({
      compras,
      ritmo,
      quedaVolume,
      atrasoRelativo,
      diasParado: parado,
    }),
    ritmoDias: ritmo === null ? null : Math.round(ritmo),
    diasParado: parado,
    atrasoRelativo:
      atrasoRelativo === null ? null : Math.round(atrasoRelativo * 10) / 10,
    compras,
    ultimaCompra: ultima,
  };
}
