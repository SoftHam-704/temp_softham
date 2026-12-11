import * as React from "react";
import { Bell, CheckCircle2, Pin } from "lucide-react";
import { dataDaNoticia, useNoticiasRecentes } from "@/lib/noticias";

/* ============================================================
   SinoDeNoticias — o sino do topo da home (Raspa R1, 30/11/2026). No V1 as notícias da SoftHam eram uma faixa na home
   («IRIS · Bom dia: …») que só aparecia com notícia das últimas 48 h ou fixada, e abria a «Central de Novidades».
   No V2 a home tem altura contada (≤ 689 px a 1366×768): a mesma regra mora no sino, que já existia e dizia «nenhuma
   notificação». O número só aparece quando há notícia (nada de selo de enfeite); falha de leitura = sino sem número,
   e o painel diz que não conseguiu ler (nunca «tudo em dia» sem ter lido).
   ============================================================ */

export function SinoDeNoticias({
  aberto,
  alternar,
  refPainel,
  abrirNovidades,
}: {
  aberto: boolean;
  alternar: () => void;
  refPainel: React.RefObject<HTMLDivElement | null>;
  abrirNovidades: () => void;
}) {
  const q = useNoticiasRecentes();
  const itens = q.data ?? [];
  const n = itens.length;
  return (
    <div className="relative" ref={refPainel}>
      <button
        onClick={alternar}
        aria-label={n > 0 ? `Notificações: ${n} novidade(s) da SoftHam` : "Notificações"}
        aria-expanded={aberto}
        className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-chassis-border bg-chassis-surface/70 text-chassis-text transition hover:bg-chassis-border/60"
      >
        <Bell className="h-3.5 w-3.5" />
        {n > 0 && (
          <span
            data-sino-numero
            className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-attention px-1 font-mono text-[12px] font-semibold leading-none text-background"
          >
            {n}
          </span>
        )}
      </button>
      {aberto && (
        <div className="absolute right-0 top-10 z-50 w-80 rounded-lg border border-chassis-border bg-chassis-surface p-4 text-chassis-text shadow-2xl">
          <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-chassis-muted">
            Novidades da SoftHam
          </div>
          {q.isLoading ? (
            <div className="mt-3 text-[12.5px] text-chassis-muted">Carregando…</div>
          ) : q.isError ? (
            <div className="mt-3 text-[12.5px] text-chassis-muted">
              Não foi possível ler as novidades agora.
            </div>
          ) : n === 0 ? (
            <div className="mt-3 flex items-center gap-2 text-[12.5px] text-chassis-muted">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-glow" />
              Nenhuma novidade nos últimos 2 dias.
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {itens.slice(0, 5).map((x) => (
                <li key={x.id} className="text-[12.5px] leading-snug">
                  <span className="flex items-center gap-1 text-[12px] text-chassis-muted">
                    {x.pinned && <Pin className="h-3 w-3 text-attention" aria-label="Fixada" />}
                    {dataDaNoticia(x.data_noticia)}
                  </span>
                  <span className="font-semibold">{x.titulo}</span>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={abrirNovidades}
            className="mt-3 cursor-pointer text-[12px] font-semibold text-teal-glow hover:underline"
          >
            Ver todas as novidades
          </button>
        </div>
      )}
    </div>
  );
}
