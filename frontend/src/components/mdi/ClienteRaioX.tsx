import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { X, Pencil, Trash2, MapPin, AlertTriangle, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { maskCNPJ } from "@/lib/br-format";
import type { ClienteRow } from "@/lib/forms/ClienteForm";
import {
  diasDesde,
  faixaDoSilencio,
  textoSilencio,
  fmtDataBR,
  ROTULO_FAIXA,
  TOM_SILENCIO,
} from "@/lib/silencio";
import {
  lerHistorico,
  lerPulso,
  inicialDoMes,
  rotuloDoMes,
  sinalDeRisco,
  ROTULO_ESTADO_CHURN,
  type HistoricoCliente,
  type PulsoCliente,
} from "@/lib/raioXCliente";

/* ============================================================
   RAIO-X do cliente — painel lateral que abre ao clicar na linha da grade.
   Só mostra o que uma rota/detector JÁ existente mede:
     · Silêncio: dias desde a última compra (pedidos P/F) — régua única da
       casa (90+ atenção, >180 inativo) — de `GET /clients/:id/historico`;
     · última compra por indústria e últimos pedidos (número · data · indústria · valor);
     · Pulso: 12 meses de compras (valor = soma dos itens, pedidos P/F) de
       `GET /clients/:id/pulso` — valor e total só têm origem nessa rota;
     · sinal do detector de churn, SE o cliente estiver na fila de risco
       (`GET /churn/carteira`). Fora da fila a tela não afirma saúde nenhuma.
   Valor de venda só vem das rotas corrigidas em 02/11/2026 (F6, rotas de Clientes):
   soma de `ite_totliquido`, nunca o total do cabeçalho do pedido.
   ============================================================ */

const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brlCentavos = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });

