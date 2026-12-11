import { useEffect, useMemo, useRef, useState } from "react";
import { X, Command, Search, CornerDownLeft, MoveVertical, Clock } from "lucide-react";
import { useMdi, type WindowKey } from "@/lib/mdi";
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
 * MEGA MENU (Ctrl+M) — 3ª forma, 2026-08-05.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * DE ONDE VEIO ESTA FORMA
 * ══════════════════════════════════════════════════════════════════════════
 * Hamilton deixou uma proposta em HTML na raiz (`menu-modulos-proposta.html`)
 * e definiu o escopo do porte: *"use apenas a ideia parceiro, mantenha nossas
 * cores"*. É a mesma regra que ele deu quando mostrou o menu do Clínicas —
 * **estrutura de lá, identidade daqui**.
 *
 * ── A INVERSÃO ESTRUTURAL (e por que ela resolve, não enfeita) ─────────────
 * A versão anterior eram **6 colunas fixas**, uma por categoria. Isso me
 * custou a manhã inteira caçando breakpoint (1→2→3→4→6) e ainda produziu dois
 * defeitos medidos em 2026-08-05:
 *   • em 1024px (o iPad de quem reclama) o rótulo virava a letra `C`;
 *   • "Itinerários de Visita" era o 9º de uma coluna de 11 e ficava **abaixo
 *     da dobra** — Hamilton abriu o menu e disse *"não achei a rota"*.
 *
 * Agora são **seções empilhadas**, cada uma com `auto-fill minmax(280px,1fr)`.
 * Os cards refluem sozinhos: **zero breakpoints**. E o card dá ao nome uma
 * linha inteira — quem trunca é a descrição, nunca a identificação.
 *
 * ── O QUE VEIO DA PROPOSTA ─────────────────────────────────────────────────
 *  1. Seções empilhadas + grade de cards que reflui.
 *  2. **Pills de categoria** com contagem (atalho `1`–`7`) — filtro, não
 *     navegação: some o ruído sem esconder onde as coisas estão.
 *  3. **Acessados recentemente** — o REP abre os mesmos 3 módulos o dia todo.
 *     Aqui persiste de verdade (localStorage por usuário), diferente do HTML
 *     de proposta, onde a lista era chumbada.
 *  4. Busca multi-termo: "tab preco" acha "Tabela de Preços".
 *
 * ── O QUE **NÃO** VEIO (decisões da casa que a proposta atropelaria) ───────
 *  • `⌘K` no cabeçalho → aqui é **Ctrl+M**; K é reservado da IRIS.
 *  • "EM BREVE" → **"AINDA NÃO"**: não promete prazo que ninguém garantiu.
 *  • Barra de rolagem estilizada e VISÍVEL → proibida na casa (2026-07-04).
 *    No lugar dela, o véu "role para ver mais", que é affordance e não barra.
 *  • Cor própria por categoria (verde/azul/amarelo/vermelho da proposta) →
 *    **as nossas** (`TONE_STYLES`), por ordem explícita dele.
 *  • Contador fixo de 47 → o nosso conta o que o usuário **pode** ver: a IRIS
 *    some para quem não tem plano.
 */

type Flat = { item: MenuItem; cat: string; tone: string };

/** Quantos recentes guardar. 5 cabe numa linha e é o que um REP repete. */
const MAX_RECENTES = 5;
const CHAVE_RECENTES = "repone.menu.recentes";

