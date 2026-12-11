import { iaLigada, useAuthStore } from "@/stores/useAuthStore";
import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  ListChecks,
  RefreshCw,
} from "lucide-react";
import { useMdi } from "@/lib/mdi";
import {
  pctDaProntidao,
  useProntidao,
  type ItemDaProntidao,
  type NivelDaProntidao,
} from "@/lib/prontidao";

/* ============================================================
   Check-list dos cadastros — Utilitários (04/12/2026).
   Hamilton: «quais informações são indispensáveis nos cadastros… para que a Iris, ao perceber algo faltando, avise o
   usuário» · «o check-list deve checar o que precisa estar funcional para a plenitude do sistema, nada individual».
   Cada linha é uma CONDIÇÃO do sistema em agregado (quantos de quantos), o que ela destrava hoje e onde se corrige.
   A conta é do servidor (`GET /prontidao`), a mesma que a IRIS usa (`prontidao_dos_cadastros`).
   Não é grade de dados (é uma lista curta de condições, sem registros): por isso não usa DbGrid.
   ============================================================ */

const NIVEIS: { nivel: NivelDaProntidao; titulo: string; ajuda: string }[] = [
  {
    nivel: "essencial",
    titulo: "Para funcionar",
    ajuda: "Sem isto, alguma parte do sistema para ou o cadastro some da análise.",
  },
  {
    nivel: "plenitude",
    titulo: "Para a plenitude",
    ajuda: "O sistema funciona sem isto, mas a IRIS e as telas ficam mais completas com ele.",
  },
];

const inteiro = (n: number) => n.toLocaleString("pt-BR");