export function ClienteRaioX({
  row,
  overlay,
  onClose,
  onEditar,
  onExcluir,
}: {
  row: ClienteRow;
  /** janela estreita: o painel flutua sobre a grade em vez de dividir a largura com ela */
  overlay: boolean;
  onClose: () => void;
  onEditar: () => void;
  onExcluir: () => void;
}) {
  const hoje = React.useMemo(() => new Date(), []);
  /* conteúdo além da dobra: sem trilho de rolagem (regra da casa), um esmaecido avisa que há mais */
  const corpoRef = React.useRef<HTMLDivElement>(null);
  const [temMais, setTemMais] = React.useState(false);
  const medirCorpo = React.useCallback(() => {
    const el = corpoRef.current;
    if (el) setTemMais(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);

  const hist = useQuery<HistoricoCliente>({
    queryKey: ["cliente", "historico", row.id],
    queryFn: async () => lerHistorico((await api.get(`/clients/${row.id}/historico`)).data),
    staleTime: 60_000,
  });
  /* A mesma chave da janela Carteira em risco: se ela já foi aberta, o dado vem do cache. */
  const churn = useQuery({
    queryKey: ["churn", "carteira"],
    queryFn: async () => (await api.get("/churn/carteira")).data,
    staleTime: 5 * 60 * 1000,
  });

  const pulso = useQuery<PulsoCliente | null>({
    queryKey: ["cliente", "pulso", row.id],
    queryFn: async () => lerPulso((await api.get(`/clients/${row.id}/pulso`)).data),
    staleTime: 60_000,
  });

  const ultima = hist.data?.ultimaCompra ?? null;
  const dias = ultima ? diasDesde(ultima, hoje) : null;
  const faixa = faixaDoSilencio(hist.isSuccess ? dias : null);
  const tom = TOM_SILENCIO[faixa];
  const risco = sinalDeRisco(churn.data, row.id);
  React.useEffect(() => {
    medirCorpo();
  }, [medirCorpo, hist.data, pulso.data, churn.data, risco]);

  return (
    <aside
      data-raiox
      aria-label={`Raio-X de ${row.nomeReduzido || row.razao}`}
      className={`anim-gaveta-in flex min-h-0 flex-col border-l border-white/10 bg-[var(--mdi-nav)] ${
        overlay
          ? "absolute inset-y-0 right-0 z-20 w-[min(360px,100%)] shadow-[-12px_0_32px_rgba(0,0,0,0.45)]"
          : "w-[360px] shrink-0"
      }`}
    >
      {/* cabeçalho: nome reduzido (regra 8) em serifa, documento formatado (regra 7) em mono */}
      <div className="relative shrink-0 border-b border-white/10 px-4 pb-3 pt-3.5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar Raio-X"
          className="absolute right-3 top-3 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-foreground/70 hover:bg-white/[0.08] hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <div className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/60">
          Raio-X · código {row.id}
        </div>
        <h2 className="mt-1 truncate pr-9 font-display text-[24px] font-normal leading-tight text-foreground">
          {row.nomeReduzido || row.razao || "—"}
        </h2>
        {row.razao && row.razao !== row.nomeReduzido && (
          <div className="truncate text-[12px] text-foreground/65">{row.razao}</div>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-foreground/75">
          <span className="font-mono tabular-nums">{maskCNPJ(row.cnpj) || "sem CNPJ"}</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3" aria-hidden />
            {row.cidade ? `${row.cidade} · ${row.uf}` : "—"}
          </span>
          <span
            className={`rounded border px-1.5 py-px text-[12px] font-semibold ${
              row.status === "ativo"
                ? "border-iris/40 bg-iris/10 text-iris"
                : "border-white/20 bg-white/[0.05] text-foreground/70"
            }`}
          >
            {row.status === "ativo" ? "Ativo" : "Inativo"}
          </span>
        </div>
      </div>

      <div
        ref={corpoRef}
        onScroll={medirCorpo}
        className="no-scrollbar relative min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3"
        style={
          temMais
            ? { maskImage: "linear-gradient(to bottom, black calc(100% - 28px), transparent)" }
            : undefined
        }
      >
        {/* SILÊNCIO */}
        <section aria-label="Silêncio">
          <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/60">
            Silêncio
          </h3>
          {hist.isLoading ? (
            <p className="mt-2 inline-flex items-center gap-2 text-[12.5px] text-foreground/65">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Lendo o histórico…
            </p>
          ) : hist.isError ? (
            <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-risk" role="alert">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Não foi possível ler o histórico
              de compras.
            </p>
          ) : (
            <div className={`mt-2 rounded-lg border px-3.5 py-3 ${tom.faixa}`}>
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-display text-[34px] font-normal leading-none tabular-nums ${tom.texto}`}
                >
                  {dias == null ? "—" : dias}
                </span>
                <span className="text-[13px] text-foreground/80">
                  {dias == null
                    ? "nunca comprou"
                    : dias === 1
                      ? "dia sem comprar"
                      : "dias sem comprar"}
                </span>
              </div>
              <div
                className={`mt-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold ${tom.texto}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${tom.ponto}`} aria-hidden />
                {ROTULO_FAIXA[faixa]}
              </div>
              <div className="mt-1 text-[12px] text-foreground/65">
                {ultima ? (
                  <>
                    Última compra em <span className="tabular-nums">{fmtDataBR(ultima)}</span>
                    {dias != null && dias > 1 && <> · há {textoSilencio(dias)}</>}
                  </>
                ) : (
                  "Nenhum pedido P ou F no histórico."
                )}
              </div>
            </div>
          )}
        </section>

        {/* PULSO — 12 meses de compras (valor = soma dos itens, pedidos P/F) */}
        <section aria-label="Pulso de 12 meses">
          <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/60">
            Pulso · 12 meses
          </h3>
          {pulso.isLoading ? (
            <p className="mt-2 inline-flex items-center gap-2 text-[12.5px] text-foreground/65">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Lendo os 12 meses…
            </p>
          ) : pulso.isError || !pulso.data ? (
            <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-risk" role="alert">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Não foi possível ler o pulso de
              12 meses.
            </p>
          ) : (
            <PulsoBarras pulso={pulso.data} />
          )}
        </section>

        {/* DETECTOR DE CHURN — só se o cliente está na fila de risco */}
        {risco && (
          <section aria-label="Fila de risco">
            <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/60">
              Na fila de risco
            </h3>
            <div className="mt-2 rounded-lg border border-attention/40 bg-attention/10 px-3.5 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-semibold text-attention">
                  {ROTULO_ESTADO_CHURN[risco.estado] ?? risco.estado}
                </span>
                {risco.valorEmRisco > 0 && (
                  <span
                    className="tabular-nums text-foreground"
                    title="R$ que deixaram de entrar no semestre"
                  >
                    <span className="font-display text-[18px]">{brl(risco.valorEmRisco)}</span>
                    <span className="ml-1 text-[12px] text-foreground/60">no semestre</span>
                  </span>
                )}
              </div>
              <p className="mt-1 text-[12px] leading-snug text-foreground/75">{risco.motivo}</p>
            </div>
          </section>
        )}

        {/* POR INDÚSTRIA */}
        {hist.isSuccess && hist.data.industrias.length > 0 && (
          <section aria-label="Última compra por indústria">
            <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/60">
              Última compra por indústria
            </h3>
            <ul className="mt-2 divide-y divide-white/[0.07] rounded-lg border border-white/10 bg-white/[0.02]">
              {hist.data.industrias.slice(0, 8).map((i) => {
                const d = diasDesde(i.ultimaCompra, hoje);
                const t = TOM_SILENCIO[faixaDoSilencio(d)];
                return (
                  <li
                    key={i.codigo}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]"
                  >
                    <span className="min-w-0 truncate font-medium">{i.nome || `#${i.codigo}`}</span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span className="text-foreground/60">{fmtDataBR(i.ultimaCompra)}</span>
                      <span className={`inline-flex items-center gap-1 font-semibold ${t.texto}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${t.ponto}`} aria-hidden />
                        {d}d
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* ÚLTIMOS PEDIDOS */}
        {hist.isSuccess && hist.data.pedidos.length > 0 && (
          <section aria-label="Últimos pedidos">
            <h3 className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/60">
              Últimos pedidos
            </h3>
            <ul className="mt-2 divide-y divide-white/[0.07] rounded-lg border border-white/10 bg-white/[0.02]">
              {hist.data.pedidos.slice(0, 5).map((p) => (
                <li
                  key={p.numero}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]"
                >
                  <span className="font-mono tabular-nums text-foreground/90">{p.numero}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground/65">{p.industria}</span>
                  <span className="shrink-0 tabular-nums text-foreground/60">
                    {fmtDataBR(p.data)}
                  </span>
                  <span className="w-[84px] shrink-0 text-right tabular-nums text-foreground/90">
                    {brlCentavos(p.valor)}
                  </span>
                </li>
              ))}
            </ul>
            {hist.data.truncado && (
              <p className="mt-1.5 text-[12px] text-attention">
                Mostrando os mais recentes — o cliente tem {hist.data.totalPedidos} pedidos no
                total.
              </p>
            )}
          </section>
        )}
      </div>

      {/* ações que já existiam: editar e excluir */}
      <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-4 py-3">
        <button
          type="button"
          onClick={onExcluir}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-risk/40 bg-risk/10 px-3 text-[13px] font-semibold text-risk hover:bg-risk/20 focus:outline-none focus:ring-2 focus:ring-risk/50"
        >
          <Trash2 className="h-4 w-4" aria-hidden /> Excluir
        </button>
        <button
          type="button"
          onClick={onEditar}
          className="ml-auto inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-4 text-[13px] font-semibold text-white hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-sh-red/60"
        >
          <Pencil className="h-4 w-4" aria-hidden /> Editar ficha
        </button>
      </div>
    </aside>
  );
}

/**
 * Barras dos 12 meses (do mais antigo ao mês corrente). Altura proporcional ao maior mês;
 * mês sem compra = traço vazio (e o texto diz quantos). Sem rótulo de valor em cada barra
 * (não cabe a 12 px em 328 px): o valor de cada mês está no título (hover/foco) e o total
 * dos 12 meses vem do backend — nunca somado aqui.
 */
function PulsoBarras({ pulso }: { pulso: PulsoCliente }) {
  const maior = Math.max(0, ...pulso.meses.map((m) => m.valor));
  const semCompra = pulso.meses.filter((m) => m.pedidos === 0 && m.valor === 0).length;
  const ALTURA = 56;
  const mesAtual = pulso.meses[pulso.meses.length - 1]!.mes;
  return (
    <div className="mt-2 rounded-lg border border-white/10 bg-white/[0.02] px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-display text-[24px] font-normal leading-none tabular-nums text-foreground">
          {brlCentavos(pulso.total12m)}
        </span>
        <span className="text-[12px] tabular-nums text-foreground/65">
          {pulso.pedidos12m} {pulso.pedidos12m === 1 ? "pedido" : "pedidos"}
        </span>
      </div>
      <ul
        data-pulso
        aria-label="Compras por mês nos últimos 12 meses"
        className="mt-3 grid grid-cols-12 gap-1"
      >
        {pulso.meses.map((m) => {
          const vazio = m.pedidos === 0 && m.valor === 0;
          const h = vazio || maior <= 0 ? 0 : Math.max(3, Math.round((m.valor / maior) * ALTURA));
          return (
            <li
              key={m.mes}
              tabIndex={0}
              title={
                vazio
                  ? `${rotuloDoMes(m.mes)} · sem compra`
                  : `${rotuloDoMes(m.mes)} · ${brlCentavos(m.valor)} · ${m.pedidos} ${
                      m.pedidos === 1 ? "pedido" : "pedidos"
                    }`
              }
              className="flex min-w-0 flex-col items-center gap-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-iris/60"
            >
              <div className="flex items-end" style={{ height: ALTURA }}>
                {vazio ? (
                  <span
                    aria-label="sem compra"
                    className="mb-0.5 block h-px w-3.5 bg-foreground/35"
                  />
                ) : (
                  <span
                    className={`block w-3.5 rounded-t-[2px] ${m.mes === mesAtual ? "bg-iris/70" : "bg-iris"}`}
                    style={{ height: h }}
                  />
                )}
              </div>
              <span className="text-[12px] leading-none text-foreground/65">
                {inicialDoMes(m.mes)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[12px] leading-snug text-foreground/60">
        {semCompra === 0
          ? "Comprou em todos os 12 meses"
          : `Sem compra em ${semCompra} ${semCompra === 1 ? "mês" : "meses"} (traço)`}
        {" · "}itens líquidos, pedidos P e F
      </p>
    </div>
  );
}
