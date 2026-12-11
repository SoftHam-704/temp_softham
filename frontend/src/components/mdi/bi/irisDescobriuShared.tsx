import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Sparkles,
  Target,
  TrendingDown,
  Clock,
  Trophy,
  Lightbulb,
  CheckCircle2,
  ArrowUpRight,
} from "lucide-react";
import { api } from "@/lib/api";
import { useMdi, type WindowKey } from "@/lib/mdi";
import { prefersReducedMotion } from "@/lib/utils";
import { useAuthStore, podeUsarBi } from "@/stores/useAuthStore";
import { num } from "../CrmWindow";
import { moneyCompact } from "./radarVendasShared";
import { BiLockedCard } from "./homeVitaisShared";

/* ============================================================
   irisDescobriuShared — "IRIS descobriu" (Estação 04, Fase 3): o CÉREBRO já
   existe no backend V2-nativo (bi.controller.ts, 5 detectores determinísticos
   + iris-llm.ts, um LLM de verdade que CURA e REDIGE 2-3 micro-histórias por
   dia — nunca template, ver `bi-projetos/iris-descobriu-brief.md`). Este
   arquivo só dá corpo a isso na tela: tipos + o hook de dado + as peças
   visuais da seção (hero de histórias, loading vivo, silêncio honesto).

   Contrato CONGELADO: GET /bi/iris-descobriu/narrar → {success, fallback,
   gerado_em, narrativas[]}. Latência ~8s (é o LLM pensando) — por isso
   staleTime alto (não recarrega a cada foco de janela) e retry:false (se o
   V2-nativo cair, a UI mostra "não consegui consultar agora", nunca trava).
   ============================================================ */

export type SinalTipo =
  | "marca_largada_semana"
  | "rede_sangrando"
  | "relogio_vencido"
  | "recorde_concentracao"
  | "coach_dado";

export type NarrativaEntidade = {
  tipo: "rede" | "cliente" | "carteira";
  id: string | number;
  nome: string;
  cidade?: string | null;
  uf?: string | null;
};

export type NarrativaIris = {
  id: string;
  tipo: SinalTipo;
  historia: string;
  acao_label: string;
  ferramenta: string;
  valor_rs?: number;
  entidade: NarrativaEntidade;
};

export type IrisDescobriuNarrarResp = {
  success: boolean;
  fallback: boolean;
  gerado_em: string;
  narrativas: NarrativaIris[];
};

/**
 * O CICLO da vigília — 10 minutos.
 *
 * ── O que mudou, e por quê (Hamilton, 2026-08-29) ─────────────────────────
 * *"verificar se as informações estão sendo exibidas em tempo real mesmo"* —
 * **não estavam.** O selo dizia AO VIVO, mas a consulta tinha `staleTime` de
 * 10 min, `refetchOnWindowFocus: false` e **nenhum `refetchInterval`**: ela
 * buscava uma vez e ficava parada até alguém recarregar a página. Um REP com
 * o Portal aberto a manhã inteira via a leitura das 8h às 11h.
 *
 * Agora o `refetchInterval` fecha o ciclo de fato — a promessa do selo passa
 * a ser verdade.
 *
 * ── Por que 10 min, e não 30s ─────────────────────────────────────────────
 * Cada consulta acorda o Haiku (~8s) e não há cache no servidor: um intervalo
 * curto multiplicaria custo de LLM por nada. E o dado embaixo NÃO muda em
 * segundos — o caldeirão mede esfriamento de carteira em DIAS ("parado há 326
 * dias", "cliente cruzou os 45 dias"). Atualizar de minuto em minuto uma coisa
 * que se move em dias é teatro caro.
 *
 * Dez minutos é o mesmo número do `staleTime` de propósito: o ciclo do relógio
 * e a validade do dado passam a ser a MESMA coisa, em vez de dois números que
 * divergem sem ninguém notar.
 *
 * `refetchIntervalInBackground: false` — aba escondida não gasta LLM. Ao
 * voltar, o React Query dispara na hora se o prazo já venceu.
 */
const CICLO_MS = 10 * 60 * 1000;

