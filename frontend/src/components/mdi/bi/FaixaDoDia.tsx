import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  FileText,
  Sparkles,
  Target,
  Truck,
  Inbox,
  Cake,
  ListChecks,
} from "lucide-react";
import { api } from "@/lib/api";
import type { RespostaSinalDoFechamento, SinalDoFechamento } from "@/lib/fechamento";
import { useMdi } from "@/lib/mdi";
import { useProntidao } from "@/lib/prontidao";
import { useDismiss } from "@/hooks/use-dismiss";
import { abrirIris } from "@/lib/irisAbrir";
import {
  useAuthStore,
  podeUsarBi,
  iaLigada,
  portalLojistaLigadoNaEmpresa,
} from "@/stores/useAuthStore";
import { podeVerTela } from "@/lib/permissoes";
import { num, money } from "../CrmWindow";
import { moneyCompact } from "./radarVendasShared";
import { usePromessasHoje } from "./homeVitaisShared";
import {
  useCotacoesAbertas,
  usePedidosPortal,
  usePedidosHoje,
  useAgendaResumo,
} from "./homeDiaShared";
import { IrisDescobriuSection, useIrisDescobriu } from "./irisDescobriuShared";

/* ============================================================
   FaixaDoDia — UMA linha (~44px) com o dia do REP, no lugar da seção "Sua rotina de hoje" +
   "IRIS descobriu" (que somavam ~600px e empurravam a home para 2,6 telas; o piso é 1366×768 e a
   altura é a restrição). Padrão aprovado (gemini_ds/v3_01): o sinal mais crítico + o resto em chips.

   O detalhe NÃO some: cada chip abre a janela que já existe (cotações → relatório completo,
   agenda → Agenda). Pedidos do portal abre Pedidos já filtrado na situação J; Transmitidos só informa, sem fingir ação. O que não cabe na home vira janela MDI.

   F5 do Fechamento do mês (25/11/2026): do dia 15 em diante, quando o servidor tem FATO FORTE (a queda concentrada num
   par ou a maior falta relevante), o sinal «Fechamento do mês: …» ocupa a linha e o clique abre a janela «Fechamento do
   mês». A frase vem pronta de `GET /fechamento/sinal` (nada é escrito aqui); sem sinal, a linha é a de sempre. O sinal é
   DADO do servidor, não fala da IRIS: com ele a linha troca o selo «IRIS» pelo ícone do mês (fingir IA com frase pronta é
   proibido na casa), e o que a IRIS descobriu continua a um clique no contador.
   ============================================================ */

/** O sinal do Fechamento do mês (mesmo cache da janela no servidor; recarrega a cada 10 min, como o resto da faixa). */
function useSinalDoFechamento(enabled: boolean) {
  return useQuery({
    /* `enabled=false` quando o grupo não vê Estatísticos (a casa do Fechamento): a consulta nem sai (sem 403). */
    enabled,
    queryKey: ["fechamento", "sinal"],
    queryFn: async (): Promise<SinalDoFechamento | null> =>
      ((await api.get("/fechamento/sinal")).data as RespostaSinalDoFechamento).data ?? null,
    staleTime: 10 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    /* sem sinal (erro ou fora do período) a linha volta a ser a de sempre — nunca quebra a home */
    retry: false,
  });
}

type Tom = "risk" | "attention" | "iris" | "muted";

const COR: Record<Tom, string> = {
  risk: "border-risk/30 bg-risk/[0.08] text-risk",
  attention: "border-attention/30 bg-attention/[0.08] text-attention",
  iris: "border-iris/30 bg-iris/[0.08] text-iris",
  muted: "border-hair bg-white/[0.03] text-muted-foreground",
};

function Chip({
  icon: Icon,
  tom,
  valor,
  rotulo,
  title,
  onClick,
  carregando,
}: {
  icon: React.ComponentType<{ className?: string }>;
  tom: Tom;
  valor: string;
  rotulo: string;
  title?: string;
  onClick?: () => void;
  carregando?: boolean;
}) {
  const conteudo = (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {carregando ? (
        <span className="h-3 w-14 animate-pulse rounded bg-white/10" />
      ) : (
        <>
          <span className="font-mono font-semibold tabular-nums">{valor}</span>
          <span className="truncate text-foreground/70">{rotulo}</span>
        </>
      )}
    </>
  );
  const cls = `flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[12px] ${COR[tom]}`;
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`${cls} transition-colors hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris`}
    >
      {conteudo}
    </button>
  ) : (
    <div title={title} className={cls}>
      {conteudo}
    </div>
  );
}

