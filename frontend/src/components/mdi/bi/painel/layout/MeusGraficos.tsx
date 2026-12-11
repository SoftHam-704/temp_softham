import { lazy, memo, Suspense, useEffect, useState } from "react";
import {
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Ym } from "../data/load";
import type { Resposta, Widget } from "../engine/types";
import { ROTULO_TIPO } from "../chart/catalog";
import type { FonteDeDados } from "../chart/fonte";
import { respostaDoGrafico } from "../chart/resposta";
import type { ChartResult } from "../chart/run";
import { resolver, type GraficoSalvo } from "../chart/salvos";
import { validar, type ChartSpec } from "../chart/spec";
import { paraWidgets, type WidgetsDoGrafico } from "../chart/toWidget";
import { descreverGrafico } from "./descricao";

const WidgetGrid = lazy(() => import("../widgets/Widgets"));

type Pronto =
  | { ok: true; spec: ChartSpec; r: ChartResult; w: WidgetsDoGrafico }
  | { ok: false; spec: ChartSpec; motivo: string };

/** Executa o gráfico salvo sobre o dado de HOJE; se não valida mais (o catálogo mudou), explica em vez de quebrar. */
async function preparar(fonte: FonteDeDados, g: GraficoSalvo, ultimo: Ym): Promise<Pronto> {
  const spec = resolver(g, ultimo);
  const v = validar(spec);
  if (!v.ok) return { ok: false, spec, motivo: v.erros.join(" ") };
  try {
    const r = await fonte.executar(spec);
    return { ok: true, spec, r, w: paraWidgets(r) };
  } catch (e) {
    return {
      ok: false,
      spec,
      motivo: e instanceof Error ? e.message : "Não foi possível executar.",
    };
  }
}

const BTN =
  "inline-flex size-8 items-center justify-center rounded-lg border border-[color:var(--bi-line)] text-[color:var(--bi-muted-foreground)] hover:text-[color:var(--bi-foreground)] disabled:opacity-40";

const Cartao = memo(function Cartao({
  fonte,
  g,
  ultimo,
  onAbrir,
  onAdicionar,
  onFixar,
  onRenomear,
  onRemover,
}: {
  fonte: FonteDeDados;
  g: GraficoSalvo;
  ultimo: Ym;
  onAbrir: (g: GraficoSalvo, spec: ChartSpec) => void;
  onAdicionar: (r: Resposta) => void;
  onFixar: (id: string) => void;
  onRenomear: (id: string, nome: string) => void;
  onRemover: (id: string) => void;
}) {
  // O cartão ocupa o mesmo espaço enquanto carrega (sem a grade pular): o gráfico chega depois.
  const [p, setP] = useState<Pronto | null>(null);
  useEffect(() => {
    let vivo = true;
    void preparar(fonte, g, ultimo).then((x) => vivo && setP(x));
    return () => {
      vivo = false;
    };
  }, [fonte, g, ultimo]);
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(g.nome);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);
  const widget: Widget | null = p?.ok && !p.r.vazio ? p.w.grafico : null;

  // Altura do cartão = a do conteúdo (sem `min-h-0`/`flex-1`): numa coluna de altura automática eles zeravam a área do
  // gráfico e o cartão de baixo o cobria.
  return (
    <section
      aria-label={g.nome}
      className="glass-card flex flex-col gap-2 rounded-2xl p-3"
      data-fixado={g.fixado}
    >
      <header className="flex items-center gap-2">
        {editando ? (
          <input
            autoFocus
            aria-label="Novo nome do gráfico"
            className="h-8 min-w-0 flex-1 rounded-lg border border-[color:var(--bi-line)] bg-[color:color-mix(in_oklab,var(--bi-background)_60%,transparent)] px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_oklab,var(--bi-cyan)_60%,transparent)]"
            value={nome}
            maxLength={80}
            onChange={(e) => setNome(e.target.value)}
            onBlur={() => {
              onRenomear(g.id, nome);
              setEditando(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setNome(g.nome);
                setEditando(false);
              }
            }}
          />
        ) : (
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold" title={g.nome}>
              {g.nome}
            </h3>
            <p className="text-[12px] text-[color:var(--bi-muted-foreground)]">
              {ROTULO_TIPO[g.spec.kind]} ·{" "}
              {g.periodo.tipo === "ultimos"
                ? g.periodo.n === 1
                  ? "mês corrente (acompanha o dado)"
                  : `últimos ${g.periodo.n} meses (acompanha o dado)`
                : "período fixo"}
            </p>
            {g.descricao && (
              <p
                className="truncate text-[12px] text-[color:var(--bi-muted-foreground)]"
                title={g.descricao}
              >
                {g.descricao}
              </p>
            )}
          </div>
        )}
        <button
          type="button"
          className={BTN}
          aria-pressed={g.fixado}
          title={g.fixado ? "Desafixar" : "Fixar no topo"}
          onClick={() => onFixar(g.id)}
        >
          {g.fixado ? <PinOff className="size-4" /> : <Pin className="size-4" />}
          <span className="sr-only">{g.fixado ? "Desafixar" : "Fixar"}</span>
        </button>
        <button
          type="button"
          className={BTN}
          title="Renomear"
          onClick={() => {
            setNome(g.nome);
            setEditando(true);
          }}
        >
          <Pencil className="size-4" />
          <span className="sr-only">Renomear</span>
        </button>
        <button
          type="button"
          className={BTN}
          title="Abrir para editar"
          disabled={!p}
          onClick={() => p && onAbrir(g, p.spec)}
        >
          <SlidersHorizontal className="size-4 text-[color:var(--bi-cyan)]" />
          <span className="sr-only">Abrir para editar</span>
        </button>
        <button
          type="button"
          className={BTN}
          title="Adicionar à conversa"
          disabled={!p?.ok || p.r.vazio}
          onClick={() => p?.ok && onAdicionar(respostaDoGrafico(p.r, p.w))}
        >
          <MessageSquarePlus className="size-4" />
          <span className="sr-only">Adicionar à conversa</span>
        </button>
        {confirmaExcluir ? (
          <button
            type="button"
            className="h-8 rounded-lg border border-[color:color-mix(in_oklab,var(--bi-danger)_60%,transparent)] px-2 text-[12px] font-semibold text-[color:var(--bi-danger)]"
            onClick={() => onRemover(g.id)}
            onBlur={() => setConfirmaExcluir(false)}
            autoFocus
          >
            Excluir mesmo?
          </button>
        ) : (
          <button
            type="button"
            className={BTN}
            title="Excluir"
            onClick={() => setConfirmaExcluir(true)}
          >
            <Trash2 className="size-4" />
            <span className="sr-only">Excluir</span>
          </button>
        )}
      </header>
      {!p ? (
        <div
          className="h-40 animate-pulse rounded-2xl bg-[color:var(--bi-glass)]"
          aria-busy="true"
        />
      ) : !p.ok ? (
        <p
          className="flex items-start gap-2 rounded-xl border border-[color:color-mix(in_oklab,var(--bi-amber)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-amber)_10%,transparent)] p-3 text-[13px]"
          role="alert"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[color:var(--bi-amber)]" />
          <span>Este gráfico não funciona mais: {p.motivo}</span>
        </p>
      ) : p.r.vazio ? (
        <p className="rounded-xl border border-[color:var(--bi-line)] p-3 text-[13px] text-[color:var(--bi-muted-foreground)]">
          Nenhuma venda neste recorte hoje.
        </p>
      ) : (
        <div>
          <Suspense
            fallback={<div className="h-40 animate-pulse rounded-2xl bg-[color:var(--bi-glass)]" />}
          >
            {widget ? <WidgetGrid widgets={[widget]} /> : null}
          </Suspense>
          <p
            className="num mt-1 truncate text-[12px] text-[color:var(--bi-muted-foreground)]"
            title={descreverGrafico(p.spec, { ultimo })}
          >
            {p.r.fonte}
          </p>
        </div>
      )}
    </section>
  );
});

