import type { PlanilhaXlsx } from "@/components/mdi/fin/finPlanilhas";
import { isoLocal, somaDias } from "@/lib/agenda";

/* ============================================================
   Aniversariantes por período (Raspa R1, 30/11/2026) — a parte sem tela: o tipo que o servidor devolve
   (`GET /agenda/aniversariantes-periodo`), os atalhos de período e a planilha do Excel. A tela só mostra; nenhuma
   conta de quem faz aniversário é feita aqui (o filtro e a ordem são do servidor).
   ============================================================ */

export type Aniversariante = {
  origem: "cliente" | "industria";
  nome: string;
  empresa: string;
  rede: string;
  dia: number;
  mes: number;
  /** DD/MM */
  data_aniv: string;
  funcao: string;
  telefone: string;
  email: string;
  codigo: number | null;
};

export type Periodo = { de: string; ate: string };

/** Os atalhos do V1 (7, 30 e 90 dias a partir de hoje) e «este mês». */
export function periodoDoAtalho(
  atalho: "7d" | "30d" | "90d" | "mes",
  hoje: string = isoLocal(new Date()),
): Periodo {
  if (atalho === "mes") {
    const [a, m] = hoje.split("-").map(Number);
    const ultimo = new Date(a, m, 0).getDate();
    return {
      de: `${hoje.slice(0, 7)}-01`,
      ate: `${hoje.slice(0, 7)}-${String(ultimo).padStart(2, "0")}`,
    };
  }
  const dias = atalho === "7d" ? 7 : atalho === "30d" ? 30 : 90;
  return { de: hoje, ate: somaDias(hoje, dias) };
}

/** É hoje? (dia e mês, sem ano — aniversário) */
export function fazHoje(
  a: Pick<Aniversariante, "dia" | "mes">,
  hoje: string = isoLocal(new Date()),
): boolean {
  const [, m, d] = hoje.split("-").map(Number);
  return a.dia === d && a.mes === m;
}

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export function planilhaAniversariantes(linhas: Aniversariante[], p: Periodo): PlanilhaXlsx {
  return {
    aba: "Aniversariantes",
    topo: [
      "Aniversariantes",
      `Período: ${dataBR(p.de)} a ${dataBR(p.ate)}`,
      `${linhas.length} pessoas`,
    ],
    colunas: [
      { titulo: "Data", tipo: "texto", largura: 8 },
      { titulo: "Nome", tipo: "texto", largura: 28 },
      { titulo: "Função", tipo: "texto", largura: 18 },
      { titulo: "Empresa", tipo: "texto", largura: 24 },
      { titulo: "Rede", tipo: "texto", largura: 18 },
      { titulo: "Origem", tipo: "texto", largura: 10 },
      { titulo: "Telefone", tipo: "texto", largura: 16 },
      { titulo: "E-mail", tipo: "texto", largura: 28 },
    ],
    linhas: linhas.map((a) => ({
      celulas: [
        a.data_aniv,
        a.nome,
        a.funcao,
        a.empresa,
        a.rede,
        a.origem === "cliente" ? "Cliente" : "Indústria",
        a.telefone,
        a.email,
      ],
    })),
  };
}
