import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Sparkles,
  ChevronDown,
  Calendar,
  Target,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Clock,
  ArrowUpRight,
  ArrowRight,
  Plus,
  FileText,
  CheckCircle2,
  PhoneCall,
  Truck,
  Users,
  Package,
  Lightbulb,
  ShieldCheck,
  MessageSquare,
  DollarSign,
  LayoutDashboard,
  Building2,
  MonitorSmartphone,
  Database,
  CalendarDays,
  Megaphone,
  X,
  BarChart3,
  Handshake,
  Phone,
  Check,
  Cake,
  Info,
  Maximize2,
  Minimize2,
} from "lucide-react";
import bgCockpit from "@/assets/bg-cockpit.jpg";
import shMark from "@/assets/sobre/softham-logo.webp";
import { useNovaVersao } from "@/hooks/useNovaVersao";
import { rotuloDaVersao } from "@/lib/versao";
import repOneLogo from "@/assets/repone-logo.webp";
import { MdiHost } from "@/components/mdi/MdiHost";
import { useMdi, type WindowKey } from "@/lib/mdi";
import { useDismiss } from "@/hooks/use-dismiss";
import { MegaMenu } from "@/components/nav/MegaMenu";
import { UserMenu } from "@/components/nav/UserMenu";
import { SinoDeNoticias } from "@/components/nav/SinoDeNoticias";
import { useAuthStore, iaLigada, podeUsarIris, podeUsarBi, biLigado } from "@/stores/useAuthStore";
import { abrirIris } from "@/lib/irisAbrir";
import { Toaster } from "sonner";
import { avisarNovaVersao } from "@/lib/avisarNovaVersao";
import { podeVerTela } from "@/lib/permissoes";
import { api } from "@/lib/api";
import { RadarVendasHomeCard } from "@/components/mdi/bi/RadarVendasHomeCard";
import { moneyCompact, useRadarVendasData } from "@/components/mdi/bi/radarVendasShared";
import { num, money, motivoFollowup, telLink, type Followup } from "@/components/mdi/CrmWindow";
import {
  useDesempenhoHome,
  useCarteiraHome,
  useEvolucaoVendasHome,
  useEvolucaoDiariaHome,
  useMovimentosHome,
  usePromessasHoje,
  useCumprirFollowup,
  mesLabel,
  fmtDeltaPct,
  fmtPct1,
  BiLockedCard,
  BiLockedInline,
  MetaGauge,
  PeriodoHomeProvider,
  PeriodoFilterCompacto,
  usePeriodoHome,
  CorridaMesChart,
  useAcompanhamentoHome,
  usePorQueVariou,
  type LinhaAcompanhamento,
  type DesempenhoHome,
} from "@/components/mdi/bi/homeVitaisShared";
import {
  useCotacoesAbertas,
  diasEmAberto,
  usePedidosHoje,
  useAgendaResumo,
  type PedidoResumo,
} from "@/components/mdi/bi/homeDiaShared";
import { FaixaDoDia } from "@/components/mdi/bi/FaixaDoDia";
import { CentroEstatistico } from "@/components/mdi/bi/CentroEstatistico";

export const Route = createFileRoute("/")({
  component: CockpitRoot,
});

function CockpitRoot() {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const atualizarPermissoes = useAuthStore((s) => s.atualizarPermissoes);
  const [checked, setChecked] = useState(false);

  // Guard + heartbeat (investigação da rotina de login do V1, 2026-07-05):
  // 1. Boot: valida o token de verdade em GET /auth/verify (equivalente ao
  //    AuthGuard do V1) — token órfão no localStorage não passa mais.
  // 2. Heartbeat DEDICADO a cada 60s (exigência do BACKLOG que o V1 não tem):
  //    o authMiddleware atualiza ultima_atividade em todo request autenticado,
  //    então um verify periódico mantém a sessão fresca mesmo com o REP parado.
  //    Kick remoto (SESSION_REVOKED) chega em ≤60s via interceptor do api.ts.
  useEffect(() => {
    if (!localStorage.getItem("sm_token")) {
      router.navigate({ to: "/login" });
      return;
    }
    let alive = true;
    let novaTentativa: ReturnType<typeof setTimeout> | undefined;
    const conferirNaAbertura = () => {
      api
        .get("/auth/verify")
        .then((r) => {
          if (!alive) return;
          atualizarPermissoes(r.data?.user); // grupo/telas frescos no boot
          setChecked(true);
        })
        .catch((erro) => {
          if (!alive) return;
          // O servidor não conseguiu conferir o acesso: é temporário, ninguém é deslogado.
          if (erro?.response?.data?.code === "ACESSO_NAO_CONFERIDO") {
            novaTentativa = setTimeout(conferirNaAbertura, 5_000);
            return;
          }
          logout();
          router.navigate({ to: "/login" });
        });
    };
    conferirNaAbertura();
    const hb = setInterval(() => {
      api
        .get("/auth/verify")
        .then((r) => atualizarPermissoes(r.data?.user)) // mudança de grupo vale em ≤ 60 s, sem relogin
        .catch(() => {
          /* 401 → interceptor cuida (limpa e volta pro login) */
        });
    }, 60_000);
    return () => {
      alive = false;
      clearTimeout(novaTentativa);
      clearInterval(hb);
    };
  }, [router, logout, atualizarPermissoes]);

  if (!checked) return null;

  return (
    <MdiHost>
      <Cockpit />
      {/* Aviso global (ex.: 403 de grupo sem acesso). Montado UMA vez; o `id` do toast evita empilhar. */}
      <Toaster theme="dark" position="top-center" />
    </MdiHost>
  );
}

/* ============================================================
   BACKGROUND STAGE — real photo + petrol wash + subtle grid
   ============================================================ */

function Stage() {
  return (
    <>
      <div
        className="fixed inset-0 -z-30 bg-cover bg-center"
        style={{ backgroundImage: `url(${bgCockpit})` }}
        aria-hidden
      />
      {/* wash GRAFITE VIVO (2026-08-04) — antes: brasa da marca no canto
          superior + azul-petróleo no inferior (liam alarme/terminal nos
          testes). Agora: luz grafite alta + whisper IRIS embaixo (a IA de
          plantão no ambiente). Regra intacta: estrutura neutra; teal =
          voz da IRIS (token do tema base IRIS, não mais hue 155 fixo);
          vermelho = marca/risco, nunca ambiente. */}
      <div
        className="fixed inset-0 -z-20"
        style={{
          background:
            "radial-gradient(1100px 680px at 84% -12%, oklch(0.32 0.02 260 / 0.3), transparent 60%)," +
            "radial-gradient(900px 620px at 6% 112%, color-mix(in oklab, var(--teal-deep) 16%, transparent), transparent 55%)," +
            "linear-gradient(180deg, oklch(0.145 0.005 260 / 0.82) 0%, oklch(0.115 0.005 260 / 0.95) 60%, oklch(0.105 0.004 260 / 0.97) 100%)",
        }}
        aria-hidden
      />
      <div className="fixed inset-0 -z-10 grid-overlay opacity-[0.45]" aria-hidden />
      {/* película: vinheta + grão (Aurora) — textura de cinema, não flat */}
      <div className="pointer-events-none fixed inset-0 -z-10 cine-vignette" aria-hidden />
      <div className="pointer-events-none fixed -inset-[60px] -z-10 cine-grain" aria-hidden />
    </>
  );
}

/* ============================================================
   TOP BAR — logo + portal switcher + actions
   ============================================================ */

type Portal = "Portal Executivo" | "Centro estatístico";

