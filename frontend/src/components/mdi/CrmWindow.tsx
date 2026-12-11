import * as React from "react";
import {
  Search,
  Phone,
  MessageCircle,
  Pencil,
  AlertTriangle,
  Target,
  CalendarCheck,
  CheckCircle2,
  Route,
  Check,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtMoneyBR, onlyDigits } from "@/lib/br-format";
import { useMdi } from "@/lib/mdi";
import { CaptureSheet, type ClienteRef } from "./crm/CaptureSheet";
import { FichaDrawer } from "./crm/FichaDrawer";
import { drainVisitaQueue } from "@/lib/visitaQueue";

/* ============================================================
   CrmWindow — a HOME do CRM V2 (Radar): "quem vale sua parada hoje".
   Grounding (Rito): corpus/referencia/crm-projeto/crm-04-design.md
   (§2 wireframe da HOME) + principios-produto-repone.md (Lei de
   Engajamento). Abre DIRETO na lista de ação — sem boas-vindas,
   sem menu — porque o princípio nº1 é DEVOLVE ANTES DE COBRAR.

   Fase 3: a HOME lê /crm/radar (cabeçalho de 3 KPIs) e /crm/carteira
   (a lista de ação, já classificada por risco).
   Fase 4b: Captura de visita — o ✎ da linha e a pílula "Registrar
   visita" abrem o CaptureSheet (bottom-sheet, ver crm/CaptureSheet.tsx).
   Fase 5a: Ficha 360º — o clique na linha abre o FichaDrawer
   (drawer da direita, ver crm/FichaDrawer.tsx) com o dossiê do
   `carteiraFichaHandler`: status, previsão de próxima compra, últimos
   pedidos, produtos favoritos e histórico de visitas. Consulta, não
   digitação (Lei #2) — o rodapé fixo do drawer é a única ação
   (Registrar visita), que empilha o CaptureSheet por cima.

   Fase 5b (esta): a lente "Prometidos" lê `/crm/followups` (o
   compromisso que nasce do "voltar quando" da captura de visita) e
   vira uma segunda lista de ação, na MESMA língua do Radar — nome,
   motivo, dot de urgência, ações de um toque. "Cumpri" fecha o
   compromisso (PATCH /concluir); "Registrar" empilha o CaptureSheet
   (a visita de fato acontecendo agora). A lente "Meta" segue "em
   breve" (mesmo idioma do MegaMenu: soon, não-clicável) — o endpoint
   ainda não liga cliente↔indústria atrás da meta; não fingir um
   filtro sobre dado que não existe.
   ============================================================ */

export type StatusCarteira =
  "ativo" | "quase_inativo" | "inativo_recente" | "inativo" | "ex_cliente";

export type CarteiraRow = {
  cli_codigo: string | number;
  cli_nomred: string;
  cli_cidade?: string;
  cli_uf?: string;
  cli_fone1?: string;
  ultima_compra?: string;
  ultima_visita?: string;
  ped_t0?: number;
  ped_t1?: number;
  valor_t0?: number;
  valor_t1?: number;
  ltv?: number;
  dias_sem_comprar?: number;
  ciclo_compra_dias?: number;
  status_carteira: StatusCarteira;
};

type RadarResp = {
  // O backend devolve o trimestre como { start, end } (datas ISO); tolerar string tb.
  trimestre_atual?: string | { start?: string; end?: string };
  trimestre_anterior?: string | { start?: string; end?: string };
  em_risco: Array<{
    cli_codigo: string | number;
    cli_nomred: string;
    cli_cidade?: string;
    cli_uf?: string;
    cli_fone1?: string;
    ultima_compra?: string;
    pedidos_trimestre_anterior?: number;
    valor_trimestre_anterior?: number;
  }>;
  metas: Array<{
    for_codigo: string | number;
    for_nomered: string;
    meta_trimestre?: number;
    realizado?: number;
  }>;
  /** D-13: false = este acesso não vê meta (o cartão some; não é «sem meta cadastrada»). */
  metas_visiveis?: boolean;
  visitas_semana: { total: number; com_pedido: number; hoje: number };
};

