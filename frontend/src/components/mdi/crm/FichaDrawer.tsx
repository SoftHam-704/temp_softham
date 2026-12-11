import * as React from "react";
import {
  X,
  Phone,
  MessageCircle,
  Pencil,
  Clock3,
  Package,
  Receipt,
  History,
  TrendingUp,
  CalendarClock,
  Check,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  motivo,
  STATUS_META,
  telLink,
  waLink,
  money,
  type CarteiraRow,
  type Followup,
} from "../CrmWindow";
import type { ClienteRef } from "./CaptureSheet";

/* ============================================================
   FichaDrawer — a Ficha 360º (Fase 5a, CRM): "quem é esse cliente e
   por que importa agora". Grounding (Rito): crm-04-design.md §4
   ("o drawer que desliza da direita... CONSULTA, não digitação") +
   principios-produto-repone.md #2 (Descobrir > anotar).

   Drawer sobre o Radar (overlay `absolute inset-0` do container do
   CrmWindow, mesmo princípio do CaptureSheet — mas deslizando da
   DIREITA, não de baixo). Header nasce JÁ CHEIO com o que a lista
   já carregou (`cliente: CarteiraRow` — nome, status, telefone,
   cidade) sem esperar rede (Lei #1); o corpo (pedidos/produtos/
   visitas/previsão) busca `GET /crm/carteira/:cli/ficha` (o dossiê
   360º verbatim do `carteiraFichaHandler`) e mostra skeleton
   enquanto carrega — nunca spinner, nunca erro feio (vazio convida).

   Rodapé FIXO (nunca rola) com as únicas 3 ações: Ligar · WhatsApp ·
   Registrar visita (abre o CaptureSheet POR CIMA, cliente preenchido
   — a ficha continua aberta por baixo).

   Fase 5b (esta): seção "Compromissos" — os follow-ups pendentes
   DESTE cliente (`GET /crm/followups?cli_codigo=`), logo após a
   previsão (é acionável: o REP prometeu voltar, aqui ele confere e
   cumpre). "Cumpri" fecha o compromisso na hora (otimista), sem sair
   da ficha. Some da seção sem drama quando fica vazia — nunca
   fabrica compromisso.
   ============================================================ */

type FichaCliente = {
  cli_codigo: string | number;
  cli_nome?: string;
  cli_nomred?: string;
  cli_cidade?: string;
  cli_uf?: string;
  cli_fone1?: string;
  cli_atuacaoprincipal?: string;
};

type FichaPedido = {
  ped_pedido: string | number;
  ped_data: string;
  ped_totliq: number | string;
  ped_situacao: string;
  industria?: string | null;
};

type FichaVisita = {
  id: string | number;
  data_visita: string;
  resultado: string;
  notas?: string | null;
  duracao_minutos?: number | null;
};

type FichaProduto = {
  ite_produto: string | number;
  ite_nomeprod: string;
  vezes: number | string;
  qtd_total: number | string;
};

type FichaResp = {
  cliente: FichaCliente;
  pedidos: FichaPedido[];
  visitas: FichaVisita[];
  produtos_favs: FichaProduto[];
  areas: string[];
  ciclo_compra_dias: number | null;
  proxima_compra_em: number | null;
};

/** dd/mm/aaaa a partir de "aaaa-mm-dd..." — mesmo padrão do finUi, cópia local
    (CRM não depende do Financeiro). */
function fmtData(iso?: string): string {
  if (!iso) return "—";
  const d = String(iso).slice(0, 10).split("-");
  return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : String(iso);
}

function fmtQtd(v: unknown): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "0";
  return n % 1 === 0
    ? n.toLocaleString("pt-BR")
    : n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

const SITUACAO_META: Record<string, { label: string; tone: "iris" | "attention" | "risk" }> = {
  F: { label: "Faturado", tone: "iris" },
  P: { label: "Pendente", tone: "attention" },
  C: { label: "Cancelado", tone: "risk" },
  E: { label: "Excluído", tone: "risk" },
};
function situacaoMeta(s: string): { label: string; tone: "iris" | "attention" | "risk" } {
  return SITUACAO_META[s] ?? { label: s || "—", tone: "attention" };
}

