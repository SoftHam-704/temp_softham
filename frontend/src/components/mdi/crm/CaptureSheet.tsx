import * as React from "react";
import {
  X,
  Search,
  ChevronLeft,
  CheckCircle2,
  XCircle,
  UserX,
  CalendarClock,
  CalendarDays,
  CloudOff,
  Check,
} from "lucide-react";
import { sendOrQueue, type VisitaPayload } from "@/lib/visitaQueue";

/* ============================================================
   CaptureSheet — o bottom-sheet de captura de visita (Fase 4b, CRM).
   Grounding (Rito): corpus/referencia/crm-projeto/crm-04-design.md
   §3 (o wireframe: resultado→motivo→voltar quando→nota→REGISTRAR,
   único obrigatório = cliente+resultado) e §7 (confirmação
   instantânea + fila offline — nunca espera de rede).

   Mobile-first: sobe do fundo da JANELA MDI (não do viewport — o
   overlay é `absolute inset-0` relativo ao container do CrmWindow,
   igual ao ModalShell do Financeiro), alvos de polegar 44px+.

   Dois jeitos de abrir (design §3): com `cliente` já preenchido
   (o ✎ da linha) ou standalone (a pílula "Registrar visita" —
   nesse caso nasce no passo "buscar", uma busca rápida sobre a
   carteira JÁ CARREGADA, nunca um combo de 5.000 nomes).

   client_uuid nasce no cliente ANTES de qualquer rede (idempotência
   do upsert no backend). REGISTRAR nunca espera o POST: o sheet
   confirma na hora (check verde) e o envio/enfileiramento roda em
   segundo plano (visitaQueue.sendOrQueue) — se cair offline, o selo
   "guardado · sincroniza sozinho" aparece assim que a promise
   resolver, mesmo com o sheet já fechando.
   ============================================================ */

export type ClienteRef = {
  cli_codigo: string | number;
  cli_nomred: string;
  cli_cidade?: string;
  cli_uf?: string;
};

type Resultado = "positivou" | "nao_positivou" | "reagendou" | "ausente";

const MOTIVOS = ["Sem verba", "Preço", "Sem estoque", "Sem contato"] as const;

function isReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function CaptureSheet({
  open,
  cliente,
  clientesBusca,
  onClose,
  onRegistered,
}: {
  open: boolean;
  /** Pré-preenchido (✎ da linha) ou null (standalone — nasce buscando). */
  cliente: ClienteRef | null;
  /** Pool pra busca rápida standalone — a carteira já carregada, não um combo gigante. */
  clientesBusca: ClienteRef[];
  onClose: () => void;
  /** Avisa o CRM pra revalidar radar/carteira depois de registrar. */
  onRegistered?: (cliCodigo: string | number) => void;
}) {
  const [step, setStep] = React.useState<"buscar" | "capturar" | "confirmado">("buscar");
  const [alvo, setAlvo] = React.useState<ClienteRef | null>(null);
  const [standalone, setStandalone] = React.useState(false);
  const [buscaQ, setBuscaQ] = React.useState("");

  const [resultado, setResultado] = React.useState<Resultado | null>(null);
  const [motivo, setMotivo] = React.useState<string>("");
  const [motivoLivre, setMotivoLivre] = React.useState("");
  const [voltarDias, setVoltarDias] = React.useState<number | null>(null);
  const [voltarData, setVoltarData] = React.useState("");
  const [showCalendar, setShowCalendar] = React.useState(false);
  const [nota, setNota] = React.useState("");

  const [offlineSelo, setOfflineSelo] = React.useState(false);
  const uuidRef = React.useRef("");
  const startedAtRef = React.useRef(0);
  const geoRef = React.useRef<{ lat: number; lng: number } | null>(null);

  // Cada abertura é uma captura NOVA — nunca reaproveita estado da anterior.
  React.useEffect(() => {
    if (!open) return;
    setAlvo(cliente);
    setStandalone(!cliente);
    setStep(cliente ? "capturar" : "buscar");
    setBuscaQ("");
    setResultado(null);
    setMotivo("");
    setMotivoLivre("");
    setVoltarDias(null);
    setVoltarData("");
    setShowCalendar(false);
    setNota("");
    setOfflineSelo(false);
    uuidRef.current = crypto.randomUUID();
    startedAtRef.current = Date.now();
    geoRef.current = null;

    // Geo best-effort — nunca trava a captura; só enriquece se vier a tempo.
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          geoRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        },
        () => {},
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60_000 },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const resultadosBusca = React.useMemo(() => {
    const q = buscaQ.trim().toLowerCase();
    const pool = q
      ? clientesBusca.filter((c) => c.cli_nomred?.toLowerCase().includes(q))
      : clientesBusca;
    return pool.slice(0, 8);
  }, [buscaQ, clientesBusca]);

  function escolherCliente(c: ClienteRef) {
    setAlvo(c);
    setStep("capturar");
  }

  function followupData(): string | null {
    if (voltarData) return voltarData;
    if (voltarDias) {
      const d = new Date();
      d.setDate(d.getDate() + voltarDias);
      return d.toISOString().slice(0, 10);
    }
    return null;
  }

  function fecharTudo() {
    onClose();
  }

  function registrar() {
    if (!alvo || !resultado) return;
    const motivoFinal = resultado === "nao_positivou" ? motivoLivre.trim() || motivo || null : null;
    const dataPrevista = followupData();
    const geo = geoRef.current;

    const payload: VisitaPayload = {
      client_uuid: uuidRef.current,
      cli_codigo: alvo.cli_codigo,
      origem: geo ? "mobile_gps" : "ficha",
      resultado,
      motivo_nao_positivo: motivoFinal,
      checkin_lat: geo?.lat ?? null,
      checkin_lng: geo?.lng ?? null,
      duracao_minutos: Math.max(0, Math.round((Date.now() - startedAtRef.current) / 60_000)),
      notas: nota.trim() || null,
      followup: dataPrevista ? { data_prevista: dataPrevista } : null,
    };

    // Confirma NA HORA — o envio roda por trás, nunca trava o próximo passo.
    setStep("confirmado");
    setOfflineSelo(!navigator.onLine);
    void sendOrQueue(payload).then(({ delivered }) => setOfflineSelo(!delivered));
    onRegistered?.(alvo.cli_codigo);

    window.setTimeout(fecharTudo, isReducedMotion() ? 250 : 1150);
  }

  const podeRegistrar = Boolean(alvo && resultado);

  return (
    <>
      {/* Backdrop — relativo ao container da janela MDI, não ao viewport */}
      <div
        className={`absolute inset-0 z-30 bg-[oklch(0.08_0.02_220/0.6)] transition-opacity duration-300 motion-reduce:transition-none ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={fecharTudo}
        aria-hidden
      />

      {/* O sheet — sobe do fundo, alvos grandes pro polegar */}
      <div
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-label="Registrar visita"
        className={`absolute inset-x-0 bottom-0 z-40 flex max-h-[85%] flex-col rounded-t-2xl border-t border-white/12 bg-[oklch(0.155_0.02_220)] shadow-2xl transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
          open ? "translate-y-0" : "translate-y-full pointer-events-none"
        }`}
      >
        {/* Alça */}
        <div className="flex shrink-0 justify-center pb-1 pt-2.5">
          <span className="h-1 w-9 rounded-full bg-white/20" aria-hidden />
        </div>

        {step === "buscar" && (
          <BuscaStep
            query={buscaQ}
            onQuery={setBuscaQ}
            resultados={resultadosBusca}
            onEscolher={escolherCliente}
            onClose={fecharTudo}
          />
        )}

        {step === "capturar" && alvo && (
          <CapturarStep
            alvo={alvo}
            standalone={standalone}
            onVoltarBusca={() => setStep("buscar")}
            onClose={fecharTudo}
            resultado={resultado}
            onResultado={setResultado}
            motivo={motivo}
            onMotivo={setMotivo}
            motivoLivre={motivoLivre}
            onMotivoLivre={setMotivoLivre}
            voltarDias={voltarDias}
            voltarData={voltarData}
            showCalendar={showCalendar}
            onVoltarDias={(d) => {
              setVoltarDias(d);
              setVoltarData("");
              setShowCalendar(false);
            }}
            onVoltarData={(v) => {
              setVoltarData(v);
              setVoltarDias(null);
            }}
            onToggleCalendar={() => setShowCalendar((v) => !v)}
            nota={nota}
            onNota={setNota}
            podeRegistrar={podeRegistrar}
            onRegistrar={registrar}
          />
        )}

        {step === "confirmado" && alvo && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <div className="rounded-full bg-iris/15 p-3.5 text-iris">
              <CheckCircle2 className="h-8 w-8" aria-hidden />
            </div>
            <p className="text-[15px] font-semibold text-foreground">Visita registrada</p>
            <p className="text-[12.5px] text-foreground/55">{alvo.cli_nomred}</p>
            {offlineSelo && (
              <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-attention/30 bg-attention/12 px-3 py-1 text-[12px] font-medium text-attention">
                <CloudOff className="h-3.5 w-3.5" aria-hidden />
                guardado · sincroniza sozinho
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/* ── Passo 1 (standalone): busca rápida sobre a carteira já carregada ── */
function BuscaStep({
  query,
  onQuery,
  resultados,
  onEscolher,
  onClose,
}: {
  query: string;
  onQuery: (v: string) => void;
  resultados: ClienteRef[];
  onEscolher: (c: ClienteRef) => void;
  onClose: () => void;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    // `preventScroll` (achado ao vivo, Fase 5a): o step "buscar" é o default do
    // `useState` do CaptureSheet, então este componente já existe MONTADO (só
    // visualmente escondido via translate-y-full+pointer-events-none) desde o
    // primeiro render do CrmWindow, antes de qualquer abertura real do sheet.
    // Sem `preventScroll`, o .focus() no input escondido faz o navegador rolar
    // os ancestrais pra "trazer o elemento à vista" — que aqui é um MDI com
    // overlays absolutos, e essa rolagem indevida chegava a reaparecer um
    // retalho do próprio sheet fechado por trás de outro overlay da janela.
    const t = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col px-5 pb-5">
      <div className="flex shrink-0 items-center justify-between gap-3 pb-3">
        <h2 className="text-[15px] font-semibold text-foreground">Registrar visita</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-9 w-9 items-center justify-center rounded-md text-foreground/50 hover:bg-white/10 hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="relative shrink-0">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/50"
          aria-hidden
        />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Buscar cliente na carteira…"
          className="h-11 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-3 text-[14px] text-foreground placeholder:text-foreground/40 focus:border-iris focus:outline-none"
        />
      </div>
      <div className="no-scrollbar mt-3 min-h-0 flex-1 overflow-y-auto">
        {resultados.length === 0 ? (
          <p className="px-1 py-6 text-center text-[12.5px] text-foreground/45">
            Nenhum cliente encontrado na carteira carregada.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {resultados.map((c) => (
              <li key={c.cli_codigo}>
                <button
                  type="button"
                  onClick={() => onEscolher(c)}
                  className="flex min-h-[52px] w-full items-center justify-between rounded-md border border-white/10 bg-white/[0.02] px-3.5 text-left transition hover:bg-white/[0.06]"
                >
                  <span className="text-display truncate text-[14px] text-foreground">
                    {c.cli_nomred}
                  </span>
                  {(c.cli_cidade || c.cli_uf) && (
                    <span className="ml-2 shrink-0 text-[12px] text-foreground/45">
                      {c.cli_cidade}
                      {c.cli_uf ? `/${c.cli_uf}` : ""}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ── Passo 2: a captura de verdade — resultado → motivo → voltar quando → nota ── */
function CapturarStep({
  alvo,
  standalone,
  onVoltarBusca,
  onClose,
  resultado,
  onResultado,
  motivo,
  onMotivo,
  motivoLivre,
  onMotivoLivre,
  voltarDias,
  voltarData,
  showCalendar,
  onVoltarDias,
  onVoltarData,
  onToggleCalendar,
  nota,
  onNota,
  podeRegistrar,
  onRegistrar,
}: {
  alvo: ClienteRef;
  standalone: boolean;
  onVoltarBusca: () => void;
  onClose: () => void;
  resultado: Resultado | null;
  onResultado: (r: Resultado) => void;
  motivo: string;
  onMotivo: (v: string) => void;
  motivoLivre: string;
  onMotivoLivre: (v: string) => void;
  voltarDias: number | null;
  voltarData: string;
  showCalendar: boolean;
  onVoltarDias: (d: number) => void;
  onVoltarData: (v: string) => void;
  onToggleCalendar: () => void;
  nota: string;
  onNota: (v: string) => void;
  podeRegistrar: boolean;
  onRegistrar: () => void;
}) {
  const agora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5">
      {/* Header — cliente já preenchido (único dado que chega pronto) */}
      <div className="flex shrink-0 items-start justify-between gap-3 pb-4">
        <div className="min-w-0">
          {standalone && (
            <button
              type="button"
              onClick={onVoltarBusca}
              className="mb-1 inline-flex items-center gap-1 text-[12px] font-medium text-foreground/50 hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden /> Trocar cliente
            </button>
          )}
          <h2 className="text-display truncate text-[19px] leading-tight text-foreground">
            {alvo.cli_nomred}
          </h2>
          <p className="text-[12px] text-foreground/50">hoje · {agora}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-foreground/50 hover:bg-white/10 hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* Resultado — o único obrigatório */}
      <div className="shrink-0">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/50">
          Como foi?
        </span>
        <div className="mt-2 grid grid-cols-2 gap-2.5">
          <ResultadoBtn
            icon={CheckCircle2}
            label="Positivou"
            tone="iris"
            active={resultado === "positivou"}
            onClick={() => onResultado("positivou")}
          />
          <ResultadoBtn
            icon={XCircle}
            label="Não positivou"
            tone="attention"
            active={resultado === "nao_positivou"}
            onClick={() => onResultado("nao_positivou")}
          />
          <ResultadoBtn
            icon={UserX}
            label="Ausente"
            tone="neutral"
            active={resultado === "ausente"}
            onClick={() => onResultado("ausente")}
          />
          <ResultadoBtn
            icon={CalendarClock}
            label="Reagendar"
            tone="neutral"
            active={resultado === "reagendou"}
            onClick={() => onResultado("reagendou")}
          />
        </div>
      </div>

      {/* Motivo — progressive disclosure, só em "não positivou" */}
      {resultado === "nao_positivou" && (
        <div className="mt-4 shrink-0 anim-lg-rise">
          <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/50">
            Motivo
          </span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {MOTIVOS.map((m) => (
              <Chip key={m} active={motivo === m} onClick={() => onMotivo(motivo === m ? "" : m)}>
                {m}
              </Chip>
            ))}
          </div>
          <input
            value={motivoLivre}
            onChange={(e) => onMotivoLivre(e.target.value)}
            placeholder="Outro motivo (opcional)"
            className="mt-2 h-10 w-full rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground placeholder:text-foreground/40 focus:border-iris focus:outline-none"
          />
        </div>
      )}

      {/* Voltar quando — gera o follow-up automático */}
      <div className="mt-4 shrink-0">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/50">
          Voltar quando?
        </span>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {[7, 15, 30].map((d) => (
            <Chip key={d} active={voltarDias === d} onClick={() => onVoltarDias(d)}>
              {d}d
            </Chip>
          ))}
          <button
            type="button"
            onClick={onToggleCalendar}
            aria-label="Escolher data"
            className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
              showCalendar || voltarData
                ? "border-sh-red/50 bg-sh-red/15 text-sh-red"
                : "border-white/15 bg-white/[0.03] text-foreground/60 hover:bg-white/[0.08]"
            }`}
          >
            <CalendarDays className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {showCalendar && (
          <input
            type="date"
            value={voltarData}
            onChange={(e) => onVoltarData(e.target.value)}
            className="mt-2 h-10 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground focus:border-iris focus:outline-none"
          />
        )}
      </div>

      {/* Nota — opcional, teclado só se ele quiser */}
      <div className="mt-4 shrink-0">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/50">
          Nota (opcional)
        </span>
        <input
          value={nota}
          onChange={(e) => onNota(e.target.value)}
          placeholder="Anotar algo rápido…"
          className="mt-2 h-10 w-full rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground placeholder:text-foreground/40 focus:border-iris focus:outline-none"
        />
      </div>

      <button
        type="button"
        disabled={!podeRegistrar}
        onClick={onRegistrar}
        className={`mt-5 flex h-[52px] w-full shrink-0 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition ${
          podeRegistrar
            ? "bg-sh-red text-white hover:brightness-110"
            : "cursor-not-allowed bg-white/[0.05] text-foreground/35"
        }`}
      >
        <Check className="h-4 w-4" aria-hidden />
        Registrar
      </button>
    </div>
  );
}

