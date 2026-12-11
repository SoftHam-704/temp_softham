import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Plane } from "lucide-react";
import { api } from "@/lib/api";
import { CrudWindow } from "./CrudWindow";
import { movAviso, movCartao, movInput } from "./movUi";
import { dataBR, despesaForm } from "@/lib/forms/DespesaForm";

/* ============================================================
   Despesas de Viagem (Movimentações) — CRUD na Herança de Forms (a CrudWindow padrão, como a Agenda) com uma
   FAIXA de totais do mês somados NO SERVIDOR (`GET /despesas/resumo`; o V1 somava no navegador). Escrita desligada no
   servidor = a faixa avisa antes de o REP digitar à toa.
   ============================================================ */

type Resumo = {
  total: string;
  qtd: number;
  porCategoria: { categoria: string; qtd: number; total: string }[];
};

/** Exibição de valor que o SERVIDOR somou (formatação, não conta). */
const brl = (v: string | number): string =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "1.234,56" → 1234.56, só para ORDENAR a coluna (nenhuma conta de dinheiro sai daqui). */
const numeroBR = (v: string): number => Number(v.replace(/\./g, "").replace(",", ".")) || 0;

function mesAtual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function limitesDoMes(mes: string): { de: string; ate: string } {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  return { de: `${mes}-01`, ate: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

function FaixaDespesas() {
  const [mes, setMes] = React.useState(mesAtual);
  const { de, ate } = limitesDoMes(mes);
  /* a chave começa por ["crud", "/despesas", "all"]: a CrudWindow invalida junto ao salvar/excluir */
  const resumo = useQuery({
    queryKey: ["crud", "/despesas", "all", "resumo", mes],
    queryFn: async () =>
      (await api.get("/despesas/resumo", { params: { de, ate } })).data.data as Resumo,
  });
  const escrita = useQuery({
    queryKey: ["despesas", "escrita"],
    queryFn: async () => (await api.get("/despesas/escrita")).data.data as { liberada: boolean },
  });
  return (
    <div className="flex shrink-0 flex-col gap-2 border-b border-white/10 px-4 py-2.5 sm:px-5">
      {escrita.data && !escrita.data.liberada && (
        <p className={movAviso} role="status">
          Lançar despesas ainda não está liberado para a sua empresa. Você vê o que já foi lançado;
          o que for digitado agora não será gravado.
        </p>
      )}
      <div className="flex min-w-0 items-center gap-2">
        <label className="flex shrink-0 items-center gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-foreground/60">
            Mês
          </span>
          <input
            type="month"
            value={mes}
            onChange={(e) => e.target.value && setMes(e.target.value)}
            className={`${movInput} w-[160px]`}
            aria-label="Mês dos totais"
          />
        </label>
        <div className={`${movCartao} shrink-0 px-3 py-1.5`} aria-live="polite">
          <div className="text-[12px] uppercase tracking-wide text-foreground/60">
            Total {dataBR(de).slice(3)} · {resumo.data?.qtd ?? 0} lanç.
          </div>
          <div className="font-mono text-[16px] font-semibold tabular-nums">
            {resumo.isLoading ? "…" : resumo.isError ? "—" : brl(resumo.data?.total ?? 0)}
          </div>
        </div>
        <div className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {resumo.data?.porCategoria.length === 0 && (
            <span className="self-center text-[12.5px] text-foreground/55">
              Nenhuma despesa neste mês.
            </span>
          )}
          {resumo.data?.porCategoria.map((c) => (
            <div key={c.categoria} className={`${movCartao} shrink-0 px-3 py-1.5`}>
              <div className="whitespace-nowrap text-[12px] text-foreground/60">{c.categoria}</div>
              <div className="font-mono text-[14px] font-semibold tabular-nums">{brl(c.total)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DespesasWindow() {
  return (
    <CrudWindow
      form={despesaForm}
      icon={Plane}
      rotuloSecao="Movimentações"
      searchPlaceholder="Categoria, descrição ou vendedor…"
      hero={{ description: "Prestação de contas da estrada: o que foi gasto, quando e em quê." }}
      faixa={<FaixaDespesas />}
      exportarExcel={{ nomeArquivo: "despesas-de-viagem" }}
      listColumns={[
        { key: "data", label: "Data", mono: true, width: 110, format: (v) => dataBR(v) },
        { key: "vendedorNome", label: "Vendedor", width: 180 },
        { key: "categoria", label: "Categoria", width: 220 },
        { key: "descricao", label: "Descrição", width: 300 },
        {
          key: "valor",
          label: "Valor",
          align: "right",
          mono: true,
          width: 130,
          format: (v) => (v ? `R$ ${v}` : "—"),
          sortVal: numeroBR,
        },
        { key: "km", label: "Km", align: "right", mono: true, width: 80 },
      ]}
    />
  );
}
