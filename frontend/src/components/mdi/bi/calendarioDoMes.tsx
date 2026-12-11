/**
 * O CALENDÁRIO DO MÊS — substitui a "Agenda de hoje".
 *
 * ── Por que trocou (Hamilton, 2026-08-29) ─────────────────────────────────
 * *"os dois mortos pode ser substituido por um calendario (scheduler) com os
 * dias do mes marcados quando houver compromisso, caso o rep queira ver qual
 * é o compromisso, ele clica no dia para abrir um modal"*.
 *
 * A "Agenda de hoje" ocupava meia largura da tela para dizer "Nenhum
 * compromisso hoje". Pelo teste do DMAIC, falhava nas três perguntas:
 * ninguém decide nada com um zero, não há referência, não há caminho de
 * investigação. Era o pecado 9 — o KPI que está ali porque o dado estava
 * pronto, não porque alguém age com ele.
 *
 * O calendário responde outra pergunta: **onde está o trabalho do mês**. Um
 * dia vazio deixa de ser notícia quando se enxerga que a semana tem três
 * marcados — e um mês inteiro em branco vira, aí sim, uma informação.
 *
 * ── O que é dado e o que é decoração ──────────────────────────────────────
 * Cada dia marcado carrega DUAS coisas que mudam a ação: quantos compromissos
 * (o ponto) e se algum está atrasado (a cor). Atrasado é pendente com data no
 * passado — o único estado que pede reação hoje.
 *
 * O detalhe (título, hora, tipo) só é buscado no clique: o mês inteiro com
 * títulos seria payload grande numa tela de abertura, e título de compromisso
 * carrega nome de cliente — o que não se mostra não vaza.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Clock, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface DiaComAgenda {
  dia: string;
  total: number;
  concluidas: number;
  atrasadas: number;
  tipo: string | null;
}

interface ItemDoDia {
  id: number;
  titulo: string;
  descricao: string | null;
  tipo: string | null;
  status: string;
  hora_inicio: string | null;
  hora_fim: string | null;
}

/* O mesmo ciclo de 10 min do resto do home — um relógio só para a tela
   inteira (ver `homeVitaisShared.tsx`). */
const CICLO_MS = 10 * 60 * 1000;

