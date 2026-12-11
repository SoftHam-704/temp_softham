import * as React from "react";
import { Cake, FileSpreadsheet, MessageCircle, Phone } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import { hojeISO } from "@/lib/agenda";
import {
  fazHoje,
  periodoDoAtalho,
  planilhaAniversariantes,
  type Aniversariante,
  type Periodo,
} from "@/lib/aniversariantes";
import { telLink, waLink } from "@/components/mdi/CrmWindow";

/* ============================================================
   Aniversariantes — Raspa R1 (30/11/2026). No V1 era o modal «Aniversariantes por período» da home (De/Até, atalhos
   7d/30d/90d, grade Data·Nome·Empresa·Rede e «Exportar Excel»). Aqui é janela MDI (módulo novo = janela, não modal):
   o REP deixa aberta ao lado do pedido. O servidor filtra (clientes ATIVOS da carteira dele, indústrias ativas do
   escopo), ordena e tira a repetição da rede; a tela só mostra. Ganhou do V1: função, telefone (ligar/WhatsApp) e
   e-mail — é para o REP dar os parabéns, e o contato já estava na linha.
   ============================================================ */

type Linha = Aniversariante & Record<string, unknown>;

const ATALHOS: { id: "7d" | "30d" | "90d" | "mes"; rotulo: string }[] = [
  { id: "7d", rotulo: "Próximos 7 dias" },
  { id: "30d", rotulo: "30 dias" },
  { id: "90d", rotulo: "90 dias" },
  { id: "mes", rotulo: "Este mês" },
];

