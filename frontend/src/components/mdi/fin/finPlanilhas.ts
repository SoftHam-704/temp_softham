import { rotuloSituacao, situacaoDaLinha } from "./finRelatorio";
import type { Grupo, ModoRel, Totais } from "./finRelatorio";

/* ============================================================
   finPlanilhas — LÓGICA PURA que descreve cada planilha (.xlsx) do Financeiro (item 6, 03/11/2026): as colunas, os
   tipos das células e as linhas, com os MESMOS números do relatório na tela/CSV (nenhum cálculo novo: subtotais e
   totais vêm dos que o relatório já calcula). Aqui não há exceljs nem navegador; o desenho vive em `finExcel.ts`.
   Convenções: dinheiro em REAIS (número), data em AAAA-MM-DD (vira data de verdade), percentual em fração (0,153 = 15,3%).
   ============================================================ */

export type TipoCelula = "texto" | "moeda" | "data" | "percentual" | "inteiro";
export type ColunaXlsx = { titulo: string; tipo: TipoCelula; largura?: number };
export type ValorCelula = string | number | null;
export type LinhaXlsx = {
  celulas: ValorCelula[];
  /** subtotal = negrito + fundo claro; total = negrito + fundo escuro; secao = título de bloco */
  estilo?: "subtotal" | "total" | "secao";
};
export type PlanilhaXlsx = {
  /** nome da aba, em português (o gerador limpa caracteres proibidos e corta em 31) */
  aba: string;
  /** linhas de texto acima da tabela (empresa, período, filtros) */
  topo: string[];
  colunas: ColunaXlsx[];
  linhas: LinhaXlsx[];
};

const reais = (centavos: number) => Math.round(centavos) / 100;

/* ————— Relatório de Contas a Pagar/Receber ————— */

export function planilhaRelatorioContas(
  grupos: readonly Grupo[],
  tot: Totais,
  modo: ModoRel,
  hojeISO: string,
  topo: string[],
): PlanilhaXlsx {
  const fav = modo === "pagar" ? "Fornecedor" : "Cliente";
  const quit = modo === "pagar" ? "Pago" : "Recebido";
  const linhas: LinhaXlsx[] = [];
  for (const g of grupos) {
    for (const l of g.linhas)
      linhas.push({
        celulas: [
          l.centro,
          l.favorecido,
          l.descricao,
          l.documento,
          l.numeroParcela,
          l.vencimento || null,
          l.dataBaixa || null,
          reais(l.valor),
          reais(l.quitado),
          reais(l.saldoAberto),
          rotuloSituacao(situacaoDaLinha(l, modo, hojeISO), modo),
        ],
      });
    linhas.push({
      estilo: "subtotal",
      celulas: [
        `Subtotal: ${g.chave}`,
        null,
        null,
        null,
        g.totais.parcelas,
        null,
        null,
        reais(g.totais.valor),
        reais(g.totais.quitado),
        reais(g.totais.saldoAberto),
        null,
      ],
    });
  }
  linhas.push({
    estilo: "total",
    celulas: [
      "Total geral",
      null,
      null,
      null,
      tot.parcelas,
      null,
      null,
      reais(tot.valor),
      reais(tot.quitado),
      reais(tot.saldoAberto),
      null,
    ],
  });
  return {
    aba: modo === "pagar" ? "Contas a Pagar" : "Contas a Receber",
    topo,
    colunas: [
      { titulo: "Centro de Custo", tipo: "texto", largura: 26 },
      { titulo: fav, tipo: "texto", largura: 28 },
      { titulo: "Descrição", tipo: "texto", largura: 34 },
      { titulo: "Documento", tipo: "texto", largura: 16 },
      { titulo: "Parcela", tipo: "inteiro", largura: 9 },
      { titulo: "Vencimento", tipo: "data", largura: 13 },
      { titulo: modo === "pagar" ? "Pagamento" : "Recebimento", tipo: "data", largura: 13 },
      { titulo: "Valor", tipo: "moeda", largura: 16 },
      { titulo: quit, tipo: "moeda", largura: 16 },
      { titulo: "Saldo em aberto", tipo: "moeda", largura: 17 },
      { titulo: "Situação", tipo: "texto", largura: 14 },
    ],
    linhas,
  };
}

/* ————— DRE ————— */

export type DreItemX = { codigo: string; descricao: string; valor: number };
export type DreDadosX = {
  receitas: DreItemX[];
  despesas: DreItemX[];
  totais: { receitas: number; despesas: number; resultado: number };
};

/** Mesma conta da coluna "% Receita" da tela: valor ÷ total de receitas; sem receita = sem percentual. */
export const fracaoDaReceita = (valor: number, totalReceitas: number): number | null =>
  totalReceitas ? Number(valor) / totalReceitas : null;

