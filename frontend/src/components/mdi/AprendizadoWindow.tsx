/**
 * CENTRO DE APRENDIZADO — podcasts, manual e o caminho para a IRIS.
 *
 * ── As duas decisões desta rodada (Hamilton, 2026-08-30) ──────────────────
 * **Sem chat próprio.** O V1 tinha um "Pergunte à IRIS" aqui dentro, que
 * injetava o manual cru no prompt e chamava o Claude por conta própria. O V2
 * já tem a IRIS nativa (Ctrl+K, corpus + tools) — duas IRIS com memórias
 * diferentes é a receita para o REP ouvir duas respostas e não saber qual
 * vale. A tela aponta para a que existe.
 *
 * **Conteúdo hardcoded**, como no V1. Muda uma vez por ano; tabela nova para
 * isso seria DDL para conteúdo editorial. Mas com uma correção: os contadores
 * SOMAM a lista de verdade — o V1 escrevia "17 capítulos" à mão e hoje são
 * 19, um desencontro que nasceu no primeiro capítulo acrescentado.
 *
 * ── O que fica pendente, e é decisão de fora ──────────────────────────────
 * O manual do V1 (`docs/manual-repone.md`, 2.307 linhas) foi copiado para
 * `corpus/referencia/manual-repone-v1.md`. Para a IRIS de fato responder
 * sobre ele, precisa entrar no `knowledge/` do corpus canônico
 * (`T:\IRIS Global\softham-corpus\`) — o backend lê de lá, não do repo.
 * Enquanto isso não acontece, o botão abre o arquivo, não a IRIS.
 */
import * as React from "react";
import { GraduationCap, Play, BookOpen, Sparkles, Clock } from "lucide-react";
import { useMdi } from "@/lib/mdi";
import { iaLigada, useAuthStore } from "@/stores/useAuthStore";
import { abrirIris } from "@/lib/irisAbrir";

type Capitulo = { time: string; title: string };
type Podcast = {
  id: string;
  titulo: string;
  descricao: string;
  url: string;
  capitulos: Capitulo[];
};

/* Copiado verbatim de `CentroAprendizadoPage.tsx` do V1 (linhas 31–57).
   As duas URLs foram conferidas no ar antes de portar: HTTP 200 nas duas. */
const PODCASTS: Podcast[] = [
  {
    id: "geral",
    titulo: "Visão geral do sistema",
    descricao: "O tour completo, do primeiro pedido à inteligência de vendas.",
    url: "https://softham.com.br/repone/repone-treinamento.mp3",
    capitulos: [
      { time: "00:00", title: "Introdução ao SalesMasters" },
      { time: "02:30", title: "Fazendo seu primeiro pedido" },
      { time: "06:00", title: "Gestão de clientes" },
      { time: "09:30", title: "Painel de BI e análise" },
      { time: "14:00", title: "CRM e agenda de visitas" },
      { time: "18:30", title: "Campanhas e metas" },
      { time: "22:00", title: "IRIS — Inteligência Artificial" },
    ],
  },
  {
    id: "pedidos",
    titulo: "Pedidos, do início ao fim",
    descricao: "O ciclo inteiro: o que preparar, como digitar, descontos, status e importação.",
    url: "https://softham.com.br/repone/podcast-pedidos.m4a",
    capitulos: [
      { time: "00:00", title: "O papel do representante no ciclo comercial" },
      { time: "03:00", title: "O que precisa estar pronto antes do pedido" },
      { time: "07:00", title: "Estrutura: F1, F3, F4 e F5" },
      { time: "12:00", title: "Criando um pedido — passo a passo" },
      { time: "17:00", title: "Como os descontos funcionam na prática" },
      { time: "22:00", title: "Os 8 status e o que cada um significa" },
      { time: "26:00", title: "Importação em lote: XLS, TXT, XML e Magic Load" },
      { time: "32:00", title: "Smart Order — pedido inteligente por histórico" },
      { time: "36:00", title: "Carrinho em Lote — vários clientes de uma vez" },
      { time: "41:00", title: "Baixa via XML — fechando o ciclo de faturamento" },
      { time: "46:00", title: "Erros comuns e como evitá-los" },
      { time: "50:00", title: "Boas práticas do representante profissional" },
    ],
  },
];

/** `"12:30"` → 750 segundos. O clique no capítulo pula o áudio para lá. */
function paraSegundos(t: string): number {
  const [m, s] = t.split(":").map(Number);
  return (m || 0) * 60 + (s || 0);
}

