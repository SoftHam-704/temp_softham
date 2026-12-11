import * as React from "react";
import { Download, FileSpreadsheet, Printer } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ModalShell, brl, fmtDate, inputCls, labelCls } from "../finUi";
import { FinCard, FinInfo, FinPill, FinRotulo, FinVazio } from "./FinKit";
import { FinImpressao, useImpressao } from "./FinImpressao";
import { downloadCsv } from "./baixarCsv";
import { topoPlanilha } from "./finCabecalho";
import { planilhaRelatorioContas } from "./finPlanilhas";
import { DICA_SALDO_EM_ABERTO, hojeLocalISO, rotuloIntervalo } from "./finLogica";
import {
  agrupar,
  csvDoRelatorio,
  filtrarPorSituacao,
  normalizarLinha,
  rotuloSituacao,
  situacaoDaLinha,
  statusParaServidor,
  totalizar,
  type AgruparPor,
  type Grupo,
  type ModoRel,
  type OrdemRel,
  type StatusRel,
  type Totais,
} from "./finRelatorio";

/* ============================================================
   Relatório de Contas a Pagar / a Receber (FIN parte B, 03/11/2026). Substitui o RelatorioConta{Pagar,Receber}Modal do V1
   ("a planilha da Lorena": parcelas por centro de custo ou por favorecido, com subtotais). Uma só peça para os dois modos.
   Dados: GET /financeiro/contas-{pagar,receber}/relatorio (uma linha por PARCELA; filtros por vencimento).
   Saída: tela (identidade fin), CSV (uma linha por parcela, sem subtotais) e IMPRIMIR/PDF no modo papel (FinImpressao,
   o mesmo caminho do DRE/Fluxo/Pagamentos). Os blocos por grupo são `<table>` (exceção justificada em gradeDbGrid.test.ts:
   subtotal no cabeçalho de cada bloco e a folha de papel imprime tudo, a DbGrid virtualiza).
   ============================================================ */

export type OptRel = { value: string; label: string };
export type FiltrosRel = {
  de: string;
  ate: string;
  status: StatusRel;
  favId: string;
  centroId: string;
};

const TEXTOS: Record<
  ModoRel,
  { base: string; fav: string; quit: string; dataQuit: string; tituloDoc: string; param: string }
> = {
  pagar: {
    base: "/financeiro/contas-pagar/relatorio",
    fav: "Fornecedor",
    quit: "Pago",
    dataQuit: "Pagamento",
    tituloDoc: "Contas a *Pagar*",
    param: "idFornecedor",
  },
  receber: {
    base: "/financeiro/contas-receber/relatorio",
    fav: "Cliente",
    quit: "Recebido",
    dataQuit: "Recebimento",
    tituloDoc: "Contas a *Receber*",
    param: "idCliente",
  },
};

/** Larguras das 9 colunas (iguais em TODOS os blocos: as colunas de valor alinham de um grupo ao outro). */
const LARGURAS = ["13%", "15%", "7%", "12%", "12%", "10%", "10%", "10%", "11%"];

