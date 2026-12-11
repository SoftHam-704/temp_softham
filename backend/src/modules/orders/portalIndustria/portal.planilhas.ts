/**
 * PORTAIS EM PLANILHA (.xlsx) — TSA, VIEMAR e SAMPEL. Porte do V1 (`portal.controller.ts`, linhas em `fonteV1`): mesmas
 * colunas, mesma ordem, mesmos nomes de aba e larguras, escritos com a MESMA biblioteca (SheetJS `xlsx` 0.18.5) para o
 * arquivo sair igual. Correções (e só elas): a chave é `(pedido, indústria)`; pedido sem itens bloqueia com texto pronto.
 * Quantidade e preço vão como NÚMERO na célula (como o V1: o driver devolvia double), vindos do texto do banco.
 */
import * as XLSX from "xlsx";
import {
  SEM_ITENS,
  soDigitos,
  temPalavra,
  type AvisoDoPortal,
  type FormatoDoPortal,
} from "./portal.apoio";

const TIPO_XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const num = (v: string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

function xlsx(
  linhas: (string | number)[][],
  aba: string,
  larguras?: number[],
): Buffer {
  const ws = XLSX.utils.aoa_to_sheet(linhas);
  if (larguras) ws["!cols"] = larguras.map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, aba);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export const TSA: FormatoDoPortal = {
  id: "tsa",
  rotulo: "TSA",
  extensao: "xlsx",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:828-888",
  reconhece: (n) => temPalavra(n, "TSA"),
  montar: (d) => {
    const avisos: AvisoDoPortal[] = d.itens.length === 0 ? [SEM_ITENS] : [];
    return {
      nome: `TSA_${d.ped_pedido.trim()}.xlsx`,
      tipo: TIPO_XLSX,
      avisos,
      conteudo: () =>
        xlsx(
          [
            ["Ítem", "Descrição", "Quantidade", "Data de entrega"],
            ...d.itens.map((i) => [
              i.codigo ?? "",
              i.descricao ?? "",
              num(i.quantidade),
              "",
            ]),
          ],
          "Pedido",
          [18, 50, 14, 20],
        ),
    };
  },
};

export const VIEMAR: FormatoDoPortal = {
  id: "viemar",
  rotulo: "VIEMAR",
  extensao: "xlsx",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:242-269",
  reconhece: (n) => n.includes("VIEMAR"),
  montar: (d) => {
    const avisos: AvisoDoPortal[] = d.itens.length === 0 ? [SEM_ITENS] : [];
    return {
      nome: `${d.ped_pedido.trim()}.xlsx`,
      tipo: TIPO_XLSX,
      avisos,
      conteudo: () =>
        xlsx(
          d.itens.map((i) => [
            i.codigo ?? "",
            num(i.quantidade),
            num(i.preco_unit),
          ]),
          "Planilha1",
        ),
    };
  },
};

export const SAMPEL: FormatoDoPortal = {
  id: "sampel",
  rotulo: "SAMPEL",
  extensao: "xlsx",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:271-311",
  reconhece: (n) => n.includes("SAMPEL"),
  montar: (d) => {
    const avisos: AvisoDoPortal[] = d.itens.length === 0 ? [SEM_ITENS] : [];
    return {
      nome: `SAMPEL_${d.ped_pedido.trim()}.xlsx`,
      tipo: TIPO_XLSX,
      avisos,
      conteudo: () =>
        xlsx(
          [
            ["CNPJ", "PEDIDO REPRES", "TABELA PRECO", "ITEM", "QUANTIDADE"],
            ...d.itens.map((i) => [
              soDigitos(d.cli_cnpj),
              d.ped_pedido ?? "",
              d.ped_tabela ?? "",
              i.codigo ?? "",
              num(i.quantidade),
            ]),
          ],
          "Planilha1",
          [18, 15, 15, 15, 12],
        ),
    };
  },
};