export function AprendizadoWindow() {
  const comIris = useAuthStore((st) => iaLigada(st.user));
  const { openWindow } = useMdi();
  const [aberto, setAberto] = React.useState<string>(PODCASTS[0].id);
  /* Um `ref` por podcast: clicar num capítulo precisa alcançar O áudio
     daquele card, não o primeiro da página. */
  const audios = React.useRef<Record<string, HTMLAudioElement | null>>({});

  /* Contados, NUNCA escritos à mão. O V1 dizia "17 capítulos" num texto fixo
     e hoje são 19 — o número parou de bater no dia em que alguém acrescentou
     um capítulo e não lembrou do hero. */
  const totalCapitulos = PODCASTS.reduce((s, p) => s + p.capitulos.length, 0);

  const irPara = (podcastId: string, tempo: string) => {
    const el = audios.current[podcastId];
    if (!el) return;
    el.currentTime = paraSegundos(tempo);
    void el.play();
  };

  return (
    <div className="flex h-full flex-col overflow-auto">
      {/* Hero */}
      <div className="relative overflow-hidden border-b border-hair">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[url('/iris-teacher.webp')] bg-cover bg-right opacity-40"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-background via-background/90 to-background/40"
        />
        <div className="relative z-[1] px-6 py-7">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-iris/15 ring-1 ring-inset ring-iris/25">
              <GraduationCap className="h-3.5 w-3.5 text-iris" aria-hidden />
            </div>
            <h2 className="text-[17px] font-semibold">Centro de Aprendizado</h2>
          </div>
          <p className="mt-2 max-w-lg text-[13px] text-muted-foreground">
            Como usar o sistema, contado por quem o construiu. Ouça no carro, entre uma visita e
            outra.
          </p>
          <p className="mt-3 font-mono text-[12px] text-muted-foreground">
            {PODCASTS.length} podcast{PODCASTS.length === 1 ? "" : "s"} · {totalCapitulos} capítulos
          </p>
        </div>
      </div>

      <div className="space-y-4 p-5">
        {PODCASTS.map((p) => {
          const expandido = aberto === p.id;
          return (
            <div key={p.id} className="glass rounded-xl">
              <button
                type="button"
                onClick={() => setAberto(expandido ? "" : p.id)}
                className="flex w-full items-center gap-3 px-5 py-4 text-left"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-iris/12 text-iris">
                  <Play className="h-3.5 w-3.5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[13.5px] font-semibold">{p.titulo}</h3>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">{p.descricao}</p>
                </div>
                <span className="shrink-0 font-mono text-[12px] text-muted-foreground">
                  {p.capitulos.length} cap.
                </span>
              </button>

              <div className="px-5 pb-4">
                <audio
                  ref={(el) => {
                    audios.current[p.id] = el;
                  }}
                  src={p.url}
                  controls
                  preload="none"
                  className="w-full"
                >
                  {/* O fallback importa: se o arquivo sair do ar, o REP vê o
                      link em vez de um player mudo. */}
                  <a href={p.url}>Baixar o áudio</a>
                </audio>

                {expandido && (
                  <ul className="mt-3 space-y-0.5">
                    {p.capitulos.map((c) => (
                      <li key={c.time}>
                        <button
                          type="button"
                          onClick={() => irPara(p.id, c.time)}
                          className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-[12.5px] transition hover:bg-white/[0.05]"
                        >
                          <span className="flex shrink-0 items-center gap-1 font-mono text-[12px] text-muted-foreground">
                            <Clock className="h-3 w-3" aria-hidden />
                            {c.time}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{c.title}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}

        {/* Manual e IRIS — os dois caminhos de texto. */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="glass flex flex-col rounded-xl p-5">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-muted-foreground" aria-hidden />
              <h3 className="text-[13.5px] font-semibold">Manual do sistema</h3>
            </div>
            <p className="mt-1.5 flex-1 text-[12px] leading-relaxed text-muted-foreground">
              A referência escrita, tela por tela — para consultar quando a dúvida é específica.
            </p>
            <a
              href="/manual-repone.md"
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex min-h-9 w-fit items-center gap-2 rounded-md border border-white/15 px-3 text-[13px] transition hover:bg-white/[0.06]"
            >
              Abrir o manual ↗
            </a>
          </div>

          {/* Em vez de um segundo chat: o caminho para a IRIS que já existe. */}
          {comIris && (
            <div className="glass flex flex-col rounded-xl p-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-iris" aria-hidden />
                <h3 className="text-[13.5px] font-semibold">Pergunte à IRIS</h3>
              </div>
              <p className="mt-1.5 flex-1 text-[12px] leading-relaxed text-muted-foreground">
                Dúvida sobre o sistema ou sobre a sua carteira? A IRIS responde as duas — e ela já
                conhece os seus dados.
              </p>
              <button
                type="button"
                onClick={abrirIris}
                className="mt-3 inline-flex min-h-9 w-fit items-center gap-2 rounded-md bg-iris px-4 text-[13px] font-semibold text-background transition hover:brightness-110"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Abrir a IRIS
                <span className="ml-1 rounded bg-background/20 px-1.5 py-0.5 font-mono text-[12px]">
                  Ctrl+K
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