export function useIrisDescobriu(enabled: boolean) {
  return useQuery({
    queryKey: ["bi", "iris-descobriu", "narrar"],
    queryFn: async (): Promise<IrisDescobriuNarrarResp> => {
      const { data } = await api.get("/bi/iris-descobriu/narrar");
      return data as IrisDescobriuNarrarResp;
    },
    enabled,
    staleTime: CICLO_MS,
    gcTime: 30 * 60 * 1000,
    refetchInterval: CICLO_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    /* retry:false — se falhar, a seção mostra o silêncio honesto (nunca fica
       girando pra sempre nem quebra a home). O ciclo tenta de novo em 10 min. */
    retry: false,
  });
}

const TIPO_VISUAL: Record<
  SinalTipo,
  { icon: React.ComponentType<{ className?: string }>; toneClass: string; bgClass: string }
> = {
  marca_largada_semana: { icon: Target, toneClass: "text-risk", bgClass: "bg-risk/12" },
  rede_sangrando: { icon: TrendingDown, toneClass: "text-risk", bgClass: "bg-risk/12" },
  relogio_vencido: { icon: Clock, toneClass: "text-attention", bgClass: "bg-attention/12" },
  recorde_concentracao: { icon: Trophy, toneClass: "text-iris", bgClass: "bg-iris/12" },
  coach_dado: { icon: Lightbulb, toneClass: "text-foreground", bgClass: "bg-petrol/25" },
};

/** A cor do "glass grow" de cada card segue a MESMA identidade do ícone
    (nunca uma cor nova/arbitrária) — token OKLCH da casa, referenciado
    como CSS var (nunca hex): risco=vermelho, atenção=âmbar,
    recorde=verde-IRIS, coach=petróleo neutro. */
const TONE_GLOW_VAR: Record<SinalTipo, string> = {
  marca_largada_semana: "var(--color-risk)",
  rede_sangrando: "var(--color-risk)",
  relogio_vencido: "var(--color-attention)",
  recorde_concentracao: "var(--color-iris)",
  coach_dado: "var(--color-petrol)",
};

/** A ferramenta é texto LIVRE (a IRIS escolhe a palavra, não um enum) — casa
    por palavra-chave com as janelas MDI que já existem. Sem match, cai pro
    CRM (o hub de ação de carteira — nunca um CTA morto, Rito do Módulo). */
export function janelaDaFerramenta(ferramenta: string): WindowKey {
  const f = ferramenta.toLowerCase();
  if (f.includes("radar")) return "bi-radar-vendas";
  if (f.includes("catálogo") || f.includes("catalogo")) return "catalogo";
  if (f.includes("tabela") || f.includes("preço") || f.includes("preco")) return "tabela-precos";
  if (f.includes("agenda")) return "agenda";
  return "crm";
}

/* ============================================================
   IrisDescobriuHeader — a IRIS "DE PLANTÃO". A faixa não é um selo parado:
   é presença que varre a carteira o tempo todo. Quatro vidas juntas —
   ① aura do ícone respira · ② ponto AO VIVO com ping de radar · ③ facho
   verde varre a faixa (a impressão de que ela está LENDO a linha) · ④ a
   legenda ROTA entre o que a IRIS de fato vigia agora (cada frase = um
   detector real do caldeirão, honesto — não enfeite). Banner de contexto
   gerado pela banana/Gemini. Tudo transform/opacity, curva da casa, e
   DESLIGA em prefers-reduced-motion (vira a legenda-mãe estática).
   routes/index.tsx só renderiza <IrisDescobriuHeader/> + <...Section/>.
   ============================================================ */