/* O Radar devolve trimestre como { start, end } (datas). Deriva o rótulo "3T-2026"
   da data inicial; tolera string legada. Sem isso, renderizar o objeto quebra a tela. */
function trimestreLabel(t?: string | { start?: string }): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  if (!t.start) return "";
  const d = new Date(t.start + "T00:00:00");
  if (Number.isNaN(d.getTime())) return "";
  return `${Math.floor(d.getMonth() / 3) + 1}T-${d.getFullYear()}`;
}

/** Um compromisso prometido ("voltar quando") — contrato de `GET /crm/followups`.
    Nasce da captura de visita (CaptureSheet) e vira a lente "Prometidos" da HOME. */
export type Followup = {
  crm_followup_id: number;
  cli_codigo: string | number;
  cli_nome?: string;
  cli_nomred: string;
  cli_cidade?: string | null;
  cli_uf?: string | null;
  cli_fone1?: string | null;
  titulo?: string | null;
  descricao?: string | null;
  tipo: string;
  prioridade: "baixa" | "media" | "alta";
  data_prevista: string;
  status: string;
  /** positivo = atrasado, 0 = hoje, negativo = futuro. */
  atraso_dias: number;
  visita_id?: number | null;
};

/** O motivo do compromisso na língua do REP (Lei #4), espelhando `motivo()` das
    linhas de risco — nunca jargão ("follow-up" fica só no código). */
export function motivoFollowup(f: Followup): { texto: string; titulo?: string | null } {
  let texto: string;
  if (f.atraso_dias > 0) texto = `prometeu retornar · atrasado ${f.atraso_dias}d`;
  else if (f.atraso_dias === 0) texto = "prometeu retornar · vence hoje";
  else texto = `retornar em ${Math.abs(f.atraso_dias)}d`;
  if (f.cli_cidade) texto += ` · ${f.cli_cidade}${f.cli_uf ? "/" + f.cli_uf : ""}`;
  return { texto, titulo: f.titulo };
}

export const num = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
export const money = (v: unknown) => {
  const f = fmtMoneyBR(v);
  return f ? `R$ ${f}` : "—";
};

export const STATUS_META: Record<
  StatusCarteira,
  { tone: "risk" | "attention" | "iris"; label: string }
> = {
  ativo: { tone: "iris", label: "Ativo" },
  quase_inativo: { tone: "attention", label: "Esfriando" },
  inativo_recente: { tone: "attention", label: "Parou de comprar" },
  inativo: { tone: "risk", label: "Inativo" },
  ex_cliente: { tone: "risk", label: "Ex-cliente" },
};

/** O motivo na língua do REP (Lei #4 — nunca jargão). Reusado pela Ficha 360º
    (FichaDrawer) — mesmo texto da linha do Radar, sem duplicar a lógica. */
export function motivo(r: CarteiraRow): string {
  const dias = r.dias_sem_comprar;
  const partes: string[] = [];
  switch (r.status_carteira) {
    case "ex_cliente":
      partes.push(dias != null ? `ex-cliente · sumiu há ${dias}d` : "ex-cliente");
      break;
    case "inativo":
      partes.push(dias != null ? `sumiu há ${dias}d` : "inativo");
      break;
    case "inativo_recente":
      partes.push(dias != null ? `parou de comprar há ${dias}d` : "parou de comprar");
      break;
    case "quase_inativo":
      partes.push(dias != null ? `esfriando · ${dias}d sem comprar` : "esfriando");
      break;
    default:
      partes.push(
        r.ciclo_compra_dias
          ? `compra a cada ~${r.ciclo_compra_dias}d · última há ${dias ?? 0}d`
          : "comprando no ritmo",
      );
  }
  if (r.cli_cidade) partes.push(`${r.cli_cidade}${r.cli_uf ? "/" + r.cli_uf : ""}`);
  return partes.join(" · ");
}

export function telLink(fone?: string): string | null {
  const d = onlyDigits(fone ?? "");
  return d ? `tel:${d}` : null;
}
export function waLink(fone?: string, msg?: string): string | null {
  const d = onlyDigits(fone ?? "");
  if (!d) return null;
  const base = `https://wa.me/${d.startsWith("55") ? d : `55${d}`}`;
  return msg ? `${base}?text=${encodeURIComponent(msg)}` : base;
}