function useAgendaDoMes(ano: number, mes: number) {
  return useQuery({
    queryKey: ["agenda", "mes", ano, mes],
    queryFn: async () => {
      const { data } = await api.get("/agenda/mes", { params: { ano, mes } });
      return (data?.data ?? { dias: [], total_no_mes: 0 }) as {
        dias: DiaComAgenda[];
        total_no_mes: number;
      };
    },
    staleTime: CICLO_MS,
    refetchInterval: CICLO_MS,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

function useAgendaDoDia(data: string | null) {
  return useQuery({
    queryKey: ["agenda", "dia", data],
    queryFn: async () => {
      const r = await api.get("/agenda/dia", { params: { data } });
      return (r.data?.data?.itens ?? []) as ItemDoDia[];
    },
    /* Só busca quando há dia escolhido — o clique é o gatilho. */
    enabled: !!data,
    staleTime: CICLO_MS,
    retry: false,
  });
}

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const DIAS_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

/** `2026-08-29` sem passar por `new Date()` — que interpreta ISO como UTC e
    devolve o dia anterior em fuso negativo. Bug clássico de calendário. */
function iso(ano: number, mes: number, dia: number): string {
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

export function CalendarioDoMes() {
  const agora = new Date();
  const [ano, setAno] = useState(agora.getFullYear());
  const [mes, setMes] = useState(agora.getMonth() + 1);
  const [diaAberto, setDiaAberto] = useState<string | null>(null);

  const { data, isLoading } = useAgendaDoMes(ano, mes);
  const detalhe = useAgendaDoDia(diaAberto);

  /* Indexa por dia-do-mês para o desenho não varrer a lista 31 vezes. */
  const porDia = new Map<number, DiaComAgenda>();
  for (const d of data?.dias ?? []) {
    porDia.set(Number(String(d.dia).slice(8, 10)), d);
  }

  const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay();
  const diasNoMes = new Date(ano, mes, 0).getDate();
  const ehMesAtual = ano === agora.getFullYear() && mes === agora.getMonth() + 1;
  const hoje = agora.getDate();

  const navegar = (passo: number) => {
    const d = new Date(ano, mes - 1 + passo, 1);
    setAno(d.getFullYear());
    setMes(d.getMonth() + 1);
  };

  return (
    <div className="glass flex h-full flex-col rounded-xl">
      <div className="flex items-center justify-between border-b border-hair px-5 py-4">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-white/[0.06]">
            <CalendarDays className="h-3 w-3 text-muted-foreground" />
          </div>
          <div>
            <h3 className="text-[13px] font-semibold capitalize">
              {MESES[mes - 1]} de {ano}
            </h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {data?.total_no_mes
                ? `${data.total_no_mes} compromisso${data.total_no_mes === 1 ? "" : "s"} no mês — clique num dia para ver.`
                : "Nada marcado neste mês."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => navegar(-1)}
            aria-label="Mês anterior"
            className="rounded p-1 text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => navegar(1)}
            aria-label="Próximo mês"
            className="rounded p-1 text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 p-5">
        <div className="grid grid-cols-7 gap-1">
          {DIAS_SEMANA.map((d, i) => (
            <div
              key={i}
              className="pb-1 text-center text-[10px] uppercase tracking-wider text-muted-foreground/70"
            >
              {d}
            </div>
          ))}

          {/* Os vazios até o 1º cair no dia da semana certo. */}
          {Array.from({ length: primeiroDiaSemana }, (_, i) => (
            <div key={`v${i}`} />
          ))}

          {Array.from({ length: diasNoMes }, (_, i) => {
            const dia = i + 1;
            const info = porDia.get(dia);
            const ehHoje = ehMesAtual && dia === hoje;
            const temAtraso = (info?.atrasadas ?? 0) > 0;
            return (
              <button
                key={dia}
                type="button"
                disabled={!info}
                onClick={() => info && setDiaAberto(iso(ano, mes, dia))}
                aria-label={
                  info
                    ? `${dia} — ${info.total} compromisso(s)${temAtraso ? ", com atraso" : ""}`
                    : `${dia}, sem compromisso`
                }
                className={`relative flex aspect-square flex-col items-center justify-center rounded-md text-[12px] transition ${
                  info
                    ? "cursor-pointer bg-white/[0.05] font-medium text-foreground hover:bg-white/[0.10]"
                    : "text-muted-foreground/50"
                } ${ehHoje ? "ring-1 ring-inset ring-iris/60" : ""}`}
              >
                <span className={ehHoje ? "text-iris" : undefined}>{dia}</span>
                {/* O ponto conta E classifica: âmbar quando há atraso, verde
                    quando está em dia. Cor com propósito — pecado 3. */}
                {info && (
                  <span
                    className={`mt-0.5 h-1 w-1 rounded-full ${
                      temAtraso ? "bg-attention" : "bg-iris"
                    }`}
                    aria-hidden
                  />
                )}
              </button>
            );
          })}
        </div>

        {isLoading && (
          <p className="mt-3 text-center text-[11px] text-muted-foreground">Carregando o mês…</p>
        )}
      </div>

      <Dialog open={!!diaAberto} onOpenChange={(aberto) => !aberto && setDiaAberto(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[14px]">
              {diaAberto
                ? `${diaAberto.slice(8, 10)} de ${MESES[Number(diaAberto.slice(5, 7)) - 1]}`
                : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {detalhe.isLoading && <p className="text-[12px] text-muted-foreground">Buscando…</p>}
            {detalhe.data?.map((it) => (
              <div key={it.id} className="rounded-md border border-hair bg-white/[0.02] px-3 py-2">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[12.5px] font-medium">{it.titulo}</span>
                  {it.hora_inicio && (
                    <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      {String(it.hora_inicio).slice(0, 5)}
                    </span>
                  )}
                </div>
                {it.descricao && (
                  <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">
                    {it.descricao}
                  </p>
                )}
                <div className="mt-1.5 flex items-center gap-2">
                  {it.tipo && (
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                      {it.tipo}
                    </span>
                  )}
                  <span
                    className={`text-[10px] uppercase tracking-wide ${
                      it.status === "concluida" ? "text-iris" : "text-attention"
                    }`}
                  >
                    {it.status}
                  </span>
                </div>
              </div>
            ))}
            {detalhe.data?.length === 0 && !detalhe.isLoading && (
              <p className="text-[12px] text-muted-foreground">Nada neste dia.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