export function MegaMenu() {
  const { paletteOpen, setPaletteOpen, openWindow } = useMdi();
  const user = useAuthStore((s) => s.user);
  const crmDisponivel = useCrmDisponivel();
  const open = paletteOpen;

  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [catAtiva, setCatAtiva] = useState<string>("all");
  const [recentes, setRecentes] = useState<string[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /** Gate de entitlement por item (regra canônica do auth store). */
  const allowed = (item: MenuItem) => {
    if (item.requires === "iris" && !podeUsarIris(user)) return false;
    if (item.requires === "crm" && !crmDisponivel) return false;
    if (item.requires === "bi" && !podeUsarBi(user)) return false;
    if (item.requires === "integracoes" && !integracoesLigadas(user)) return false;
    /* P4: a conta-corrente das representadas é só do administrador (o servidor barra com 403 de qualquer jeito). */
    if (item.requires === "master" && roleLevel(user) < ROLE_LEVEL.admin) return false;
    /* Telas que o servidor só abre para gerência+ (403 para o REP). */
    if (item.requires === "gerencia" && roleLevel(user) < ROLE_LEVEL.manager) return false;
    /* Grupo de usuário: janela de tela bloqueada some do menu (e da busca, que varre esta lista). */
    if (item.window && telaQueBloqueiaJanela(user, item.window)) return false;
    return true;
  };
  const onClose = () => setPaletteOpen(false);

  /** Todos os itens visíveis, achatados — é sobre esta lista que a busca e as
   *  setas trabalham. A ordem é a das seções, pra ⏎ ser previsível. */
  const flat: Flat[] = useMemo(
    () =>
      MENU_CATEGORIES.flatMap((cat) =>
        cat.items.filter(allowed).map((item) => ({
          item,
          cat: cat.label,
          tone: cat.tone,
        })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, crmDisponivel],
  );

  /** Busca sem acento e sem caixa — "regioes" acha "Regiões". */
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  /**
   * Multi-termo (veio da proposta): TODOS os pedaços têm que bater, em
   * qualquer ordem. "tab preco" acha "Tabela de Preços"; o `includes` simples
   * de antes não achava.
   */
  const filtrados = useMemo(() => {
    const termos = norm(q.trim()).split(/\s+/).filter(Boolean);
    const porCat = catAtiva === "all" ? flat : flat.filter((f) => f.cat === catAtiva);
    if (!termos.length) return porCat;
    return porCat.filter((f) => {
      const palheiro = norm(`${f.item.label} ${f.item.desc ?? ""} ${f.cat}`);
      return termos.every((t) => palheiro.includes(t));
    });
  }, [q, flat, catAtiva]);

  const buscando = q.trim().length > 0;

  /** As seções que sobraram depois de pill + busca, na ordem canônica. */
  const secoes = useMemo(
    () =>
      MENU_CATEGORIES.map((cat) => ({
        cat,
        itens: filtrados.filter((f) => f.cat === cat.label),
      })).filter((s) => s.itens.length > 0),
    [filtrados],
  );

  /** Contagem por categoria — o número da pill. Respeita entitlement. */
  const contagem = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of flat) m.set(f.cat, (m.get(f.cat) ?? 0) + 1);
    return m;
  }, [flat]);

  // ── Recentes: persistem POR USUÁRIO ────────────────────────────────────
  // 🔴 `chave` é `null` quando não há usuário — e aí não se lê nem se grava.
  // A 1ª versão caía num balde `….anon` compartilhado: num PC de escritório
  // usado por dois REPs, o histórico de um apareceria pro outro. Não é
  // vazamento de dado (são nomes de módulo), mas é errado e silencioso.
  // Achado porque o dublê de teste não populava o store e a chave saiu `anon`.
  const chave = user?.id ? `${CHAVE_RECENTES}.${user.id}` : null;

  useEffect(() => {
    if (!open || !chave) return;
    try {
      const cru = localStorage.getItem(chave);
      setRecentes(cru ? (JSON.parse(cru) as string[]) : []);
    } catch {
      // localStorage indisponível ou JSON corrompido: recentes é conveniência,
      // não pode derrubar o menu inteiro.
      setRecentes([]);
    }
  }, [open, chave]);

  const registrarUso = (label: string) => {
    if (!chave) return;
    const nova = [label, ...recentes.filter((r) => r !== label)].slice(0, MAX_RECENTES);
    setRecentes(nova);
    try {
      localStorage.setItem(chave, JSON.stringify(nova));
    } catch {
      /* idem: falhar aqui não pode impedir de abrir o módulo */
    }
  };

  /** Recentes resolvidos contra o menu ATUAL — item removido ou sem
   *  entitlement simplesmente some da barra, em vez de virar botão morto. */
  const recentesVivos = useMemo(
    () =>
      recentes
        .map((label) => flat.find((f) => f.item.label === label))
        .filter((f): f is Flat => Boolean(f?.item.window || f?.item.acao)),
    [recentes, flat],
  );

  /**
   * Há conteúdo abaixo da dobra? Com seções empilhadas quase sempre há — e
   * como a casa proíbe barra de rolagem visível, sem este aviso o menu
   * parecia completo quando não estava (defeito medido em 1366×768).
   */
  const [temMais, setTemMais] = useState(false);
  const medirRolagem = () => {
    const el = listRef.current;
    if (!el) return;
    setTemMais(el.scrollHeight - el.scrollTop - el.clientHeight > 8);
  };

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(medirRolagem, 80);
    window.addEventListener("resize", medirRolagem);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", medirRolagem);
    };
  }, [open, q, catAtiva, filtrados.length]);

  // Ao abrir: zera busca e filtro, foca o campo.
  useEffect(() => {
    if (!open) return;
    setQ("");
    setCatAtiva("all");
    setCursor(0);
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => setCursor(0), [q, catAtiva]);

  // Fecha ao clicar fora (Esc já é global no MdiProvider).
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const t = setTimeout(() => document.addEventListener("mousedown", onClick), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onClick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleItem = (item: MenuItem) => {
    if (item.acao === "abrir-crm") {
      registrarUso(item.label);
      void abrirCrm();
      onClose();
      return;
    }
    if (!item.window) return; // item ainda não construído: não faz nada
    registrarUso(item.label);
    openWindow(item.window as WindowKey, item.ctx ? { ctx: item.ctx } : undefined);
    onClose();
  };

  /**
   * ↑ ↓ navegam · ⏎ abre · **Alt+1…7** filtram categoria.
   *
   * 🔴 A proposta usava `1`–`7` puros, e aqui isso NÃO funciona: o campo de
   * busca recebe foco automático ao abrir, então digitar "2" tem que escrever
   * "2" (existe módulo com número no nome). O atalho só valeria com o foco
   * fora do campo — ou seja, quase nunca. Com `Alt` ele funciona sempre, sem
   * disputar com a digitação. O rodapé anuncia `Alt+1–7`, não `1–7`.
   */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey && /^[1-7]$/.test(e.key)) {
      e.preventDefault();
      const idx = Number(e.key) - 1;
      setCatAtiva(idx === 0 ? "all" : (MENU_CATEGORIES[idx - 1]?.label ?? "all"));
      return;
    }
    if (!filtrados.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const passo = e.key === "ArrowDown" ? 1 : -1;
      setCursor((c) => (c + passo + filtrados.length) % filtrados.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleItem(filtrados[cursor]?.item);
    }
  };

  // Mantém o item selecionado à vista quando as setas passam do fim.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[data-cursor="1"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const indiceGlobal = (f: Flat) => filtrados.indexOf(f);

  return (
    <div
      className={`fixed inset-0 z-[500] flex items-center justify-center p-6 transition-opacity duration-200 ${
        open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      }`}
      aria-hidden={!open}
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-md" />

      <div
        ref={ref}
        data-testid="mega-menu-panel"
        onKeyDown={onKeyDown}
        className={[
          // Painel mais estreito que antes (1240 × 92vh). Com cards que
          // refluem, largura demais só espalha o olho — a proposta usava 1120
          // e acertou; abri um pouco pra caber 4 cards em tela grande.
          "relative flex max-h-[92vh] w-full max-w-[1240px] flex-col",
          "rounded-xl border border-white/20 shadow-2xl",
          "origin-center transition-all duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
          open ? "scale-100 opacity-100" : "scale-[0.98] opacity-0",
        ].join(" ")}
        style={{ backgroundColor: "oklch(0.15 0.005 260)" }}
      >
        {/* ── Cabeçalho: identificação + BUSCA ───────────────────────────── */}
        <div className="shrink-0 px-6 pt-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="text-[13px] font-semibold uppercase tracking-[0.14em] text-foreground">
                Todos os módulos
              </div>
              <span className="h-1.5 w-1.5 rounded-full bg-iris" />
              <div className="text-[14px] text-foreground/85">
                <span className="font-mono font-semibold text-iris">
                  {buscando || catAtiva !== "all" ? filtrados.length : flat.length}
                </span>{" "}
                {buscando || catAtiva !== "all" ? `de ${flat.length}` : "disponíveis"}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-md border border-white/20 bg-white/[0.05] px-3 py-2 text-[13px] text-foreground/80 md:flex">
                <Command className="h-4 w-4 text-iris" />
                Aberto com
                <kbd className="rounded border border-white/25 px-1.5 py-0.5 font-mono text-[12px] font-semibold">
                  ⌘M
                </kbd>
              </div>
              <button
                onClick={onClose}
                aria-label="Fechar menu"
                className="flex h-9 w-9 items-center justify-center rounded-md border border-white/20 text-foreground/60 transition hover:border-white/35 hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-4 h-[18px] w-[18px] text-foreground/45" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Para onde vamos? Digite o módulo…"
              className="h-12 w-full rounded-lg border border-white/15 bg-[oklch(0.11_0.02_220)] pl-12 pr-4 text-[14px] text-foreground placeholder:text-foreground/35 focus:border-iris/50 focus:outline-none focus:ring-2 focus:ring-iris/10"
            />
          </div>

          {/* ── Pills de categoria (da proposta) ─────────────────────────
              Cor é a NOSSA (`TONE_STYLES`), por ordem de Hamilton: *"use
              apenas a ideia, mantenha nossas cores"*. */}
          <nav
            className="mt-3 flex gap-2 overflow-x-auto pb-1 scrollbar-none"
            aria-label="Filtrar por categoria"
          >
            <Pill
              ativo={catAtiva === "all"}
              onClick={() => setCatAtiva("all")}
              nome="Todos"
              n={flat.length}
              dot="bg-iris"
            />
            {/* categoria sem item que o usuário possa abrir não vira pílula com «0» */}
            {MENU_CATEGORIES.filter((cat) => (contagem.get(cat.label) ?? 0) > 0).map((cat) => {
              const t = TONE_STYLES[cat.tone];
              return (
                <Pill
                  key={cat.label}
                  ativo={catAtiva === cat.label}
                  onClick={() => setCatAtiva(cat.label)}
                  nome={cat.label}
                  n={contagem.get(cat.label) ?? 0}
                  dot={t.dot}
                />
              );
            })}
          </nav>

          {/* ── Acessados recentemente ───────────────────────────────────
              Só aparece quando existe histórico REAL — nada de barra vazia
              ensinando que a funcionalidade não funciona. */}
          {!buscando && recentesVivos.length > 0 && (
            <div className="mt-3">
              <span className="mb-2 flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/40">
                <Clock className="h-3 w-3" aria-hidden />
                Acessados recentemente
              </span>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                {recentesVivos.map((f) => {
                  const Icone = f.item.icon;
                  const t = TONE_STYLES[f.tone as keyof typeof TONE_STYLES];
                  return (
                    <button
                      key={f.item.label}
                      onClick={() => handleItem(f.item)}
                      className="flex shrink-0 items-center gap-2 rounded-lg border border-white/12 py-1.5 pl-2 pr-3.5 text-[12px] font-medium text-foreground/85 transition hover:border-white/25 hover:bg-white/[0.05]"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white/[0.06]">
                        <Icone className={`h-3.5 w-3.5 ${t.chip}`} />
                      </span>
                      {f.item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Corpo: SEÇÕES EMPILHADAS ───────────────────────────────────── */}
        <div className="relative mt-1 flex min-h-0 flex-1 flex-col">
          <div
            ref={listRef}
            className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2 scrollbar-none"
            onScroll={medirRolagem}
          >
            {!secoes.length ? (
              <div className="px-6 py-20 text-center text-[14px] text-foreground/55">
                Nenhum módulo com <span className="font-semibold text-foreground">“{q}”</span>.
              </div>
            ) : (
              secoes.map(({ cat, itens }) => {
                const Icone = cat.icon;
                const t = TONE_STYLES[cat.tone];
                return (
                  <section key={cat.label} className="mt-6 first:mt-2">
                    <header className="mb-3 flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.06]">
                        <Icone className={`h-3.5 w-3.5 ${t.chip}`} />
                      </span>
                      <span className="text-[12px] font-bold uppercase tracking-[0.16em] text-foreground">
                        {cat.label}
                      </span>
                      <span className="rounded-full border border-white/15 px-2 py-px font-mono text-[12px] text-foreground/55">
                        {itens.length}
                      </span>
                      {/* Filete que se dissolve — separa sem virar moldura. */}
                      <span className="h-px flex-1 bg-gradient-to-r from-white/15 to-transparent" />
                    </header>
                    {/* 🔴 A GRADE QUE REFLUI. `auto-fill minmax(280px,1fr)` é o
                        coração da proposta: nenhum breakpoint, os cards se
                        acomodam sozinhos em qualquer largura. */}
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-2">
                      {itens.map((f) => (
                        <CardModulo
                          key={f.item.label}
                          f={f}
                          ativo={indiceGlobal(f) === cursor}
                          onClick={() => handleItem(f.item)}
                          onHover={() => setCursor(indiceGlobal(f))}
                        />
                      ))}
                    </div>
                  </section>
                );
              })
            )}
          </div>

          {/* Véu de "tem mais abaixo" — affordance, não barra de rolagem. */}
          <div
            aria-hidden
            className={[
              "pointer-events-none absolute inset-x-0 bottom-0 h-14",
              "bg-gradient-to-t from-[oklch(0.14_0.02_220)] via-[oklch(0.14_0.02_220)]/80 to-transparent",
              "transition-opacity duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
              temMais ? "opacity-100" : "opacity-0",
            ].join(" ")}
          >
            <div className="flex h-full items-end justify-center pb-1.5">
              <span className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[12px] font-medium text-foreground/70">
                role para ver mais
              </span>
            </div>
          </div>
        </div>

        {/* ── Rodapé ──────────────────────────────────────────────────────
            Atalhos SOMEM abaixo de `md`: num tablet não existe ↑↓ nem Esc, e
            anunciar tecla que o aparelho não tem é ruído. */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/15 px-5 py-3 text-[13px] text-foreground/75 sm:px-6">
          <div className="hidden items-center gap-5 md:flex">
            <Legenda icon={<MoveVertical className="h-3.5 w-3.5" />} texto="navegar" />
            <Legenda icon={<CornerDownLeft className="h-3.5 w-3.5" />} texto="abrir" />
            <Legenda tecla="Alt+1–7" texto="filtrar" />
            <Legenda tecla="Esc" texto="fechar" />
          </div>
          <span className="min-w-0 text-[12px] text-foreground/60 sm:text-[13px]">
            Itens marcados{" "}
            <span className="mx-1 rounded border border-white/20 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[12px] font-semibold uppercase tracking-wider">
              ainda não
            </span>{" "}
            estão em construção.
          </span>
        </div>
      </div>
    </div>
  );
}

function Pill({
  ativo,
  onClick,
  nome,
  n,
  dot,
}: {
  ativo: boolean;
  onClick: () => void;
  nome: string;
  n: number;
  dot: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={[
        "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors duration-200 ease-[cubic-bezier(.2,.8,.2,1)]",
        ativo
          ? "border-iris/40 bg-iris/10 text-foreground"
          : "border-white/12 text-foreground/55 hover:border-white/25 hover:text-foreground/85",
      ].join(" ")}
    >
      <span className={`h-[7px] w-[7px] rounded-full ${dot}`} aria-hidden />
      {nome}
      <span className="rounded-full bg-white/[0.07] px-1.5 font-mono text-[12px] font-normal text-foreground/55">
        {n}
      </span>
    </button>
  );
}

/**
 * O CARD DO MÓDULO.
 *
 * 🔴 O rótulo tem linha inteira; o chip "AINDA NÃO" e o `↵` moram na coluna
 * da direita, e a DESCRIÇÃO é quem trunca. Nas duas formas anteriores o chip
 * disputava a linha do nome — e, sendo `shrink-0`, ganhava sempre: em 1024px
 * "Carrinho em Lote" virou a letra `C`. Se algo tem que ser cortado, corta-se
 * a explicação, nunca a identificação.
 */
function CardModulo({
  f,
  ativo,
  onClick,
  onHover,
}: {
  f: Flat;
  ativo: boolean;
  onClick: () => void;
  onHover: () => void;
}) {
  const { item, tone } = f;
  const Icone = item.icon;
  const t = TONE_STYLES[tone as keyof typeof TONE_STYLES];
  const pronto = Boolean(item.window || item.acao);

  return (
    <button
      data-cursor={ativo ? "1" : undefined}
      onClick={onClick}
      onMouseEnter={onHover}
      className={[
        "group flex min-h-[58px] items-center gap-3 rounded-xl border px-3 py-2.5 text-left",
        "transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
        ativo
          ? "border-white/20 bg-white/[0.07] -translate-y-px"
          : "border-transparent hover:border-white/15 hover:bg-white/[0.05]",
        pronto ? "cursor-pointer" : "cursor-default opacity-55",
      ].join(" ")}
    >
      <span
        className={[
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          pronto ? "bg-white/[0.07]" : "border border-dashed border-white/20",
        ].join(" ")}
      >
        <Icone className={`h-[18px] w-[18px] ${pronto ? t.chip : "text-foreground/40"}`} />
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={`truncate text-[13.5px] font-semibold ${
            pronto ? "text-foreground" : "text-foreground/60"
          }`}
        >
          {item.label}
        </span>
        {item.desc && <span className="truncate text-[12px] text-foreground/50">{item.desc}</span>}
      </span>

      <span className="ml-auto flex shrink-0 items-center gap-2">
        {!pronto && (
          <span className="rounded-full border border-dashed border-white/25 px-2 py-0.5 font-mono text-[12px] font-bold uppercase tracking-wider text-foreground/50">
            ainda não
          </span>
        )}
        {pronto && (
          <kbd className="rounded border border-white/20 px-1.5 py-0.5 font-mono text-[12px] text-foreground/60 opacity-0 transition-opacity group-hover:opacity-100">
            ↵
          </kbd>
        )}
      </span>
    </button>
  );
}

function Legenda({
  icon,
  tecla,
  texto,
}: {
  icon?: React.ReactNode;
  tecla?: string;
  texto: string;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <kbd className="flex h-5 min-w-5 items-center justify-center rounded border border-white/25 px-1.5 font-mono text-[12px] font-semibold text-foreground/80">
        {icon ?? tecla}
      </kbd>
      <span className="text-foreground/60">{texto}</span>
    </span>
  );
}