const MAX_RENDER = 300;

export function CrmWindow() {
  const { openWindow } = useMdi();
  const queryClient = useQueryClient();
  const [lens, setLens] = React.useState<"risco" | "prometidos" | "todos">("risco");
  const [query, setQuery] = React.useState("");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [sheetCliente, setSheetCliente] = React.useState<ClienteRef | null>(null);
  const [fichaCliente, setFichaCliente] = React.useState<CarteiraRow | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  // Drena a fila local de visitas offline (visitaQueue) ao abrir o Radar e
  // sempre que a rede voltar — fecha o laço do §7 do design sem depender
  // do REP lembrar de "sincronizar" manualmente.
  React.useEffect(() => {
    void drainVisitaQueue();
    const onOnline = () => void drainVisitaQueue();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const { data: radar } = useQuery({
    queryKey: ["crm", "radar"],
    queryFn: async (): Promise<RadarResp> => {
      const { data } = await api.get("/crm/radar");
      return (data?.data ?? data) as RadarResp;
    },
  });

  const { data: carteira, isLoading } = useQuery({
    queryKey: ["crm", "carteira"],
    queryFn: async (): Promise<CarteiraRow[]> => {
      const { data } = await api.get("/crm/carteira");
      return ((data?.data ?? data ?? []) as CarteiraRow[]).map((r) => ({
        ...r,
        cli_codigo: String(r.cli_codigo),
      }));
    },
  });

  // Prometidos: busca sempre (a contagem entra no rótulo da lente mesmo com
  // outra lente ativa — devolve valor antes de pedir clique, Lei #1).
  const { data: followupsResp, isLoading: followupsLoading } = useQuery({
    queryKey: ["crm", "followups"],
    queryFn: async (): Promise<{ total: number; items: Followup[] }> => {
      const { data } = await api.get("/crm/followups");
      const items = (data?.data ?? []) as Followup[];
      return { total: Number(data?.total ?? items.length), items };
    },
  });

  const rows = React.useMemo(() => {
    const all = carteira ?? [];
    const porLente = lens === "risco" ? all.filter((r) => r.status_carteira !== "ativo") : all;
    const q = query.trim().toLowerCase();
    if (!q) return porLente;
    return porLente.filter(
      (r) => r.cli_nomred?.toLowerCase().includes(q) || r.cli_cidade?.toLowerCase().includes(q),
    );
  }, [carteira, lens, query]);

  const followupRows = React.useMemo(() => {
    const all = followupsResp?.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (f) => f.cli_nomred?.toLowerCase().includes(q) || f.cli_cidade?.toLowerCase().includes(q),
    );
  }, [followupsResp, query]);

  const isPrometidos = lens === "prometidos";
  const shown = rows.slice(0, MAX_RENDER);
  const shownFollowups = followupRows.slice(0, MAX_RENDER);
  const activeIsLoading = isPrometidos ? followupsLoading : isLoading;
  const totalCount = isPrometidos ? followupRows.length : rows.length;
  const promissosTotal = followupsResp?.total ?? 0;

  /* ---- KPIs (só o que o /crm/radar devolve — nada inventado) ---- */
  const emRisco = radar?.em_risco ?? [];
  const kpiRiscoValor = emRisco.reduce((acc, c) => acc + num(c.valor_trimestre_anterior), 0);
  const metas = radar?.metas ?? [];
  const somaMeta = metas.reduce((a, m) => a + num(m.meta_trimestre), 0);
  const somaReal = metas.reduce((a, m) => a + num(m.realizado), 0);
  const kpiMetaPct = metas.length && somaMeta > 0 ? Math.round((somaReal / somaMeta) * 100) : null;
  const kpiMetaSub = !radar
    ? "carregando…"
    : metas.length === 1
      ? metas[0].for_nomered
      : metas.length > 1
        ? `${metas.length} indústrias`
        : "sem meta cadastrada";
  const mostraMeta = radar?.metas_visiveis !== false;
  const visitas = radar?.visitas_semana;

  function abrirFicha(r: CarteiraRow) {
    setFichaCliente(r);
  }
  /** Abre a ficha a partir de um compromisso (lente Prometidos). Prefere a
      linha já carregada na carteira (status real, LTV etc.); a carteira traz
      TODOS os clientes, então isso cobre o caso normal. Cai num status
      "ativo" honesto (não inventa risco) só se o cliente não estiver na
      carteira já carregada — caso raro, sinalizado aqui de propósito. */
  function abrirFichaDoCompromisso(f: Followup) {
    const codigo = String(f.cli_codigo);
    const found = (carteira ?? []).find((r) => String(r.cli_codigo) === codigo);
    if (found) {
      setFichaCliente(found);
      return;
    }
    setFichaCliente({
      cli_codigo: codigo,
      cli_nomred: f.cli_nomred,
      cli_cidade: f.cli_cidade ?? undefined,
      cli_uf: f.cli_uf ?? undefined,
      cli_fone1: f.cli_fone1 ?? undefined,
      status_carteira: "ativo",
    });
  }
  function registrarDaFicha(c: ClienteRef) {
    // Empilha o CaptureSheet POR CIMA da ficha (não fecha o drawer) — ao
    // confirmar, a visita re-invalida ["crm", ...] (radar/carteira/ficha),
    // então a timeline da ficha aparece atualizada quando o sheet fechar.
    setSheetCliente(c);
    setSheetOpen(true);
  }
  function registrar(r: CarteiraRow, e: React.MouseEvent) {
    e.stopPropagation();
    setSheetCliente({
      cli_codigo: r.cli_codigo,
      cli_nomred: r.cli_nomred,
      cli_cidade: r.cli_cidade,
      cli_uf: r.cli_uf,
    });
    setSheetOpen(true);
  }
  function abrirCapturaStandalone() {
    setSheetCliente(null); // sem cliente pré-escolhido → sheet nasce no passo "buscar"
    setSheetOpen(true);
  }
  function onVisitaRegistrada() {
    // A visita já entrou em crm_visita (ou na fila) — revalida radar/carteira
    // pra ela reaparecer como follow-up (o loop visível do design §7).
    void queryClient.invalidateQueries({ queryKey: ["crm"] });
  }
  function ligar(r: CarteiraRow, e: React.MouseEvent) {
    e.stopPropagation();
    const href = telLink(r.cli_fone1);
    if (href) window.location.href = href;
  }
  function whatsapp(r: CarteiraRow, e: React.MouseEvent) {
    e.stopPropagation();
    const href = waLink(r.cli_fone1);
    if (href) window.open(href, "_blank");
  }
  function ligarFollowup(fone: string | null | undefined, e: React.MouseEvent) {
    e.stopPropagation();
    const href = telLink(fone ?? undefined);
    if (href) window.location.href = href;
  }
  function whatsappFollowup(fone: string | null | undefined, e: React.MouseEvent) {
    e.stopPropagation();
    const href = waLink(fone ?? undefined);
    if (href) window.open(href, "_blank");
  }
  function registrarFollowup(f: Followup, e: React.MouseEvent) {
    e.stopPropagation();
    setSheetCliente({
      cli_codigo: f.cli_codigo,
      cli_nomred: f.cli_nomred,
      cli_cidade: f.cli_cidade ?? undefined,
      cli_uf: f.cli_uf ?? undefined,
    });
    setSheetOpen(true);
  }
  /** "Cumpri" — um toque fecha o compromisso. Otimista: some da lista na
      hora (o REP não espera rede pra seguir pro próximo); reconcilia com o
      servidor depois via invalidate (silencioso em caso de falha — o
      próximo refetch corrige, sem travar o fluxo do REP num alerta técnico). */
  async function cumprirFollowup(id: number, e: React.MouseEvent) {
    e.stopPropagation();
    queryClient.setQueryData<{ total: number; items: Followup[] } | undefined>(
      ["crm", "followups"],
      (prev) =>
        prev
          ? {
              total: Math.max(0, prev.total - 1),
              items: prev.items.filter((f) => f.crm_followup_id !== id),
            }
          : prev,
    );
    setToast("Compromisso concluído");
    try {
      await api.patch(`/crm/followups/${id}/concluir`);
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["crm", "followups"] });
    }
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] text-foreground">
      {/* Cabeçalho — sem hero-métrica: eyebrow + título + faixa fina de KPIs */}
      <div className="shrink-0 border-b border-white/10 bg-[oklch(0.155_0.02_220)] px-5 pb-4 pt-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-foreground/60">
              <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
              CRM
            </div>
            <h1 className="text-display mt-0.5 text-[25px] leading-tight text-foreground">Radar</h1>
            <p className="mt-0.5 text-[12.5px] text-foreground/65">
              O plano de campo de hoje — priorizado por risco e valor.
              {trimestreLabel(radar?.trimestre_atual) && (
                <span className="text-foreground/40">
                  {" "}
                  · {trimestreLabel(radar?.trimestre_atual)}
                </span>
              )}
            </p>
          </div>
          <div className="relative w-[230px] shrink-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/50"
              aria-hidden
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar cliente ou cidade…"
              className="h-9 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/40 focus:border-iris focus:outline-none"
            />
          </div>
        </div>

        {/* Faixa de 3 KPIs — devolve valor antes de pedir qualquer coisa (Lei #1) */}
        <div className={`mt-4 grid gap-2.5 ${mostraMeta ? "grid-cols-3" : "grid-cols-2"}`}>
          <KpiTile
            icon={AlertTriangle}
            tone="risk"
            label="Em risco"
            value={kpiRiscoValor > 0 ? money(kpiRiscoValor) : "—"}
            sub={`${emRisco.length} cliente${emRisco.length === 1 ? "" : "s"} sumindo`}
          />
          {mostraMeta && (
            <KpiTile
              icon={Target}
              tone="attention"
              label="Meta"
              value={kpiMetaPct != null ? `${kpiMetaPct}%` : "—"}
              sub={kpiMetaSub}
            />
          )}
          <KpiTile
            icon={CalendarCheck}
            tone="iris"
            label="Visitas hoje"
            value={String(visitas?.hoje ?? 0)}
            sub={`${visitas?.com_pedido ?? 0}/${visitas?.total ?? 0} com pedido na semana`}
          />
        </div>
      </div>

      {/* Lentes — filtros sobre a MESMA lista, uma porta só (Lei #3) */}
      <div className="flex shrink-0 items-center gap-3 border-b border-white/10 px-5 py-2.5">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/45">
          Plano de campo · hoje
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <LensPill active={lens === "risco"} onClick={() => setLens("risco")}>
            Em risco
          </LensPill>
          <LensPill active={lens === "prometidos"} onClick={() => setLens("prometidos")}>
            Prometidos{promissosTotal > 0 ? ` · ${promissosTotal}` : ""}
          </LensPill>
          {mostraMeta && <LensPill soon>Meta</LensPill>}
          <LensPill active={lens === "todos"} onClick={() => setLens("todos")}>
            Todos
          </LensPill>
        </div>
      </div>

      {/* A lista de ação */}
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
        {activeIsLoading ? (
          <SkeletonList />
        ) : isPrometidos ? (
          shownFollowups.length === 0 ? (
            <EmptyState variant="prometidos" onVerTodos={() => setLens("todos")} />
          ) : (
            shownFollowups.map((f) => (
              <FollowupRow
                key={f.crm_followup_id}
                f={f}
                onOpen={() => abrirFichaDoCompromisso(f)}
                onLigar={(e) => ligarFollowup(f.cli_fone1, e)}
                onWhatsapp={(e) => whatsappFollowup(f.cli_fone1, e)}
                onRegistrar={(e) => registrarFollowup(f, e)}
                onCumprir={(e) => void cumprirFollowup(f.crm_followup_id, e)}
              />
            ))
          )
        ) : shown.length === 0 ? (
          <EmptyState
            variant={lens === "risco" ? "risco" : "todos"}
            onVerTodos={() => setLens("todos")}
            onPlanejarRota={() => openWindow("roteiros")}
          />
        ) : (
          shown.map((r) => (
            <Row
              key={r.cli_codigo}
              r={r}
              onOpen={() => abrirFicha(r)}
              onLigar={(e) => ligar(r, e)}
              onWhatsapp={(e) => whatsapp(r, e)}
              onRegistrar={(e) => registrar(r, e)}
            />
          ))
        )}
        {totalCount > MAX_RENDER && (
          <div className="px-5 py-3 text-center text-[12px] text-foreground/45">
            Mostrando {MAX_RENDER} de {totalCount} — refine a busca para ver os demais.
          </div>
        )}
      </div>

      {/* Pílula standalone — abre o sheet pedindo o cliente (design §3/§5) */}
      {!sheetOpen && (
        <button
          type="button"
          onClick={abrirCapturaStandalone}
          className="absolute bottom-6 right-6 z-20 flex h-12 items-center gap-2 rounded-full bg-sh-red px-5 text-[13px] font-semibold text-white shadow-2xl transition hover:brightness-110"
        >
          <Pencil className="h-4 w-4" aria-hidden />
          Registrar visita
        </button>
      )}

      {/* Toast — feedback honesto de "Cumpri", sem travar a lista */}
      <div
        className="pointer-events-none absolute bottom-24 left-1/2 z-20 -translate-x-1/2"
        aria-live="polite"
        aria-atomic="true"
      >
        {toast && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[oklch(0.20_0.02_220)] px-4 py-2.5 text-[14px] font-medium text-foreground shadow-2xl">
            <CheckCircle2 className="h-4 w-4 text-iris" aria-hidden />
            {toast}
          </div>
        )}
      </div>

      <CaptureSheet
        open={sheetOpen}
        cliente={sheetCliente}
        clientesBusca={(carteira ?? []).map((r) => ({
          cli_codigo: r.cli_codigo,
          cli_nomred: r.cli_nomred,
          cli_cidade: r.cli_cidade,
          cli_uf: r.cli_uf,
        }))}
        onClose={() => setSheetOpen(false)}
        onRegistered={onVisitaRegistrada}
      />

      {/* Ficha 360º — drawer da direita (Fase 5a). Fica sob o CaptureSheet
          (z-index menor) para poder empilhar quando "Registrar visita" é
          acionado a partir do rodapé fixo do dossiê. */}
      <FichaDrawer
        open={!!fichaCliente}
        cliente={fichaCliente}
        onClose={() => setFichaCliente(null)}
        onRegistrarVisita={registrarDaFicha}
      />
    </div>
  );
}

