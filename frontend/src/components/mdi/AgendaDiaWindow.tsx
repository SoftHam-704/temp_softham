import * as React from "react";
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  ListChecks,
  Pencil,
  Plus,
  SkipForward,
} from "lucide-react";
import { useMdi } from "@/lib/mdi";
import {
  emAberto,
  faixaDoItem,
  hhmm,
  hojeISO,
  mensagemDeErro,
  somaDias,
  useAcoesAgenda,
  useEscritaAgenda,
  useListaAgenda,
  type Faixa,
  type ItemAgenda,
} from "@/lib/agenda";
import { TIPOS_AGENDA } from "@/lib/forms/AgendaForm";

/* ============================================================
   Minha Agenda — o dia, a semana e o que ficou para trás, com aviso e lançamento.
   Lê `GET /agenda` (só o usuário logado); concluir/adiar pelas rotas de status/adiar; lançar e editar abrem a ficha em
   gaveta da janela «Agenda · todos os compromissos» (Herança de Forms). Sem dado, diz isso: nada de linha fabricada.
   Escrita desligada no servidor = a janela só lê e avisa (botões desabilitados), nunca erra na cara do REP.
   ============================================================ */

const ABAS: { id: Faixa; rotulo: string; vazio: string }[] = [
  { id: "hoje", rotulo: "Hoje", vazio: "Nada na agenda hoje" },
  { id: "semana", rotulo: "Próximos 7 dias", vazio: "Nada marcado para os próximos 7 dias" },
  { id: "atrasadas", rotulo: "Atrasadas", vazio: "Nada atrasado" },
];

const nomeTipo = (t: string | null) => TIPOS_AGENDA.find((x) => x.value === t)?.label ?? t ?? "";

function diaCurto(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  const s = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  return s.charAt(0).toUpperCase() + s.slice(1).replace(".", "");
}

