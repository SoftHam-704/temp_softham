import * as React from "react";
import { ArrowRight, ArrowUpRight, Lock, TrendingUp } from "lucide-react";
import { useMdi } from "@/lib/mdi";
import { useAuthStore, podeUsarBi } from "@/stores/useAuthStore";
import {
  type RadarVendasItem,
  moneyCompact,
  useRadarVendasData,
  RadarGolpeCard,
  RadarAlvoRow,
  GOLPE_MARCA_ICON,
  GOLPE_UNICA_ICON,
  golpeMarcaLabel,
  golpeUnicaLabel,
} from "./radarVendasShared";

/* ============================================================
   RadarVendasHomeCard — Estação 04, rodada 3. Hamilton viu o Radar de
   Vendas funcionando ao vivo e decidiu: "isso deveria fazer parte do
   portal inicial, em algum daqueles cards mock; uma aba dedicada só
   pra isso é demais." Este card substitui o MOCK "01 · RISCO PARA SUAS
   VENDAS" do Portal Executivo (routes/index.tsx, PriorityBoard) pelo
   Radar REAL — compacto, com o golpe do dia + os top alvos + ação de
   um toque, e um "ver todos" que abre a janela completa como overflow.

   Anti-duplicação: nenhuma peça nasce aqui — tudo vem de
   `bi/radarVendasShared.tsx` (mesmo hook de dados, mesma linha de alvo,
   mesmo card de golpe que a BiRadarVendasWindow usa). O card e a janela
   são dois LARES do mesmo Radar, não duas implementações.

   Gate: gerência ou acima (podeUsarBi, D-09). Sem acesso, o card
   vira um convite honesto ao plano — NUNCA número falso (o pecado que
   este mock estava cometendo antes desta rodada).
   ============================================================ */

export function RadarVendasHomeCard() {
  const user = useAuthStore((s) => s.user);
  if (!podeUsarBi(user)) return <BiConviteCard />;
  return <RadarVendasCardReal />;
}

