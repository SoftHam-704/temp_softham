import * as React from "react";
import { Minus, X, Square, Copy } from "lucide-react";
import { useMdi, type WindowInstance } from "@/lib/mdi";

const MIN_W = 360;
const MIN_H = 240;

export function MdiWindow({ win }: { win: WindowInstance }) {
  const { focusWindow, closeWindow, minimizeWindow, toggleMaximize, updateGeom, windows } =
    useMdi();
  const Body = win.def.component;
  const Icon = win.def.icon;
  const isActive = win.z === Math.max(...windows.map((w) => w.z));

  // Física de saída: anima ANTES de desmontar (fechar cai levemente; minimizar mergulha pro dock).
  const [leaving, setLeaving] = React.useState<null | "close" | "min">(null);
  React.useEffect(() => {
    if (!leaving) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(
      () => (leaving === "close" ? closeWindow(win.id) : minimizeWindow(win.id)),
      reduced ? 0 : leaving === "close" ? 160 : 200,
    );
    return () => clearTimeout(t);
  }, [leaving, win.id, closeWindow, minimizeWindow]);

  // Restaurada do dock → volta a nascer com a animação de entrada.
  React.useEffect(() => {
    if (!win.minimized) setLeaving(null);
  }, [win.minimized]);

  // Drag
  const dragRef = React.useRef<{ ox: number; oy: number; sx: number; sy: number } | null>(null);
  const onDragStart = (e: React.PointerEvent) => {
    if (win.maximized) return;
    if ((e.target as HTMLElement).closest("[data-nodrag]")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { ox: e.clientX, oy: e.clientY, sx: win.x, sy: win.y };
    focusWindow(win.id);
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.ox;
    const dy = e.clientY - dragRef.current.oy;
    const vw = window.innerWidth;
    const nx = Math.max(-win.w + 120, Math.min(vw - 120, dragRef.current.sx + dx));
    const ny = Math.max(56, dragRef.current.sy + dy);
    updateGeom(win.id, { x: nx, y: ny });
  };
  const onDragEnd = (e: React.PointerEvent) => {
    dragRef.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  };

  // Resize
  const resizeRef = React.useRef<{ ox: number; oy: number; sw: number; sh: number } | null>(null);
  const onResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    resizeRef.current = { ox: e.clientX, oy: e.clientY, sw: win.w, sh: win.h };
    focusWindow(win.id);
  };
  const onResizeMove = (e: React.PointerEvent) => {
    if (!resizeRef.current) return;
    const dx = e.clientX - resizeRef.current.ox;
    const dy = e.clientY - resizeRef.current.oy;
    /* F10: a janela pode declarar o próprio mínimo (medido); sem ele, o piso genérico */
    updateGeom(win.id, {
      w: Math.max(win.def.minSize?.w ?? MIN_W, resizeRef.current.sw + dx),
      h: Math.max(win.def.minSize?.h ?? MIN_H, resizeRef.current.sh + dy),
    });
  };
  const onResizeEnd = (e: React.PointerEvent) => {
    resizeRef.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  };

  /* 🔴 MINIMIZAR NÃO PODE DESMONTAR.
   *
   * Aqui havia `if (win.minimized) return null;` — o React destruía o
   * componente e, com ele, TODO o estado interno (`useState` de formulário,
   * itens digitados, rascunho, posição de rolagem).
   *
   * Por que isso é fundação e não detalhe (Hamilton, 2026-08-05): no V1 o REP
   * precisa **fechar a tela inteira** do pedido pra consultar um cadastro. O
   * MDI existe justamente pra ele minimizar, consultar e voltar. Com o
   * `return null`, o V2 trocaria "fechar tudo" por "PERDER tudo" — que é pior.
   * Um pedido é sessão de trabalho de meia hora, não um formulário de 3 campos.
   *
   * A janela minimizada some da tela mas continua VIVA e montada:
   *  - `display:none` tira do fluxo e do paint (custo de render ~zero);
   *  - `inert` tira do foco/tab e de leitor de tela — janela escondida não
   *    pode roubar Tab nem ser lida (senão o Tab do REP passeia pelo invisível);
   *  - `aria-hidden` idem, pra quem não suporta `inert`.
   *
   * ⚠️ Consequência assumida: quem faz polling/subscription continua rodando
   * minimizado. É o preço de não perder trabalho — e é o certo pro pedido, que
   * PRECISA continuar vivo. Se algum dia pesar, a saída é a janela pausar o
   * próprio polling ao ver `minimized`, nunca voltar a desmontar.
   */
  return (
    <div
      // Âncora estável pra teste automatizado. Sem isto, provar geometria de
      // janela vira caça a `div` por heurística de tamanho — e foi assim que
      // uma medição minha mediu o app inteiro em vez da janela (2026-08-05).
      data-mdi-window={win.def.key}
      className={[
        "fixed rounded-xl flex flex-col overflow-hidden",
        "transition-[box-shadow,border-color,background-color] duration-200",
        leaving === "close" ? "anim-mdi-out" : leaving === "min" ? "anim-mdi-min" : "anim-mdi-in",
        isActive ? "glass-mdi-active" : "glass-mdi-inactive",
      ].join(" ")}
      style={{
        left: win.x,
        top: win.y,
        width: win.w,
        height: win.h,
        zIndex: win.z,
        ...(win.minimized ? { display: "none" } : null),
      }}
      // @ts-expect-error `inert` só entrou nos tipos do React em versões novas;
      // o atributo é padrão do HTML e é o que impede a janela escondida de
      // capturar Tab. Sem ele, o foco passeia por dentro do invisível.
      inert={win.minimized ? "" : undefined}
      aria-hidden={win.minimized || undefined}
      onPointerDown={() => focusWindow(win.id)}
    >
      {/* title bar */}
      <div
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onDoubleClick={() => toggleMaximize(win.id)}
        className={[
          "flex shrink-0 items-center gap-2 cursor-grab active:cursor-grabbing select-none",
          "h-10 px-3",
          isActive ? "glass-mdi-title-active" : "glass-mdi-title",
        ].join(" ")}
      >
        <div
          className={[
            "flex items-center justify-center rounded transition-colors duration-200",
            "h-6 w-6",
            isActive ? "bg-white/[0.14]" : "bg-white/[0.06]",
          ].join(" ")}
        >
          <Icon
            className={["h-3 w-3", isActive ? "text-foreground" : "text-muted-foreground"].join(
              " ",
            )}
          />
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div
            className={[
              "truncate font-semibold",
              "text-[12.5px]",
              isActive ? "text-foreground" : "text-foreground/80",
            ].join(" ")}
          >
            {win.def.title}
          </div>
          {win.def.subtitle && (
            <div className="truncate text-[12px] text-muted-foreground">{win.def.subtitle}</div>
          )}
        </div>
        <div data-nodrag className="flex items-center gap-1">
          <WinBtn onClick={() => setLeaving("min")} label="Minimizar">
            <Minus className="h-3 w-3" />
          </WinBtn>
          <WinBtn
            onClick={() => toggleMaximize(win.id)}
            label={win.maximized ? "Restaurar" : "Maximizar"}
          >
            {win.maximized ? <Copy className="h-3 w-3" /> : <Square className="h-2.5 w-2.5" />}
          </WinBtn>
          <WinBtn onClick={() => setLeaving("close")} label="Fechar" danger>
            <X className="h-3 w-3" />
          </WinBtn>
        </div>
      </div>

      {/* body */}
      <div className="min-h-0 flex-1 overflow-auto no-scrollbar">
        {/* `winId` e `minimized` entraram em 2026-08-05 junto com o
            `updateCtx`: a janela precisa saber QUEM ela é pra salvar o próprio
            rascunho, e precisa saber que está escondida pra pausar polling.
            Props opcionais — as janelas antigas ignoram. */}
        <Body ctx={win.ctx} winId={win.id} minimized={win.minimized} />
      </div>

      {/* resize handle */}
      {!win.maximized && (
        <div
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          data-mdi-alca
          className="absolute bottom-0 right-0 h-4 w-4 cursor-se-resize"
          style={{
            background:
              "linear-gradient(135deg, transparent 0 55%, color-mix(in oklab, white 45%, transparent) 55% 60%, transparent 60% 70%, color-mix(in oklab, white 45%, transparent) 70% 75%, transparent 75%)",
          }}
        />
      )}
    </div>
  );
}

function WinBtn({
  children,
  onClick,
  label,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
  danger?: boolean;
}) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className={`flex h-6 w-6 items-center justify-center rounded transition ${
        danger
          ? "text-muted-foreground hover:bg-risk/80 hover:text-white"
          : "text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