const RESULTADO_META: Record<string, { label: string; tone: "iris" | "attention" | "risk" }> = {
  positivou: { label: "Positivou", tone: "iris" },
  nao_positivou: { label: "Não positivou", tone: "attention" },
  reagendou: { label: "Reagendou", tone: "attention" },
  ausente: { label: "Ausente", tone: "risk" },
  fechado: { label: "Fechado", tone: "iris" },
};
function resultadoMeta(r: string): { label: string; tone: "iris" | "attention" | "risk" } {
  return RESULTADO_META[r] ?? { label: r || "—", tone: "attention" };
}

/** A previsão na língua do REP — verbatim dos campos do `carteiraFichaHandler`
    (ciclo_compra_dias + proxima_compra_em, dias a partir de HOJE; negativo =
    atrasada). Nunca inventa ciclo quando o backend devolve null (cliente sem
    histórico suficiente de LAG). */
function previsao(
  cicloDias: number | null,
  proximaEm: number | null,
): { label: string; tone: "iris" | "attention" | "risk" } {
  if (cicloDias == null || proximaEm == null) {
    return { label: "Ainda sem padrão de compra identificado", tone: "attention" };
  }
  if (proximaEm < 0) {
    const d = Math.abs(proximaEm);
    return { label: `~${d} dia${d === 1 ? "" : "s"} atrasada`, tone: "risk" };
  }
  if (proximaEm === 0) return { label: "Prevista para hoje", tone: "attention" };
  return { label: `em ~${proximaEm} dia${proximaEm === 1 ? "" : "s"}`, tone: "iris" };
}

const toneText: Record<"iris" | "attention" | "risk", string> = {
  iris: "text-iris",
  attention: "text-attention",
  risk: "text-risk",
};
const toneDot: Record<"iris" | "attention" | "risk", string> = {
  iris: "border border-iris bg-transparent",
  attention: "bg-attention",
  risk: "bg-risk",
};