export function AniversariantesWindow() {
  const hoje = hojeISO();
  const [periodo, setPeriodo] = React.useState<Periodo>(() => periodoDoAtalho("30d", hoje));
  const [erroExcel, setErroExcel] = React.useState<string | null>(null);
  const valido = !!periodo.de && !!periodo.ate && periodo.de <= periodo.ate;

  const q = useQuery({
    queryKey: ["aniversariantes", periodo.de, periodo.ate],
    enabled: valido,
    queryFn: async () => {
      const { data } = await api.get("/agenda/aniversariantes-periodo", {
        params: { data_inicial: periodo.de, data_final: periodo.ate },
      });
      return (data?.data ?? []) as Aniversariante[];
    },
  });
  const linhas = (q.data ?? []) as Linha[];

  const cols = React.useMemo<DbGridCol<Linha>[]>(
    () => [
      {
        key: "data_aniv",
        label: "Data",
        w: 112,
        mono: true,
        tabular: true,
        sortVal: (r) => r.mes * 100 + r.dia,
        render: (r) => (
          <span className={fazHoje(r) ? "font-semibold text-iris" : undefined}>
            {r.data_aniv}
            {fazHoje(r) ? " · hoje" : ""}
          </span>
        ),
      },
      { key: "nome", label: "Nome", w: 180, flex: true, quebra: true },
      { key: "funcao", label: "Função", w: 120 },
      { key: "empresa", label: "Empresa", w: 170, quebra: true },
      { key: "rede", label: "Rede", w: 120 },
      {
        key: "origem",
        label: "Origem",
        w: 90,
        render: (r) => (r.origem === "cliente" ? "Cliente" : "Indústria"),
      },
      {
        key: "telefone",
        label: "Telefone",
        w: 190,
        mono: true,
        sortable: false,
        render: (r) => <Contato fone={r.telefone} nome={r.nome} />,
      },
      { key: "email", label: "E-mail", w: 180 },
    ],
    [],
  );

  async function exportar() {
    setErroExcel(null);
    try {
      const { baixarExcel } = await import("./fin/finExcel");
      await baixarExcel(
        `aniversariantes_${periodo.de}_${periodo.ate}.xlsx`,
        planilhaAniversariantes(linhas, periodo),
      );
    } catch (e) {
      setErroExcel(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] p-4 text-foreground">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="mr-auto min-w-0">
          <div className="flex items-center gap-1.5 text-[14px] font-semibold">
            <Cake className="h-4 w-4 text-iris" aria-hidden /> Aniversariantes por período
          </div>
          <div className="text-[12px] text-muted-foreground" aria-live="polite">
            {!valido
              ? "Escolha um período válido (a data final não pode vir antes da inicial)."
              : q.isLoading
                ? "Carregando…"
                : q.isError
                  ? "Não foi possível ler os aniversariantes agora."
                  : `${linhas.length} ${linhas.length === 1 ? "pessoa" : "pessoas"} no período · clientes ativos e indústrias ativas`}
          </div>
        </div>
        <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
          De
          <input
            type="date"
            value={periodo.de}
            onChange={(e) => setPeriodo((p) => ({ ...p, de: e.target.value }))}
            className="h-9 rounded-md border border-[var(--mdi-borda)] bg-[var(--mdi-input)] px-2 text-[13px] text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
          Até
          <input
            type="date"
            value={periodo.ate}
            onChange={(e) => setPeriodo((p) => ({ ...p, ate: e.target.value }))}
            className="h-9 rounded-md border border-[var(--mdi-borda)] bg-[var(--mdi-input)] px-2 text-[13px] text-foreground"
          />
        </label>
        <button
          type="button"
          onClick={exportar}
          disabled={!valido || q.isLoading || linhas.length === 0}
          title="Gera um .xlsx com a lista do período"
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Exportar Excel
        </button>
      </div>

      <div role="group" aria-label="Atalhos de período" className="mb-3 flex flex-wrap gap-1.5">
        {ATALHOS.map((a) => {
          const p = periodoDoAtalho(a.id, hoje);
          const ativo = p.de === periodo.de && p.ate === periodo.ate;
          return (
            <button
              key={a.id}
              type="button"
              aria-pressed={ativo}
              onClick={() => setPeriodo(p)}
              className={`inline-flex h-8 cursor-pointer items-center rounded-md border px-3 text-[12px] ${
                ativo
                  ? "border-iris/50 bg-iris/10 font-semibold text-iris"
                  : "border-white/15 bg-white/[0.03] text-muted-foreground hover:bg-white/[0.08]"
              }`}
            >
              {a.rotulo}
            </button>
          );
        })}
      </div>

      {erroExcel && (
        <div
          role="alert"
          className="mb-3 rounded-md border border-risk/30 bg-risk/[0.08] px-3 py-2 text-[12px] text-risk"
        >
          {erroExcel}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        <DbGrid<Linha>
          cols={cols}
          rows={valido ? linhas : []}
          rowKey={(r) => `${r.origem}|${r.codigo}|${r.nome}|${r.data_aniv}`}
          storageKey={chaveGrade("aniversariantes")}
          isLoading={valido && q.isLoading}
          emptyText={
            q.isError
              ? "Não foi possível ler os aniversariantes agora."
              : "Ninguém faz aniversário neste período."
          }
          resetKey={`${periodo.de}|${periodo.ate}`}
          rowHeight={48}
          keyboardNav
          ariaLabel="Aniversariantes do período"
          headerClassName="bg-[var(--mdi-titulo)] text-[12px] uppercase tracking-wider text-foreground/65"
        />
      </div>
    </div>
  );
}

function Contato({ fone, nome }: { fone: string; nome: string }) {
  if (!fone) return <span className="text-foreground/50">—</span>;
  const tel = telLink(fone);
  const wa = waLink(fone, `Olá, ${nome.split(" ")[0]}! Parabéns pelo seu aniversário!`);
  return (
    <span className="flex items-center gap-2">
      <span className="truncate">{fone}</span>
      {tel && (
        <a
          href={tel}
          title="Ligar"
          aria-label={`Ligar para ${nome}`}
          className="text-foreground/70 hover:text-iris"
        >
          <Phone className="h-3.5 w-3.5" aria-hidden />
        </a>
      )}
      {wa && (
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          title="Mandar os parabéns pelo WhatsApp"
          aria-label={`Mandar os parabéns pelo WhatsApp para ${nome}`}
          className="text-foreground/70 hover:text-iris"
        >
          <MessageCircle className="h-3.5 w-3.5" aria-hidden />
        </a>
      )}
    </span>
  );
}