export function planilhaDre(data: DreDadosX, topo: string[]): PlanilhaXlsx {
  const rec = Number(data.totais.receitas) || 0;
  const pct = (v: number) => fracaoDaReceita(Number(v), rec);
  const linhas: LinhaXlsx[] = [
    { estilo: "secao", celulas: ["RECEITAS", null, null, null] },
    ...data.receitas.map((r) => ({
      celulas: [r.codigo, r.descricao, Number(r.valor), pct(r.valor)] as ValorCelula[],
    })),
    {
      estilo: "subtotal",
      celulas: ["Total Receitas", null, Number(data.totais.receitas), rec ? 1 : null],
    },
    { estilo: "secao", celulas: ["DESPESAS", null, null, null] },
    ...data.despesas.map((d) => ({
      celulas: [d.codigo, d.descricao, Number(d.valor), pct(d.valor)] as ValorCelula[],
    })),
    {
      estilo: "subtotal",
      celulas: ["Total Despesas", null, Number(data.totais.despesas), pct(data.totais.despesas)],
    },
    {
      estilo: "total",
      celulas: [
        "RESULTADO LÍQUIDO",
        null,
        Number(data.totais.resultado),
        pct(data.totais.resultado),
      ],
    },
  ];
  return {
    aba: "DRE",
    topo,
    colunas: [
      { titulo: "Código", tipo: "texto", largura: 14 },
      { titulo: "Descrição", tipo: "texto", largura: 44 },
      { titulo: "Valor", tipo: "moeda", largura: 18 },
      { titulo: "% Receita", tipo: "percentual", largura: 12 },
    ],
    linhas,
  };
}

/* ————— Fluxo de Caixa ————— */

export type FluxoRowX = {
  periodo: string;
  entradas: number;
  saidas: number;
  saldo: number;
  saldo_acumulado: number;
};
export type TotaisFluxoX = {
  entradas: number;
  saidas: number;
  saldoPeriodo: number;
  saldoFinal: number;
};

export function planilhaFluxo(
  rows: readonly FluxoRowX[],
  tot: TotaisFluxoX,
  topo: string[],
): PlanilhaXlsx {
  const linhas: LinhaXlsx[] = rows.map((r) => ({
    celulas: [
      r.periodo,
      Number(r.entradas),
      Number(r.saidas),
      Number(r.saldo),
      Number(r.saldo_acumulado),
    ],
  }));
  if (rows.length > 0)
    linhas.push({
      estilo: "total",
      celulas: ["Total", tot.entradas, tot.saidas, tot.saldoPeriodo, tot.saldoFinal],
    });
  return {
    aba: "Fluxo de Caixa",
    topo,
    colunas: [
      /* o servidor devolve o período já como rótulo (DD/MM/AA, AAAA-SS ou Mês/AA): fica texto, como na tela e no CSV */
      { titulo: "Período", tipo: "texto", largura: 18 },
      { titulo: "Entradas", tipo: "moeda", largura: 18 },
      { titulo: "Saídas", tipo: "moeda", largura: 18 },
      { titulo: "Saldo do Período", tipo: "moeda", largura: 19 },
      { titulo: "Saldo Acumulado", tipo: "moeda", largura: 19 },
    ],
    linhas,
  };
}

/* ————— Pagamentos Consolidado ————— */

export type LancX = {
  data: string;
  origem_label: string;
  historico: string;
  fornecedor: string | null;
  plano_contas: string | null;
  documento: string | null;
  valor: number;
};
export type CentroX = {
  centro_custo: string;
  centro_codigo: string | null;
  total: number;
  lancamentos: LancX[];
};

export function planilhaPagamentos(
  centros: readonly CentroX[],
  totalGeral: number,
  topo: string[],
): PlanilhaXlsx {
  const linhas: LinhaXlsx[] = [];
  for (const c of centros) {
    for (const l of c.lancamentos)
      linhas.push({
        celulas: [
          c.centro_custo,
          l.data ? String(l.data).slice(0, 10) : null,
          l.origem_label,
          l.historico || "",
          l.fornecedor || "",
          l.plano_contas || "",
          l.documento || "",
          Number(l.valor),
        ],
      });
    linhas.push({
      estilo: "subtotal",
      celulas: [`Subtotal: ${c.centro_custo}`, null, null, null, null, null, null, Number(c.total)],
    });
  }
  linhas.push({
    estilo: "total",
    celulas: ["Total geral", null, null, null, null, null, null, Number(totalGeral)],
  });
  return {
    aba: "Pagamentos",
    topo,
    colunas: [
      { titulo: "Centro de Custo", tipo: "texto", largura: 26 },
      { titulo: "Data", tipo: "data", largura: 13 },
      { titulo: "Origem", tipo: "texto", largura: 16 },
      { titulo: "Histórico", tipo: "texto", largura: 34 },
      { titulo: "Fornecedor", tipo: "texto", largura: 28 },
      { titulo: "Plano de Contas", tipo: "texto", largura: 26 },
      { titulo: "Documento", tipo: "texto", largura: 16 },
      { titulo: "Valor", tipo: "moeda", largura: 17 },
    ],
    linhas,
  };
}