/* ── KPI tile — faixa fina, nunca hero-métrica ── */
function KpiTile({
  icon: Icon,
  tone,
  label,
  value,
  sub,
}: {
  icon: React.ElementType;
  tone: "risk" | "attention" | "iris";
  label: string;
  value: string;
  sub: string;
}) {
  const toneClass =
    tone === "risk" ? "text-risk" : tone === "attention" ? "text-attention" : "text-iris";
  return (
    <div className="flex items-center gap-2.5 rounded-md border border-white/10 bg-white/[0.02] px-3 py-2.5">
      <div className={`rounded-md bg-white/[0.05] p-1.5 ${toneClass}`}>
        <Icon className="h-4 w-4" aria-hidden />
      </div>
      <div className="min-w-0">
        <div className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/45">
          {label}
        </div>
        <div className="font-mono text-[16px] font-bold tabular-nums text-foreground">{value}</div>
        <div className="truncate text-[12px] text-foreground/50">{sub}</div>
      </div>
    </div>
  );
}

/* ── Lente — pill de filtro; "soon" segue o idioma do MegaMenu (honesto, não fake) ── */
function LensPill({
  children,
  active,
  soon,
  onClick,
}: {
  children: React.ReactNode;
  active?: boolean;
  soon?: boolean;
  onClick?: () => void;
}) {
  if (soon) {
    return (
      <span
        title="Chega quando a captura de visita (Fase 5) existir"
        className="inline-flex h-8 cursor-default items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.02] px-3 text-[12px] font-semibold text-foreground/35"
      >
        {children}
        <span className="rounded border border-white/15 px-1 py-px font-mono text-[12px] uppercase tracking-wide text-foreground/40">
          soon
        </span>
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center rounded-full border px-3 text-[12px] font-semibold transition ${
        active
          ? "border-sh-red/50 bg-sh-red/15 text-sh-red"
          : "border-white/12 bg-white/[0.03] text-foreground/65 hover:bg-white/[0.07]"
      }`}
    >
      {children}
    </button>
  );
}

/* ── A linha da lista de ação — o coração da HOME ── */
function Row({
  r,
  onOpen,
  onLigar,
  onWhatsapp,
  onRegistrar,
}: {
  r: CarteiraRow;
  onOpen: () => void;
  onLigar: (e: React.MouseEvent) => void;
  onWhatsapp: (e: React.MouseEvent) => void;
  onRegistrar: (e: React.MouseEvent) => void;
}) {
  const meta = STATUS_META[r.status_carteira] ?? STATUS_META.ativo;
  const recuperavel = r.status_carteira !== "ativo";
  const valor = r.valor_t1 && r.valor_t1 > 0 ? r.valor_t1 : r.ltv;
  const dotTone =
    meta.tone === "risk"
      ? "bg-risk"
      : meta.tone === "attention"
        ? "bg-attention"
        : "border border-iris bg-transparent";

  return (
    <div
      onClick={onOpen}
      className="group flex min-h-[58px] cursor-pointer items-center gap-3 border-t border-hair px-5 py-2.5 transition-colors hover:bg-white/[0.035]"
    >
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotTone}`}
        aria-label={meta.label}
        title={meta.label}
      />
      <div className="min-w-0 flex-1">
        <div className="text-display truncate text-[15px] leading-tight text-foreground">
          {r.cli_nomred || "—"}
        </div>
        <div className="truncate text-[12px] text-foreground/55">{motivo(r)}</div>
      </div>
      <div className="shrink-0 text-right">
        <div
          className={`font-mono text-[14.5px] font-semibold tabular-nums ${
            recuperavel ? "text-iris" : "text-foreground/75"
          }`}
        >
          {money(valor)}
        </div>
      </div>
      {/* Ações SEMPRE visíveis (lição do Radar de Vendas/BI: ação escondida no hover = cheiro de
          relatório — Hamilton, 2026-07-06). Antes: opacity-0 group-hover. */}
      <div className="ml-1 flex shrink-0 items-center gap-1">
        {r.cli_fone1 && (
          <button
            type="button"
            onClick={onLigar}
            title="Ligar"
            aria-label={`Ligar para ${r.cli_nomred}`}
            className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-sh-red"
          >
            <Phone className="h-4 w-4" aria-hidden />
          </button>
        )}
        {r.cli_fone1 && (
          <button
            type="button"
            onClick={onWhatsapp}
            title="WhatsApp"
            aria-label={`WhatsApp de ${r.cli_nomred}`}
            className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-iris"
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={onRegistrar}
          title="Registrar visita"
          aria-label={`Registrar visita de ${r.cli_nomred}`}
          className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-foreground"
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/* ── A linha de um compromisso (lente Prometidos) — mesma língua da Row de
     risco, ação extra "Cumpri" que fecha o compromisso de um toque ── */
function FollowupRow({
  f,
  onOpen,
  onLigar,
  onWhatsapp,
  onRegistrar,
  onCumprir,
}: {
  f: Followup;
  onOpen: () => void;
  onLigar: (e: React.MouseEvent) => void;
  onWhatsapp: (e: React.MouseEvent) => void;
  onRegistrar: (e: React.MouseEvent) => void;
  onCumprir: (e: React.MouseEvent) => void;
}) {
  const dotTone =
    f.atraso_dias > 0
      ? "bg-risk"
      : f.atraso_dias === 0
        ? "bg-attention"
        : "border border-iris bg-transparent";
  const { texto, titulo } = motivoFollowup(f);

  return (
    <div
      onClick={onOpen}
      className="group flex min-h-[58px] cursor-pointer items-center gap-3 border-t border-hair px-5 py-2.5 transition-colors hover:bg-white/[0.035]"
    >
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotTone}`}
        aria-label="urgência do compromisso"
        title={f.atraso_dias > 0 ? "atrasado" : f.atraso_dias === 0 ? "vence hoje" : "futuro"}
      />
      <div className="min-w-0 flex-1">
        <div className="text-display truncate text-[15px] leading-tight text-foreground">
          {f.cli_nomred || "—"}
        </div>
        <div className="truncate text-[12px] text-foreground/55">
          {texto}
          {titulo && <span className="text-foreground/40"> · {titulo}</span>}
        </div>
      </div>
      {/* Ações SEMPRE visíveis (lição do Radar de Vendas/BI: ação escondida no hover = cheiro de
          relatório — Hamilton, 2026-07-06). Antes: opacity-0 group-hover. */}
      <div className="ml-1 flex shrink-0 items-center gap-1">
        {f.cli_fone1 && (
          <button
            type="button"
            onClick={onLigar}
            title="Ligar"
            aria-label={`Ligar para ${f.cli_nomred}`}
            className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-sh-red"
          >
            <Phone className="h-4 w-4" aria-hidden />
          </button>
        )}
        {f.cli_fone1 && (
          <button
            type="button"
            onClick={onWhatsapp}
            title="WhatsApp"
            aria-label={`WhatsApp de ${f.cli_nomred}`}
            className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-iris"
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={onCumprir}
          title="Cumpri"
          aria-label={`Marcar compromisso com ${f.cli_nomred} como cumprido`}
          className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-iris"
        >
          <Check className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={onRegistrar}
          title="Registrar visita"
          aria-label={`Registrar visita de ${f.cli_nomred}`}
          className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/60 hover:bg-white/10 hover:text-foreground"
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/* ── Vazio CONVIDA, nunca assusta (Lei #8) ── */
function EmptyState({
  variant,
  onVerTodos,
  onPlanejarRota,
}: {
  variant: "risco" | "todos" | "prometidos";
  onVerTodos: () => void;
  onPlanejarRota?: () => void;
}) {
  if (variant === "prometidos") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
        <div className="rounded-full bg-iris/12 p-3 text-iris">
          <CheckCircle2 className="h-7 w-7" aria-hidden />
        </div>
        <p className="max-w-sm text-[14px] font-medium text-foreground/85">
          Nenhuma promessa em aberto. Tudo em dia.
        </p>
      </div>
    );
  }
  if (variant === "todos") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-10 text-center">
        <Route className="h-7 w-7 text-foreground/25" aria-hidden />
        <p className="max-w-sm text-[13px] leading-relaxed text-foreground/50">
          Nenhum cliente encontrado com este filtro.
        </p>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
      <div className="rounded-full bg-iris/12 p-3 text-iris">
        <CheckCircle2 className="h-7 w-7" aria-hidden />
      </div>
      <p className="max-w-sm text-[14px] font-medium text-foreground/85">
        Ninguém em risco hoje. Todos comprando no ritmo.
      </p>
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button"
          onClick={onVerTodos}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3.5 text-[12.5px] font-semibold text-foreground/85 hover:bg-white/[0.08]"
        >
          Ver carteira
        </button>
        <button
          type="button"
          onClick={onPlanejarRota}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-sh-red px-3.5 text-[12.5px] font-semibold text-white hover:brightness-110"
        >
          <Route className="h-3.5 w-3.5" aria-hidden />
          Planejar rota amanhã
        </button>
      </div>
    </div>
  );
}

/* ── Skeleton — nunca spinner (§7 do design) ── */
function SkeletonList() {
  return (
    <div className="animate-pulse">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="flex min-h-[58px] items-center gap-3 border-t border-hair px-5 py-2.5"
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-white/10" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-3.5 w-40 rounded bg-white/10" />
            <div className="h-2.5 w-56 rounded bg-white/[0.06]" />
          </div>
          <div className="h-3.5 w-16 shrink-0 rounded bg-white/10" />
        </div>
      ))}
    </div>
  );
}
