import * as React from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { resumoDoCliente, type PontoMensal, type ResumoDoCliente } from "@/lib/pedido/lista";

/* ============================================================
   RESUMO DO CLIENTE no detalhe da lista de pedidos (raspa R2, extras do item 9): a CURVA ABC do cliente na indústria, no
   período da lista, e as VENDAS dos últimos 12 meses (R$ e peças). V1 = modelo: `PedidosPage.tsx:711-719,903-995` (medalhão
   A/B/C, «{pct}% da indústria», total) e `:727-739,847-895` (área de 2 eixos, «sem histórico nos últimos 12 meses»).
   Tudo vem PRONTO do servidor (`GET /orders/cliente-resumo`): a tela não soma nem converte; os números só desenham o gráfico.
   ============================================================ */

const TOM: Record<"A" | "B" | "C", string> = { A: "pv1-abc--a", B: "pv1-abc--b", C: "pv1-abc--c" };

export function ResumoDoClienteBloco({
  cliente,
  industria,
  inicio,
  fim,
}: {
  cliente: number;
  industria: number;
  inicio: string;
  fim: string;
}) {
  const [r, setR] = React.useState<ResumoDoCliente | null>(null);
  const [erro, setErro] = React.useState("");
  React.useEffect(() => {
    setR(null);
    setErro("");
    const ac = new AbortController();
    /* navegar rápido pelos cartões não dispara uma leitura por cartão: espera o REP parar */
    const t = window.setTimeout(() => {
      resumoDoCliente(cliente, industria, inicio, fim, ac.signal)
        .then(setR)
        .catch((e: unknown) => {
          if (ac.signal.aborted) return;
          const m = (e as { response?: { data?: { mensagem?: unknown } } })?.response?.data
            ?.mensagem;
          setErro(
            typeof m === "string" && m ? m : "Não foi possível ler o resumo do cliente agora.",
          );
        });
    }, 250);
    return () => {
      window.clearTimeout(t);
      ac.abort();
    };
  }, [cliente, industria, inicio, fim]);

  const c = r?.curva;
  const h = r?.historico;
  return (
    <div className="pv1-bloco pv1-resumo" data-testid="ped-resumo-cliente">
      <h3>Cliente nesta indústria</h3>
      {erro ? (
        <p className="pv1-mute">{erro}</p>
      ) : !r || !c || !h ? (
        <p className="pv1-mute">Conferindo…</p>
      ) : (
        <div className="pv1-resumo__grade">
          <div className="pv1-resumo__curva" title={c.dica} data-testid="ped-resumo-curva">
            <span className="pv1-mute">Classificação</span>
            <span
              className={`pv1-abc ${c.classe ? TOM[c.classe] : "pv1-abc--sem"}`}
              data-testid="ped-resumo-classe"
              aria-label={c.classe ? `Classe ${c.classe}` : "Sem compras no período"}
            >
              {c.classe ?? "—"}
            </span>
            {c.sem_compras ? (
              <span className="pv1-mute">sem compras no período</span>
            ) : (
              <>
                <span className="pv1-resumo__pct">{c.pct_txt} da indústria</span>
                <b className="pv1-mono">{c.total_txt}</b>
                <span className="pv1-mute">{c.posicao_txt}</span>
              </>
            )}
            <span className="pv1-mute pv1-resumo__periodo">{c.periodo_txt}</span>
          </div>
          <div className="pv1-resumo__serie">
            <div className="pv1-resumo__legenda">
              <span>
                <i className="pv1-resumo__marca pv1-resumo__marca--fat" aria-hidden /> Vendas{" "}
                <b className="pv1-mono">{h.fat_total_txt}</b>
              </span>
              <span>
                <i className="pv1-resumo__marca pv1-resumo__marca--qtd" aria-hidden /> Peças{" "}
                <b className="pv1-mono">{h.qtd_total_txt}</b>
              </span>
              <span className="pv1-mute">{h.janela_txt}</span>
            </div>
            {h.vazio ? (
              <p className="pv1-mute" data-testid="ped-resumo-vazio">
                Sem vendas nos últimos 12 meses.
              </p>
            ) : (
              <div className="pv1-resumo__grafico" data-testid="ped-resumo-grafico">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={h.pontos} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <CartesianGrid vertical={false} stroke="var(--fin-borda)" />
                    <XAxis
                      dataKey="rotulo"
                      tick={{ fontSize: 12, fill: "var(--fin-texto-2)" }}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis yAxisId="fat" hide />
                    <YAxis yAxisId="qtd" orientation="right" hide />
                    <Tooltip content={<DicaDoMes />} />
                    <Area
                      yAxisId="fat"
                      type="monotone"
                      dataKey="fat"
                      stroke="var(--pv-teal)"
                      fill="var(--pv-teal)"
                      fillOpacity={0.15}
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="qtd"
                      type="monotone"
                      dataKey="qtd"
                      stroke="var(--fin-texto-2)"
                      strokeDasharray="4 3"
                      strokeWidth={1.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A dica do mês mostra os TEXTOS do servidor (nunca o número cru que desenha). */
function DicaDoMes({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: PontoMensal }[];
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="pv1-resumo__dica">
      <b>{p.rotulo}</b>
      <span>Vendas {p.fat_txt}</span>
      <span>Peças {p.qtd_txt}</span>
    </div>
  );
}
