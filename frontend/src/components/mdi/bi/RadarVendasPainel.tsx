import * as React from "react";
import { X, Phone, MessageCircle, Handshake, AlertTriangle, Loader2, MapPin } from "lucide-react";
import { diasDesde, faixaDoSilencio, fmtDataBR, TOM_SILENCIO } from "@/lib/silencio";
import { barraDoRitmo, brlInteiro, fraseDaPromessa } from "@/lib/radarVendas";
import { DICAS } from "@/lib/radarDicas";
import { money, telLink, waLink } from "../CrmWindow";
import { mensagemReconquista, type RadarVendasItem } from "./radarVendasShared";
import {
  useFollowupsPendentes,
  useHistoricoDoCliente,
  useProdutosDaMarca,
  useVisitasDoCliente,
} from "./radarVendasDados";
import { BarraDoRitmo } from "./radarVendasPecas";
import { Dica, DicaInfo } from "./Dica";
import { fmtContagem } from "./metricaDasJanelas";

/* ============================================================
   RadarVendasPainel — o painel lateral do Radar (padrão do Raio-X de Clientes:
   360–420 px, gaveta por cima em janela estreita). Abre ao clicar numa linha e
   responde, no mesmo lugar, o que o REP precisa antes de ligar:
     · quanto está em jogo e o quanto o cliente já rendeu nesta marca;
     · o atraso contra o RITMO dele;
     · se ele ainda compra outras marcas (venda cruzada);
     · o que ele comprava nesta marca, produto a produto, COM código;
     · a última conversa (visitas e promessas registradas) para não ligar duas vezes;
     · Ligar, WhatsApp e Vou reconquistar.
   Nada aqui nasce de número inventado: cada bloco lê uma rota que mede aquilo.
   ============================================================ */

const TITULO_SECAO =
  "flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-bi-muted";