/** Um bloco por grupo: cabeçalho com subtotais + as parcelas. Serve à tela e à folha de papel. */
function BlocosRel({
  grupos,
  modo,
  por,
  hoje,
}: {
  grupos: Grupo[];
  modo: ModoRel;
  por: AgruparPor;
  hoje: string;
}) {
  const t = TEXTOS[modo];
  const outra = por === "centro" ? t.fav : "Centro de custo";
  return (
    <>
      {grupos.map((g) => (
        <div key={g.chave} className="fin-rel-caixa fin-rel-caixa--bloco mb-3" data-grupo>
          <div className="fin-rel-centro">
            <div className="fin-neutro text-[13.5px] font-bold">
              {g.codigo && <span className="fin-muted mr-1 font-semibold">{g.codigo} ·</span>}
              {g.chave}
              <span className="fin-muted ml-2 text-[12px] font-semibold">
                {g.totais.parcelas} parcela{g.totais.parcelas === 1 ? "" : "s"}
              </span>
            </div>
            <div className="fin-t2 flex items-baseline gap-4 text-[12.5px]">
              <span>
                Valor: <b className="fin-num fin-neutro">{brl(g.totais.valor / 100)}</b>
              </span>
              <span>
                {t.quit}: <b className="fin-num fin-ok">{brl(g.totais.quitado / 100)}</b>
              </span>
              <span>
                Em aberto: <b className="fin-num fin-aviso">{brl(g.totais.saldoAberto / 100)}</b>
              </span>
            </div>
          </div>
          <table className="fin-rel fin-rel--alinhada">
            <colgroup>
              {LARGURAS.map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th className="text-left">{outra}</th>
                <th className="text-left">Descrição</th>
                <th className="text-center">Parc.</th>
                <th className="text-left">Vencimento</th>
                <th className="text-left">{t.dataQuit}</th>
                <th className="text-right">Valor</th>
                <th className="text-right">{t.quit}</th>
                <th className="text-right">Em aberto</th>
                <th className="text-center">Situação</th>
              </tr>
            </thead>
            <tbody>
              {g.linhas.map((l) => {
                const sit = situacaoDaLinha(l, modo, hoje);
                return (
                  <tr key={l.parcelaId}>
                    <td className="fin-t2" title={por === "centro" ? l.favorecido : l.centro}>
                      {por === "centro" ? l.favorecido : l.centro}
                    </td>
                    <td title={`${l.descricao}${l.documento ? " · " + l.documento : ""}`}>
                      <span className="fin-neutro">{l.descricao || "—"}</span>
                      {l.documento && <span className="fin-muted"> · {l.documento}</span>}
                    </td>
                    <td className="fin-num fin-t2 text-center">{l.numeroParcela}</td>
                    <td
                      className={`fin-num whitespace-nowrap ${sit === "vencido" ? "fin-risco" : sit === "hoje" ? "fin-aviso" : "fin-t2"}`}
                    >
                      {fmtDate(l.vencimento)}
                    </td>
                    <td className="fin-num fin-t2 whitespace-nowrap">
                      {l.dataBaixa ? fmtDate(l.dataBaixa) : <span className="fin-muted">—</span>}
                    </td>
                    <td className="fin-num fin-neutro whitespace-nowrap text-right">
                      {brl(l.valor / 100)}
                    </td>
                    <td className="fin-num whitespace-nowrap text-right">
                      {l.quitado > 0 ? (
                        <span className="fin-ok">{brl(l.quitado / 100)}</span>
                      ) : (
                        <span className="fin-muted">—</span>
                      )}
                    </td>
                    <td className="fin-num whitespace-nowrap text-right">
                      {l.saldoAberto > 0 ? (
                        <span className="fin-aviso">{brl(l.saldoAberto / 100)}</span>
                      ) : (
                        <span className="fin-muted">—</span>
                      )}
                    </td>
                    <td className="text-center">
                      <span className={`fin-selo fin-selo--${sit}`}>
                        {rotuloSituacao(sit, modo)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}

function CartoesTotais({ modo, tot }: { modo: ModoRel; tot: Totais }) {
  const t = TEXTOS[modo];
  return (
    <>
      <FinCard className="fin-kpi fin-kpi--rel">
        <FinRotulo>Total no período</FinRotulo>
        <div className="fin-kpi__v fin-neutro">{brl(tot.valor / 100)}</div>
        <div className="fin-muted mt-0.5 text-[12px]">
          {tot.parcelas} parcela{tot.parcelas === 1 ? "" : "s"}
        </div>
      </FinCard>
      <FinCard className="fin-kpi fin-kpi--rel">
        <FinRotulo>{t.quit}</FinRotulo>
        <div className="fin-kpi__v fin-ok">{brl(tot.quitado / 100)}</div>
      </FinCard>
      <FinCard papel className="fin-kpi fin-kpi--rel">
        <FinRotulo>
          Em aberto
          <FinInfo texto={DICA_SALDO_EM_ABERTO} abre="dir" />
        </FinRotulo>
        <div className="fin-kpi__v fin-aviso">{brl(tot.saldoAberto / 100)}</div>
      </FinCard>
    </>
  );
}

const SITUACOES: { v: StatusRel; l: (m: ModoRel) => string }[] = [
  { v: "", l: () => "Todas" },
  { v: "ABERTO", l: () => "Em aberto" },
  { v: "VENCIDO", l: () => "Vencidas" },
  { v: "QUITADO", l: (m) => (m === "pagar" ? "Pagas" : "Recebidas") },
];

export function RelatorioContasModal({
  modo,
  inicial,
  favs,
  centros,
  onClose,
}: {
  modo: ModoRel;
  inicial: FiltrosRel;
  favs: OptRel[];
  centros: OptRel[];
  onClose: () => void;
}) {
  const t = TEXTOS[modo];
  const [f, setF] = React.useState<FiltrosRel>(inicial);
  const [por, setPor] = React.useState<AgruparPor>("centro");
  // «Ordenar por» (V1 91624b2/6035025): vencimento (padrão) ou data do pagamento/recebimento
  const [ordem, setOrdem] = React.useState<OrdemRel>("vencimento");
  const { imprimindo, imprimir, empresa } = useImpressao();
  const hoje = hojeLocalISO();
  const set = <K extends keyof FiltrosRel>(k: K, v: FiltrosRel[K]) =>
    setF((s) => ({ ...s, [k]: v }));

  const dadosOk = f.de !== "" && f.ate !== "" && f.de <= f.ate;
  const statusServ = statusParaServidor(f.status, modo);
  const {
    data: brutas,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["contas", "relatorio", modo, f.de, f.ate, statusServ, f.favId, f.centroId, ordem],
    enabled: dadosOk,
    queryFn: async () => {
      const params: Record<string, string> = { dataInicio: f.de, dataFim: f.ate };
      if (statusServ) params.status = statusServ;
      if (f.favId) params[t.param] = f.favId;
      if (f.centroId) params.idCentroCusto = f.centroId;
      if (ordem === "baixa") params.ordenarPor = "baixa";
      const { data } = await api.get(t.base, { params });
      return ((data?.data ?? data ?? []) as Record<string, unknown>[]).map((r) =>
        normalizarLinha(r, modo),
      );
    },
  });

  const linhas = React.useMemo(
    () => filtrarPorSituacao(brutas ?? [], f.status, modo, hoje),
    [brutas, f.status, modo, hoje],
  );
  const grupos = React.useMemo(() => agrupar(linhas, por, ordem), [linhas, por, ordem]);
  const tot = React.useMemo(() => totalizar(linhas), [linhas]);
  const temDados = linhas.length > 0;

  function exportarCsv() {
    const { cabecalho, linhas: l } = csvDoRelatorio(grupos, modo, hoje, fmtDate);
    downloadCsv(
      `relatorio-contas-${modo === "pagar" ? "pagar" : "receber"}_${f.de}_a_${f.ate}.csv`,
      cabecalho,
      l,
    );
  }

  const nomeDe = (lista: OptRel[], id: string, vazio: string) =>
    id ? (lista.find((o) => o.value === id)?.label ?? "—") : vazio;
  const resumoFiltros = [
    `${t.fav}: ${nomeDe(favs, f.favId, "todos")}`,
    `Centro: ${nomeDe(centros, f.centroId, "todos")}`,
    `Situação: ${SITUACOES.find((s) => s.v === f.status)
      ?.l(modo)
      .toLowerCase()}`,
    `Agrupado por ${por === "centro" ? "centro de custo" : t.fav.toLowerCase()}`,
    `Ordenado por ${ordem === "baixa" ? `data de ${t.dataQuit.toLowerCase()}` : "vencimento"}`,
  ].join(" · ");

  async function exportarExcel() {
    const { baixarExcel } = await import("./finExcel");
    await baixarExcel(
      `relatorio-contas-${modo === "pagar" ? "pagar" : "receber"}_${f.de}_a_${f.ate}.xlsx`,
      planilhaRelatorioContas(
        grupos,
        tot,
        modo,
        hoje,
        topoPlanilha(`Relatório · ${t.tituloDoc}`, empresa, [
          `Vencimento de ${rotuloIntervalo(f.de, f.ate)}`,
          resumoFiltros,
        ]),
      ),
    );
  }

  return (
    <ModalShell
      larga
      title={`Relatório de ${modo === "pagar" ? "Contas a Pagar" : "Contas a Receber"}`}
      onClose={onClose}
    >
      <div className="fin-rel-filtros">
        <div className="w-[136px]">
          <span className={labelCls}>De (vencimento)</span>
          <input
            type="date"
            value={f.de}
            onChange={(e) => set("de", e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="w-[136px]">
          <span className={labelCls}>Até</span>
          <input
            type="date"
            value={f.ate}
            onChange={(e) => set("ate", e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="w-[190px]">
          <span className={labelCls}>{t.fav}</span>
          <select
            value={f.favId}
            onChange={(e) => set("favId", e.target.value)}
            className={inputCls}
          >
            <option value="">Todos</option>
            {favs.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="w-[170px]">
          <span className={labelCls}>Centro</span>
          <select
            value={f.centroId}
            onChange={(e) => set("centroId", e.target.value)}
            className={inputCls}
          >
            <option value="">Todos</option>
            {centros.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Situação</span>
          <div role="group" aria-label="Situação" className="flex gap-1.5">
            {SITUACOES.map((s) => (
              <FinPill
                key={s.v || "todas"}
                compacta
                ativa={f.status === s.v}
                onClick={() => set("status", s.v)}
              >
                {s.l(modo)}
              </FinPill>
            ))}
          </div>
        </div>
        <div>
          <span className={labelCls}>Agrupar por</span>
          <div role="group" aria-label="Agrupar por" className="flex gap-1.5">
            <FinPill compacta ativa={por === "centro"} onClick={() => setPor("centro")}>
              Centro de custo
            </FinPill>
            <FinPill compacta ativa={por === "favorecido"} onClick={() => setPor("favorecido")}>
              {t.fav}
            </FinPill>
          </div>
        </div>
        <div>
          <span className={labelCls}>Ordenar por</span>
          <div role="group" aria-label="Ordenar por" className="flex gap-1.5">
            <FinPill compacta ativa={ordem === "vencimento"} onClick={() => setOrdem("vencimento")}>
              Vencimento
            </FinPill>
            <FinPill compacta ativa={ordem === "baixa"} onClick={() => setOrdem("baixa")}>
              {t.dataQuit}
            </FinPill>
          </div>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={exportarCsv} disabled={!temDados} className="fin-btn">
            <Download className="h-3.5 w-3.5" aria-hidden /> CSV
          </button>
          <button type="button" onClick={exportarExcel} disabled={!temDados} className="fin-btn">
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Exportar Excel
          </button>
          <button type="button" onClick={imprimir} disabled={!temDados} className="fin-btn">
            <Printer className="h-3.5 w-3.5" aria-hidden /> Imprimir / PDF
          </button>
        </div>
      </div>
      {!dadosOk && (
        <p className="fin-erro mb-2" role="alert">
          Informe um período válido (a data inicial não pode ser depois da final).
        </p>
      )}

      <div className="mb-3 grid grid-cols-3 gap-2.5">
        <CartoesTotais modo={modo} tot={tot} />
      </div>

      {isError ? (
        <FinVazio
          titulo="Não foi possível carregar o relatório."
          texto="Tente aplicar os filtros novamente."
        />
      ) : !temDados ? (
        <FinVazio
          titulo={isLoading ? "Carregando…" : "Nenhuma parcela no período/filtros."}
          texto={isLoading ? undefined : "Ajuste as datas ou a situação."}
        />
      ) : (
        <BlocosRel grupos={grupos} modo={modo} por={por} hoje={hoje} />
      )}

      {imprimindo && temDados && (
        <FinImpressao
          titulo={`Relatório · ${t.tituloDoc}`}
          subtitulo={`Parcelas por ${por === "centro" ? "centro de custo" : t.fav.toLowerCase()}, com subtotais. ${resumoFiltros}.`}
          periodo={`Vencimento de ${rotuloIntervalo(f.de, f.ate)}`}
        >
          {/* 9 colunas com valores pedem folha A4 DEITADA; o @page vive só enquanto este documento está montado (não afeta outras impressões do app) */}
          <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
          <div className="fin-doc__kpis">
            <CartoesTotais modo={modo} tot={tot} />
          </div>
          <BlocosRel grupos={grupos} modo={modo} por={por} hoje={hoje} />
        </FinImpressao>
      )}
    </ModalShell>
  );
}