function RadarVendasCardReal() {
  const { openWindow } = useMdi();

  const { resp, isLoading, kpis, golpes } = useRadarVendasData();

  // O golpe do dia — prioriza a marca concentrada (Insight 1: mais R$ em
  // jogo por menos telefonemas); sem golpe de marca, cai pro lote de
  // reativação (Insight 2). Um só golpe aqui — o card é compacto, o resto
  // mora no "ver todos".
  const golpeDoDia = golpes.marca ?? null;
  const golpeAlternativo = !golpes.marca ? golpes.unica : null;

  /* O alvo do card é o 1º da fila: o servidor já a entrega ordenada por R$ em jogo (a tela não reordena). */
  const topAlvos = React.useMemo(() => (resp?.data ?? []).slice(0, 1), [resp]);

  /* 🔴 A captura de visita NÃO mora neste card (Hamilton, 15/09: "o card de
     visitas que ficou abaixo, não tem necessidade").

     E o motivo técnico casa com a decisão: o `CaptureSheet` se posiciona com
     `absolute inset-0` / `bottom-0` + `max-h-[85%]`, relativo ao ANCESTRAL
     POSICIONADO mais próximo. Nos dois lares para os quais foi escrito
     (`CrmWindow`, `BiRadarVendasWindow`) esse ancestral é o container da
     JANELA MDI. Montado aqui, o ancestral virava o próprio card (`relative`,
     abaixo): o sheet ocupava 85% da altura DO CARD, empurrava o conteúdo e o
     `overflow-hidden` comia o cabeçalho por cima — o selo "01 · Risco para
     suas vendas", o título e o subtítulo sumiam da tela do REP.

     Também passava `clientesBusca={[]}`, então a busca só sabia dizer
     "Nenhum cliente encontrado na carteira carregada".

     "Vou reconquistar" agora abre a janela do Radar, que tem o sheet ancorado
     onde ele funciona e a carteira de verdade para buscar. */
  function abrirReconquista(_it: RadarVendasItem) {
    openWindow("bi-radar-vendas");
  }

  const clientesEmRisco = kpis?.clientes_em_risco ?? 0;
  // UM número para duas coisas diferentes confundia: "49 clientes" no título e "Ver todos os 64" no botão.
  // 49 são CLIENTES; 64 são pares cliente x marca (um cliente pode largar mais de uma). Cada texto diz a sua unidade.
  const marcasLargadas = resp?.total ?? null;
  const oportunidade = kpis?.oportunidade_total ?? 0;

  return (
    <div className="glass group relative flex flex-col overflow-hidden rounded-xl p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_18px_44px_-18px_rgba(0,0,0,0.65)]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-risk/15 px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-risk ring-1 ring-inset ring-risk/30">
          <span className="font-mono">01</span> · Risco para suas vendas
        </span>
        <button
          type="button"
          onClick={() => openWindow("bi-radar-vendas")}
          title={`Ver as ${marcasLargadas ?? "…"} marcas largadas`}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded text-[12px] font-medium text-foreground/80 hover:text-foreground hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
        >
          Ver as {marcasLargadas ?? "…"} marcas <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      {isLoading ? (
        <CardSkeleton />
      ) : (
        <>
          <h3 className="mt-2.5 font-display text-[18px] font-normal leading-snug tracking-tight">
            {clientesEmRisco > 0
              ? `${clientesEmRisco} cliente${clientesEmRisco === 1 ? "" : "s"} com marca parada`
              : "Carteira sem marca parada"}
          </h3>
          <p className="mt-1 text-[12px] leading-snug text-muted-foreground">
            {clientesEmRisco > 0
              ? `Risco ${moneyCompact(oportunidade)}${
                  marcasLargadas != null && marcasLargadas !== clientesEmRisco
                    ? ` · ${marcasLargadas} marcas largadas`
                    : ""
                } se ninguém ligar esta semana.`
              : "Todos os clientes comprando a linha cheia das indústrias."}
          </p>

          {/* O golpe do dia — a jogada nº1, clicável, leva pro "ver todos" já
              no clima do ataque (a janela reabre o mesmo filtro ao clicar lá). */}
          {golpeDoDia && (
            <div className="mt-3 border-t border-hair pt-3">
              <RadarGolpeCard
                icon={GOLPE_MARCA_ICON}
                tone="risk"
                {...golpeMarcaLabel(golpeDoDia)}
                ctaLabel="Atacar"
                active={false}
                onClick={() => openWindow("bi-radar-vendas")}
              />
            </div>
          )}
          {golpeAlternativo && (
            <div className="mt-4 border-t border-hair pt-3.5">
              <RadarGolpeCard
                icon={GOLPE_UNICA_ICON}
                tone="attention"
                {...golpeUnicaLabel(golpeAlternativo)}
                ctaLabel="Ver"
                active={false}
                onClick={() => openWindow("bi-radar-vendas")}
              />
            </div>
          )}

          {/* Top alvos — score herói, motivo na língua do REP, ação de um toque */}
          {topAlvos.length > 0 && (
            <div className="mt-1 divide-y divide-hair border-t border-hair">
              {topAlvos.map((it) => (
                <RadarAlvoRow
                  key={`${it.cli_codigo}-${it.for_codigo ?? it.industria_nome}`}
                  it={it}
                  onReconquistar={abrirReconquista}
                  compact
                />
              ))}
            </div>
          )}

          {topAlvos.length === 0 && (
            <div className="mt-4 flex items-center gap-2 rounded-md border border-hair bg-white/[0.02] px-3 py-2.5 text-[12px] text-muted-foreground">
              <TrendingUp className="h-3.5 w-3.5 text-iris" aria-hidden />
              Nenhuma marca largada na sua carteira agora.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="mt-3 animate-pulse space-y-2.5">
      <div className="h-4 w-48 rounded bg-white/10" />
      <div className="h-3 w-56 rounded bg-white/[0.06]" />
      <div className="mt-3 h-14 rounded-md bg-white/[0.04]" />
      <div className="h-12 rounded-md bg-white/[0.03]" />
      <div className="h-12 rounded-md bg-white/[0.03]" />
    </div>
  );
}

/* ── Sem acesso ao BI: convite honesto, NUNCA número falso. ── */
function BiConviteCard() {
  return (
    <div className="glass relative flex flex-col rounded-xl p-5">
      <span className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground ring-1 ring-inset ring-white/10">
        <span className="font-mono">01</span> · Business Intelligence
      </span>
      <h3 className="mt-3 font-display text-[18px] font-normal leading-snug tracking-tight">
        Descubra quem largou suas marcas
      </h3>
      <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
        O Radar de Vendas mostra qual cliente parou de comprar cada indústria — e quanto vale
        reconquistar antes que vire uma perda de venda.
      </p>
      <div className="mt-4 flex items-center gap-3 border-t border-hair pt-4">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-iris/25 bg-iris/[0.08] px-2.5 py-1 text-[12px] font-medium uppercase tracking-wide text-iris">
          <Lock className="h-3 w-3" aria-hidden />
          recurso do plano BI
        </span>
      </div>
      <div className="mt-auto flex items-center justify-between pt-5">
        <span className="text-[12px] text-muted-foreground">Fale com seu consultor SoftHam</span>
        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      </div>
    </div>
  );
}