export function FaixaDoDia() {
  const { openWindow } = useMdi();
  /* Check-list dos cadastros (04/12/2026): a IRIS avisa sem esperar a pergunta — só quando falta algo ESSENCIAL. */
  const prontidao = useProntidao();
  const essencial = prontidao.data?.resumo.essencial;
  const cadastrosAFazer = essencial ? essencial.total - essencial.completos : 0;
  const user = useAuthStore((s) => s.user);
  const bi = podeUsarBi(user);
  const verPedidos = podeVerTela(user, "pedidos");
  const verEstatisticas = podeVerTela(user, "estatisticas");

  const iris = useIrisDescobriu(bi);
  const verPortal = verPedidos && portalLojistaLigadoNaEmpresa(user);
  const portal = usePedidosPortal(verPortal);
  const cotacoes = useCotacoesAbertas(verPedidos);
  const hoje = usePedidosHoje(verPedidos);
  const agenda = useAgendaResumo();
  const { itensHoje: promessas } = usePromessasHoje();
  const fechamento = useSinalDoFechamento(verEstatisticas);
  const sinalDoMes = fechamento.data ?? null;

  // O painel completo ("IRIS descobriu": as histórias inteiras) abre POR CIMA da tela — não ocupa altura da home.
  const [aberto, setAberto] = React.useState(false);
  const raiz = React.useRef<HTMLElement>(null);
  const fechar = React.useCallback(() => setAberto(false), []);
  useDismiss(raiz, aberto, fechar);

  const narrativas = iris.data?.narrativas ?? [];
  const sinal = iris.data?.fallback ? null : (narrativas[0] ?? null);

  const portalQtd = portal.data?.total ?? 0;
  const portalItens = portal.data?.itens ?? [];
  const portalValor = portalItens.reduce((s, p) => s + num(p.ped_totliq), 0);

  const tarefas = (agenda.data?.tarefas_hoje ?? 0) + promessas.length;
  const transmitidos = hoje.data?.total_pedidos ?? 0;
  const aniversarios = agenda.data?.aniversarios_hoje ?? [];

  return (
    <section
      ref={raiz}
      aria-label="O seu dia"
      className="glass relative flex h-11 items-center gap-3 rounded-lg px-3"
    >
      {sinalDoMes ? (
        <>
          {/* F5: o sinal do Fechamento do mês (frase do servidor) — o clique abre a janela */}
          <button
            type="button"
            data-sinal="fechamento"
            onClick={() => openWindow("fechamento")}
            className="group flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
            title={`${sinalDoMes.detalhe} — abre o Fechamento do mês`}
          >
            <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-attention/15 text-attention">
              <Target className="h-3 w-3" aria-hidden />
            </span>
            <span className="truncate text-[12.5px] text-foreground/90 group-hover:text-foreground">
              {sinalDoMes.texto}
            </span>
          </button>
          {bi && narrativas.length > 0 ? (
            <button
              type="button"
              onClick={() => setAberto((v) => !v)}
              aria-expanded={aberto}
              title="Ver o que a IRIS descobriu hoje"
              className="flex shrink-0 items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[12px] text-muted-foreground transition-colors hover:bg-white/[0.1] focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
            >
              <Sparkles className="h-3 w-3 text-iris" aria-hidden />
              <span className="font-mono tabular-nums">+{narrativas.length}</span>
            </button>
          ) : null}
        </>
      ) : !iaLigada(user) ? (
        <div className="flex-1" />
      ) : (
        /* O sinal mais crítico da IRIS (o resto fica na conversa) */
        <button
          type="button"
          onClick={() => (bi ? setAberto((v) => !v) : abrirIris())}
          aria-expanded={bi ? aberto : undefined}
          className="group flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
          title={bi ? "Ver tudo o que a IRIS descobriu hoje" : "Conversar com a IRIS"}
        >
          <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-iris/15 text-iris">
            <Sparkles className="h-3 w-3" aria-hidden />
          </span>
          <span className="shrink-0 text-[12px] font-semibold uppercase tracking-wider text-iris">
            IRIS
          </span>
          <span className="truncate text-[12.5px] text-foreground/90 group-hover:text-foreground">
            {!bi
              ? "A IRIS lê a sua carteira todos os dias. Recurso do plano BI."
              : iris.isLoading
                ? "Olhando a sua carteira…"
                : sinal
                  ? sinal.historia
                  : "Nada digno de nota hoje — tudo sob controle na sua carteira."}
          </span>
          {bi && narrativas.length > 1 ? (
            <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[12px] tabular-nums text-muted-foreground">
              +{narrativas.length - 1}
            </span>
          ) : null}
        </button>
      )}

      {aberto && bi ? (
        <div
          role="region"
          aria-label="O que a IRIS descobriu"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[calc(100vh-160px)] overflow-auto rounded-xl border border-white/15 shadow-2xl"
          style={{ backgroundColor: "oklch(0.15 0.015 220)" }}
        >
          <IrisDescobriuSection />
        </div>
      ) : null}

      <div className="flex shrink-0 items-center gap-2">
        {verPortal ? (
          <Chip
            icon={Inbox}
            tom={portalQtd > 0 ? "risk" : "muted"}
            valor={String(portalQtd)}
            rotulo={portalQtd === 1 ? "pedido do portal" : "pedidos do portal"}
            carregando={portal.isLoading}
            title={
              portalQtd > 0
                ? `${money(portalValor)} aguardando você transmitir: ${portalItens
                    .slice(0, 5)
                    .map((p) => p.ped_pedido)
                    .join(", ")}`
                : "Nenhum pedido do portal aguardando você"
            }
            onClick={() => openWindow("pedidos", { ctx: { situacao: "J" } })}
          />
        ) : null}
        {verPedidos ? (
          <Chip
            icon={FileText}
            tom={(cotacoes.data?.total ?? 0) > 0 ? "attention" : "muted"}
            valor={String(cotacoes.data?.total ?? 0)}
            rotulo={`cotações · ${moneyCompact(cotacoes.data?.valor ?? 0)}${cotacoes.data?.parcial ? "+" : ""}`}
            carregando={cotacoes.isLoading}
            title="Cotações em aberto, as mais velhas primeiro — abre o relatório completo"
            onClick={() => openWindow("rel-cotacoes-pendentes")}
          />
        ) : null}
        <Chip
          icon={CalendarDays}
          tom={(agenda.data?.atrasadas ?? 0) > 0 ? "risk" : tarefas > 0 ? "attention" : "muted"}
          valor={String(tarefas)}
          rotulo="na agenda hoje"
          carregando={agenda.isLoading}
          title={[
            "Tarefas e promessas de hoje — abre a Agenda",
            (agenda.data?.atrasadas ?? 0) > 0 ? `${agenda.data?.atrasadas} atrasada(s)` : null,
            agenda.data?.proximo_compromisso
              ? `Próximo: ${agenda.data.proximo_compromisso.titulo}${agenda.data.proximo_compromisso.hora_inicio ? ` às ${agenda.data.proximo_compromisso.hora_inicio.slice(0, 5)}` : ""}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          onClick={() => openWindow("agenda")}
        />
        {/* Raspa R1 (30/11/2026): os aniversariantes de HOJE que o `/agenda/resumo` já trazia e a home não mostrava (no V1
            ficavam no card «Aniversariantes» da home). Só aparece quando há alguém — chip de zero não decide nada. O
            clique abre «Aniversariantes por período» (com Excel). Às segundas o SERVIDOR inclui o fim de semana; a faixa
            não olha o calendário (regra do arquivo: quem decide a data é o servidor). */}
        {aniversarios.length > 0 ? (
          <Chip
            icon={Cake}
            tom="iris"
            valor={String(aniversarios.length)}
            rotulo={aniversarios.length === 1 ? "aniversário hoje" : "aniversários hoje"}
            title={`${aniversarios
              .slice(0, 6)
              .map((a) => `${a.con_nome} (${a.empresa})`)
              .join(
                ", ",
              )} (às segundas, inclui sábado e domingo) — abre os aniversariantes do período`}
            onClick={() => openWindow("aniversariantes")}
          />
        ) : null}
        {/* Check-list dos cadastros (04/12/2026): só aparece quando um item ESSENCIAL está incompleto (chip de zero não
            decide nada). O clique abre o check-list, com o que falta e onde resolver. */}
        {cadastrosAFazer > 0 ? (
          <Chip
            icon={ListChecks}
            tom="attention"
            valor={String(cadastrosAFazer)}
            /* rótulo curto: a faixa é de UMA linha e a frase da IRIS à esquerda é o sinal principal (medido em 1366×768) */
            rotulo="no check-list"
            title={`${prontidao
              .data!.itens.filter(
                (i) => i.nivel === "essencial" && (i.estado === "parcial" || i.estado === "vazio"),
              )
              .map((i) => `${i.titulo}: faltam ${i.falta.toLocaleString("pt-BR")}`)
              .join(
                " · ",
              )} — itens essenciais do cadastro a completar; abre o check-list dos cadastros`}
            onClick={() => openWindow("checklist-cadastros")}
          />
        ) : null}
        {verPedidos ? (
          <Chip
            icon={Truck}
            tom={transmitidos > 0 ? "iris" : "muted"}
            valor={String(transmitidos)}
            rotulo={
              transmitidos > 0
                ? `transmitidos · ${moneyCompact(hoje.data?.total_faturamento ?? 0)}`
                : "transmitidos hoje"
            }
            carregando={hoje.isLoading}
          />
        ) : null}
      </div>
    </section>
  );
}
