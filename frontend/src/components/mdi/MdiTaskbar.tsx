import { LayoutGrid } from "lucide-react";
import { useMdi } from "@/lib/mdi";

export function MdiTaskbar() {
  const { windows, focusWindow, minimizeWindow, setPaletteOpen } = useMdi();

  if (windows.length === 0) return null;

  const active = windows.reduce((a, b) => (a.z > b.z && !a.minimized ? a : b));

  return (
    <div className="fixed bottom-12 left-1/2 z-[60] -translate-x-1/2">
      {/* data-mdi-taskbar: a janela que precisa reservar a área do chip mede ESTE retângulo (lib/mdiGeometria.ts) */}
      <div
        data-mdi-taskbar
        className="chassis flex items-center gap-1 rounded-full px-2 py-1.5 text-chassis-text shadow-[0_10px_30px_-10px_rgba(0,0,0,0.6)]"
      >
        <button
          onClick={() => setPaletteOpen(true)}
          className="flex cursor-pointer items-center gap-1.5 rounded-full bg-chassis-border/70 px-2.5 py-1 text-[12px] font-semibold text-chassis-text hover:bg-chassis-border"
          aria-label="Abrir palette"
        >
          <LayoutGrid className="h-3 w-3" />
          <kbd className="font-mono">⌘M</kbd>
        </button>
        {windows.map((w) => {
          const Icon = w.def.icon;
          const isActive = !w.minimized && active.id === w.id;
          return (
            <button
              key={w.id}
              onClick={() =>
                w.minimized
                  ? focusWindow(w.id)
                  : isActive
                    ? minimizeWindow(w.id)
                    : focusWindow(w.id)
              }
              title={w.def.title}
              className={`group flex items-center gap-2 rounded-full px-2.5 py-1 text-[12px] font-medium transition ${
                isActive
                  ? "bg-chassis-border/70 text-chassis-text"
                  : w.minimized
                    ? "text-chassis-muted hover:bg-chassis-border/40 hover:text-chassis-text"
                    : "text-chassis-text/80 hover:bg-chassis-border/40"
              }`}
            >
              <Icon className={`h-3 w-3 ${isActive ? "text-chassis-text" : ""}`} />
              <span className="max-w-[140px] truncate">{w.def.title}</span>
              {w.minimized && <span className="h-1 w-1 rounded-full bg-chassis-muted/60" />}
              {isActive && <span className="h-1 w-1 rounded-full bg-teal-glow" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