function TopBar({
  activePortal,
  setActivePortal,
}: {
  activePortal: Portal;
  setActivePortal: (p: Portal) => void;
}) {
  const { openWindow } = useMdi();
  const user = useAuthStore((s) => s.user);
  const [notifOpen, setNotifOpen] = useState(false);
  const [biOpen, setBiOpen] = useState(false);
  // Clique fora e Esc fecham os dois painéis (cada um com o seu contêiner — botão + painel).
  const notifRef = useRef<HTMLDivElement>(null);
  const biRef = useRef<HTMLDivElement>(null);
  const fecharNotif = useCallback(() => setNotifOpen(false), []);
  const fecharBi = useCallback(() => setBiOpen(false), []);
  useDismiss(notifRef, notifOpen, fecharNotif);
  useDismiss(biRef, biOpen, fecharBi);

  return (
    <header className="sticky top-0 z-40">
      <div className="chassis border-t-0 border-x-0 text-chassis-text">
        <div className="relative mx-auto flex h-14 max-w-[1600px] items-center gap-4 px-6">
          {/* Logotipo oficial RepOne (T:\logotipos_oficiais_sistemas\processados) */}
          <div className="flex items-center gap-2.5">
            <img
              src={repOneLogo}
              alt="RepOne"
              width={34}
              height={34}
              className="h-[34px] w-auto drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
            />
            <div className="leading-none">
              <div className="font-display text-[23px] leading-[1.05] tracking-tight">
                Rep<em className="text-teal-glow">One</em>
              </div>
              <div className="text-[12px] uppercase tracking-[0.1em] text-chassis-muted">
                by SoftHam
              </div>
            </div>
          </div>

          <div className="h-6 w-px bg-chassis-border" />

          {/* Portal switcher — CENTRALIZADO no header (independente das laterais) */}
          <nav className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-chassis-border bg-chassis-surface/80 p-0.5 lg:flex">
            <PortalTab
              n="01"
              label="Portal Executivo"
              active={activePortal === "Portal Executivo"}
              onClick={() => setActivePortal("Portal Executivo")}
            />
            <PortalTab n="02" label="Portal Operacional" soon />
            <PortalTab
              n="03"
              label="Centro estatístico"
              active={activePortal === "Centro estatístico"}
              onClick={() => setActivePortal("Centro estatístico")}
            />
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {/* Notificações honestas: sem badge fake. Raspa R1 (30/11/2026): o sino mostra as NOTÍCIAS DA SOFTHAM
                (a mesma fonte e a mesma regra do V1 — fixadas + últimos 2 dias, `GET /noticias/recentes`); o número
                só aparece quando há notícia. «Ver todas» abre a janela Novidades (o histórico). */}
            <SinoDeNoticias
              aberto={notifOpen}
              alternar={() => setNotifOpen((v) => !v)}
              refPainel={notifRef}
              abrirNovidades={() => {
                setNotifOpen(false);
                openWindow("noticias");
              }}
            />

            {/* BI: gerência ou acima (podeUsarBi = manager+, D-09), separado do ⌘M geral por
                decisão de Hamilton — menu próprio no header, não item de menu. Futuros
                painéis do gestor entram aqui dentro. O Radar de Vendas saiu daqui: mora em
                Estatísticos (Hamilton, 2026-10-21).
                O "produto PAGO" saiu em 2026-08-26: o V2 é comercializado integral. */}
            {podeUsarBi(user) && podeVerTela(user, "bi") && (
              <div className="relative" ref={biRef}>
                <button
                  onClick={() => setBiOpen((v) => !v)}
                  aria-label="BI"
                  aria-expanded={biOpen}
                  className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-chassis-border bg-chassis-surface/70 px-2.5 text-[12px] font-medium text-chassis-text transition hover:bg-chassis-border/60"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  BI
                  <ChevronDown className="h-3 w-3 text-chassis-muted" />
                </button>
                {biOpen && (
                  <div className="absolute right-0 top-10 z-50 w-64 rounded-lg border border-chassis-border bg-chassis-surface p-1.5 text-chassis-text shadow-2xl">
                    <div className="whitespace-nowrap px-2.5 py-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-chassis-muted">
                      Business Intelligence
                    </div>
                    <button
                      onClick={() => {
                        openWindow("bi");
                        setBiOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px] text-chassis-text transition hover:bg-chassis-border/60"
                    >
                      <TrendingUp className="h-3.5 w-3.5 text-chassis-muted" />
                      Painel do BI
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* IRIS conversacional: só com plano ativo + gerência (regra do V1: iaLigada + podeUsarIris) */}
            {podeUsarIris(user) ? (
              <button
                onClick={abrirIris}
                className="group flex cursor-pointer items-center gap-2 rounded-md bg-teal-glow px-3 py-1.5 text-[12px] font-semibold text-chassis-bg transition hover:bg-iris-bright"
              >
                <Sparkles className="h-3.5 w-3.5" />
                IRIS
              </button>
            ) : iaLigada(user) ? (
              <span
                title="IRIS conversacional disponível para gerência e administradores"
                className="flex items-center gap-2 rounded-md border border-teal-glow/30 bg-teal-glow/10 px-3 py-1.5 text-[12px] font-medium text-teal-glow/70"
              >
                <Sparkles className="h-3.5 w-3.5" />
                IRIS
              </span>
            ) : null}

            {/* 🔴 O CHEVRON PROMETIA UM MENU QUE NÃO EXISTIA (Hamilton, 15/09:
                "faça o botão de logoff funcionar"). Era uma `<div>` sem
                `onClick`: a seta para baixo é um contrato visual — quem a vê
                espera que abra. Honestidade de UI é a mesma lei do `soon` nas
                abas de portal, que não fingem clique.

                Só "Sair" por enquanto. O V1 tinha "Ajustes" ao lado (ver o
                `ProfileCard` de lá), mas no V2 ele apontaria para uma tela que
                ainda não existe — e acrescentar um item morto seria repetir,
                dentro do menu, o defeito que este commit conserta. */}
            <UserMenu />
          </div>
        </div>
      </div>
    </header>
  );
}

function PortalTab({
  n,
  label,
  active,
  soon,
  onClick,
}: {
  n: string;
  label: string;
  active?: boolean;
  soon?: boolean;
  onClick?: () => void;
}) {
  // Honestidade de UI: portal que ainda não existe se declara "soon" e não finge clique.
  if (soon) {
    return (
      <div
        title="Em breve"
        className="relative flex cursor-default items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-chassis-muted/70"
      >
        <span className="font-mono text-[12px] tabular-nums text-chassis-muted/60">{n}</span>
        <span>{label}</span>
        <span className="rounded border border-chassis-border bg-chassis-border/40 px-1 py-px font-mono text-[12px] font-semibold uppercase tracking-wider text-chassis-muted">
          soon
        </span>
      </div>
    );
  }
  return (
    <button
      onClick={onClick}
      className={`group relative flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition ${
        active
          ? "bg-optic-pure text-optic-text shadow-sm"
          : "text-chassis-muted hover:text-chassis-text"
      }`}
    >
      <span
        className={`font-mono text-[12px] tabular-nums ${active ? "text-teal-ink" : "text-chassis-muted"}`}
      >
        {n}
      </span>
      <span>{label}</span>
    </button>
  );
}

/* ============================================================
   COUNT-UP — números que ganham vida na entrada (easeOutCubic, ~900ms)
   ============================================================ */

function CountUp({
  to,
  prefix = "",
  suffix = "",
  decimals = 0,
  duration = 900,
}: {
  to: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  duration?: number;
}) {
  const [v, setV] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, duration]);

  return (
    <>
      {prefix}
      {v.toLocaleString("pt-BR", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </>
  );
}

/* ============================================================
   STATUS BAR — padrão SoftHam, espelho fiel do V1 (SoftHamFooter):
   CNPJ+Empresa · Estação · Banco · por SoftHam [Sobre] · Data · Hora
   (estrutura idêntica; paleta adaptada ao cockpit dark)
   ============================================================ */

const fmtCnpj = (d?: string | null) => {
  const x = (d || "").replace(/\D/g, "");
  if (x.length === 14) return x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (x.length === 11) return x.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return x || "—";
};

function stationName(): string {
  const saved = localStorage.getItem("@RepOne:station");
  if (saved) return saved;
  const ua = navigator.userAgent;
  return /Windows/.test(ua)
    ? "Windows"
    : /Mac/.test(ua)
      ? "macOS"
      : /Android/.test(ua)
        ? "Android"
        : /Linux/.test(ua)
          ? "Linux"
          : "Web";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function StatusPanel({
  icon: Icon,
  children,
  className = "",
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex h-full items-center gap-2 truncate border-l border-chassis-border px-3.5 text-[12px] text-chassis-muted ${className}`}
    >
      <Icon size={14} className="shrink-0 text-chassis-muted" />
      <span className="truncate">{children}</span>
    </div>
  );
}

/* ── MODAL SOBRE — a casa, sem tirar o REP do app ───────────────────────── */
/**
 * SOBRE — a landing institucional DENTRO do app.
 *
 * ── A história desta decisão, que mudou duas vezes ────────────────────────
 * 2026-07-10: link abria `softham.com.br/sobre` em nova aba.
 * 2026-08-28 (Hamilton): *"ela abre uma aba no navegador, o correto é um
 *   modal no app"* — virou um card com duas linhas de texto e os dados da
 *   empresa.
 * 2026-08-29 (Hamilton): *"não precisamos dele, direcione para a landing
 *   page direto, veja o 4Graf, Aduanexp"*.
 *
 * O terceiro pedido parecia revogar o segundo, e não revoga: o que incomodava
 * não era o modal — era o CONTEÚDO dele. Uma caixinha com "O portal do
 * representante comercial" não é a página Sobre; é um resumo que ninguém
 * pediu, ocupando o lugar dela.
 *
 * O 4Graf resolveu isso e o próprio comentário de lá diz de onde copiou:
 * *"Mesmo padrão adotado pelo RepOne"* (`4Graf/frontend/src/components/
 * SobreModal.tsx:4`). Modal em 96% da tela com a landing INTEIRA num iframe —
 * a experiência completa, sem jogar o REP para fora do shell MDI e sem fazer
 * ele perder as janelas abertas.
 *
 * ── Uma URL só para a frota ───────────────────────────────────────────────
 * `softham.com.br/sobre` é hospedada uma vez e servida a todos os produtos.
 * O 4Graf tinha uma CÓPIA local que divergiu (assets .png em vez de .webp,
 * sem a experiência de scroll) — cópia de página institucional envelhece do
 * mesmo jeito que cópia de imagem.
 */
/** A URL ÚNICA da experiência "Sobre a SoftHam" — hospedada uma vez e
    servida a toda a frota (RepOne, 4Graf, MeuDFe, QuickCash…). Nenhum
    produto tem cópia própria: a do 4Graf divergiu (assets .png em vez de
    .webp, sem a experiência de scroll) antes de ser removida. */
const SOBRE_URL = "https://www.softham.com.br/sobre/";

function SobreModal({ onClose }: { onClose: () => void }) {
  const [maximizado, setMaximizado] = useState(false);

  /* Esc fecha. Num shell MDI o REP tem várias janelas abertas; forçar o mouse
     até o X para sair de um modal informativo é atrito à toa. */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    /* Trava o scroll do app enquanto o modal está aberto: sem isso a roda do
       mouse sobre a borda rola a página atrás, e a landing "escapa". */
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", h);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div
      /* Clique FORA fecha — mas só quando o alvo é o próprio fundo, senão
         arrastar uma seleção de dentro do iframe fecharia sem querer. */
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/65 backdrop-blur-sm"
      style={{ padding: maximizado ? 0 : "2.5vh 2vw" }}
      role="dialog"
      aria-modal="true"
      aria-label="Sobre a SoftHam"
    >
      <div
        className="relative overflow-hidden border border-attention/25 bg-[#0a0a0a] shadow-2xl"
        style={{
          width: maximizado ? "100vw" : "96vw",
          maxWidth: maximizado ? "none" : 1440,
          height: maximizado ? "100vh" : "95vh",
          borderRadius: maximizado ? 0 : 16,
        }}
      >
        <div className="absolute right-4 top-3.5 z-10 flex gap-2">
          <button
            onClick={() => setMaximizado((m) => !m)}
            title={maximizado ? "Restaurar" : "Maximizar"}
            aria-label={maximizado ? "Restaurar" : "Maximizar"}
            className="grid h-9 w-9 place-items-center rounded-[10px] border border-white/20 bg-black/70 text-white backdrop-blur transition hover:bg-black/85"
          >
            {maximizado ? (
              <Minimize2 className="h-4 w-4" aria-hidden />
            ) : (
              <Maximize2 className="h-4 w-4" aria-hidden />
            )}
          </button>
          <button
            onClick={onClose}
            title="Fechar"
            aria-label="Fechar"
            className="grid h-9 w-9 place-items-center rounded-[10px] border border-white/20 bg-black/70 text-white backdrop-blur transition hover:bg-black/85"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <iframe
          src={SOBRE_URL}
          title="Sobre a SoftHam"
          className="h-full w-full border-0"
          /* `loading="eager"`: o modal só existe depois do clique — adiar o
             carregamento aqui só entregaria uma moldura vazia. */
          loading="eager"
        />
      </div>
    </div>
  );
}

function StatusBar() {
  const user = useAuthStore((s) => s.user);
  const tenantConfig = useAuthStore((s) => s.tenantConfig);

  const [now, setNow] = useState(new Date());
  const [estacao, setEstacao] = useState("Web");
  const [sobreAberto, setSobreAberto] = useState(false);
  const versaoNova = useNovaVersao();
  const avisouVersao = useRef(false);

  /* Hamilton (07/12/2026): «tem que ser uma mensagem» — o selo na statusbar passava batido. Uma mensagem por aba,
     que fica até o REP decidir; nunca recarrega sozinha (ele pode estar digitando um pedido). O selo continua. */
  useEffect(() => {
    if (!versaoNova || avisouVersao.current) return;
    avisouVersao.current = true;
    avisarNovaVersao();
  }, [versaoNova]);

  useEffect(() => {
    setEstacao(stationName());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Mesma heurística do V1: host do tenant decide Cloud/Local.
  const dbStatus: "cloud" | "local" | "—" = (() => {
    const host = (tenantConfig as { dbConfig?: { host?: string } } | null)?.dbConfig?.host || "";
    if (!host) return "—";
    if (host === "localhost" || host === "127.0.0.1") return "local";
    return "cloud";
  })();

  const dataExtenso = cap(
    now.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  );
  const hora = now.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return (
    <>
      <footer className="chassis fixed inset-x-0 bottom-0 z-50 flex h-9 items-center border-x-0 border-b-0 text-[12px] text-chassis-text">
        {/* CNPJ + Empresa */}
        <div className="flex h-full items-center gap-2 px-3.5 text-chassis-muted">
          <Building2 size={14} className="shrink-0 text-chassis-muted" />
          <span className="font-mono tabular-nums">{fmtCnpj(user?.cnpj)}</span>
          <span className="mx-0.5 text-chassis-muted/60">·</span>
          <span className="font-medium text-chassis-text">{user?.empresa ?? "—"}</span>
        </div>

        <StatusPanel icon={MonitorSmartphone}>
          Estação: <span className="ml-1 font-medium text-chassis-text">{estacao}</span>
        </StatusPanel>

        <StatusPanel icon={Database}>
          Banco:{" "}
          <span
            className={`ml-1 font-medium ${
              dbStatus === "cloud"
                ? "text-teal-glow"
                : dbStatus === "local"
                  ? "text-amber-glow"
                  : "text-chassis-muted"
            }`}
          >
            {dbStatus === "cloud" ? "Cloud" : dbStatus === "local" ? "Local" : "—"}
          </span>
        </StatusPanel>

        {/* SOBRE — a LANDING dentro do app, em 96% da tela (padrão 4Graf).

          Duas decisões do Hamilton que parecem opostas e não são:
            2026-08-28 · "o correto é um modal no app" — nada de nova aba;
            2026-08-29 · "não precisamos dele, direcione para a landing".

          O que incomodava era o CONTEÚDO do modal (um card com duas linhas de
          texto), não o modal. Agora ele carrega a página institucional
          inteira — a experiência completa, sem tirar o REP do shell MDI e sem
          fazer ele perder as janelas abertas. Ver `SobreModal`. */}
        <button
          onClick={() => setSobreAberto(true)}
          title="Sobre a SoftHam — conheça quem desenvolve o sistema"
          className="group flex h-full cursor-pointer items-center gap-2 border-l border-chassis-border pl-3 pr-2.5 transition-colors hover:bg-chassis-border/50"
        >
          <img
            src={shMark}
            alt=""
            className="h-[18px] w-[18px] rounded-full shadow-sm outline outline-1 outline-offset-1 outline-chassis-border transition-transform group-hover:scale-110"
          />
          <span className="text-chassis-muted">por</span>
          <span className="font-semibold text-chassis-text">SoftHam</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-glow/15 px-1.5 py-0.5 text-[12px] font-medium text-amber-glow">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-glow" />
            Sobre
          </span>
        </button>

        {/* O link "Partículas" saiu da statusbar (Hamilton, 2026-08-29): era
            atalho para o sandbox de demonstração do Canvas Particles —
            ferramenta de desenvolvimento na barra de quem trabalha. A rota e
            o componente continuam: o card "IRIS descobriu" usa o efeito de
            verdade, e o sandbox segue alcançável pela URL direta. */}

        {/* Data + Hora — empurrados para a direita */}
        <div className="ml-auto flex h-full items-center">
          {versaoNova && (
            <button
              onClick={() => window.location.reload()}
              title="Há uma versão nova do RepOne no ar. Clique para atualizar (salve o que estiver digitando antes)."
              className="mr-2 inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full bg-amber-glow/15 px-2.5 text-[12px] font-medium text-amber-glow transition-colors hover:bg-amber-glow/25"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-glow" />
              Nova versão — atualizar
            </button>
          )}
          <span
            className="mr-3 font-mono text-[12px] tabular-nums text-chassis-muted"
            title="Versão do RepOne instalada neste navegador"
          >
            v{rotuloDaVersao()}
          </span>
          <StatusPanel icon={CalendarDays} className="hidden md:flex">
            {dataExtenso}
          </StatusPanel>
          <StatusPanel icon={Clock}>
            <span className="font-mono font-medium tabular-nums text-chassis-text">{hora}</span>
          </StatusPanel>
        </div>
      </footer>
      {/* FORA do <footer>: ele é `fixed h-9`, e um modal dentro dele herdaria
          essa caixa de 36px de altura. */}
      {sobreAberto && <SobreModal onClose={() => setSobreAberto(false)} />}
    </>
  );
}

/* ============================================================
   GREETING STRIP — editorial break
   ============================================================ */

/** "Bom dia" até 11:59, "Boa tarde" até 17:59, "Boa noite" depois — pela hora local do REP. */
function saudacaoDoDia(agora: Date = new Date()): string {
  const h = agora.getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

/** Primeiro nome com só a inicial maiúscula ("HAMILTON" → "Hamilton"); sem nome, não inventa um. */
function primeiroNome(nome?: string | null): string {
  const p = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  return p ? p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1).toLocaleLowerCase("pt-BR") : "";
}

/** Painel "O que fazer hoje": abre ao clicar em "N movimentos" ou no valor "em jogo" da saudação e diz, um a um,
    QUAIS são os movimentos e o que o REP faz para cada um — cada linha leva à janela certa. Só entram os sinais
    que de fato existem hoje (mesmos detectores da saudação): nada é inventado. */
type MovimentoDoDia = {
  chave: string;
  titulo: string;
  detalhe?: string;
  linhas: string[];
  acao: string;
  janela: WindowKey;
};

function MovimentosPainel({
  movimentos,
  oportunidade,
  onAbrir,
  ancora,
  painelRef,
}: {
  movimentos: MovimentoDoDia[];
  oportunidade: number;
  onAbrir: (j: WindowKey) => void;
  ancora: { left: number; top: number };
  painelRef: React.RefObject<HTMLDivElement | null>;
}) {
  /* Portal no body, posição fixa e camada acima das janelas MDI: o painel nunca fica atrás dos cartões
     da home (empilhamento) nem é cortado por overflow de um ancestral. */
  return createPortal(
    <div
      ref={painelRef}
      role="dialog"
      aria-label="O que fazer hoje"
      style={{
        background: "var(--chassis-surface)",
        left: ancora.left,
        top: ancora.top,
        zIndex: 650,
      }}
      className="fixed w-[min(520px,92vw)] rounded-lg border border-chassis-border bg-chassis-surface p-3 text-chassis-text shadow-2xl"
    >
      <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-chassis-muted">
        O que fazer hoje
      </div>
      <ol className="flex flex-col gap-2">
        {movimentos.map((m, i) => (
          <li key={m.chave} className="rounded-md border border-chassis-border bg-chassis p-2.5">
            <div className="flex items-start gap-2">
              <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-glow/15 font-mono text-[12px] tabular-nums text-teal-glow">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-snug">{m.titulo}</p>
                {m.detalhe && (
                  <p className="mt-0.5 text-[12px] leading-snug text-chassis-muted">{m.detalhe}</p>
                )}
                {m.linhas.length > 0 && (
                  <ul className="mt-1.5 flex flex-col gap-0.5 text-[12px] leading-snug">
                    {m.linhas.map((l) => (
                      <li key={l} className="truncate text-chassis-text/90">
                        {l}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => onAbrir(m.janela)}
                className="shrink-0 cursor-pointer rounded-md border border-teal-glow/40 bg-teal-glow/10 px-2.5 py-1 text-[12px] font-medium text-teal-glow transition hover:bg-teal-glow/20"
              >
                {m.acao}
              </button>
            </div>
          </li>
        ))}
      </ol>
      {oportunidade > 0 && (
        <p className="mt-2 border-t border-chassis-border pt-2 text-[12px] leading-snug text-chassis-muted">
          <span className="font-mono tabular-nums text-teal-glow">
            {moneyCompact(oportunidade)}
          </span>{" "}
          em jogo é uma régua de prioridade, não previsão de venda: soma o que cada cliente
          costumava comprar da marca que largou (ticket médio × ciclos perdidos, no máximo 3), só de
          clientes e indústrias ativos que ainda compram, mas largaram aquela marca há mais de 120
          dias. Supõe que todos voltem.
        </p>
      )}
    </div>,
    document.body,
  );
}

function Greeting() {
  const user = useAuthStore((s) => s.user);
  const bi = podeUsarBi(user);
  const { data, isLoading } = useDesempenhoHome(bi);
  // Rótulo adapta ao período escolhido na pílula (Estação 04, filtro de
  // período): "no mês" quando um mês está selecionado, "no ano" em Ano todo.
  // Default "mês" enquanto o 1º fetch não voltou (mesmo comportamento de antes).
  const unidade = data?.periodo?.tipo === "ano" ? "ano" : "mês";

  // A manchete honesta (Estação 04, curadoria de insights): teto de 3
  // movimentos — o mesmo teto do painel inteiro. Cada sinal só conta quando
  // de fato existe hoje; Promessas é o único que independe do BI (CRM faz
  // parte do produto, não do plano pago) — por isso roda sempre.
  const { golpes, kpis: radarKpis } = useRadarVendasData(bi);
  const { itensHoje } = usePromessasHoje();
  const { data: movimentosGreeting } = useMovimentosHome(bi);

  const temGolpeRadar = bi && Boolean(golpes.marca || golpes.unica);
  const temPromessas = itensHoje.length > 0;
  const temCruzaram = bi && (movimentosGreeting?.cruzaram_atencao?.qtd ?? 0) > 0;
  const movimentosCount = [temGolpeRadar, temPromessas, temCruzaram].filter(Boolean).length;
  const oportunidade = bi ? (radarKpis?.oportunidade_total ?? 0) : 0;

  const { openWindow } = useMdi();
  const [painelAberto, setPainelAberto] = useState(false);
  const painelRef = useRef<HTMLDivElement>(null); // âncora (a frase da saudação)
  const painelFlutuanteRef = useRef<HTMLDivElement>(null); // o painel em si (portal no body)
  const [ancora, setAncora] = useState({ left: 0, top: 0 });
  const alternarPainel = () => {
    const r = painelRef.current?.getBoundingClientRect();
    if (r) setAncora({ left: Math.max(8, r.left), top: r.bottom + 8 });
    setPainelAberto((v) => !v);
  };
  useEffect(() => {
    if (!painelAberto) return;
    const fora = (e: MouseEvent) => {
      const t = e.target as Node;
      if (painelRef.current?.contains(t) || painelFlutuanteRef.current?.contains(t)) return;
      setPainelAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPainelAberto(false);
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [painelAberto]);

  const movimentosDoDia: MovimentoDoDia[] = [];
  if (temGolpeRadar) {
    if (golpes.marca) {
      movimentosDoDia.push({
        chave: "radar-marca",
        titulo: `Reconquistar ${golpes.marca.clientes} clientes que largaram ${golpes.marca.industria}`,
        detalhe: `${moneyCompact(golpes.marca.score)} em jogo nesta marca. A fila do Radar já vem ordenada por prioridade: comece pelos de maior valor.`,
        linhas: [],
        acao: "Abrir o Radar",
        janela: "bi-radar-vendas",
      });
    }
    if (golpes.unica) {
      movimentosDoDia.push({
        chave: "radar-unica",
        titulo:
          golpes.unica.count === 1
            ? "Reativar 1 cliente que comprou uma vez e sumiu"
            : `Reativar ${golpes.unica.count} clientes que compraram uma vez e sumiram`,
        detalhe: `${moneyCompact(golpes.unica.score)} em jogo neste lote.`,
        linhas: [],
        acao: "Abrir o Radar",
        janela: "bi-radar-vendas",
      });
    }
  }
  if (temPromessas) {
    movimentosDoDia.push({
      chave: "promessas",
      titulo: `Cumprir ${itensHoje.length} promessa${itensHoje.length === 1 ? "" : "s"} feita${itensHoje.length === 1 ? "" : "s"} ao cliente`,
      detalhe: "O que você combinou de fazer vence hoje (ou já venceu).",
      linhas: itensHoje
        .slice(0, 3)
        .map(
          (f) =>
            `${f.cli_nomred}${f.atraso_dias > 0 ? ` · atrasada ${f.atraso_dias}d` : " · vence hoje"}`,
        ),
      acao: "Ver prometidos",
      janela: "crm",
    });
  }
  if (temCruzaram) {
    const c = movimentosGreeting?.cruzaram_atencao;
    movimentosDoDia.push({
      chave: "cruzaram",
      titulo: `${c?.qtd ?? 0} cliente${(c?.qtd ?? 0) === 1 ? "" : "s"} cruzaram 90 dias sem comprar esta semana`,
      detalhe: "Ainda estão quentes: um contato agora custa menos que reconquistar depois.",
      linhas: (c?.itens ?? [])
        .slice(0, 3)
        .map(
          (i) =>
            `${i.cli_nomred} · ${i.dias_sem_compra} dias · ${moneyCompact(i.valor_12m)} em 12 meses`,
        ),
      acao: "Ver clientes",
      janela: "clientes-crud",
    });
  }
  const abrirDoPainel = (j: WindowKey) => {
    setPainelAberto(false);
    openWindow(j);
  };

  return (
    <section className="flex items-center justify-between gap-5 border-b border-hair pb-2">
      <div className="min-w-0 flex-1">
        {/* Saudação compacta (DS Gemini: 132→62px): o filtro de período divide a linha do título. */}
        <div className="flex items-center gap-3">
          <h1 className="whitespace-nowrap font-display text-[26px] leading-none tracking-tight">
            <span className="italic text-muted-foreground">{saudacaoDoDia()},</span>{" "}
            <span>{primeiroNome(user?.nome)}.</span>
          </h1>
          {bi && <PeriodoFilterCompacto />}
        </div>
        <div ref={painelRef} className={iaLigada(user) ? "relative mt-1.5 max-w-3xl" : "hidden"}>
          <p className="line-clamp-2 text-[12.5px] leading-snug text-muted-foreground">
            {movimentosCount > 0 ? (
              <>
                A IRIS analisou sua carteira e trouxe o que importa agora: você tem{" "}
                <button
                  type="button"
                  aria-expanded={painelAberto}
                  onClick={alternarPainel}
                  className="cursor-pointer font-semibold text-foreground underline decoration-dotted underline-offset-4 hover:text-teal-glow"
                >
                  {movimentosCount} movimento{movimentosCount === 1 ? "" : "s"}
                </button>{" "}
                hoje
                {oportunidade > 0 ? (
                  <>
                    {" "}
                    com{" "}
                    {/* "em jogo", não "venda adicional": o número é a soma do score do radar
                        (régua de PRIORIZAÇÃO, supõe 100% de reconquista). A explicação completa
                        mora no painel "O que fazer hoje", junto com a lista de movimentos. */}
                    <button
                      type="button"
                      aria-expanded={painelAberto}
                      onClick={alternarPainel}
                      className="cursor-pointer font-mono font-semibold tabular-nums text-teal-glow underline decoration-dotted underline-offset-4"
                    >
                      {moneyCompact(oportunidade)}
                    </button>{" "}
                    em jogo.{" "}
                    <span className="text-muted-foreground/80">Clique para ver o que fazer.</span>
                  </>
                ) : (
                  "."
                )}
              </>
            ) : (
              "A IRIS não encontrou nenhum movimento urgente na sua carteira agora — siga o ritmo."
            )}
          </p>
          {painelAberto && movimentosDoDia.length > 0 && (
            <MovimentosPainel
              movimentos={movimentosDoDia}
              oportunidade={oportunidade}
              onAbrir={abrirDoPainel}
              ancora={ancora}
              painelRef={painelFlutuanteRef}
            />
          )}
        </div>
      </div>

      {/* Filtro de período (pílulas ano+mês) em cima; impact stack embaixo —
          só os vitais analíticos seguem a pílula. "IRIS descobriu"/agenda
          ficam de fora de propósito (são "hoje", não período). */}
      <div className="hidden shrink-0 flex-col items-end md:flex">
        <div className="flex flex-nowrap items-stretch justify-end gap-2">
          {!biLigado(user) ? null : !bi ? (
            <BiLockedInline />
          ) : isLoading || !data ? (
            <>
              <MicroStatSkeleton />
              <MicroStatSkeleton />
              <MicroStatSkeleton />
            </>
          ) : (
            <>
              {/* Vendas/ticket em dinheiro HUMANIZADO ("R$ 1,9 Mi", nunca o número
                  cru) — CountUp fica só pra contagens/percentuais, que ticam bem
                  em número inteiro. */}
              <MicroStat
                label={`Vendas no ${unidade}`}
                value={moneyCompact(num(data.vendas_mes.valor))}
                /* O inteiro por trás do "R$ 8,6 Mi" — é o número que se
                   compara com a tela do V1 (Hamilton, 2026-08-28). */
                valueExato={money(num(data.vendas_mes.valor))}
                /* O recorte parcial saiu da tela e virou tooltip: o REP precisa
                   PODER saber que olha 28 de 31 dias, mas isso não vale uma
                   linha de altura num header já apertado (o piso da casa é
                   1366×768, e ali a altura é a restrição). */
                nota={
                  data.periodo?.parcial_ate_dia != null
                    ? `Mês parcial: ${data.periodo.parcial_ate_dia} de ${data.periodo.dias_no_mes ?? "?"} dias — comparado com o mesmo recorte do ano passado`
                    : data.periodo?.comparativo_ate
                      ? `Ano parcial: de 1º de janeiro até ${dataCurtaBR(data.periodo.comparativo_ate)} — comparado com o mesmo período do ano passado, não com o ano inteiro`
                      : undefined
                }
                delta={fmtDeltaPct(data.vendas_mes.delta_pct)}
                up={data.vendas_mes.delta_pct >= 0}
                spark={<MiniGrafico qual="vendas" />}
              />
              <MicroStat
                label={`Pedidos no ${unidade}`}
                value={<CountUp to={num(data.pedidos_mes.qtd)} />}
                delta={fmtDeltaPct(data.pedidos_mes.delta_pct)}
                up={data.pedidos_mes.delta_pct >= 0}
                spark={<MiniGrafico qual="pedidos" />}
              />
              <MicroStat
                label="Ticket médio"
                value={money(num(data.ticket_medio.valor))}
                delta={fmtDeltaPct(data.ticket_medio.delta_pct)}
                up={data.ticket_medio.delta_pct >= 0}
                spark={<MiniGrafico qual="ticket" />}
              />
              {data.meta && (
                <MicroStat
                  label={`Meta do ${unidade}`}
                  value={<CountUp to={Math.round(data.meta.pct)} suffix="%" />}
                  bar
                  barPct={Math.min(100, Math.max(0, data.meta.pct))}
                  caption={`${moneyCompact(data.meta.realizado)} de ${moneyCompact(data.meta.alvo)}`}
                  /* A legenda também vem compacta ("R$ 8,6 Mi de R$ 6,5 Mi") e
                     alterna junto com o card — quem confere a meta precisa dos
                     dois números cheios, não do percentual arredondado. */
                  captionExata={`${money(data.meta.realizado)} de ${money(data.meta.alvo)}`}
                  nota={notaDaMeta(data.meta, data.periodo)}
                />
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function MicroStat({
  label,
  value,
  valueExato,
  delta,
  up,
  bar,
  barPct,
  caption,
  captionExata,
  nota,
  spark,
}: {
  label: string;
  value: React.ReactNode;
  /** Valor por extenso (R$ 5.919.112,43). Quando presente, o card vira
   *  clicável e alterna entre o humanizado e este. */
  valueExato?: string;
  delta?: string;
  up?: boolean;
  bar?: boolean;
  barPct?: number;
  caption?: React.ReactNode;
  /** Legenda por extenso, alternada pelo MESMO clique do valor. */
  captionExata?: React.ReactNode;
  /** Ressalva que aparece no tooltip, não na tela — para informação que o REP
   *  precisa PODER ver sem que ela custe altura no header (Hamilton,
   *  2026-08-28: "remova esse aviso, ele deixou o header muito alto"). */
  nota?: string;
  /** Mini-gráfico ao lado do valor (tendência de relance). */
  spark?: React.ReactNode;
}) {
  /* ── Por que o clique existe (Hamilton, 2026-08-28) ──────────────────────
     "insira um onClick nesse card, para visualizar o valor inteiro ok? assim
     facilita a comparacao".

     O card mostra "R$ 8,6 Mi" — bom para ler de relance, ruim para conferir
     contra o V1, que mostra o número cheio. Sem o valor exato à mão, comparar
     as duas telas obriga a abrir o banco.

     Alternar (em vez de trocar de vez) preserva as duas leituras: o
     humanizado continua sendo o padrão do painel, e o exato fica a um clique
     — e some no próximo, sem sujar a tira de KPIs. */
  const [exato, setExato] = useState(false);
  const podeAlternar = Boolean(valueExato || captionExata);

  return (
    <div
      className={`glass rounded-lg px-3 py-1.5 ${
        podeAlternar
          ? "cursor-pointer transition-colors hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
          : ""
      }`}
      /* `button` só quando de fato clica: anunciar botão que não faz nada
         mente para quem usa leitor de tela. */
      role={podeAlternar ? "button" : undefined}
      tabIndex={podeAlternar ? 0 : undefined}
      /* A `nota` (o recorte parcial) vem PRIMEIRO: é fato sobre o número, e o
         convite ao clique é secundário. Sem nota, o título é só o convite. */
      title={
        [
          nota,
          podeAlternar
            ? exato
              ? "Clique para voltar ao resumido"
              : "Clique para ver o valor inteiro"
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined
      }
      onClick={podeAlternar ? () => setExato((v) => !v) : undefined}
      /* Teclado: o card não é <button> (viraria alvo de tab em toda a tira),
         então Enter/Espaço entram na mão — sem isso, quem não usa mouse fica
         sem o valor exato. */
      onKeyDown={
        podeAlternar
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setExato((v) => !v);
              }
            }
          : undefined
      }
    >
      <div className="whitespace-nowrap text-[12px] uppercase leading-tight tracking-wider text-muted-foreground">
        {label}
      </div>
      {/* Número de destaque: serifa (tema base IRIS), dígitos de largura igual. O delta (ou a legenda, no card
          da meta) e o minigráfico dividem a MESMA linha do valor — a altura é a restrição no piso 1366×768. */}
      <div className="mt-0.5 flex items-baseline justify-between gap-2">
        <div
          /* O exato é mais longo: cai um ponto de fonte e ganha `break-all` para
             não estourar a largura do card no piso de 1366×768. */
          className={`font-display leading-none tabular-nums ${
            exato ? "break-all text-[17px]" : "text-[24px]"
          }`}
        >
          {exato && valueExato ? valueExato : value}
        </div>
        {spark && !exato ? <div className="w-10 shrink-0 self-center">{spark}</div> : null}
        {delta && (
          <div
            className={`flex shrink-0 items-center gap-0.5 font-mono text-[12px] font-medium tabular-nums ${up ? "text-teal-glow" : "text-risk"}`}
          >
            {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {delta}
          </div>
        )}
        {caption && (
          <div className="whitespace-nowrap font-mono text-[12px] tabular-nums text-muted-foreground">
            {exato && captionExata ? captionExata : caption}
          </div>
        )}
      </div>
      {bar && (
        <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-teal-glow" style={{ width: `${barPct ?? 0}%` }} />
        </div>
      )}
    </div>
  );
}

type SerieMensal = "vendas" | "pedidos" | "ticket";

/** Tendência do ano, mês a mês (até o último mês com dado), com o ponto de agora marcado.
 *  Escala própria (só a forma importa de relance); o número exato fica no cartão.
 *  Vendas, pedidos e ticket vêm do MESMO endpoint de evolução (cache compartilhado, nenhuma chamada a mais). */
function MiniGrafico({ qual }: { qual: SerieMensal }) {
  const { data } = useEvolucaoVendasHome(true);
  const meses = data?.meses ?? [];
  const vals = meses.map((m) => {
    const valor = num(m.valor);
    const pedidos = m.pedidos ?? 0;
    return qual === "vendas"
      ? valor
      : qual === "pedidos"
        ? pedidos
        : pedidos > 0
          ? valor / pedidos
          : 0;
  });
  // contrato antigo (sem `pedidos`) não desenha pedidos/ticket — melhor nada do que um gráfico zerado
  if (qual !== "vendas" && !meses.some((m) => (m.pedidos ?? 0) > 0)) return null;
  let last = -1;
  for (let i = vals.length - 1; i >= 0; i--) {
    if (vals[i] > 0) {
      last = i;
      break;
    }
  }
  const serie = last >= 0 ? vals.slice(0, last + 1) : [];
  if (serie.length < 2) return null;
  const fmt = (v: number) => (qual === "pedidos" ? String(Math.round(v)) : moneyCompact(v));
  const rotulo = qual === "vendas" ? "Vendas" : qual === "pedidos" ? "Pedidos" : "Ticket médio";
  const W = 96;
  const H = 18;
  const pad = 3;
  const max = Math.max(...serie, 1);
  const step = (W - pad * 2) / (serie.length - 1);
  const pts = serie.map((v, i) => [pad + i * step, H - pad - (v / max) * (H - pad * 2)] as const);
  const [lx, ly] = pts[pts.length - 1];
  const [px, py] = pts[pts.length - 2];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="anim-lg-spark block h-[18px] w-full"
      role="img"
      aria-label={`${rotulo} mês a mês neste ano: de ${fmt(serie[0])} a ${fmt(serie[serie.length - 1])}`}
    >
      {/* o último ponto é o mês em andamento (parcial): o trecho final vai pontilhado para
          não sugerir uma queda que ainda não aconteceu */}
      <polyline
        points={pts
          .slice(0, -1)
          .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join(" ")}
        fill="none"
        stroke="var(--iris)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1={px}
        y1={py}
        x2={lx}
        y2={ly}
        stroke="var(--iris)"
        strokeOpacity="0.6"
        strokeWidth="1.5"
        strokeDasharray="2 2.5"
        strokeLinecap="round"
      />
      <circle className="anim-lg-dot" cx={lx} cy={ly} r="2.2" fill="var(--iris)" />
    </svg>
  );
}

function MicroStatSkeleton() {
  return (
    <div className="glass w-[132px] animate-pulse rounded-lg px-3 py-2">
      <div className="h-2.5 w-16 rounded bg-white/10" />
      <div className="mt-2 h-4 w-20 rounded bg-white/[0.08]" />
      <div className="mt-2 h-2 w-12 rounded bg-white/[0.06]" />
    </div>
  );
}

/* ============================================================
   PRIORITY BOARD — 4 cards, teto de 3 movimentos + o Radar. Curadoria de
   insights (Estação 04): cada card responde uma pergunta de negócio com dado
   REAL ou se declara honestamente vazio — nenhum número fabricado.
   ============================================================ */

function PriorityBoard() {
  const user = useAuthStore((s) => s.user);
  if (!biLigado(user)) return null; // os três cards vêm do BI
  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(310px,1fr)_minmax(340px,1.1fr)_1.3fr]">
      {/* Card 01 — Radar de Vendas REAL (Estação 04, rodada 3): antes era mock
          ("3 clientes há +45 dias" fixo); Hamilton pediu pra virar o Radar de
          verdade dentro do home. Gate próprio (podeUsarBi) embutido no card. */}
      <RadarVendasHomeCard />
      {/* Card 02 — Meta em língua de ação REAL (curadoria de insights): mata o
          mock fixo "Meta de Linha Pesada 68%". */}
      <MetaVendasCard />
      {/* Card 03 — ACOMPANHAMENTO (Hamilton, 2026-08-28): "temos dois cards
          vazios ali abaixo… liberar o espaço para informações mais
          relevantes" → "dois mapas de acompanhamentos.. um de vendas por
          industria e outra por grupo de lojas" → "tipo top 10, top20".

          Ocupa o espaço da Campanha (0 campanhas no tenant) MAIS a coluna
          estreita: um ranking com valores em R$ não cabe em 300px sem
          truncar nome ou número, e truncar dinheiro não é opção. */}
      <AcompanhamentoCard />
    </section>
  );
}

/* ── A FAIXA DOS DISCRETOS ────────────────────────────────────────────────
   Campanha e Promessas saem da fileira nobre e viram uma linha fina aqui —
   "mover para onde couberem, mas pensando no substituto" (Hamilton).

   E cada um só aparece QUANDO TEM O QUE DIZER: card que ocupa espaço para
   anunciar que está vazio é exatamente o desperdício que motivou esta
   mudança. Quando os dois estão vazios, a faixa inteira some e o painel
   fecha mais curto — o que ajuda no piso de 1366×768, onde a altura é a
   restrição.
   ──────────────────────────────────────────────────────────────────────── */
function FaixaDiscretos() {
  const { itensHoje, isLoading } = usePromessasHoje();
  const temPromessa = !isLoading && itensHoje.length > 0;
  const user = useAuthStore((s) => s.user);

  // Campanhas: o tenant não tem nenhuma ativa (medido). Enquanto o backend
  // não expuser a lista, o card não tem o que mostrar — e some.
  const temCampanha = false;

  /* O "Por que variou" NÃO é discreto — ele é o único card que responde a
     pergunta que o painel inteiro deixava sem resposta. Fica aqui só pela
     geometria (a faixa de 2 colunas serve à barra divergente), mas aparece
     SEMPRE que houver dado: some sozinho quando não há (o próprio card
     devolve null). Por isso ele fica FORA da condição de vazio abaixo.

     E a CARTEIRA veio para o lado dele (Hamilton, 2026-08-28). O par tem
     lógica além da geometria: "por que variou" é o dinheiro que se moveu,
     "carteira" é quem se moveu — a mesma pergunta pelos dois lados, lida numa
     linha só. Promessas e Campanha descem para a linha seguinte, e continuam
     aparecendo apenas quando têm o que dizer. */
  /* Promessas entram como TERCEIRA coluna da mesma fileira (não mais uma 5ª faixa): a home fecha em 4
     seções, e a altura é a restrição no piso 1366×768. Sem promessa (nem campanha), a fileira volta a 2. */
  const extra = temPromessa || temCampanha;
  if (!biLigado(user)) {
    // sem BI sobram só as promessas (CRM), quando houver
    return temPromessa ? (
      <section className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <PromessasHojeCard />
      </section>
    ) : null;
  }
  return (
    <section
      className={`mt-3 grid grid-cols-1 gap-3 ${extra ? "lg:grid-cols-[1fr_1.25fr_0.95fr]" : "lg:grid-cols-2"}`}
    >
      <PorQueVariouCard />
      <WalletCard />
      {temPromessa && <PromessasHojeCard />}
      {temCampanha && <CampanhaCard />}
    </section>
  );
}

/* ── CARD 02 — Oportunidade de vendas (meta REAL) ──────────────────────── */

function MetaVendasCard() {
  const user = useAuthStore((s) => s.user);
  if (!podeUsarBi(user)) {
    return (
      <BiLockedCard
        numberBadge="02"
        icon={Target}
        title="Oportunidade de vendas"
        desc="Quanto falta para bater a meta do período — e a projeção pelo seu ritmo atual."
      />
    );
  }
  return <MetaVendasCardReal />;
}

function MetaVendasCardReal() {
  const { openWindow } = useMdi();
  // Mesma query da Greeting (["bi","home","desempenho",...]) — cache
  // compartilhado do React Query, nenhuma requisição extra na tela.
  const { data, isLoading } = useDesempenhoHome(true);

  // A CORRIDA DO MÊS (Hamilton, 2026-07-06): dois hooks, um por grão — cada
  // um só busca dado de verdade no seu próprio grão ("dia" quando um mês
  // está selecionado; "mes" em "Ano todo", auto-desligado no outro caso).
  // useEvolucaoVendasHome não é exclusivo daqui: o ChartCardReal (mais
  // abaixo, mesma tela) já chama a mesma queryKey — cache compartilhado,
  // nenhuma requisição extra por causa deste card.
  const diaria = useEvolucaoDiariaHome(true);
  const anual = useEvolucaoVendasHome(true);

  if (isLoading || !data) {
    return (
      <div className="glass flex flex-col rounded-xl p-5">
        <div className="h-4 w-40 animate-pulse rounded bg-white/10" />
        <div className="mt-3 h-5 w-52 animate-pulse rounded bg-white/[0.08]" />
        <div className="mt-4 h-14 animate-pulse rounded-md bg-white/[0.04]" />
        <div className="mt-3 h-24 animate-pulse rounded-md bg-white/[0.03]" />
      </div>
    );
  }

  const meta = data.meta;
  const periodo = data.periodo;
  const ehAno = periodo?.tipo === "ano";
  const nomeMes = !ehAno && periodo?.label ? periodo.label.split("/")[0].toLowerCase() : null;

  // A corrida vem PRONTA do servidor (série e frase, 20/11/2026: "a tela nunca calcula") no grão certo pro período
  // selecionado. "Ano todo" NUNCA chama o endpoint diário (ele exige mês — ver useEvolucaoDiariaHome): a corrida
  // MENSAL vem do mesmo /evolucao-vendas que o ChartCardReal já usa, com a meta do período que o servidor já somou.
  const corrida = (ehAno ? anual.data : diaria.data)?.corrida.valores;
  const serie = corrida?.serie ?? null;
  const serieLoading = ehAno ? anual.isLoading : diaria.isLoading;
  const insight = corrida?.insight ?? null;

  if (!meta) {
    return (
      <div className="glass group relative flex flex-col rounded-xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_18px_44px_-18px_rgba(0,0,0,0.65)]">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-teal-glow/15 px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-teal-glow ring-1 ring-inset ring-teal-glow/30">
          <span className="font-mono">02</span> · Oportunidade de vendas
        </span>
        <h3 className="mt-3 font-display text-[18px] font-normal leading-snug tracking-tight text-foreground/80">
          Sem meta cadastrada{" "}
          {ehAno ? "para o ano" : nomeMes ? `para ${nomeMes}` : "para o período"}
        </h3>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
          Cadastre a meta da indústria para acompanhar o progresso aqui.
        </p>

        <CorridaMesChart serie={serie} insight={insight} loading={serieLoading} />

        <button
          onClick={() => openWindow("comissao")}
          className="mt-auto flex items-center justify-center gap-1.5 rounded-md border border-hair bg-white/[0.02] py-2 text-[12.5px] font-medium text-foreground transition hover:bg-white/[0.06]"
        >
          Ver evolução <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const bateu = meta.pct >= 100;
  const faltam = meta.faltam ?? Math.max(0, meta.alvo - meta.realizado);
  const contextoBatida = ehAno ? "do ano" : "do mês";
  const contextoFaltam = ehAno
    ? "para a meta do ano"
    : nomeMes
      ? `para a meta de ${nomeMes}`
      : "para a meta do mês";
  const titulo = bateu
    ? `Meta ${contextoBatida} batida — ${Math.round(meta.pct)}%`
    : `Faltam ${moneyCompact(faltam)} ${contextoFaltam}`;

  return (
    <div className="glass group relative flex flex-col rounded-xl p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_18px_44px_-18px_rgba(0,0,0,0.65)]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-teal-glow/15 px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-teal-glow ring-1 ring-inset ring-teal-glow/30">
          <span className="font-mono">02</span> · Oportunidade de vendas
        </span>
        <button
          type="button"
          onClick={() => openWindow("comissao")}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded text-[12px] font-medium text-teal-glow hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
        >
          Ver evolução <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      <div className="mt-2 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[18px] font-normal leading-snug tracking-tight">
            {titulo}
          </h3>
          {/* Só mostra a projeção quando ela diz algo NOVO — período já fechado
              (bateu, sem mais dias pela frente) faz projecao_pct==pct, e repetir
              o mesmo número no título e no subtítulo é ruído, não insight. */}
          {meta.projecao_pct != null && Math.round(meta.projecao_pct) !== Math.round(meta.pct) && (
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
              No seu ritmo, você fecha {contextoBatida} em{" "}
              <span className="font-semibold tabular-nums text-foreground">
                {Math.round(meta.projecao_pct)}%
              </span>
              .
            </p>
          )}
        </div>
        {/* Anel encolhido pro canto (Estação 04, 2ª rodada — o gráfico agora
            é O DONO do card e dobrou de área: o gauge cede ainda mais espaço
            sem perder a leitura "bati/não bati a meta" de relance). */}
        <MetaGauge pct={meta.pct} size={44} stroke={5} />
      </div>

      <CorridaMesChart serie={serie} insight={insight} loading={serieLoading} compacto />
    </div>
  );
}

/* ── CARD 03 — ACOMPANHAMENTO: indústrias × grupos de loja ──────────────
   Duas abas na mesma caixa, porque são a MESMA pergunta ("de onde vem o meu
   mês?") por dois cortes — e ocupar dois cards para isso devolveria o
   problema que este card veio resolver.

   O que a medição decidiu no desenho (agosto/2026 do lab):
     • INDÚSTRIAS são 10 no total → mostra TODAS (decisão de Hamilton). Um
       "top 10" aqui seria a lista inteira com nome de recorte;
     • GRUPOS são 67 → aí sim recorta (top 20), com o total declarado;
     • GRUPO REAL sozinho = 40% do mês. Por isso a manchete não é "quem é o
       maior" (o REP já sabe) e sim QUANTO ele depende dos três maiores.
   ─────────────────────────────────────────────────────────────────────── */

/* ── POR QUE VARIOU — o card de CAUSA (DMAIC etapa A) ────────────────────
   O painel inteiro respondia "o QUÊ". Este responde "POR QUÊ".

   Ranking e série são DECOMPOSIÇÃO, não causa: causa é dizer qual fator
   responde por quanto da variação. Medido no lab (agosto vs julho, comparação
   justa): o mês caiu R$ 251 mil, mas o quadro real é MOBENSANI −R$ 758 mil e
   IMA +R$ 468 mil. O saldo esconde os dois movimentos que importam — e é o
   saldo que o REP lia até hoje.
   ─────────────────────────────────────────────────────────────────────── */
function PorQueVariouCard() {
  const user = useAuthStore((s) => s.user);
  const podeVer = podeUsarBi(user);
  const { data, isLoading } = usePorQueVariou(podeVer);

  if (!podeVer) return null;
  if (isLoading) {
    return (
      <div className="glass animate-pulse rounded-xl p-5">
        <div className="h-3 w-32 rounded bg-white/10" />
        <div className="mt-3 h-4 w-64 rounded bg-white/[0.06]" />
      </div>
    );
  }
  const linhas = data?.contribuintes ?? [];
  if (linhas.length === 0) return null;

  const delta = Number(data?.delta_total ?? 0);
  const subiu = delta >= 0;
  /* Manchete = os DOIS extremos, não o saldo. Com MOBENSANI −758k e IMA +468k,
     dizer só "caiu 251k" apaga a informação que decide a ação. */
  const maiorQueda = linhas.filter((l) => l.delta < 0)[0];
  const maiorAlta = linhas.filter((l) => l.delta > 0)[0];

  return (
    <div className="glass relative flex flex-col overflow-hidden rounded-xl p-4">
      <div className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-wider text-iris">
        <Target className="h-3 w-3" /> Por que variou
      </div>

      <h3 className="mt-2 font-display text-[18px] font-normal leading-snug tracking-tight">
        {maiorQueda && maiorAlta ? (
          <>
            {maiorQueda.nome} caiu {moneyCompact(Math.abs(maiorQueda.delta))} — e {maiorAlta.nome}{" "}
            cobriu {moneyCompact(maiorAlta.delta)}.
          </>
        ) : maiorQueda ? (
          <>
            {maiorQueda.nome} caiu {moneyCompact(Math.abs(maiorQueda.delta))} — é a maior queda do
            período.
          </>
        ) : (
          <>
            {maiorAlta.nome} subiu {moneyCompact(maiorAlta.delta)} — puxou o período.
          </>
        )}
      </h3>

      <p className="mt-1 text-[12px] text-muted-foreground">
        Saldo {subiu ? "+" : "−"}
        {moneyCompact(Math.abs(delta))} vs {data?.base}
        {data?.concentracao_pct != null && (
          <> · os 3 maiores explicam {data.concentracao_pct}% do movimento</>
        )}
      </p>

      <div className="mt-2 space-y-0.5 border-t border-hair pt-2">
        {linhas.slice(0, 4).map((l, i) => {
          const maior = Math.max(...linhas.map((x) => Math.abs(x.delta))) || 1;
          const pct = (100 * Math.abs(l.delta)) / maior;
          const neg = l.delta < 0;
          return (
            <div key={l.nome} className="flex items-center gap-2">
              <span className="w-40 shrink-0 truncate text-[12px]" title={l.nome}>
                {l.nome}
              </span>
              {/* Barra divergente: queda cresce para a esquerda, alta para a
                  direita, a partir do MESMO eixo central. É a leitura que faz
                  "quem puxou pra baixo × quem puxou pra cima" saltar aos olhos
                  sem precisar ler sinal de menos. */}
              <div className="relative h-3 flex-1">
                <div className="absolute inset-y-0 left-1/2 w-px bg-white/15" />
                <div
                  className={`anim-lg-bar absolute inset-y-0 rounded-sm ${neg ? "bg-risk/50" : "bg-iris/50"}`}
                  style={{
                    ...(neg
                      ? { right: "50%", width: `${pct / 2}%`, transformOrigin: "right center" }
                      : { left: "50%", width: `${pct / 2}%` }),
                    animationDelay: `${i * 40}ms`,
                  }}
                />
              </div>
              <span
                className={`w-24 shrink-0 whitespace-nowrap text-right font-mono text-[12px] tabular-nums ${
                  neg ? "text-risk" : "text-iris"
                }`}
              >
                {neg ? "−" : "+"}
                {moneyCompact(Math.abs(l.delta))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type AbaAcompanhamento = "industrias" | "grupos";

/** Quantas linhas do ranking cabem na home no piso de 1366x768 (o resto está no Mapa de Vendas). */
const LINHAS_NA_HOME = 6;

function AcompanhamentoCard() {
  const user = useAuthStore((s) => s.user);
  const [aba, setAba] = useState<AbaAcompanhamento>("industrias");
  const podeVer = podeUsarBi(user);
  const { data, isLoading } = useAcompanhamentoHome(podeVer);

  if (!podeVer) {
    return (
      <BiLockedCard
        icon={BarChart3}
        title="Acompanhamento"
        desc="De onde vem o seu mês: ranking por indústria e por grupo de loja."
      />
    );
  }

  const linhas: LinhaAcompanhamento[] =
    aba === "industrias" ? (data?.industrias ?? []) : (data?.grupos ?? []);
  const total = Number(data?.total_periodo ?? 0);
  const top3 =
    aba === "industrias"
      ? data?.concentracao_top3_pct?.industrias
      : data?.concentracao_top3_pct?.grupos;

  /* A base do % de cada linha é o total da PRÓPRIA aba: nas indústrias é o
     mês inteiro, nos grupos é o que tem rede preenchida. Usar o total do mês
     nos dois faria as barras dos grupos mentirem para baixo. */
  const baseDaAba =
    aba === "industrias" ? total : linhas.reduce((s, l) => s + Number(l.valor || 0), 0);

  const manchete =
    top3 == null
      ? "Sem venda no período."
      : aba === "industrias"
        ? `Suas 3 maiores indústrias são ${top3}% do período.`
        : `Seus 3 maiores grupos são ${top3}% do período.`;

  return (
    <div className="glass relative flex h-full flex-col overflow-hidden rounded-xl p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-wider text-iris">
          <BarChart3 className="h-3 w-3" /> Acompanhamento
        </div>
        {/* Abas: dois cortes da mesma pergunta. */}
        <div className="flex gap-1 rounded-md bg-white/[0.04] p-0.5">
          {(
            [
              ["industrias", "Indústrias"],
              ["grupos", "Grupos de loja"],
            ] as const
          ).map(([k, rotulo]) => (
            <button
              key={k}
              onClick={() => setAba(k)}
              className={`rounded px-2.5 py-1 text-[12px] font-medium transition-colors ${
                aba === k
                  ? "bg-white/[0.10] text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="mt-3 animate-pulse space-y-2">
          <div className="h-4 w-56 rounded bg-white/10" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-6 rounded bg-white/[0.04]" />
          ))}
        </div>
      ) : linhas.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">
          Nenhuma venda registrada no período selecionado.
        </p>
      ) : (
        <>
          <h3 className="mt-2.5 font-display text-[18px] font-normal leading-snug tracking-tight">
            {manchete}
          </h3>

          <div className="mt-2.5 min-h-0 flex-1 space-y-0.5 border-t border-hair pt-2">
            {linhas.slice(0, LINHAS_NA_HOME).map((l, i) => {
              const pct = baseDaAba > 0 ? (100 * Number(l.valor)) / baseDaAba : 0;
              return (
                <div key={`${l.nome}-${i}`} className="group relative">
                  {/* A barra é o fundo da linha, não um elemento à parte:
                      lê-se o ranking inteiro sem o olho pular de coluna. */}
                  <div
                    className="anim-lg-bar absolute inset-y-0 left-0 rounded bg-iris/[0.13]"
                    style={{ width: `${Math.max(1.5, pct)}%`, animationDelay: `${i * 40}ms` }}
                    aria-hidden
                  />
                  <div className="relative flex items-center justify-between gap-2 px-1.5 py-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-4 shrink-0 text-right font-mono text-[12px] text-muted-foreground">
                        {i + 1}
                      </span>
                      <span className="truncate text-[12px]" title={l.nome}>
                        {l.nome}
                      </span>
                      {/* Nº de lojas só faz sentido no corte por grupo. */}
                      {aba === "grupos" && l.clientes > 1 && (
                        <span className="shrink-0 text-[12px] text-muted-foreground">
                          {l.clientes} lojas
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 font-mono text-[12px]">
                      <span className="tabular-nums">{moneyCompact(Number(l.valor))}</span>
                      <span className="w-9 text-right text-[12px] tabular-nums text-muted-foreground">
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Rodapé confessa o recorte e a cobertura — sem isso o REP soma as
              linhas, compara com o KPI do topo e acha que falta dinheiro. */}
          <div className="mt-2 border-t border-hair pt-2 text-[12px] text-muted-foreground">
            {aba === "industrias" ? (
              <>
                {linhas.length > LINHAS_NA_HOME
                  ? `As ${LINHAS_NA_HOME} maiores de ${linhas.length} indústrias com venda no período.`
                  : `Todas as ${linhas.length} indústrias com venda no período.`}
              </>
            ) : (
              <>
                {Math.min(linhas.length, LINHAS_NA_HOME)} de {data?.grupos_total ?? linhas.length}{" "}
                grupos
                {data?.grupos_cobertura_pct != null && (
                  <> · {data.grupos_cobertura_pct}% do período tem rede cadastrada</>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ── CARD 03 — Campanha em destaque: honesto (0 campanhas no tenant) ──── */

function CampanhaCard() {
  return (
    <div className="glass flex flex-col rounded-xl p-5">
      <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground ring-1 ring-inset ring-white/10">
        <span className="font-mono">03</span> · Campanha em destaque
      </span>
      <div className="flex flex-1 flex-col items-start justify-center gap-2 py-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-white/[0.05] text-muted-foreground">
          <Megaphone className="h-4 w-4" aria-hidden />
        </div>
        <h3 className="text-[14.5px] font-semibold leading-snug text-foreground/80">
          Nenhuma campanha ativa no momento
        </h3>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          Quando houver campanha de indústria, ela aparece aqui.
        </p>
      </div>
    </div>
  );
}

/* ── CARD 04 — Promessas de hoje (REAL, CRM — não é BI-gated) ──────────── */

function PromessasHojeCard() {
  const { openWindow } = useMdi();
  const { itensHoje, atrasadas, hoje, isLoading } = usePromessasHoje();
  const cumprir = useCumprirFollowup();
  const top2 = itensHoje.slice(0, 2);

  const manchete =
    itensHoje.length === 0
      ? "Nenhuma promessa pendente hoje. Tudo em dia."
      : atrasadas > 0 && hoje > 0
        ? `${itensHoje.length} promessas pedem atenção hoje`
        : atrasadas > 0
          ? `${atrasadas} promessa${atrasadas === 1 ? "" : "s"} atrasada${atrasadas === 1 ? "" : "s"}`
          : `${hoje} promessa${hoje === 1 ? "" : "s"} vence${hoje === 1 ? "" : "m"} hoje`;

  return (
    <div className="glass relative flex flex-col overflow-hidden rounded-xl p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-wider text-teal-glow">
          <Handshake className="h-3 w-3" /> Promessas de hoje
        </div>
        <button
          type="button"
          onClick={() => openWindow("crm")}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded text-[12px] font-medium text-teal-glow hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
        >
          Ver prometidos <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {isLoading ? (
        <div className="mt-3 animate-pulse space-y-2.5">
          <div className="h-4 w-48 rounded bg-white/10" />
          <div className="mt-3 h-12 rounded-md bg-white/[0.04]" />
          <div className="h-12 rounded-md bg-white/[0.03]" />
        </div>
      ) : (
        <>
          <h3 className="mt-2 font-display text-[18px] font-normal leading-snug tracking-tight">
            {manchete}
          </h3>

          {top2.length > 0 && (
            <div className="mt-2 space-y-0.5 border-t border-hair pt-2">
              {top2.map((f) => (
                <PromessaRow
                  key={f.crm_followup_id}
                  f={f}
                  onCumprir={() => void cumprir(f.crm_followup_id)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PromessaRow({ f, onCumprir }: { f: Followup; onCumprir: () => void }) {
  const { texto } = motivoFollowup(f);
  const telHref = telLink(f.cli_fone1 ?? undefined);

  function ligar(e: React.MouseEvent) {
    e.stopPropagation();
    if (telHref) window.location.href = telHref;
  }
  function cumprirClick(e: React.MouseEvent) {
    e.stopPropagation();
    onCumprir();
  }

  return (
    <div className="flex items-center gap-2 rounded-md py-1.5 text-[12px]">
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${f.atraso_dias > 0 ? "bg-risk" : "bg-attention"}`}
        aria-label={f.atraso_dias > 0 ? "atrasado" : "vence hoje"}
        title={f.atraso_dias > 0 ? "atrasado" : "vence hoje"}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-foreground">{f.cli_nomred || "—"}</div>
        <div className="truncate text-[12px] text-muted-foreground">{texto}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {telHref && (
          <button
            type="button"
            onClick={ligar}
            title="Ligar"
            aria-label={`Ligar para ${f.cli_nomred}`}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition hover:bg-white/10 hover:text-sh-red"
          >
            <Phone className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={cumprirClick}
          title="Cumpri"
          aria-label={`Marcar compromisso com ${f.cli_nomred} como cumprido`}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition hover:bg-white/10 hover:text-iris"
        >
          <Check className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function WalletCard() {
  const user = useAuthStore((s) => s.user);
  if (!podeUsarBi(user)) {
    return (
      <BiLockedCard
        icon={Users}
        title="Carteira de clientes"
        desc="Quem está com você, quem está esfriando e quem precisa de uma ligação hoje — atualizado ao vivo pelo BI."
      />
    );
  }
  return <WalletCardReal />;
}

function WalletCardReal() {
  const { openWindow } = useMdi();
  const { data, isLoading } = useCarteiraHome();
  // NOVIDADE, não estoque (Estação 04, ponto 5): quem CRUZOU os 90 dias sem
  // compra ESTA SEMANA — o estoque acumulado já está em "Atenção"; a notícia
  // é quem entrou na faixa agora, ainda quente pra uma ligação.
  const { data: movimentos, isLoading: movLoading } = useMovimentosHome();
  const cruzaramQtd = movimentos?.cruzaram_atencao?.qtd ?? 0;
  const cruzaramItens = movimentos?.cruzaram_atencao?.itens ?? [];
  const fraseNovidade = `${cruzaramQtd} cliente${cruzaramQtd === 1 ? "" : "s"} cruz${cruzaramQtd === 1 ? "ou" : "aram"} os 90 dias sem compra esta semana — ainda est${cruzaramQtd === 1 ? "á" : "ão"} quente${cruzaramQtd === 1 ? "" : "s"}.`;

  return (
    <div className="glass flex h-full flex-col rounded-xl p-4">
      <div className="flex items-start justify-between gap-2">
        <SectionHeader
          icon={Users}
          title="Carteira de clientes"
          tight
          detalhe={
            "Quem está com você — e quem está te deixando.\n\n" +
            "O que este card mostra\n" +
            "O ESFRIAMENTO da sua carteira: em vez de um total de clientes, três " +
            "faixas de quanto tempo faz que cada um comprou. Serve para você ver " +
            "quem está saindo enquanto dá tempo de ligar.\n\n" +
            "A régua (a mesma do BI)\n" +
            "Parte de quem comprou nos últimos 12 meses — só clientes e " +
            "indústrias ativos; filiais entram. As faixas são contadas a partir " +
            "do último pedido lançado na base, não da data de hoje.\n\n" +
            "Ativos: a última compra foi há até 180 dias.\n" +
            "Atenção: a última compra foi há 90 dias ou mais.\n" +
            "Inativos: a última compra foi há mais de 180 dias.\n\n" +
            "🔴 As faixas SE SOBREPÕEM\n" +
            "Quem está há 200 dias sem comprar conta em 'Atenção' (90 ou mais) e " +
            "em 'Inativos' (mais de 180). Cada número responde uma pergunta " +
            "diferente, não são fatias de um bolo.\n\n" +
            "Quem não entra\n" +
            "Só pedidos que contam como venda (situação P ou F). Quem comprou " +
            "há mais de 12 meses, ou nunca comprou, não aparece em nenhuma faixa."
          }
        />
        <button
          type="button"
          onClick={() => openWindow("crm")}
          className="flex shrink-0 items-center gap-1 rounded text-[12px] font-medium text-iris hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
        >
          Ver carteira completa <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      {isLoading || !data ? (
        <div className="mt-2 grid grid-cols-3 gap-3 border-y border-hair py-2.5">
          <WalletStatSkeleton />
          <WalletStatSkeleton />
          <WalletStatSkeleton />
        </div>
      ) : (
        <>
          <div className="mt-2 grid grid-cols-3 gap-3 border-y border-hair py-2.5">
            <WalletStat
              label="Ativos"
              value={String(data.ativos.qtd)}
              barPct={pctDaMaior(data.ativos.qtd, data)}
              delta={fmtDeltaPct(data.ativos.delta_pct)}
              up={data.ativos.delta_pct >= 0}
              hint={`${data.periodo?.label ? `Recorte: ${data.periodo.label}. ` : ""}Compraram nos últimos 180 dias, entre quem comprou nos últimos 12 meses (${data.base?.qtd ?? "—"} clientes). Só clientes e indústrias ativos; filiais entram. Contado a partir do último pedido lançado na base, não da data de hoje. É a mesma régua do BI. O delta compara a mesma conta deslocada 30 dias.`}
            />
            <WalletStat
              label="Atenção"
              value={String(data.atencao.qtd)}
              barPct={pctDaMaior(data.atencao.qtd, data)}
              chip="Atenção"
              tone="attention"
              hint={`${data.periodo?.label ? `Recorte: ${data.periodo.label}. ` : ""}Última compra há 90 dias ou mais, entre quem comprou nos últimos 12 meses. É a faixa de quem ainda dá para reconquistar. NÃO é exclusiva: quem passou de 180 dias também está em "Inativos". Os cartões não somam a carteira.`}
            />
            <WalletStat
              label="Inativos"
              /* Último da linha: o balão abre para dentro, senão vaza da tela. */
              hintAlign="right"
              value={String(data.inativos.qtd)}
              barPct={pctDaMaior(data.inativos.qtd, data)}
              chip="Ação sugerida"
              tone="risk"
              hint={`${data.periodo?.label ? `Recorte: ${data.periodo.label}. ` : ""}Última compra há mais de 180 dias, entre quem comprou nos últimos 12 meses (ainda dentro da base, mas já sem comprar há dois trimestres). Contado do último pedido lançado na base. Quem nunca comprou, ou comprou só há mais de 12 meses, não entra.`}
            />
          </div>

          <div
            role="note"
            className="mt-1.5 flex items-center gap-2 rounded-md border border-white/10 bg-white/[0.02] px-2.5 py-1 text-[12px] leading-snug text-muted-foreground"
          >
            <Info className="h-3.5 w-3.5 shrink-0 text-iris/80" aria-hidden />
            <span className="truncate">
              As faixas se sobrepõem — não some os três para achar o total da carteira.
            </span>
          </div>

          {movLoading || !movimentos ? (
            <div className="mt-3 h-9 animate-pulse rounded-md bg-white/[0.02]" />
          ) : cruzaramQtd > 0 ? (
            <div
              className="mt-1.5 flex items-start gap-2 rounded-md border border-hair bg-white/[0.02] px-2.5 py-1.5 text-[12px] leading-snug text-muted-foreground"
              title={cruzaramItens
                .map((c) => `${c.cli_nomred} ${moneyCompact(c.valor_12m)}`)
                .join("\n")}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-attention" />
              <span className="line-clamp-2 min-w-0">
                {fraseNovidade}
                {cruzaramItens.length > 0 && (
                  <span className="text-foreground/70">
                    {" "}
                    {cruzaramItens
                      .slice(0, 2)
                      .map((c) => `${c.cli_nomred} (${moneyCompact(c.valor_12m)})`)
                      .join(", ")}
                    {cruzaramItens.length > 2 ? "…" : ""}
                  </span>
                )}
              </span>
            </div>
          ) : (
            <div className="mt-1.5 flex items-center gap-2 rounded-md border border-hair bg-white/[0.02] px-2.5 py-1.5 text-[12px] text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-iris" />
              Ninguém cruzou a linha dos 90 dias esta semana.
            </div>
          )}
        </>
      )}

      {/* "carteira" era a janela MOCK do protótipo Lovable ("86 ativos · 9
          em risco" hardcoded) — o CRM Radar É a carteira de verdade (Ficha
          360º, follow-ups, captura de visita). Estação 04 (P3): mata o
          último link pro mock. */}
    </div>
  );
}

function WalletStat({
  label,
  value,
  delta,
  up,
  chip,
  tone,
  hint,
  barPct,
  /* Lado em que o balão abre. O ÚLTIMO card da linha fica colado na borda
     direita do card-pai; abrindo à esquerda (`left-0`), o texto sai da tela —
     visto em 2026-08-29, com "Última com…" e "aparece nã…" cortados no
     tooltip do "45+ dias". Quem está na ponta abre para dentro. */
  hintAlign = "left",
}: {
  label: string;
  value: string;
  delta?: string;
  up?: boolean;
  chip?: string;
  tone?: "attention" | "risk";
  hint?: string;
  /** Largura da barra (0-100) em relação à MAIOR das três faixas — comparação, nunca fatia de um total. */
  barPct?: number;
  hintAlign?: "left" | "right";
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-[12px] uppercase tracking-wider text-muted-foreground">
        <span>{label}</span>
        {hint && (
          <span
            tabIndex={0}
            aria-label={`Como ${label} é calculado`}
            className="group relative inline-flex h-3.5 w-3.5 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground/60 outline-none transition hover:text-foreground focus:text-foreground"
          >
            <Info className="h-3 w-3" aria-hidden />
            <span
              role="tooltip"
              className={`pointer-events-none absolute bottom-full ${hintAlign === "right" ? "right-0" : "left-0"} z-40 mb-2 hidden w-64 rounded-md border border-white/15 bg-[oklch(0.16_0.02_220)] px-3 py-2 text-left text-[12px] normal-case leading-snug tracking-normal text-foreground shadow-xl group-hover:block group-focus-within:block`}
            >
              {hint}
            </span>
          </span>
        )}
      </div>
      <div className="mt-0.5 font-display text-[26px] leading-none tabular-nums">{value}</div>
      {barPct != null && (
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
          <div
            className={`anim-lg-bar h-full rounded-full ${
              tone === "risk"
                ? "bg-risk/70"
                : tone === "attention"
                  ? "bg-attention/70"
                  : "bg-iris/70"
            }`}
            style={{ width: `${Math.max(2, barPct)}%` }}
          />
        </div>
      )}
      {delta && (
        <div className={`mt-0.5 text-[12px] font-medium ${up ? "text-iris" : "text-risk"}`}>
          {delta}
        </div>
      )}
      {chip && (
        <span
          className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[12px] font-medium ${
            tone === "attention" ? "bg-attention/15 text-attention" : "bg-risk/15 text-risk"
          }`}
        >
          {chip}
        </span>
      )}
    </div>
  );
}

/** Largura (0-100) de uma faixa em relação à maior das três: as faixas se SOBREPÕEM, então é comparação, não partição. */
function pctDaMaior(
  qtd: number,
  d: { ativos: { qtd: number }; atencao: { qtd: number }; inativos: { qtd: number } },
): number {
  const maior = Math.max(d.ativos.qtd, d.atencao.qtd, d.inativos.qtd, 1);
  return (100 * qtd) / maior;
}

/** "AAAA-MM-DD" → "dd/mm" (o recorte do ano parcial). */
function dataCurtaBR(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

/** O ⓘ da meta da home (F5 P-3): a definição única da casa, citada por extenso — sem nome técnico. */
function notaDaMeta(
  meta: NonNullable<DesempenhoHome["meta"]>,
  periodo: DesempenhoHome["periodo"],
): string {
  const partes = [
    "Só entram as indústrias ativas que têm meta cadastrada no ano, tanto na meta quanto no realizado (a mesma conta da aba Metas do BI).",
  ];
  if (periodo?.tipo === "ano" && meta.meses_fechados)
    partes.push(
      `No ano, conta só os meses já fechados (${meta.meses_fechados} de 12), não a meta do ano inteiro.`,
    );
  if ((meta.fora_da_meta ?? 0) > 0)
    partes.push(
      `${money(meta.fora_da_meta ?? 0)} vendidos por indústrias sem meta ficam fora do percentual.`,
    );
  return partes.join(" ");
}

function WalletStatSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="h-2.5 w-14 rounded bg-white/10" />
      <div className="mt-2 h-6 w-10 rounded bg-white/[0.08]" />
    </div>
  );
}

function ExpandBtn({ windowKey }: { windowKey: WindowKey }) {
  const { openWindow } = useMdi();
  return (
    <button
      onClick={() => openWindow(windowKey)}
      title="Abrir em janela"
      className="flex h-7 w-7 items-center justify-center rounded-md border border-hair bg-white/[0.02] text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground"
    >
      <ArrowUpRight className="h-3 w-3" />
    </button>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  hint,
  /* O balão do CARD INTEIRO — o que ele quer dizer e como os números nascem.
     Diferente do `hint`, que é a frase curta impressa na tela: este é texto
     longo, atrás do ⓘ ao lado do título.

     Por que os dois existem (Hamilton, 2026-08-29 — "esse card precisa de um
     tooltip bem grande descrevendo o que ele quer transmitir e como chegamos
     aos números"): os ⓘ de cada número explicam a FÓRMULA daquele número; o
     card como um todo não explicava a INTENÇÃO nem de onde vem o dado. Sem
     isso, quem lê monta a própria hipótese — e a hipótese natural aqui
     ("somando dá minha carteira") é justamente a errada. */
  detalhe,
  tight,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
  detalhe?: string;
  tight?: boolean;
}) {
  return (
    <div className={tight ? "" : "mb-1"}>
      <div className="flex items-center gap-2">
        {Icon && (
          <div className="flex h-6 w-6 items-center justify-center rounded bg-white/[0.06]">
            <Icon className="h-3 w-3 text-muted-foreground" />
          </div>
        )}
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {detalhe && (
          <span
            tabIndex={0}
            aria-label={`O que ${title} mostra e como os números são calculados`}
            className="group relative inline-flex h-3.5 w-3.5 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground/60 outline-none transition hover:text-foreground focus:text-foreground"
          >
            <Info className="h-3 w-3" aria-hidden />
            {/* `w-96` e não `w-64` dos números: aqui cabe explicação de
                conjunto. `hidden`→`block` (e não `invisible`+opacity): um balão invisível
                MAS no fluxo de rolagem inflava a página em ~270px no piso 1366×768 (F6 passo 4).
                Abre para CIMA: o card mora no pé da home. `whitespace-pre-line` para o texto respirar em
                blocos — parede de texto num balão ninguém lê. */}
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-0 z-40 mb-2 hidden w-96 max-w-[calc(100vw-3rem)] whitespace-pre-line rounded-md border border-white/15 bg-[oklch(0.16_0.02_220)] px-3 py-2.5 text-left text-[12px] normal-case leading-relaxed tracking-normal text-foreground shadow-xl group-hover:block group-focus-within:block"
            >
              {detalhe}
            </span>
          </span>
        )}
      </div>
      {hint && <p className="mt-0.5 text-[12px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/* ============================================================
   PAGE
   ============================================================ */

function Cockpit() {
  const user = useAuthStore((s) => s.user);
  const [portal, setPortal] = useState<Portal>("Portal Executivo");
  // Estado do período (pílulas ano+mês) elevado aqui — 1 Provider pra tela
  // inteira, os 3 hooks de vitais (Greeting/WalletCardReal/ChartCardReal) leem
  // dele. Só busca /periodos quando o BI está entitled (podeUsarBi).
  return (
    <PeriodoHomeProvider enabled={podeUsarBi(user)}>
      <div className="relative min-h-screen text-foreground">
        <Stage />
        <TopBar activePortal={portal} setActivePortal={setPortal} />
        <main className="mx-auto max-w-[1600px] space-y-3 py-3 pb-10 pl-[calc(1.5rem+var(--sb-w,0px))] pr-6 transition-[padding] duration-200">
          {portal === "Centro estatístico" ? (
            <CentroEstatistico />
          ) : (
            <>
              {/* entrada escalonada: cada faixa sobe 80ms depois da anterior */}
              <div className="anim-lg-rise">
                <Greeting />
              </div>
              {/* relative z-[5]: o painel "IRIS descobriu" abre POR CIMA das faixas seguintes (e abaixo das janelas MDI, que começam em 11) (cada faixa
              é um contexto de empilhamento por causa da animação de entrada) */}
              <div className="anim-lg-rise relative z-[5]" style={{ animationDelay: "80ms" }}>
                <FaixaDoDia />
              </div>
              <div className="anim-lg-rise" style={{ animationDelay: "160ms" }}>
                <PriorityBoard />
                <FaixaDiscretos />
              </div>
            </>
          )}
        </main>
        <StatusBar />
      </div>
    </PeriodoHomeProvider>
  );
}
