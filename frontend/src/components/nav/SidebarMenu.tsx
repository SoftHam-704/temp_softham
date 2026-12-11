import { useEffect, useMemo, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { ChevronDown, LogOut, Search } from "lucide-react";
import { useMdi, type WindowKey } from "@/lib/mdi";
import { abrirIris } from "@/lib/irisAbrir";
import { MENU_CATEGORIES, TONE_STYLES, type MenuItem } from "./menuData";
import {
  useAuthStore,
  podeUsarBi,
  integracoesLigadas,
  podeUsarIris,
  roleLevel,
  ROLE_LEVEL,
} from "@/stores/useAuthStore";
import { telaQueBloqueiaJanela } from "@/lib/permissoes";
import { abrirCrm, useCrmDisponivel } from "@/lib/customersCrm";

/**
 * MENU LATERAL PERMANENTE — o 2º jeito de achar um módulo, ao lado do Ctrl+M (Hamilton, 09/10/2026: "reclamaram do
 * visual poluído do menu atual, dificultando encontrar a opção"; depois: "ajuste o sidebar para ficar permanente").
 *
 * ── DE ONDE VEIO ───────────────────────────────────────────────────────────
 * Técnica do sidebar de referência (acordeão por categoria, vidro com blur, pontinho antes de cada subitem, seta que
 * gira) + três recursos do V1 (`AppSidebar.tsx`): AUTO-OCULTAR, CARD DA IRIS e a ÁREA DO USUÁRIO.
 * Mudanças deliberadas, e o porquê:
 *  1. A altura do submenu NÃO é número fixo (`150px`/`200px` por seção): é `grid-template-rows 0fr→1fr`.
 *  2. Cada categoria é um BOTÃO com `aria-expanded`, não um radio: o radio não deixa fechar de novo a seção aberta.
 *  3. PERMANENTE ≠ ocupar a tela: com auto-ocultar (o padrão) fica um TRILHO de 64px e a barra se expande por cima ao
 *     passar o mouse. O piso é 1366×768 e a home foi medida nele; 260px fixos tirariam ~19% da largura. Desmarcando
 *     "Auto-ocultar", a barra fica fixa em 260px e o conteúdo e as janelas se afastam dela.
 *
 * O espaço que a barra RESERVA vai para a variável CSS `--sb-w` no <html> (lida pelo `<main>` da home e pela
 * geometria das janelas MDI) — um número só, em um lugar só.
 *
 * Mesmas regras de visibilidade do MegaMenu (entitlement da IRIS e grupo de usuário). Item ainda não construído
 * aparece apagado e NÃO clica ("ainda não").
 *
 * Card da IRIS: o do V1 girava mensagens fixas ("Sincronizando emails", "Processando pedidos"). No V2 isso seria
 * afirmar uma atividade que não existe — então a linha é estática e verdadeira: o que a IRIS faz aqui é responder.
 */

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const RAIL_W = 64;
const FULL_W = 260;
const CHAVE_AUTO_OCULTAR = "repone.sidebar.auto-ocultar";

const PAPEL: Record<string, string> = {
  user: "Representante",
  manager: "Gerência",
  admin: "Administrador",
  superadmin: "Administrador",
};

function lerAutoOcultar(): boolean {
  try {
    return localStorage.getItem(CHAVE_AUTO_OCULTAR) !== "false"; // padrão: ligado (trilho)
  } catch {
    return true;
  }
}

export function SidebarMenu() {
  const { openWindow } = useMdi();
  const crmDisponivel = useCrmDisponivel();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const [autoOcultar, setAutoOcultar] = useState(lerAutoOcultar);
  const [hover, setHover] = useState(false);
  const [secao, setSecao] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const expandida = !autoOcultar || hover;
  const largura = expandida ? FULL_W : RAIL_W;
  const reservado = autoOcultar ? RAIL_W : FULL_W;

  /* O espaço reservado vira variável CSS do documento; sai de cena junto com a barra. */
  useEffect(() => {
    if (!user) return;
    document.documentElement.style.setProperty("--sb-w", `${reservado}px`);
    return () => {
      document.documentElement.style.removeProperty("--sb-w");
    };
  }, [reservado, user]);

  const alternarAutoOcultar = (v: boolean) => {
    setAutoOcultar(v);
    setHover(false);
    setSecao(null);
    try {
      localStorage.setItem(CHAVE_AUTO_OCULTAR, String(v));
    } catch {
      /* preferência é conveniência: falhar aqui não pode travar a barra */
    }
  };

  const categorias = useMemo(() => {
    const permitido = (item: MenuItem) => {
      if (item.requires === "iris" && !podeUsarIris(user)) return false;
      if (item.requires === "crm" && !crmDisponivel) return false;
      if (item.requires === "bi" && !podeUsarBi(user)) return false;
      if (item.requires === "integracoes" && !integracoesLigadas(user)) return false;
      /* P4: a conta-corrente das representadas é só do administrador (o servidor barra com 403 de qualquer jeito). */
      if (item.requires === "master" && roleLevel(user) < ROLE_LEVEL.admin) return false;
      /* Telas que o servidor só abre para gerência+ (403 para o REP). */
      if (item.requires === "gerencia" && roleLevel(user) < ROLE_LEVEL.manager) return false;
      if (item.window && telaQueBloqueiaJanela(user, item.window)) return false;
      return true;
    };
    const termos = norm(q.trim()).split(/\s+/).filter(Boolean);
    return MENU_CATEGORIES.map((cat) => ({
      cat,
      itens: cat.items.filter(permitido).filter((item) => {
        if (!termos.length) return true;
        const palheiro = norm(`${item.label} ${item.desc ?? ""} ${cat.label}`);
        return termos.every((t) => palheiro.includes(t));
      }),
    })).filter((c) => c.itens.length > 0);
  }, [q, user, crmDisponivel]);

  if (!user) return null;

  const buscando = q.trim().length > 0;
  const nome = [user.nome, user.sobrenome].filter(Boolean).join(" ").trim() || "Usuário";
  const iniciais =
    [user.nome?.[0], user.sobrenome?.[0]].filter(Boolean).join("").toUpperCase() || "?";

  const abrirItem = (item: MenuItem) => {
    if (item.acao === "abrir-crm") {
      void abrirCrm();
      return;
    }
    if (!item.window) return;
    openWindow(item.window as WindowKey, item.ctx ? { ctx: item.ctx } : undefined);
  };

  const sair = () => {
    logout();
    void router.navigate({ to: "/login" });
  };

  return (
    <aside
      aria-label="Menu lateral"
      onMouseEnter={() => autoOcultar && setHover(true)}
      onMouseLeave={() => {
        if (!autoOcultar) return;
        setHover(false);
        setSecao(null);
      }}
      style={{ width: largura }}
      className="chassis fixed bottom-9 left-0 top-14 z-[70] flex flex-col gap-2 overflow-hidden rounded-r-[22px] border-l-0 p-2 text-chassis-text shadow-[0_24px_60px_-20px_rgba(0,0,0,0.7)] transition-[width] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none"
    >
      {/* busca — no trilho vira só a lupa */}
      {expandida ? (
        <label className="mx-1 flex h-9 shrink-0 items-center gap-2 rounded-md border border-chassis-border bg-chassis/60 px-2.5 text-chassis-muted focus-within:border-teal-glow/50">
          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar módulo…"
            aria-label="Buscar módulo"
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-chassis-text outline-none placeholder:text-chassis-muted"
          />
        </label>
      ) : (
        <div
          className="flex h-9 shrink-0 items-center justify-center text-chassis-muted"
          aria-hidden
        >
          <Search className="h-4 w-4" />
        </div>
      )}

      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden">
        {categorias.length === 0 && expandida && (
          <p className="px-2 py-4 text-[12px] text-chassis-muted">Nada encontrado para “{q}”.</p>
        )}
        {categorias.map(({ cat, itens }) => {
          const Icone = cat.icon;
          const tom = TONE_STYLES[cat.tone];
          const aberta = expandida && (buscando || secao === cat.label);
          return (
            <div key={cat.label}>
              <button
                type="button"
                aria-expanded={aberta}
                title={expandida ? undefined : cat.label}
                onClick={() => setSecao(secao === cat.label ? null : cat.label)}
                className={`flex h-11 w-full cursor-pointer items-center gap-3 rounded-md text-left text-[13.5px] text-chassis-text transition hover:bg-chassis-text/[0.05] ${
                  expandida ? "px-3" : "justify-center px-0"
                } ${aberta ? "bg-chassis-text/[0.08]" : ""}`}
              >
                <Icone className={`h-[18px] w-[18px] shrink-0 ${tom.chip}`} />
                {expandida && (
                  <>
                    <span className="flex-1 truncate">{cat.label}</span>
                    <span className="font-mono text-[12px] tabular-nums text-chassis-muted">
                      {itens.length}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-chassis-muted transition-transform duration-300 ${aberta ? "rotate-180" : ""}`}
                    />
                  </>
                )}
              </button>
              {/* 0fr → 1fr: a altura vem do conteúdo, sem número mágico por seção */}
              <div
                className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
                  aberta ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                }`}
              >
                <ul className="min-h-0 overflow-hidden" inert={!aberta}>
                  {itens.map((item) => (
                    <li key={item.label}>
                      <button
                        type="button"
                        disabled={!item.window && !item.acao}
                        onClick={() => abrirItem(item)}
                        title={item.desc}
                        className="relative flex h-9 w-full cursor-pointer items-center gap-2 rounded-md pl-[52px] pr-3 text-left text-[12.5px] text-chassis-text/80 transition before:absolute before:left-6 before:top-1/2 before:h-[5px] before:w-[5px] before:-translate-y-1/2 before:rounded-full before:bg-chassis-border hover:bg-chassis-text/[0.05] hover:text-chassis-text hover:before:bg-teal-glow disabled:cursor-default disabled:text-chassis-muted disabled:hover:bg-transparent disabled:hover:before:bg-chassis-border"
                      >
                        <span className="flex-1 truncate">{item.label}</span>
                        {!item.window && !item.acao && (
                          <span className="font-mono text-[12px] uppercase tracking-wider text-chassis-muted">
                            ainda não
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </nav>

      {/* ── Card da IRIS (do V1) — só para quem pode usar a IRIS conversacional ── */}
      {podeUsarIris(user) && (
        <button
          type="button"
          onClick={abrirIris}
          title="Abrir a IRIS (Ctrl+K)"
          className={`relative flex shrink-0 cursor-pointer overflow-hidden rounded-[10px] border border-teal-glow/25 bg-teal-glow/[0.06] text-left transition hover:border-teal-glow/50 hover:bg-teal-glow/[0.12] ${
            expandida
              ? "mx-1 flex-col gap-1 px-2.5 py-1.5"
              : "mx-auto h-[46px] w-[46px] items-center justify-center"
          }`}
        >
          <span className="flex items-center gap-2">
            <img
              src="/iris-avatar.png"
              alt="IRIS"
              className={`shrink-0 rounded-full border-[1.5px] border-teal-glow/70 object-cover object-top ${
                expandida ? "h-9 w-9" : "h-8 w-8"
              }`}
            />
            {expandida && (
              <>
                <span className="text-[12px] font-bold uppercase tracking-[0.12em] text-teal-glow">
                  IRIS · ativa
                </span>
                <kbd className="ml-auto rounded border border-chassis-border px-1.5 py-px font-mono text-[12px] text-chassis-muted">
                  Ctrl K
                </kbd>
              </>
            )}
          </span>
          {expandida && (
            <span className="truncate text-[12px] text-chassis-muted">
              Pergunte sobre a sua carteira
            </span>
          )}
        </button>
      )}

      {/* ── Rodapé: auto-ocultar, empresa, usuário e sair (do V1) ── */}
      <footer className="shrink-0 border-t border-chassis-border pt-1.5">
        {expandida && (
          <label className="flex cursor-pointer items-center gap-2 px-2 pb-1.5">
            <input
              type="checkbox"
              checked={autoOcultar}
              onChange={(e) => alternarAutoOcultar(e.target.checked)}
              className="h-3.5 w-3.5 cursor-pointer accent-[var(--teal-glow)]"
            />
            <span className="select-none text-[12px] font-medium text-chassis-muted">
              Auto-ocultar menu lateral
            </span>
          </label>
        )}
        {expandida && user.empresa && (
          <div className="px-2 pb-1">
            <div className="text-[12px] font-semibold uppercase tracking-[0.1em] text-chassis-muted">
              Empresa
            </div>
            <div
              className="truncate text-[12px] font-semibold text-chassis-text"
              title={user.empresa}
            >
              {user.empresa}
            </div>
          </div>
        )}
        <div
          className={`flex items-center gap-2.5 ${expandida ? "px-2 pb-1" : "justify-center pb-1"}`}
        >
          <div
            title={expandida ? undefined : `${nome} · ${PAPEL[user.role] ?? "Representante"}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-chassis-border bg-chassis-border/60 text-[12px] font-semibold text-chassis-text"
          >
            {iniciais}
          </div>
          {expandida && (
            <>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-semibold text-chassis-text">{nome}</div>
                <div className="text-[12px] text-chassis-muted">
                  {PAPEL[user.role] ?? "Representante"}
                </div>
              </div>
              <button
                type="button"
                onClick={sair}
                title="Sair"
                aria-label="Sair"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-chassis-border text-chassis-muted transition hover:bg-chassis-text/[0.08] hover:text-chassis-text"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </footer>
    </aside>
  );
}
