import * as React from "react";
import { BellRing, X } from "lucide-react";
import { useMdi } from "@/lib/mdi";
import { useAuthStore } from "@/stores/useAuthStore";
import { hhmm, quandoFalta, useAcoesAgenda, useAvisosAgenda } from "@/lib/agenda";

/* ============================================================
   AvisosAgenda — o lembrete na tela: compromisso COM hora que está chegando.
   Consulta `GET /agenda/avisos` a cada 60 s (a aba escondida não consulta). Sem push externo: o aviso vive só aqui.
   «Já vi» dispensa no servidor (o aviso não volta) e na hora, na tela — mesmo se o servidor não gravar (escrita desligada).
   Sem animação de entrada: nada a respeitar de `prefers-reduced-motion`, e nada que roube a atenção de quem digita pedido.
   ============================================================ */

export function AvisosAgenda() {
  const logado = useAuthStore((s) => !!s.user);
  const { openWindow } = useMdi();
  const q = useAvisosAgenda(logado);
  const { dispensar } = useAcoesAgenda();
  const [vistos, setVistos] = React.useState<number[]>([]);

  const avisos = (q.data ?? []).filter((a) => !vistos.includes(a.id)).slice(0, 2);
  if (!logado || avisos.length === 0) return null;

  const jaVi = (id: number) => {
    setVistos((v) => [...v, id]);
    dispensar.mutate(id);
  };

  return (
    <div
      role="region"
      aria-label="Avisos da agenda"
      aria-live="polite"
      className="fixed left-1/2 top-[56px] z-[70] flex w-[400px] -translate-x-1/2 flex-col gap-2"
    >
      {avisos.map((a) => (
        <div
          key={a.id}
          className="rounded-lg border border-attention/40 p-3 shadow-2xl"
          style={{ backgroundColor: "oklch(0.18 0.02 70)" }}
        >
          <div className="flex items-start gap-2">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-attention" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-attention">
                {hhmm(a.hora_inicio)} · {quandoFalta(a.minutos_para)}
              </div>
              <div className="mt-0.5 break-words text-[13px] font-medium">{a.titulo}</div>
            </div>
            <button
              type="button"
              aria-label={`Dispensar o aviso de ${a.titulo}`}
              onClick={() => jaVi(a.id)}
              className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => openWindow("agenda")}
              className="h-8 cursor-pointer rounded-md border border-white/15 bg-white/[0.05] px-3 text-[12px] hover:bg-white/[0.10]"
            >
              Abrir a agenda
            </button>
            <button
              type="button"
              onClick={() => jaVi(a.id)}
              className="h-8 cursor-pointer rounded-md border border-attention/40 bg-attention/10 px-3 text-[12px] font-semibold text-attention hover:bg-attention/20"
            >
              Já vi
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