/* ── Botão grande de resultado — alvo de polegar, cor-sinal pontual ── */
function ResultadoBtn({
  icon: Icon,
  label,
  tone,
  active,
  onClick,
}: {
  icon: React.ElementType;
  label: string;
  tone: "iris" | "attention" | "neutral";
  active: boolean;
  onClick: () => void;
}) {
  const toneCls = active
    ? tone === "iris"
      ? "border-iris bg-iris text-background"
      : tone === "attention"
        ? "border-attention bg-attention text-background"
        : "border-sh-red/50 bg-sh-red/15 text-sh-red"
    : tone === "iris"
      ? "border-iris/30 bg-iris/10 text-iris hover:bg-iris/15"
      : tone === "attention"
        ? "border-attention/30 bg-attention/10 text-attention hover:bg-attention/15"
        : "border-white/15 bg-white/[0.03] text-foreground/70 hover:bg-white/[0.07]";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-[56px] items-center justify-center gap-2 rounded-xl border text-[13.5px] font-semibold transition ${toneCls}`}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden />
      {label}
    </button>
  );
}

/* ── Chip de 1 toque (motivo / voltar-quando) ── */
function Chip({
  children,
  active,
  onClick,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-9 items-center rounded-full border px-3.5 text-[12.5px] font-semibold transition ${
        active
          ? "border-sh-red/50 bg-sh-red/15 text-sh-red"
          : "border-white/12 bg-white/[0.03] text-foreground/65 hover:bg-white/[0.07]"
      }`}
    >
      {children}
    </button>
  );
}