export function IrisDescobriuHeader() {
  const reduced = prefersReducedMotion();
  return (
    <div className="relative overflow-hidden border-b border-hair">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[url('/iris-descobriu-banner.webp')] bg-cover bg-center opacity-70"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/30"
      />
      {/* ③ o facho que varre a faixa — a IRIS "lendo" a linha (só transform) */}
      {!reduced && (
        <div
          aria-hidden
          className="anim-iris-scan pointer-events-none absolute inset-y-0 left-0 z-[1] w-1/4"
          style={{
            background:
              "linear-gradient(90deg, transparent, color-mix(in oklab, var(--color-iris) 20%, transparent), transparent)",
          }}
        />
      )}
      <div className="relative z-[2] flex items-center justify-between px-6 py-5">
        <div className="flex items-center gap-3">
          {/* ① O ROSTO da IRIS, com a aura que respira (ela está LIGADA).
              Era um ícone `Sparkles` genérico — o mesmo que qualquer seção de
              IA usa. Aqui quem fala é ELA, em primeira pessoa ("é meu maior
              motor", "preciso saber qual é a história"), e o rosto que assina
              essas frases é o do chat: o REP reconhece de quem é a voz sem ler
              o título (Hamilton, 2026-08-29).

              ── A imagem, e por que ela deixou de ser cópia do SDK ──────────
              A 1ª versão extraía o avatar do bundle do `@softham/iris-ui` (um
              data-URI de 1024×1024). Funcionava e era DÍVIDA: no dia em que o
              SDK trocasse o rosto, a nossa cópia ficaria para trás em silêncio
              — cheguei a escrever um script só para detectar isso.

              Hamilton resolveu melhor, entregando a arte canônica: a IRIS já
              vem DENTRO do círculo, com o anel ciano sobre fundo escuro. Não
              precisa de canal alfa — recortada em círculo, o fundo funde com
              o card. Menos peça para envelhecer. */}
          <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full">
            {!reduced && (
              <span
                aria-hidden
                className="anim-iris-breathe absolute inset-0 z-[1] rounded-full bg-iris/20"
              />
            )}
            <img
              src="/iris-avatar.png"
              alt=""
              aria-hidden
              width={32}
              height={32}
              /* `loading="eager"`: é a assinatura do bloco, não pode piscar
                 depois do texto já estar na tela. */
              loading="eager"
              decoding="async"
              className="relative z-0 h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[14px] font-semibold">IRIS descobriu</h3>
              <span className="flex items-center gap-1.5 rounded-full bg-iris/15 px-2 py-0.5 text-[9.5px] font-medium uppercase tracking-wider text-iris">
                {/* ② ponto AO VIVO com ping de radar */}
                <span className="relative flex h-1.5 w-1.5 items-center justify-center">
                  {!reduced && (
                    <span
                      aria-hidden
                      className="anim-iris-ping absolute inline-flex h-full w-full rounded-full bg-iris"
                    />
                  )}
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-iris" />
                </span>
                ao vivo
              </span>
            </div>
            <IrisScanStatus reduced={reduced} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** ④ As frases da vigília — cada uma é um DETECTOR REAL do caldeirão
    (bi.controller.ts): varredura de esfriamento, marcas largadas, relógio de
    recompra, comparação com histórico. Presente contínuo = ela está fazendo
    AGORA. Honesto: não afirma um resultado, descreve o que ela vasculha. */
const SCAN_FRASES = [
  "Varrendo sua carteira em busca de quem esfriou…",
  "Cruzando marcas largadas na mesma semana…",
  "Medindo o relógio de recompra dos seus clientes…",
  "Comparando este mês com o seu histórico…",
  "Vigiando os padrões que fogem do olho…",
];

function IrisScanStatus({ reduced }: { reduced: boolean }) {
  const [i, setI] = React.useState(0);
  const [visivel, setVisivel] = React.useState(true);

  React.useEffect(() => {
    if (reduced) return;
    let troca: ReturnType<typeof setTimeout>;
    const ciclo = setInterval(() => {
      setVisivel(false); // esvai a frase atual
      troca = setTimeout(() => {
        setI((p) => (p + 1) % SCAN_FRASES.length);
        setVisivel(true); // entra a próxima
      }, 320);
    }, 3800);
    return () => {
      clearInterval(ciclo);
      clearTimeout(troca);
    };
  }, [reduced]);

  // Reduced-motion (e leitores de tela): a legenda-mãe, parada e clara.
  if (reduced) {
    return (
      <p className="text-[11px] text-muted-foreground">
        O que você não estava vendo na sua própria carteira.
      </p>
    );
  }

  return (
    <>
      <span className="sr-only">
        A IRIS analisa sua carteira continuamente em busca do que você não está vendo.
      </span>
      <p aria-hidden className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span
          className="anim-iris-scan-dot inline-block h-1 w-1 shrink-0 rounded-full bg-iris/70"
          aria-hidden
        />
        <span
          className="truncate transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
          style={{
            opacity: visivel ? 1 : 0,
            transform: visivel ? "translateY(0)" : "translateY(3px)",
          }}
        >
          {SCAN_FRASES[i]}
        </span>
      </p>
    </>
  );
}

/* ============================================================
   IrisDescobriuSection — o LAR único desta seção no Portal Home
   (routes/index.tsx importa só isto). Gate embutido (mesmo padrão de
   RadarVendasHomeCard): sem BI, convite honesto — nunca história fabricada.
   ============================================================ */
export function IrisDescobriuSection() {
  const user = useAuthStore((s) => s.user);
  if (!podeUsarBi(user)) {
    return (
      <div className="p-5">
        <BiLockedCard
          icon={Sparkles}
          title="IRIS descobriu"
          desc="A IRIS lê sua carteira inteira todos os dias e conta o que você não está vendo — quem sumiu, quem está sangrando, quem merece uma ligação hoje. Recurso do plano BI."
        />
      </div>
    );
  }
  return <IrisDescobriuHeroReal />;
}

function IrisDescobriuHeroReal() {
  const { openWindow } = useMdi();
  const { data, isLoading, isError } = useIrisDescobriu(true);

  if (isLoading) return <IrisPensando />;

  const narrativas = data?.narrativas ?? [];
  const fallback = data?.fallback ?? false;

  if (isError || fallback || narrativas.length === 0) {
    return <IrisSilencio motivo={isError ? "erro" : "vazio"} />;
  }

  return (
    <div className="grid grid-cols-1 gap-3 p-5 md:grid-cols-3">
      {narrativas.slice(0, 3).map((n) => (
        <IrisHistoriaCard
          key={n.id}
          n={n}
          onAbrirFerramenta={() => openWindow(janelaDaFerramenta(n.ferramenta))}
        />
      ))}
    </div>
  );
}

/* IrisHistoriaCard — pele "glass grow" (Estação 04, refino pedido por
   Hamilton em cima do padrão do sandbox `/particles-demo` +
   `components/ui/glass-glow-card.tsx`, adotado NA MEDIDA: fica o miolo do
   efeito — base de vidro opaca (contraste forte, resolve o "branco no
   cinza") + o foco de luz que segue o cursor —, mas SEM as 2500 esferas
   de canvas 3D (custo de rAF por card não se paga em 3 cards de leitura;
   "prefira só o LOOK do glass"). O glow aqui é MAIS destacado que na
   demo (raio maior, opacidade maior, sempre com um traço de identidade
   em repouso) — pedido explícito. */
function IrisHistoriaCard({
  n,
  onAbrirFerramenta,
}: {
  n: NarrativaIris;
  onAbrirFerramenta: () => void;
}) {
  const visual = TIPO_VISUAL[n.tipo] ?? TIPO_VISUAL.coach_dado;
  const Icon = visual.icon;
  const valor = num(n.valor_rs);
  const local =
    n.entidade.cidade || n.entidade.uf
      ? `${n.entidade.cidade ?? ""}${n.entidade.cidade && n.entidade.uf ? "/" : ""}${n.entidade.uf ?? ""}`
      : null;
  const toneVar = TONE_GLOW_VAR[n.tipo] ?? TONE_GLOW_VAR.coach_dado;
  const reduced = prefersReducedMotion();

  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = React.useState({ x: 0, y: 0 });
  const [hover, setHover] = React.useState(false);

  const trackPointer = (clientX: number, clientY: number) => {
    if (reduced || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setCoords({ x: clientX - rect.left, y: clientY - rect.top });
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={(e) => trackPointer(e.clientX, e.clientY)}
      onTouchMove={(e) => {
        if (e.touches.length) trackPointer(e.touches[0].clientX, e.touches[0].clientY);
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onTouchStart={() => setHover(true)}
      onTouchEnd={() => setHover(false)}
      className={`glass-strong group relative flex flex-col overflow-hidden rounded-xl border border-white/10 p-4 transition-[transform,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
        reduced
          ? ""
          : "hover:z-10 hover:-translate-y-0.5 hover:scale-[1.02] hover:border-white/25 hover:shadow-[0_24px_54px_-18px_rgba(0,0,0,0.7)]"
      }`}
    >
      {/* Traço de identidade em repouso — o vidro já respira sem precisar de hover */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background: `radial-gradient(130% 85% at 50% -12%, color-mix(in oklab, ${toneVar} 18%, transparent), transparent 62%)`,
        }}
      />

      {/* Glass grow — foco de luz que segue o cursor (mais destacado que a demo) */}
      {!reduced && (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-px z-0 transition-opacity duration-300"
            style={{
              opacity: hover ? 1 : 0,
              background: `radial-gradient(420px circle at ${coords.x}px ${coords.y}px, color-mix(in oklab, ${toneVar} 32%, transparent), transparent 78%)`,
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-px z-10 rounded-xl transition-opacity duration-300"
            style={{
              opacity: hover ? 1 : 0,
              border: "1px solid transparent",
              background: `radial-gradient(190px circle at ${coords.x}px ${coords.y}px, color-mix(in oklab, ${toneVar} 60%, transparent), transparent 80%)`,
              WebkitMaskImage:
                "linear-gradient(black, black) content-box, linear-gradient(black, black)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
            }}
          />
        </>
      )}

      <div className="relative z-20 flex flex-1 flex-col">
        <div className="flex items-center gap-2">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${visual.bgClass} ${visual.toneClass}`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-display block truncate text-[13.5px] leading-tight text-foreground">
              {n.entidade.nome}
            </span>
            {local && <span className="text-[10px] text-muted-foreground">{local}</span>}
          </div>
          {valor > 0 && (
            <span className="shrink-0 font-mono text-[12.5px] font-semibold text-iris">
              {moneyCompact(valor)}
            </span>
          )}
        </div>

        <p className="mt-3 flex-1 text-[12.5px] leading-relaxed text-foreground/95">{n.historia}</p>

        <button
          type="button"
          onClick={onAbrirFerramenta}
          className="mt-3.5 flex cursor-pointer items-center justify-between gap-2 rounded-md border border-hair bg-white/[0.05] px-3 py-2 text-left transition hover:bg-white/[0.1]"
        >
          <span className="truncate text-[12px] font-medium text-foreground">{n.acao_label}</span>
          <span className="flex shrink-0 items-center gap-1 rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {n.ferramenta}
            <ArrowUpRight className="h-3 w-3" aria-hidden />
          </span>
        </button>
      </div>
    </div>
  );
}

/** ~8s de espera (o LLM redigindo) — nunca a seção vazia/travada: o ícone da
    IRIS pulsa (mesmo `animate-pulse` já usado nos skeletons do resto da
    casa) + 3 placeholders no formato final dos cards, pra a seção não "pular"
    de tamanho quando o resultado chega. */
function IrisPensando() {
  return (
    <div className="flex flex-col items-center gap-4 p-6">
      <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
        <span className="relative flex h-6 w-6 items-center justify-center rounded-md bg-iris/15">
          <Sparkles className="h-3.5 w-3.5 animate-pulse text-iris" aria-hidden />
        </span>
        A IRIS está analisando seu dia…
      </div>
      <div className="grid w-full grid-cols-1 gap-3 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-36 animate-pulse rounded-xl bg-white/[0.04]" />
        ))}
      </div>
    </div>
  );
}

/** Nunca inventa história: sem sinal digno de nota hoje (ou o LLM/backend
    falhou), a seção diz isso com honestidade — igual ao vazio-honesto do
    Radar/CRM (Rito do Módulo). */
function IrisSilencio({ motivo }: { motivo: "erro" | "vazio" }) {
  return (
    <div className="flex items-center justify-center gap-2 px-5 py-2.5 text-center">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-iris" aria-hidden />
      <p className="text-[12px] text-muted-foreground">
        {motivo === "erro"
          ? "Não consegui consultar a IRIS agora — tente de novo em instantes."
          : "A IRIS não encontrou nada digno de nota hoje — tudo sob controle na sua carteira."}
      </p>
    </div>
  );
}