export function AgendaDiaWindow() {
  const { openWindow } = useMdi();
  const hoje = hojeISO();
  const [aba, setAba] = React.useState<Faixa>("hoje");
  const [erro, setErro] = React.useState<string | null>(null);
  const q = useListaAgenda();
  const escrita = useEscritaAgenda();
  const { status, adiar } = useAcoesAgenda();
  const podeEscrever = escrita.data === true;

  const porAba = React.useMemo(() => {
    const m: Record<Faixa, ItemAgenda[]> = { hoje: [], semana: [], atrasadas: [] };
    for (const i of q.data ?? []) {
      const f = faixaDoItem(i, hoje);
      if (f) m[f].push(i);
    }
    return m;
  }, [q.data, hoje]);

  const lista = porAba[aba];
  const porExtenso = new Date(`${hoje}T12:00:00`).toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const extenso = porExtenso.charAt(0).toUpperCase() + porExtenso.slice(1);

  const abrirCadastro = (id?: number) =>
    openWindow("agenda-crud", {
      ctx: id ? { abrirCodigo: String(id), abrirEm: Date.now() } : undefined,
    });

  const tentar = async (p: Promise<unknown>) => {
    setErro(null);
    try {
      await p;
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="mb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-muted-foreground">{extenso}</div>
          <div className="flex items-center gap-1.5 text-[14px] font-semibold">
            <CalendarClock className="h-4 w-4 text-iris" aria-hidden /> Minha agenda
          </div>
        </div>
        <button
          type="button"
          onClick={() => abrirCadastro()}
          disabled={!podeEscrever}
          title={
            podeEscrever
              ? "Lançar tarefa ou compromisso"
              : "Lançar ainda não está liberado para a sua empresa"
          }
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-iris/40 bg-iris/10 px-3 text-[12px] font-semibold text-iris hover:bg-iris/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> Lançar
        </button>
        <button
          type="button"
          onClick={() => abrirCadastro()}
          title="Todos os compromissos, para consultar e editar"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.05] px-3 text-[12px] hover:bg-white/[0.10]"
        >
          <ListChecks className="h-3.5 w-3.5" aria-hidden /> Todos
        </button>
      </div>

      <div role="tablist" aria-label="Período" className="mb-3 flex gap-1.5">
        {ABAS.map((a) => {
          const n = porAba[a.id].filter(emAberto).length;
          const ativa = aba === a.id;
          return (
            <button
              key={a.id}
              role="tab"
              type="button"
              aria-selected={ativa}
              onClick={() => setAba(a.id)}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[12px] ${
                ativa
                  ? "border-iris/50 bg-iris/10 font-semibold text-iris"
                  : "border-white/15 bg-white/[0.03] text-muted-foreground hover:bg-white/[0.08]"
              }`}
            >
              {a.rotulo}
              <span
                className={`rounded px-1.5 font-mono text-[12px] tabular-nums ${
                  a.id === "atrasadas" && n > 0 ? "bg-risk/15 text-risk" : "bg-white/[0.06]"
                }`}
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>

      {escrita.isSuccess && !podeEscrever ? (
        <div className="mb-3 rounded-md border border-attention/30 bg-attention/[0.08] px-3 py-2 text-[12px] text-attention">
          Lançar e alterar a agenda ainda não está liberado para a sua empresa. Você vê os seus
          compromissos.
        </div>
      ) : null}
      {erro ? (
        <div
          role="alert"
          className="mb-3 rounded-md border border-risk/30 bg-risk/[0.08] px-3 py-2 text-[12px] text-risk"
        >
          {erro}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        {q.isLoading ? (
          <div className="text-[13px] text-muted-foreground">Carregando a agenda…</div>
        ) : q.isError ? (
          <div role="alert" className="text-[13px] text-risk">
            Não foi possível ler a agenda agora.
          </div>
        ) : lista.length === 0 ? (
          <div className="rounded-lg border border-hair bg-white/[0.02] p-6 text-center text-[13px] text-muted-foreground">
            {ABAS.find((a) => a.id === aba)?.vazio}
          </div>
        ) : (
          <ul className="space-y-2">
            {lista.map((it) => {
              const feito = it.status === "concluida";
              const aberto = emAberto(it);
              return (
                <li
                  key={it.id}
                  className="flex items-start gap-3 rounded-lg border border-hair bg-white/[0.02] p-3"
                >
                  <button
                    type="button"
                    aria-label={feito ? `Reabrir ${it.titulo}` : `Concluir ${it.titulo}`}
                    disabled={!podeEscrever || status.isPending || it.status === "cancelada"}
                    onClick={() =>
                      tentar(
                        status.mutateAsync({ id: it.id, status: feito ? "pendente" : "concluida" }),
                      )
                    }
                    className="mt-0.5 grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:text-iris disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {feito ? (
                      <CheckCircle2 className="h-5 w-5 text-iris" />
                    ) : (
                      <Circle className="h-5 w-5" />
                    )}
                  </button>
                  <span className="w-14 shrink-0 font-mono text-[13px] tabular-nums text-iris">
                    {hhmm(it.hora_inicio) || "—"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-[13px] font-medium ${feito ? "text-muted-foreground line-through" : ""}`}
                    >
                      {it.titulo}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      {[
                        aba !== "hoje" ? diaCurto(it.data_inicio) : null,
                        it.cliente_nome,
                        it.descricao,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  {it.tipo ? (
                    <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[12px] text-muted-foreground">
                      {nomeTipo(it.tipo)}
                      {it.status === "cancelada" ? " · cancelada" : ""}
                    </span>
                  ) : null}
                  <div className="flex shrink-0 items-center gap-1">
                    {aberto ? (
                      <button
                        type="button"
                        aria-label={`Adiar ${it.titulo} para amanhã`}
                        title="Adiar para amanhã"
                        disabled={!podeEscrever || adiar.isPending}
                        onClick={() =>
                          tentar(adiar.mutateAsync({ id: it.id, nova_data: somaDias(hoje, 1) }))
                        }
                        className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border border-white/15 bg-white/[0.05] hover:bg-white/[0.10] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <SkipForward className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Editar ${it.titulo}`}
                      title="Abrir a ficha"
                      onClick={() => abrirCadastro(it.id)}
                      className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border border-white/15 bg-white/[0.05] hover:bg-white/[0.10]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
