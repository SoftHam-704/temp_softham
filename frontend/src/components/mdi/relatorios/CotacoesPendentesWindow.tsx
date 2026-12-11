/**
 * RELATÓRIO — Cotações pendentes.
 *
 * O destino do link do card de cotações do home (Hamilton, 2026-08-29:
 * *"insira um link caso o usuário queira um relatório das cotações em aberto
 * (mapa); no v1 tem esse relatório pronto"*).
 *
 * ── O que o home mostra × o que este relatório mostra ─────────────────────
 * O card mostra as **6 mais paradas**, para caber. Aqui está o mapa inteiro,
 * agrupado por indústria com subtotal — que é como o V1 apresenta e como o
 * REP lê: ele cobra por marca, não por ordem de valor.
 *
 * ── A diferença de número, explicada na tela ──────────────────────────────
 * O card do home conta só `C` (em aberto) e mostra 30; este relatório conta
 * `A` + `C` (o mapa do V1) e mostra 38. Nenhum está errado — o que faltava
 * era dizer QUAL recorte cada tela usa. Por isso o rodapé nomeia as situações
 * e o escopo.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, AlertTriangle, Phone } from "lucide-react";
import { api } from "@/lib/api";

interface LinhaCotacao {
  pedido: string;
  data: string;
  situacao: string;
  cliente: string;
  telefone: string | null;
  industria: string;
  industria_id: number;
  vendedor: string;
  valor: number;
  obs: string;
  dias_em_aberto: number;
  itens: number;
}

interface Resposta {
  data: LinhaCotacao[];
  resumo: {
    cotacoes: number;
    itens: number;
    valor: number;
    mais_antiga_dias: number | null;
  };
  situacoes: string[];
  escopo: string;
}

const brl = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

/* As mesmas faixas do card do home — o REP não pode ver uma régua na tela de
   abertura e outra no relatório. Cortes redondos de propósito: não há
   histórico que sustente calibração fina. */
function faixa(dias: number) {
  if (dias > 90) return "bg-risk/15 text-risk";
  if (dias > 30) return "bg-attention/15 text-attention";
  return "bg-white/[0.06] text-muted-foreground";
}

export function CotacoesPendentesWindow() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["reports", "cotacoes-pendentes"],
    queryFn: async (): Promise<Resposta> => {
      const r = await api.get("/reports/cotacoes-pendentes");
      return r.data as Resposta;
    },
    retry: false,
  });

  /* Agrupa por indústria preservando a ordem que o backend mandou (mais
     parada primeiro): o primeiro aparecimento de cada marca define a posição
     dela, então a marca com a cotação mais velha encabeça a página. */
  const grupos = useMemo(() => {
    const m = new Map<string, LinhaCotacao[]>();
    for (const l of data?.data ?? []) {
      const k = l.industria || "(sem indústria)";
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(l);
    }
    return [...m.entries()];
  }, [data]);

  if (isLoading) {
    return (
      <div className="space-y-2 p-5">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-9 animate-pulse rounded bg-white/[0.04]" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex items-start gap-2 p-5 text-[12px] text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-attention" />
        Não foi possível carregar o relatório agora.
      </div>
    );
  }

  const r = data?.resumo;

  return (
    <div className="flex h-full flex-col">
      {/* Os quatro números do topo — os mesmos que o relatório do V1 traz. */}
      <div className="grid grid-cols-2 gap-3 border-b border-hair p-4 lg:grid-cols-4">
        {[
          { l: "Cotações em aberto", v: String(r?.cotacoes ?? 0) },
          { l: "Total de itens", v: String(r?.itens ?? 0) },
          { l: "Valor total", v: brl(r?.valor ?? 0) },
          {
            l: "Mais antiga",
            v: r?.mais_antiga_dias != null ? `${r.mais_antiga_dias} dias` : "—",
            alerta: (r?.mais_antiga_dias ?? 0) > 90,
          },
        ].map((k) => (
          <div key={k.l} className="rounded-lg border border-hair bg-white/[0.02] px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{k.l}</div>
            <div
              className={`mt-1 font-mono text-[19px] font-semibold tabular-nums ${
                k.alerta ? "text-risk" : ""
              }`}
            >
              {k.v}
            </div>
          </div>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {grupos.length === 0 ? (
          <p className="py-8 text-center text-[12.5px] text-muted-foreground">
            Nenhuma cotação aguardando retorno.
          </p>
        ) : (
          grupos.map(([industria, linhas]) => {
            const subtotal = linhas.reduce((s, l) => s + Number(l.valor), 0);
            return (
              <div key={industria} className="mb-5">
                <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-hair pb-1">
                  <h4 className="text-[12px] font-semibold uppercase tracking-wide">{industria}</h4>
                  <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                    {linhas.length} cotaç{linhas.length === 1 ? "ão" : "ões"} · {brl(subtotal)}
                  </span>
                </div>
                <table className="w-full border-collapse text-[11.5px]">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
                      <th className="py-1 pr-2 text-left font-medium">Data</th>
                      <th className="py-1 pr-2 text-left font-medium">Nº</th>
                      <th className="py-1 pr-2 text-left font-medium">Cliente</th>
                      <th className="py-1 pr-2 text-left font-medium">Telefone</th>
                      <th className="py-1 pr-2 text-right font-medium">Itens</th>
                      <th className="py-1 pr-2 text-right font-medium">Valor</th>
                      <th className="py-1 pr-2 text-right font-medium">Em aberto</th>
                      <th className="py-1 text-left font-medium">Obs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhas.map((l) => (
                      <tr key={`${l.pedido}-${l.industria_id}`} className="border-t border-hair/50">
                        <td className="py-1.5 pr-2 font-mono tabular-nums text-muted-foreground">
                          {l.data
                            ? String(l.data).slice(0, 10).split("-").reverse().join("/")
                            : "—"}
                        </td>
                        <td className="py-1.5 pr-2 font-mono text-muted-foreground">{l.pedido}</td>
                        <td className="py-1.5 pr-2">{l.cliente}</td>
                        <td className="py-1.5 pr-2 text-muted-foreground">
                          {l.telefone ? (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3 w-3" aria-hidden />
                              {l.telefone}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{l.itens}</td>
                        <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                          {brl(l.valor)}
                        </td>
                        <td className="py-1.5 pr-2 text-right">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] ${faixa(l.dias_em_aberto)}`}
                          >
                            {l.dias_em_aberto} dias
                          </span>
                        </td>
                        <td
                          className="max-w-[220px] truncate py-1.5 text-muted-foreground"
                          title={l.obs}
                        >
                          {l.obs || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })
        )}
      </div>

      {/* O RECORTE, nomeado. É o que explica 38 aqui e 30 no card do home —
          e sem essa linha o REP conclui que um dos dois está errado. */}
      <div className="flex items-center gap-2 border-t border-hair px-4 py-2 text-[10.5px] text-muted-foreground">
        <ClipboardList className="h-3 w-3 shrink-0" aria-hidden />
        Cotações em aberto e confirmadas (situação {(data?.situacoes ?? []).join(" e ")}) ·{" "}
        {data?.escopo === "carteira_inteira" ? "todos os vendedores" : "suas cotações"}. O card do
        início mostra só as em aberto — por isso os números diferem.
      </div>
    </div>
  );
}