export default function MeusGraficos({
  fonte,
  lista,
  persistiu,
  onAbrir,
  onAdicionar,
  onFixar,
  onRenomear,
  onRemover,
  onNovo,
  onClose,
}: {
  fonte: FonteDeDados;
  lista: GraficoSalvo[];
  persistiu: boolean;
  onAbrir: (g: GraficoSalvo, spec: ChartSpec) => void;
  onAdicionar: (r: Resposta) => void;
  onFixar: (id: string) => void;
  onRenomear: (id: string, nome: string) => void;
  onRemover: (id: string) => void;
  onNovo: () => void;
  onClose: () => void;
}) {
  const ultimo = fonte.ctx?.max ?? 0;
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-[color:color-mix(in_oklab,var(--bi-background)_70%,transparent)] backdrop-blur-sm"
      role="dialog"
      aria-modal
      aria-label="Meus gráficos"
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="glass-card rise flex h-[640px] max-h-[94vh] w-[1180px] max-w-[96vw] flex-col rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">
              Meus gráficos{" "}
              <span className="num text-sm text-[color:var(--bi-muted-foreground)]">
                ({lista.length})
              </span>
            </h2>
            <p className="text-sm text-[color:var(--bi-muted-foreground)]">
              Guardamos o que você pediu, não os números: cada gráfico roda de novo sobre o dado de
              hoje.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNovo}
              className="inline-flex items-center gap-2 rounded-xl bg-[color:var(--bi-primary)] px-4 py-2 text-sm font-semibold text-[color:var(--bi-primary-foreground)] hover:brightness-110"
            >
              Montar um novo
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="rounded-lg p-1.5 text-[color:var(--bi-muted-foreground)] hover:bg-white/5"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>
        {!persistiu ? (
          <p
            className="mb-3 flex items-center gap-2 rounded-xl border border-[color:color-mix(in_oklab,var(--bi-amber)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-amber)_10%,transparent)] p-3 text-[13px]"
            role="alert"
          >
            <TriangleAlert className="size-4 shrink-0 text-[color:var(--bi-amber)]" />
            Este navegador não deixou guardar. Os gráficos valem só até fechar a página.
          </p>
        ) : null}
        {!fonte.ctx ? (
          <div className="grid flex-1 place-items-center text-center text-sm text-[color:var(--bi-muted-foreground)]">
            <p className="max-w-sm" role={fonte.estado === "erro" ? "alert" : "status"}>
              {fonte.estado === "erro"
                ? (fonte.erro ?? "A fonte de dados não está disponível.")
                : "Abrindo a fonte de dados…"}
            </p>
          </div>
        ) : lista.length === 0 ? (
          <div className="grid flex-1 place-items-center text-center text-sm text-[color:var(--bi-muted-foreground)]">
            <p className="max-w-sm">
              Você ainda não salvou nenhum gráfico. Monte um em <b>Montar gráfico</b>, dê um nome e
              use <b>Salvar</b>; os que você fixar ficam no topo.
            </p>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 content-start gap-3 overflow-y-auto pr-1">
            {lista.map((g) => (
              <Cartao
                key={g.id}
                fonte={fonte}
                g={g}
                ultimo={ultimo}
                onAbrir={onAbrir}
                onAdicionar={onAdicionar}
                onFixar={onFixar}
                onRenomear={onRenomear}
                onRemover={onRemover}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
