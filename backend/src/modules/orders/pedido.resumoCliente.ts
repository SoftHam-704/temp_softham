/**
 * O RESUMO DO CLIENTE NA INDÚSTRIA, para o DETALHE da lista de pedidos (raspa R2, extras do item 9): a CURVA ABC do cliente
 * dentro da indústria no período da lista e o HISTÓRICO MENSAL dos últimos 12 meses (R$ e quantidade). Uma rota só
 * (`GET /orders/cliente-resumo`): o detalhe mostra os dois ao mesmo tempo, então é UMA conferência de escopo, UMA transação
 * `READ ONLY` e um retrato consistente; duas rotas pagariam a checagem de carteira duas vezes e poderiam ler instantes
 * diferentes. Só leitura. A tela só exibe: todo número sai pronto (texto) e a série vai com o desenho já medido.
 *
 * ── Grounding V1 (`E:\Sistemas_ia\RepOne\backend\src\modules\orders\orders.controller.ts`) ─────────────────────────────
 *  - curva (`clienteCurvaAbcHandler`, :85-145): ranqueia o cliente entre TODOS os clientes da indústria no período, base
 *    `SUM(ped_totliq)` por cliente, só P/F, `acumulado = SUM(total) OVER (ORDER BY total DESC)`; A se acumulado/total_geral
 *    <= 0,80, B <= 0,95, senão C; total_geral 0 = C; sem linha = «sem compras».
 *  - histórico (`clienteHistoricoMensalHandler`, :19-80): 12 meses-calendário a partir do mês corrente, P/F, cliente ×
 *    indústria, faturamento = SUM(ped_totliq), quantidade = SUM(ite_quant), meses vazios = 0; independe do período da lista.
 *
 * ── O que o V2 muda (decisões da raspa R2, reversíveis) ────────────────────────────────────────────────────────────────
 *  1. ESCOPO = o de quem pede: cliente na carteira e indústria permitida (404 idêntico, como `historico-cliente`) e a MESMA
 *     autoria de pedido da lista. O «total da indústria» é o da carteira VISÍVEL: no V1 qualquer REP via o total do tenant
 *     inteiro (vazamento do dado de outros REPs). Para o REP restrito a conta é entre os clientes que ELE atende.
 *  2. Só pedido COM itens (`pedidoTemItensSQL`) e venda só P/F, sem data futura (D-PF-05: pedido digitado no futuro não conta).
 *  3. O LÍDER da indústria é sempre A. No V1 um cliente com mais de 80% das vendas da indústria saía B ou C (o acumulado dele
 *     já passa do corte), exatamente o contrário do que a curva quer dizer. Empate no topo: todos A (`rank() = 1`).
 *     Fora isso, a regra é a do V1 (inclusive empates: clientes com o mesmo total dividem o mesmo acumulado).
 *  4. Dinheiro em `numeric`, arredondado a 2 casas por pedido antes de somar (o `ped_totliq` é `double`).
 *  5. Histórico de dinheiro NÃO filtra cliente/indústria inativos: foi vendido.
 */
import type { Request, Response } from "express";
import {
  ErroDeEntrada,
  dataOpcional,
  inteiroPositivo,
} from "../../shared/entrada";
import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { pedidoAutoriaClause } from "../../shared/carteira";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { brlTexto } from "./pedido.regras";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import { exigirClienteEIndustria } from "./pedido.service";
import { HOJE_NO_BRASIL_SQL } from "./pedido.lista";
import { corpoDeErro } from "./pedido.controller";
import { ErroPedido } from "./pedido.tipos";

export type ClasseAbc = "A" | "B" | "C";

export interface CurvaDoCliente {
  /** `null` = o cliente não comprou desta indústria no período */
  classe: ClasseAbc | null;
  sem_compras: boolean;
  /** «12,3%»: a fatia do cliente nas vendas da indústria no período; `null` sem compras */
  pct_txt: string | null;
  /** «R$ 1.234,56» do cliente no período; `null` sem compras */
  total_txt: string | null;
  /** o total da indústria no recorte visível («R$ 98.765,43») */
  total_industria_txt: string | null;
  /** posição do cliente («3º de 41 clientes») */
  posicao_txt: string | null;
  /** o que a classe quer dizer, em palavras do REP (o tooltip) */
  dica: string;
  /** «01/10/2026 a 30/11/2026» */
  periodo_txt: string;
  /** o recorte é a carteira do REP, não a indústria toda */
  recorte_da_carteira: boolean;
}