export function RadarVendasPainel({
  it,
  posicao,
  totalFila,
  overlay,
  onClose,
  onReconquistar,
}: {
  it: RadarVendasItem;
  posicao: number;
  totalFila: number;
  /** janela estreita: o painel flutua sobre a grade em vez de dividir a largura com ela */
  overlay: boolean;
  onClose: () => void;
  onReconquistar: (it: RadarVendasItem) => void;
}) {
  const hoje = React.useMemo(() => new Date(), []);
  const cliente = String(it.cli_codigo);
  const industria = String(it.for_codigo ?? "");
  const hist = useHistoricoDoCliente(cliente);
  const prod = useProdutosDaMarca(cliente, industria);
  const vis = useVisitasDoCliente(cliente);
  const fup = useFollowupsPendentes();
  const promessas = fup.porCliente.get(cliente) ?? [];

  /* conteúdo além da dobra: sem trilho de rolagem (regra da casa), um esmaecido avisa que há mais */
  const corpoRef = React.useRef<HTMLDivElement>(null);
  const [temMais, setTemMais] = React.useState(false);
  const medirCorpo = React.useCallback(() => {
    const el = corpoRef.current;
    if (el) setTemMais(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  React.useEffect(() => {
    medirCorpo();
  }, [medirCorpo, hist.data, prod.data, vis.data, fup.data]);

  const b = barraDoRitmo(it.razao_ritmo);
  const telHref = telLink(it.cli_fone1 ?? undefined);
  const waHref = waLink(it.cli_fone3 ?? undefined, mensagemReconquista(it));
  const outras = (hist.data?.industrias ?? []).filter((i) => i.codigo !== industria);
  const pedidos = Math.max(0, Number(it.qtd_ped_marca) || 0);

  return (
    <aside
      data-radar-painel
      aria-label={`Detalhe de ${it.cli_nomred} na marca ${it.industria_nome}`}
      className={`anim-gaveta-in flex min-h-0 flex-col border-l border-bi-border bg-bi-panel ${
        overlay
          ? "absolute inset-y-0 right-0 z-20 w-[min(380px,100%)] shadow-[-12px_0_32px_color-mix(in_oklab,black_45%,transparent)]"
          : "w-[360px] shrink-0"
      }`}
    >
      {/* cabeçalho: nome reduzido em serifa; a marca com o código da indústria */}
      <div className="relative shrink-0 border-b border-bi-border px-4 pb-3 pt-3.5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar o detalhe"
          className="absolute right-3 top-3 flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-bi-muted hover:bg-bi-active hover:text-bi-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <div className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-bi-muted">
          {posicao}º de {totalFila} na fila · cliente {it.cli_codigo}
        </div>
        <h2 className="mt-1 truncate pr-9 font-display text-[24px] font-normal leading-tight text-bi-foreground">
          {it.cli_nomred || "—"}
        </h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-bi-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded border border-bi-border-hover bg-bi-glass px-1.5 py-px font-mono text-[12px] tabular-nums">
              {it.for_codigo ?? "—"}
            </span>
            <span className="font-medium">{it.industria_nome}</span>
          </span>
          {(it.cli_cidade || it.cli_uf) && (
            <span className="inline-flex items-center gap-1 text-bi-muted">
              <MapPin className="h-3 w-3" aria-hidden />
              {it.cli_cidade}
              {it.cli_uf ? ` · ${it.cli_uf}` : ""}
            </span>
          )}
        </div>
      </div>

      <div
        ref={corpoRef}
        onScroll={medirCorpo}
        className="no-scrollbar relative min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
        style={
          temMais
            ? { maskImage: "linear-gradient(to bottom, black calc(100% - 28px), transparent)" }
            : undefined
        }
      >
        {/* EM JOGO */}
        <section aria-label="Em jogo">
          <h3 className={TITULO_SECAO}>
            R$ em jogo <DicaInfo texto={DICAS.emJogo} sobre="R$ em jogo" />
          </h3>
          <div className="mt-1.5 rounded-lg border border-bi-border bg-bi-glass px-3.5 py-2.5">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-[30px] font-normal leading-none tabular-nums text-bi-foreground">
                {brlInteiro(Number(it.score) || 0)}
              </span>
              <span className="text-[13px] text-bi-foreground">para reconquistar</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-bi-muted">
              <span className="tabular-nums">
                Já rendeu {money(it.valor_recuperavel)} em {pedidos}{" "}
                {pedidos === 1 ? "pedido" : "pedidos"}
              </span>
              <DicaInfo texto={DICAS.jaRendeu} sobre="Já rendeu" />
            </div>
            {it.ultima_compra_marca && (
              <div className="mt-0.5 text-[12px] text-bi-muted">
                Último pedido da marca em{" "}
                <span className="tabular-nums">
                  {fmtDataBR(String(it.ultima_compra_marca).slice(0, 10))}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* RITMO */}
        <section aria-label="Atraso no ritmo">
          <h3 className={TITULO_SECAO}>
            Atraso no ritmo <DicaInfo texto={DICAS.ritmoPainel} sobre="Atraso no ritmo" />
          </h3>
          <div className="mt-1.5 rounded-lg border border-bi-border bg-bi-glass px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-[26px] font-normal leading-none tabular-nums text-bi-foreground">
                {it.dias_parado}
                <span className="ml-1.5 font-sans text-[13px] text-bi-foreground">
                  dias sem pedir
                </span>
              </span>
              <span className="text-[13px] font-semibold tabular-nums text-bi-foreground">
                {b.texto}
              </span>
            </div>
            <div className="mt-2">
              <BarraDoRitmo
                dias={it.dias_parado}
                freq={it.freq_dias}
                razao={it.razao_ritmo}
                grossa
              />
            </div>
            <p className="mt-1.5 text-[12px] leading-snug text-bi-muted">
              {b.razao == null
                ? "Comprou só 1 vez: não há ritmo para comparar."
                : `Costumava pedir a cada ${Math.round(Number(it.freq_dias))} dias.`}
            </p>
          </div>
        </section>

        {/* OUTRAS MARCAS */}
        <section aria-label="Outras marcas">
          <h3 className={TITULO_SECAO}>
            Ainda compra outras marcas?{" "}
            <DicaInfo texto={DICAS.outrasMarcasPainel} sobre="Outras marcas" />
          </h3>
          <p className="mt-1.5 text-[12.5px] leading-snug text-bi-foreground">
            {typeof it.outras_marcas_em_dia === "number"
              ? it.outras_marcas_em_dia > 0
                ? `Sim: comprou ${it.outras_marcas_em_dia} ${it.outras_marcas_em_dia === 1 ? "outra marca ativa" : "outras marcas ativas"} nos últimos 120 dias. É venda cruzada.`
                : "Nenhuma outra marca ativa nos últimos 120 dias: vale entender o que mudou."
              : "Não foi possível dizer quantas outras marcas ele compra em dia."}
          </p>
          {hist.isLoading ? (
            <Carregando>Lendo as compras dele…</Carregando>
          ) : hist.isError ? (
            <Falha>Não foi possível ler as outras marcas.</Falha>
          ) : outras.length > 0 ? (
            <ul className="mt-2 divide-y divide-bi-border rounded-lg border border-bi-border bg-bi-glass">
              {outras.slice(0, 6).map((i) => {
                const d = diasDesde(i.ultimaCompra, hoje);
                const t = TOM_SILENCIO[faixaDoSilencio(d)];
                return (
                  <li
                    key={i.codigo}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 font-mono text-[12px] tabular-nums text-bi-muted">
                        {i.codigo}
                      </span>
                      <span className="truncate font-medium">{i.nome || `#${i.codigo}`}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span className="text-bi-muted">{fmtDataBR(i.ultimaCompra)}</span>
                      <span className={`inline-flex items-center gap-1 font-semibold ${t.texto}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${t.ponto}`} aria-hidden />
                        {d}d
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>

        {/* PRODUTOS DA MARCA */}
        <section aria-label="O que ele comprava nesta marca">
          <h3 className={TITULO_SECAO}>
            O que ele comprava nesta marca{" "}
            <DicaInfo texto={DICAS.produtos} sobre="Produtos da marca" />
          </h3>
          {prod.isLoading ? (
            <Carregando>Lendo os produtos…</Carregando>
          ) : prod.isError || !prod.data ? (
            <Falha>Não foi possível ler os produtos desta marca.</Falha>
          ) : prod.data.produtos.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-bi-muted">
              Nenhum item encontrado nos pedidos desta marca.
            </p>
          ) : (
            <>
              <ul className="mt-2 divide-y divide-bi-border rounded-lg border border-bi-border bg-bi-glass">
                {prod.data.produtos.map((p) => (
                  <li key={p.codigo || p.nome} className="px-3 py-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate font-mono text-[12.5px] font-semibold tabular-nums">
                        {p.codigo || "sem código"}
                      </span>
                      <span className="shrink-0 text-[12.5px] tabular-nums text-bi-foreground">
                        {money(p.valor)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 text-[12px] text-bi-muted">
                      <span className="min-w-0 truncate">{p.nome || "—"}</span>
                      <span className="shrink-0 tabular-nums">
                        {p.quantidade > 0 ? `${fmtContagem(p.quantidade)} peças · ` : ""}
                        {p.pedidos}× · {p.ultimaCompra ? fmtDataBR(p.ultimaCompra) : "—"}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[12px] text-bi-muted">
                {prod.data.truncado
                  ? `Os ${prod.data.produtos.length} de maior valor, entre ${prod.data.totalProdutos} produtos.`
                  : `${prod.data.totalProdutos} ${prod.data.totalProdutos === 1 ? "produto" : "produtos"} no total.`}{" "}
                Valor dos itens, sem impostos.
              </p>
            </>
          )}
        </section>

        {/* ÚLTIMA CONVERSA */}
        <section aria-label="Última conversa">
          <h3 className={TITULO_SECAO}>
            Última conversa <DicaInfo texto={DICAS.ultimaConversa} sobre="Última conversa" />
          </h3>
          {promessas.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {promessas.slice(0, 3).map((f) => (
                <li
                  key={f.crm_followup_id}
                  className="rounded-lg border border-bi-amber/40 bg-bi-amber/10 px-3 py-2 text-[12.5px]"
                >
                  <div className="font-semibold text-bi-amber">Promessa pendente</div>
                  <div className="text-bi-foreground">{f.titulo || "Retornar ao cliente"}</div>
                  <div className="text-[12px] tabular-nums text-bi-muted">
                    {fmtDataBR(String(f.data_prevista).slice(0, 10))} ·{" "}
                    {fraseDaPromessa(f.atraso_dias)}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {vis.isLoading ? (
            <Carregando>Lendo as visitas…</Carregando>
          ) : vis.isError ? (
            <Falha>Não foi possível ler as visitas.</Falha>
          ) : vis.data && vis.data.length > 0 ? (
            <ul className="mt-2 divide-y divide-bi-border rounded-lg border border-bi-border bg-bi-glass">
              {vis.data.map((v) => (
                <li key={v.id} className="px-3 py-2 text-[12.5px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{v.resultado}</span>
                    <span className="shrink-0 tabular-nums text-bi-muted">
                      {fmtDataBR(v.data)} · há {diasDesde(v.data, hoje)}d
                    </span>
                  </div>
                  {(v.motivo || v.nota) && (
                    <div className="truncate text-[12px] text-bi-muted">
                      {[v.motivo, v.nota].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            promessas.length === 0 && (
              <p className="mt-2 text-[12.5px] leading-snug text-bi-muted">
                Nenhuma visita nem promessa registrada para este cliente.
              </p>
            )
          )}
        </section>
      </div>

      {/* Ações: as mesmas da linha da fila, com o motivo quando faltar telefone */}
      <div className="shrink-0 space-y-2 border-t border-bi-border px-4 py-3">
        <div className="grid grid-cols-2 gap-2">
          <BotaoAcao
            dica={telHref ? DICAS.ligar : DICAS.ligarSem}
            ativo={!!telHref}
            onClick={() => telHref && (window.location.href = telHref)}
            icon={Phone}
            rotulo="Ligar"
            nome={`Ligar para ${it.cli_nomred}`}
          />
          <BotaoAcao
            dica={waHref ? DICAS.whatsapp : DICAS.whatsappSem}
            ativo={!!waHref}
            onClick={() => waHref && window.open(waHref, "_blank")}
            icon={MessageCircle}
            rotulo="WhatsApp"
            nome={`WhatsApp de ${it.cli_nomred} com mensagem pronta`}
          />
        </div>
        <Dica texto={DICAS.vouReconquistar}>
          <button
            type="button"
            onClick={() => onReconquistar(it)}
            aria-label={`Vou reconquistar ${it.cli_nomred}`}
            className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md bg-sh-red px-3.5 text-[13px] font-semibold text-white hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-sh-red/60"
          >
            <Handshake className="h-4 w-4" aria-hidden />
            Vou reconquistar
          </button>
        </Dica>
      </div>
    </aside>
  );
}

function BotaoAcao({
  dica,
  ativo,
  onClick,
  icon: Icon,
  rotulo,
  nome,
}: {
  dica: string;
  ativo: boolean;
  onClick: () => void;
  icon: React.ElementType;
  rotulo: string;
  nome: string;
}) {
  /* desabilitado ainda mostra o motivo: o balão fica no invólucro, que recebe o mouse */
  return (
    <Dica texto={dica}>
      <span className="flex">
        <button
          type="button"
          onClick={onClick}
          disabled={!ativo}
          aria-label={nome}
          aria-describedby={undefined}
          className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-bi-border-hover bg-bi-glass px-3 text-[13px] font-semibold text-bi-foreground hover:bg-bi-active disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-bi-glass focus:outline-none focus:ring-2 focus:ring-bi-ring/50"
        >
          <Icon className="h-4 w-4" aria-hidden />
          {rotulo}
        </button>
      </span>
    </Dica>
  );
}

function Carregando({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-2 inline-flex items-center gap-2 text-[12.5px] text-bi-muted">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {children}
    </p>
  );
}
function Falha({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-bi-danger" role="alert">
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {children}
    </p>
  );
}