export function FichaDrawer({
  open,
  cliente,
  onClose,
  onRegistrarVisita,
}: {
  open: boolean;
  /** A linha já carregada na lista (Radar/carteira) — header nasce cheio
      sem esperar rede (Lei #1: devolve antes de cobrar). */
  cliente: CarteiraRow | null;
  onClose: () => void;
  onRegistrarVisita: (cliente: ClienteRef) => void;
}) {
  const cliCodigo = cliente?.cli_codigo;
  const queryClient = useQueryClient();

  const {
    data: ficha,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["crm", "ficha", cliCodigo],
    queryFn: async (): Promise<FichaResp> => {
      const { data } = await api.get(`/crm/carteira/${cliCodigo}/ficha`);
      return (data?.data ?? data) as FichaResp;
    },
    enabled: open && cliCodigo != null,
  });

  // Compromissos pendentes DESTE cliente — seção acionável (o REP prometeu
  // voltar; aqui ele confere e cumpre sem sair da ficha).
  const {
    data: compromissos,
    isLoading: compromissosLoading,
    isError: compromissosError,
  } = useQuery({
    queryKey: ["crm", "followups", "cliente", cliCodigo],
    queryFn: async (): Promise<Followup[]> => {
      const { data } = await api.get("/crm/followups", { params: { cli_codigo: cliCodigo } });
      return (data?.data ?? []) as Followup[];
    },
    enabled: open && cliCodigo != null,
  });

  /** "Cumpri" — some da seção na hora (otimista); reconcilia com o servidor
      depois. Espelha `cumprirFollowup` do Radar (CrmWindow), mas escopado
      à lista deste cliente (["crm","followups","cliente",cliCodigo]) — a
      lente "Prometidos" da HOME é revalidada à parte quando o Radar reabrir. */
  async function cumprirCompromisso(id: number) {
    queryClient.setQueryData<Followup[] | undefined>(
      ["crm", "followups", "cliente", cliCodigo],
      (prev) => prev?.filter((f) => f.crm_followup_id !== id),
    );
    try {
      await api.patch(`/crm/followups/${id}/concluir`);
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["crm", "followups"] });
    }
  }

  if (!cliente) return null;

  const meta = STATUS_META[cliente.status_carteira] ?? STATUS_META.ativo;
  const foneHref = telLink(cliente.cli_fone1);
  const waHref = waLink(cliente.cli_fone1);
  const razaoDistinta =
    ficha?.cliente?.cli_nome && ficha.cliente.cli_nome !== cliente.cli_nomred
      ? ficha.cliente.cli_nome
      : null;

  function registrarVisita() {
    if (!cliente) return;
    onRegistrarVisita({
      cli_codigo: cliente.cli_codigo,
      cli_nomred: cliente.cli_nomred,
      cli_cidade: cliente.cli_cidade,
      cli_uf: cliente.cli_uf,
    });
  }

  return (
    <>
      {/* Backdrop — relativo ao container da janela MDI, sob o CaptureSheet
          (z-20/21 < z-30/40) para poder empilhar por cima. */}
      <div
        className={`absolute inset-0 z-20 bg-[oklch(0.08_0.02_220/0.55)] transition-opacity duration-300 motion-reduce:transition-none ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
        aria-hidden
      />

      {/* O drawer — desliza da direita */}
      <div
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-label={`Ficha de ${cliente.cli_nomred}`}
        className={`absolute inset-y-0 right-0 z-[21] flex w-full max-w-[440px] flex-col border-l border-white/12 bg-[oklch(0.155_0.02_220)] shadow-2xl transition-transform duration-[280ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
          open ? "translate-x-0" : "translate-x-full pointer-events-none"
        }`}
      >
        {/* Cabeçalho — nasce cheio com o que o Radar já carregou */}
        <div className="shrink-0 border-b border-white/10 px-5 pb-4 pt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-foreground/50">
              <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
              Ficha 360º
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar ficha"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-foreground/50 hover:bg-white/10 hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <h2 className="text-display mt-1.5 truncate text-[21px] leading-tight text-foreground">
            {cliente.cli_nomred || "—"}
          </h2>
          {razaoDistinta && (
            <p className="mt-0.5 truncate text-[12px] text-foreground/45">{razaoDistinta}</p>
          )}

          <div className="mt-2 flex items-center gap-1.5">
            <span className={`h-2 w-2 shrink-0 rounded-full ${toneDot[meta.tone]}`} aria-hidden />
            <p className="truncate text-[12.5px] text-foreground/65">{motivo(cliente)}</p>
          </div>

          <div className="mt-2 flex items-center gap-1.5 text-[12.5px] text-foreground/55">
            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {cliente.cli_fone1 ? cliente.cli_fone1 : "sem telefone cadastrado"}
          </div>
        </div>

        {/* Corpo — consulta, não digitação (Lei #2). `overscroll-contain` trava o
            scroll-chaining no limite deste painel — sem isso, ao chegar no fim do
            dossiê o wheel "vaza" pro ancestral MDI (que já rola por causa de outro
            overlay da janela) e reaparece um retalho do CaptureSheet fechado por trás. */}
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {/* Próxima compra (previsão) */}
          <Section icon={TrendingUp} title="Próxima compra (previsão)">
            {isLoading ? (
              <SkeletonLines n={2} />
            ) : isError ? (
              <EmptyLine>Não foi possível carregar a previsão agora.</EmptyLine>
            ) : (
              (() => {
                const p = previsao(
                  ficha?.ciclo_compra_dias ?? null,
                  ficha?.proxima_compra_em ?? null,
                );
                return (
                  <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-3">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${toneDot[p.tone]}`}
                        aria-hidden
                      />
                      <span className={`font-mono text-[15px] font-semibold ${toneText[p.tone]}`}>
                        {p.label}
                      </span>
                    </div>
                    {ficha?.ciclo_compra_dias != null && (
                      <p className="mt-1 text-[12px] text-foreground/50">
                        Ciclo médio: compra a cada ~{ficha.ciclo_compra_dias}d
                      </p>
                    )}
                  </div>
                );
              })()
            )}
          </Section>

          {/* Compromissos — só aparece se houver algo pendente (nunca fabrica
              dado; sem compromissos, a seção some inteira pra manter a ficha
              enxuta, sem exigir rolagem extra por uma linha vazia). */}
          {(compromissosLoading || compromissosError || (compromissos?.length ?? 0) > 0) && (
            <Section icon={CalendarClock} title="Compromissos">
              {compromissosLoading ? (
                <SkeletonLines n={2} />
              ) : compromissosError ? (
                <EmptyLine>Não foi possível carregar os compromissos agora.</EmptyLine>
              ) : (
                <ul className="space-y-1">
                  {(compromissos ?? []).map((f) => {
                    const atrasado = f.atraso_dias > 0;
                    const hoje = f.atraso_dias === 0;
                    const tone: "iris" | "attention" | "risk" = atrasado
                      ? "risk"
                      : hoje
                        ? "attention"
                        : "iris";
                    return (
                      <li
                        key={f.crm_followup_id}
                        className="flex items-center gap-2 rounded-md border border-white/[0.06] bg-white/[0.015] px-3 py-2"
                      >
                        <span className="w-[72px] shrink-0 font-mono text-[12px] text-foreground/55">
                          {fmtData(f.data_prevista)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/75">
                          {f.titulo || "Compromisso"}
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[12px] font-semibold uppercase ${toneText[tone]}`}
                        >
                          {atrasado
                            ? `atrasado ${f.atraso_dias}d`
                            : hoje
                              ? "hoje"
                              : `em ${Math.abs(f.atraso_dias)}d`}
                        </span>
                        <button
                          type="button"
                          onClick={() => void cumprirCompromisso(f.crm_followup_id)}
                          title="Cumpri"
                          aria-label="Marcar compromisso como cumprido"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-foreground/50 hover:bg-white/10 hover:text-iris"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          )}

          {/* Últimos pedidos */}
          <Section icon={Receipt} title="Últimos pedidos">
            {isLoading ? (
              <SkeletonLines n={3} />
            ) : isError ? (
              <EmptyLine>Não foi possível carregar os pedidos agora.</EmptyLine>
            ) : !ficha?.pedidos?.length ? (
              <EmptyLine>Sem pedidos ainda.</EmptyLine>
            ) : (
              <ul className="space-y-1">
                {ficha.pedidos.map((p) => {
                  const sm = situacaoMeta(p.ped_situacao);
                  return (
                    <li
                      key={p.ped_pedido}
                      className="flex items-center gap-2 rounded-md border border-white/[0.06] bg-white/[0.015] px-3 py-2"
                    >
                      <span className="w-[72px] shrink-0 font-mono text-[12px] text-foreground/55">
                        {fmtData(p.ped_data)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/75">
                        {p.industria || "—"}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[12px] font-semibold uppercase ${toneText[sm.tone]}`}
                      >
                        {sm.label}
                      </span>
                      <span className="shrink-0 font-mono text-[12.5px] font-semibold tabular-nums text-foreground">
                        {money(p.ped_totliq)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          {/* Produtos favoritos */}
          <Section icon={Package} title="Produtos favoritos">
            {isLoading ? (
              <SkeletonLines n={3} />
            ) : isError ? (
              <EmptyLine>Não foi possível carregar os produtos agora.</EmptyLine>
            ) : !ficha?.produtos_favs?.length ? (
              <EmptyLine>Sem histórico de produtos ainda.</EmptyLine>
            ) : (
              <ul className="space-y-1">
                {ficha.produtos_favs.map((prod) => (
                  <li
                    key={prod.ite_produto}
                    className="flex items-center gap-2 rounded-md border border-white/[0.06] bg-white/[0.015] px-3 py-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/80">
                      {prod.ite_nomeprod || "—"}
                    </span>
                    <span className="shrink-0 font-mono text-[12px] text-foreground/50">
                      {fmtQtd(prod.qtd_total)} un
                    </span>
                    <span className="shrink-0 font-mono text-[12px] font-semibold text-iris">
                      {Number(prod.vezes) || 0}x
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {/* Histórico de visitas — timeline de leitura */}
          <Section icon={History} title="Histórico de visitas" last>
            {isLoading ? (
              <SkeletonLines n={2} />
            ) : isError ? (
              <EmptyLine>Não foi possível carregar o histórico agora.</EmptyLine>
            ) : !ficha?.visitas?.length ? (
              <EmptyLine>Sem visitas registradas ainda.</EmptyLine>
            ) : (
              <ul className="space-y-2">
                {ficha.visitas.map((v) => {
                  const rm = resultadoMeta(v.resultado);
                  return (
                    <li key={v.id} className="flex gap-2.5">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${toneDot[rm.tone]}`}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1 border-b border-hair pb-2 last:border-b-0 last:pb-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[12px] text-foreground/50">
                            {fmtData(v.data_visita)}
                          </span>
                          <span
                            className={`font-mono text-[12px] font-semibold uppercase ${toneText[rm.tone]}`}
                          >
                            {rm.label}
                          </span>
                          {v.duracao_minutos != null && v.duracao_minutos > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[12px] text-foreground/40">
                              <Clock3 className="h-3 w-3" aria-hidden />
                              {v.duracao_minutos}min
                            </span>
                          )}
                        </div>
                        {v.notas && (
                          <p className="mt-0.5 truncate text-[12px] text-foreground/60">
                            {v.notas}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
        </div>

        {/* Rodapé FIXO — as únicas ações, sempre no polegar */}
        <div className="flex shrink-0 gap-2 border-t border-white/10 bg-[oklch(0.155_0.02_220)] p-4">
          <button
            type="button"
            disabled={!foneHref}
            onClick={() => foneHref && (window.location.href = foneHref)}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] text-[12.5px] font-semibold text-foreground/80 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Phone className="h-4 w-4" aria-hidden />
            Ligar
          </button>
          <button
            type="button"
            disabled={!waHref}
            onClick={() => waHref && window.open(waHref, "_blank")}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] text-[12.5px] font-semibold text-foreground/80 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
            WhatsApp
          </button>
          <button
            type="button"
            onClick={registrarVisita}
            className="flex h-11 flex-[1.4] items-center justify-center gap-1.5 rounded-lg bg-sh-red text-[12.5px] font-semibold text-white transition hover:brightness-110"
          >
            <Pencil className="h-4 w-4" aria-hidden />
            Registrar visita
          </button>
        </div>
      </div>
    </>
  );
}

/* ── Seção do dossiê — cabeçalho mono + divisor discreto ── */
function Section({
  icon: Icon,
  title,
  last,
  children,
}: {
  icon: React.ElementType;
  title: string;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`${last ? "" : "mb-5 border-b border-hair pb-5"}`}>
      <div className="mb-2 flex items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 text-foreground/40" aria-hidden />
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/45">
          {title}
        </span>
      </div>
      {children}
    </div>
  );
}

/* ── Vazio honesto — nunca erro, nunca dado inventado ── */
function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="px-0.5 text-[12px] text-foreground/40">{children}</p>;
}

/* ── Skeleton — nunca spinner (§7 do design) ── */
function SkeletonLines({ n }: { n: number }) {
  return (
    <div className="animate-pulse space-y-1.5">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="h-8 rounded-md bg-white/[0.04]" />
      ))}
    </div>
  );
}