export interface PontoMensal {
  /** «Dez/25» */
  rotulo: string;
  /** `2025-12` */
  mes: string;
  /** o valor do mês para DESENHAR (a tela não o converte nem o soma) */
  fat: number;
  fat_txt: string;
  qtd: number;
  qtd_txt: string;
}

export interface HistoricoMensal {
  pontos: PontoMensal[];
  /** tetos dos dois eixos, em texto («R$ 12.345,67», «340») */
  fat_max_txt: string;
  qtd_max_txt: string;
  fat_total_txt: string;
  qtd_total_txt: string;
  /** nenhum mês com venda */
  vazio: boolean;
  /** «Dez/24 a Nov/25» */
  janela_txt: string;
}

export interface ResumoDoCliente {
  curva: CurvaDoCliente;
  historico: HistoricoMensal;
}

/* ============================== textos e regras (puros) ============================== */

const MESES = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

/** `2025-12` → `Dez/25`. */
export const rotuloDoMes = (ym: string): string => {
  const [a, m] = ym.split("-");
  const nome = MESES[Number.parseInt(m ?? "", 10) - 1];
  return nome && a ? `${nome}/${a.slice(-2)}` : ym;
};

/** Quantidade em texto BR: milhar com ponto, até 3 casas decimais sem zeros à direita («1234.5» → «1.234,5»). */
export function qtdTexto(t: string | null | undefined): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t ?? "").trim());
  if (!m) return "0";
  const [, sinal, inteiro, dec = ""] = m;
  const frac = dec.slice(0, 3).replace(/0+$/, "");
  const milhar = inteiro!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sinal}${milhar}${frac ? "," + frac : ""}`;
}

/** `2026-11-30` → `30/11/2026`. */
const dataBR = (iso: string): string =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const DICA: Record<ClasseAbc, string> = {
  A: "Classe A: está entre os clientes que somam os primeiros 80% das vendas desta indústria no período.",
  B: "Classe B: está na faixa dos 80% aos 95% das vendas desta indústria no período.",
  C: "Classe C: está nos últimos 5% das vendas desta indústria no período.",
};

/** `1.5` → «1,5%» (o servidor mandou com 1 casa; só troca o ponto). */
const pctTexto = (t: string): string => `${t.replace(".", ",")}%`;

export interface LinhaDaCurva {
  total: string;
  geral: string;
  classe: ClasseAbc;
  pct: string;
  pos: string;
  n: string;
}

/** Monta a curva a partir da linha do banco (`null` = o cliente não está entre os que compraram). Pura. */
export function montarCurva(
  linha: LinhaDaCurva | null,
  inicio: string,
  fim: string,
  recorteDaCarteira: boolean,
  totalDaIndustria: string | null,
): CurvaDoCliente {
  const periodo_txt = `${dataBR(inicio)} a ${dataBR(fim)}`;
  if (!linha) {
    return {
      classe: null,
      sem_compras: true,
      pct_txt: null,
      total_txt: null,
      total_industria_txt: totalDaIndustria ? brlTexto(totalDaIndustria) : null,
      posicao_txt: null,
      dica: "Este cliente não comprou desta indústria no período.",
      periodo_txt,
      recorte_da_carteira: recorteDaCarteira,
    };
  }
  return {
    classe: linha.classe,
    sem_compras: false,
    pct_txt: pctTexto(linha.pct),
    total_txt: brlTexto(linha.total),
    total_industria_txt: brlTexto(linha.geral),
    posicao_txt: `${linha.pos}º de ${linha.n} cliente${linha.n === "1" ? "" : "s"}`,
    dica:
      DICA[linha.classe] +
      (recorteDaCarteira ? " Conta só os pedidos da sua carteira." : ""),
    periodo_txt,
    recorte_da_carteira: recorteDaCarteira,
  };
}

/** Maior de uma lista de decimais em texto (só para o rótulo do teto do eixo; nenhum dinheiro é somado aqui). */
const maiorTexto = (xs: string[]): string =>
  xs.reduce(
    (a, b) => (Number.parseFloat(b) > Number.parseFloat(a) ? b : a),
    "0",
  );

export interface LinhaDoMes {
  ym: string;
  fat: string;
  qtd: string;
}

/** Série de 12 meses pronta para a tela. Pura. `totais` vêm do banco (a soma não se refaz aqui). */
export function montarHistorico(
  linhas: LinhaDoMes[],
  totais: { fat: string; qtd: string },
): HistoricoMensal {
  const pontos = linhas.map((l): PontoMensal => ({
    rotulo: rotuloDoMes(l.ym),
    mes: l.ym,
    fat: Number.parseFloat(l.fat),
    fat_txt: brlTexto(l.fat),
    qtd: Number.parseFloat(l.qtd),
    qtd_txt: qtdTexto(l.qtd),
  }));
  const vazio = linhas.every(
    (l) => Number.parseFloat(l.fat) === 0 && Number.parseFloat(l.qtd) === 0,
  );
  const primeiro = linhas[0];
  const ultimo = linhas[linhas.length - 1];
  return {
    pontos,
    fat_max_txt: brlTexto(maiorTexto(linhas.map((l) => l.fat))),
    qtd_max_txt: qtdTexto(maiorTexto(linhas.map((l) => l.qtd))),
    fat_total_txt: brlTexto(totais.fat),
    qtd_total_txt: qtdTexto(totais.qtd),
    vazio,
    janela_txt:
      primeiro && ultimo
        ? `${rotuloDoMes(primeiro.ym)} a ${rotuloDoMes(ultimo.ym)}`
        : "",
  };
}

/* ================================== o serviço ================================== */

export async function resumoDoCliente(
  req: Request,
  q: Record<string, unknown>,
): Promise<ResumoDoCliente> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroPositivo(q.cliente, "cliente");
  const industria = inteiroPositivo(q.industria, "industria");
  const inicio = dataOpcional(q.inicio, "inicio");
  const fim = dataOpcional(q.fim, "fim");
  if (!inicio || !fim) {
    throw new ErroDeEntrada(
      'Informe o período ("inicio" e "fim", AAAA-MM-DD).',
    );
  }
  if (inicio > fim) {
    throw new ErroDeEntrada('"inicio" não pode ser depois de "fim".');
  }
  return emLeitura(req, async (cx) => {
    const leitor = cx as unknown as LeitorSql;
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      leitor,
      opcoesDeEscopo(req),
    );
    await exigirClienteEIndustria(req, cx, escopo, user, cliente, industria);
    const temItens = pedidoTemItensSQL("p");

    /* ── curva ABC: o cliente entre todos os da indústria visível, no período da lista ── */
    const pc: unknown[] = [industria, inicio, fim, cliente];
    const autoriaC = await pedidoAutoriaClause(req, pc, "p", {
      escopo,
      leitor,
    });
    const curvaSql = await cx.query(
      `WITH base AS (
         SELECT p.ped_cliente, sum(round(p.ped_totliq::numeric, 2)) AS total
           FROM pedidos p
          WHERE p.ped_industria = $1 AND p.ped_situacao IN ('P','F')
            AND p.ped_data BETWEEN $2::date AND LEAST($3::date, ${HOJE_NO_BRASIL_SQL})
            AND ${temItens}${autoriaC}
          GROUP BY p.ped_cliente),
       r AS (
         SELECT ped_cliente, total,
                sum(total) OVER () AS geral,
                sum(total) OVER (ORDER BY total DESC) AS acum,
                rank() OVER (ORDER BY total DESC) AS pos,
                count(*) OVER () AS n
           FROM base)
       SELECT total::text AS total, geral::text AS geral, pos::text AS pos, n::text AS n,
              CASE WHEN geral <= 0 THEN 'C'
                   WHEN pos = 1 OR acum / geral <= 0.80 THEN 'A'
                   WHEN acum / geral <= 0.95 THEN 'B'
                   ELSE 'C' END AS classe,
              CASE WHEN geral > 0 THEN round(total * 100 / geral, 1)::text ELSE '0.0' END AS pct
         FROM r WHERE ped_cliente = $4`,
      pc,
    );
    const lc = curvaSql.rows[0] as LinhaDaCurva | undefined;
    /* sem linha do cliente: o total da indústria ainda é útil («sem compras» de um total de R$ X) */
    let totalIndustria: string | null = lc?.geral ?? null;
    if (!lc) {
      const pt: unknown[] = [industria, inicio, fim];
      const autoriaT = await pedidoAutoriaClause(req, pt, "p", {
        escopo,
        leitor,
      });
      const t = await cx.query(
        `SELECT COALESCE(sum(round(p.ped_totliq::numeric, 2)), 0)::text AS geral
           FROM pedidos p
          WHERE p.ped_industria = $1 AND p.ped_situacao IN ('P','F')
            AND p.ped_data BETWEEN $2::date AND LEAST($3::date, ${HOJE_NO_BRASIL_SQL})
            AND ${temItens}${autoriaT}`,
        pt,
      );
      totalIndustria =
        (t.rows[0] as { geral: string } | undefined)?.geral ?? null;
    }
    const curva = montarCurva(
      lc ?? null,
      inicio,
      fim,
      escopo.modo !== "livre",
      totalIndustria,
    );

    /* ── histórico: 12 meses-calendário (mês corrente para trás), cliente × indústria, independe do período ── */
    const ph: unknown[] = [cliente, industria];
    const autoriaH = await pedidoAutoriaClause(req, ph, "p", {
      escopo,
      leitor,
    });
    const hist = await cx.query(
      `WITH meses AS (
         SELECT (date_trunc('month', ${HOJE_NO_BRASIL_SQL}) - (interval '1 month' * n))::date AS mes
           FROM generate_series(0, 11) AS n),
       ped AS (
         SELECT p.ped_pedido, p.ped_industria, date_trunc('month', p.ped_data)::date AS mes, p.ped_totliq
           FROM pedidos p
          WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
            AND p.ped_data >= (SELECT min(mes) FROM meses) AND p.ped_data <= ${HOJE_NO_BRASIL_SQL}
            AND ${temItens}${autoriaH}),
       fat AS (SELECT mes, sum(round(ped_totliq::numeric, 2)) AS fat FROM ped GROUP BY mes),
       qtd AS (
         SELECT ped.mes, sum(i.ite_quant::numeric) AS qtd
           FROM ped JOIN itens_ped i ON i.ite_pedido = ped.ped_pedido AND i.ite_industria = ped.ped_industria
          GROUP BY ped.mes)
       SELECT to_char(m.mes, 'YYYY-MM') AS ym,
              COALESCE(fat.fat, 0)::numeric(15,2)::text AS fat,
              COALESCE(qtd.qtd, 0)::text AS qtd,
              (SELECT COALESCE(sum(fat), 0)::numeric(15,2)::text FROM fat) AS fat_total,
              (SELECT COALESCE(sum(qtd), 0)::text FROM qtd) AS qtd_total
         FROM meses m
         LEFT JOIN fat ON fat.mes = m.mes
         LEFT JOIN qtd ON qtd.mes = m.mes
        ORDER BY m.mes`,
      ph,
    );
    const linhas = hist.rows as (LinhaDoMes & {
      fat_total: string;
      qtd_total: string;
    })[];
    const historico = montarHistorico(linhas, {
      fat: linhas[0]?.fat_total ?? "0",
      qtd: linhas[0]?.qtd_total ?? "0",
    });
    return { curva, historico };
  });
}

/** `GET /orders/cliente-resumo?cliente=&industria=&inicio=&fim=` (só leitura; escopo de carteira, 404 idêntico). */
export async function clienteResumoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const data = await resumoDoCliente(
      req,
      req.query as Record<string, unknown>,
    );
    res.status(200).json({ success: true, data });
  } catch (e) {
    if (e instanceof ErroPedido) {
      res.status(e.http).json(corpoDeErro(e));
      return;
    }
    if (e instanceof ErroDeEntrada) {
      res
        .status(400)
        .json(corpoDeErro(new ErroPedido("ENTRADA_INVALIDA", e.message, 400)));
      return;
    }
    console.error(
      `❌ [pedido] cliente-resumo: ${e instanceof Error ? e.message : String(e)}`,
    );
    res
      .status(500)
      .json(
        corpoDeErro(
          new ErroPedido(
            "ERRO_INTERNO",
            "Não foi possível concluir agora. Avise o suporte se continuar.",
            500,
          ),
        ),
      );
  }
}