export function ChecklistCadastrosWindow() {
  const comIris = useAuthStore((st) => iaLigada(st.user));
  const q = useProntidao();
  const dados = q.data;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] text-foreground">
      <div className="flex shrink-0 items-start gap-3 border-b border-white/10 px-5 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <ListChecks className="h-4 w-4 text-iris" aria-hidden /> Check-list dos cadastros
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-foreground/60">
            O que precisa estar preenchido para o RepOne e a IRIS trabalharem por inteiro. Contas de
            agora, só com cadastros ativos
            {dados
              ? dados.escopo === "empresa"
                ? ", da empresa inteira."
                : ", da sua carteira."
              : "."}
          </p>
        </div>
        {dados && (
          <div className="flex shrink-0 items-center gap-2">
            {NIVEIS.map(({ nivel, titulo }) => (
              <Placar
                key={nivel}
                titulo={titulo}
                completos={dados.resumo[nivel].completos}
                total={dados.resumo[nivel].total}
              />
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => void q.refetch()}
          disabled={q.isFetching}
          title="Conferir de novo"
          aria-label="Conferir de novo"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/12 text-foreground/70 hover:bg-white/[0.05] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} aria-hidden />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-5 pb-4">
        {q.isLoading ? (
          <p className="py-10 text-center text-[12.5px] text-foreground/50">
            Conferindo os cadastros…
          </p>
        ) : q.isError || !dados ? (
          <p className="py-10 text-center text-[12.5px] text-foreground/60">
            Não foi possível conferir os cadastros agora.
          </p>
        ) : (
          NIVEIS.map(({ nivel, titulo, ajuda }) => {
            const itens = dados.itens.filter((i) => i.nivel === nivel && i.estado !== "sem_base");
            if (!itens.length) return null;
            return (
              <section key={nivel} className="mt-3">
                <div className="sticky top-0 z-10 -mx-5 flex items-baseline gap-2 border-b border-white/10 bg-[var(--mdi-janela)] px-5 py-1.5">
                  <h3 className="text-[13px] font-semibold uppercase tracking-wide text-foreground/85">
                    {titulo}
                  </h3>
                  <span className="text-[12px] text-foreground/50">{ajuda}</span>
                </div>
                <ul>
                  {itens.map((i) => (
                    <LinhaDoItem key={i.id} item={i} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>

      {comIris && (
        <div className="shrink-0 border-t border-white/10 px-5 py-1.5">
          <p className="text-[12px] text-foreground/45">
            Pergunte à IRIS «o que falta nos meus cadastros?»: ela lê esta mesma conta e diz por
            onde começar.
          </p>
        </div>
      )}
    </div>
  );
}

function Placar({
  titulo,
  completos,
  total,
}: {
  titulo: string;
  completos: number;
  total: number;
}) {
  const tudo = total > 0 && completos === total;
  return (
    <div className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-right">
      <div className="text-[12px] text-foreground/55">{titulo}</div>
      <div className="text-[13px] font-semibold tabular-nums">
        <span className={tudo ? "text-iris" : "text-foreground"}>{completos}</span>
        <span className="text-foreground/45"> de {total} completos</span>
      </div>
    </div>
  );
}

function LinhaDoItem({ item: i }: { item: ItemDaProntidao }) {
  const { openWindow } = useMdi();
  const pct = pctDaProntidao(i.ok, i.base);
  const essencial = i.nivel === "essencial";
  /* Sinais, não decoração: teal = completo; no essencial, âmbar = falta e vermelho = nenhum; na plenitude, neutro. */
  const completo = i.estado === "completo";
  const tom = completo
    ? "text-iris"
    : essencial
      ? i.estado === "vazio"
        ? "text-risk"
        : "text-attention"
      : "text-foreground/55";
  const barra = completo
    ? "bg-iris"
    : essencial
      ? i.estado === "vazio"
        ? "bg-risk"
        : "bg-attention"
      : "bg-foreground/35";
  const Icone = completo ? CheckCircle2 : essencial ? AlertTriangle : CircleDashed;

  return (
    <li className="grid grid-cols-[18px_minmax(0,1fr)_200px_auto] items-start gap-x-3 border-b border-white/[0.06] py-2">
      <Icone className={`mt-0.5 h-4 w-4 ${tom}`} aria-hidden />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[13.5px] font-semibold text-foreground">{i.titulo}</span>
          {i.usadoEm.map((u) => (
            <span key={u} className="rounded bg-white/[0.06] px-1.5 text-[12px] text-foreground/60">
              {u}
            </span>
          ))}
        </div>
        <p className="mt-0.5 text-[12.5px] leading-snug text-foreground/65">{i.destrava}</p>
        {!completo && (
          <p className="mt-0.5 text-[12.5px] leading-snug text-foreground/80">
            <span className="text-foreground/50">Onde resolver: </span>
            {i.comoResolver}
          </p>
        )}
        {i.nota && !completo && (
          <p className="mt-0.5 text-[12.5px] leading-snug text-attention">{i.nota}</p>
        )}
      </div>
      <div className="pt-0.5">
        <div className="flex items-baseline justify-between gap-2 text-[12.5px] tabular-nums">
          <span className={`font-semibold ${tom}`}>{pct}%</span>
          <span className="text-foreground/60">
            {inteiro(i.ok)} de {inteiro(i.base)}
          </span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.07]" aria-hidden>
          <div
            className={`h-full rounded-full ${barra}`}
            style={{ width: `${Math.max(pct, i.ok > 0 ? 2 : 0)}%` }}
          />
        </div>
        <div className="mt-0.5 text-[12px] text-foreground/45">
          {completo ? i.unidade : `faltam ${inteiro(i.falta)} · ${i.unidade}`}
        </div>
      </div>
      <div className="pt-0.5">
        {!completo && (
          <button
            type="button"
            onClick={() => openWindow(i.janela)}
            title={`Abre ${i.comoResolver.split(",")[0]}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/12 px-2.5 text-[12.5px] text-foreground/80 hover:bg-white/[0.05] hover:text-foreground"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            Abrir
          </button>
        )}
      </div>
    </li>
  );
}
