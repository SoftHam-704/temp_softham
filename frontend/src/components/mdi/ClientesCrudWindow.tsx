import * as React from "react";
import {
  Search,
  Plus,
  Save,
  X,
  Trash2,
  Building2,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  Loader2,
  LayoutGrid,
  LayoutList,
} from "lucide-react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { casaBusca } from "@/lib/buscaLocal";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { clienteForm, type ClienteRow } from "@/lib/forms/ClienteForm";
import { maskCNPJ, onlyDigits } from "@/lib/br-format";
import { useCadastro, FormRenderer, FichaHeader } from "@/components/form/FormKit";
import { ClienteRaioX } from "@/components/mdi/ClienteRaioX";
import { SilencioCelula } from "@/components/mdi/SilencioCelula";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import { valorOrdemSilencio } from "@/lib/silencio";
import { ClienteFichaViva } from "@/components/mdi/ClienteFichaViva";
import { progressoPorSecao, percentualGeral } from "@/lib/forms/progressoFicha";
import { Users } from "lucide-react";
import { api } from "@/lib/api";
import { Share2 } from "lucide-react";
import { PortalModal } from "@/components/mdi/PortalModal";
import { usePortalStatus } from "@/lib/portalLink";
import { BotaoImprimirFicha } from "@/components/mdi/ClienteFichaImpressao";

/* ============================================================
   CRUD de Clientes — primeira janela na HERANÇA DE FORMS (POO).

   O que esta janela ainda faz: lista (busca/filtros/visualização),
   confirmações e toasts. O que ela NÃO faz mais (herdado):
   - definição de seções/campos/máscaras/validações → ClienteForm
   - list/save/remove + mapeamento de API           → CadastroForm
   - draft/dirty/erros/busca-CEP                    → useCadastro
   - renderização da ficha (nav+seções+scroll-spy)  → FormRenderer

   Formato da ficha: seções navegáveis (padrão SalesSpot, decisão de
   Hamilton 2026-07-04) — abas foram aposentadas.
   ============================================================ */

type Status = "ativo" | "inativo";

type ConfirmState = { open: false } | { open: true; kind: "delete" | "discard-back" };

/** `ctx.clienteId`: abre a ficha deste cliente (ex.: a fila do Fechamento do mês). Sem ctx, a janela abre na lista, como sempre. */
export function ClientesCrudWindow({ ctx }: { ctx?: unknown } = {}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"todos" | Status>("todos");
  const [viewMode, setViewMode] = React.useState<"grid" | "cards">("grid");
  const [mode, setMode] = React.useState<"lista" | "cadastro">("lista");
  /* Raio-X: o cliente selecionado na grade (painel lateral). A ficha só abre por "Editar". */
  const [sel, setSel] = React.useState<ClienteRow | null>(null);
  /* Largura da janela: com folga, o Raio-X divide a largura com a grade; estreita, ele flutua por cima. */
  const raizRef = React.useRef<HTMLDivElement>(null);
  const [largura, setLargura] = React.useState(1100);
  React.useEffect(() => {
    const el = raizRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [toast, setToast] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>({ open: false });
  const firstFieldRef = React.useRef<HTMLInputElement>(null);

  const cad = useCadastro(clienteForm);
  /* O botão Portal era gated por `portalLojistaEnabled` (o `ios_enabled` do
     master). Removido em 2026-08-26 — o V2 é comercializado integral, sem
     bloqueio de rotina (decisão de Hamilton). O gate que resta é o natural:
     cliente precisa estar SALVO para ter link de portal. */
  const [portalOpen, setPortalOpen] = React.useState(false);
  /* F4 (war game portal-lojista): quem diz se o portal está ligado NESTE tenant é o SERVIDOR; desligado = botão escondido. */
  const portalStatus = usePortalStatus();
  const portalLigado = portalStatus.ligado;

  // cliente trocou → fecha modal (token é por cliente)
  React.useEffect(() => setPortalOpen(false), [cad.draft.id]);

  /* BUSCA (Hamilton, 09/10/2026: "ao digitar o LW o sistema já deveria fazer o filtro"). O servidor responde a cada
     busca, mas leva um instante; antes a lista ficava parada (ou vazia) até a resposta chegar. Agora:
       1. a lista que JÁ está na tela encolhe NA HORA, a cada tecla (filtro local — um termo mais longo é sempre um
          subconjunto do anterior, então o resultado local nunca contradiz o do servidor);
       2. o servidor é consultado 220ms depois da última tecla e traz o que a lista local não tinha (limite 500). */
  const [buscaServidor, setBuscaServidor] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setBuscaServidor(query), 220);
    return () => clearTimeout(t);
  }, [query]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["clientes", buscaServidor, statusFilter],
    placeholderData: keepPreviousData,
    queryFn: () =>
      clienteForm.list({
        page: 1,
        limit: 500,
        search: buscaServidor || undefined,
        active: statusFilter === "todos" ? undefined : statusFilter === "ativo",
      }),
  });
  /* A busca é por NOME (razão, fantasia, reduzido), CNPJ, cidade e código. O GRUPO/rede (`cli_redeloja`) NÃO entra:
     digitar "LWM" trazia os 15 clientes do "GRUPO LWM" (Auto Bitts, Bicalho…), que não têm LWM no nome
     (Hamilton, 09/10/2026). O servidor ainda casa a rede; o filtro local descarta o excesso. */
  const rows = React.useMemo(
    () =>
      (data ?? []).filter((r) =>
        casaBusca(query, [r.razao, r.fantasia, r.nomeReduzido, r.cnpj, r.cidade, r.id]),
      ),
    [data, query],
  );

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  // Ctrl+S salvar / Esc volta pra lista — só fazem sentido em modo cadastro.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm.open) return;
      if (mode === "lista") {
        if (e.key === "Escape" && sel && !(e.target instanceof HTMLInputElement)) setSel(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        salvar();
      } else if (e.key === "Escape") {
        e.preventDefault();
        requestVoltar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, cad.draft, cad.dirty, confirm.open, sel]);

  /* clicar na linha = Raio-X (leitura). Editar/Excluir saem de lá, com as mesmas ações de antes. */
  /* Raspa R2: a LISTA traz só a identidade do cliente (sem endereço, CEP, telefones, inscrição…). A ficha abre na hora com
     a linha e, quando o registro completo chega, troca por ele — só se a ficha ainda é a mesma e ninguém mexeu nela. Até lá
     o `toApi` só manda o que a lista trouxe (`ClienteRow.completo === false`): salvar não apaga o resto do cadastro. */
  const fichaRef = React.useRef({ id: "", dirty: false });
  fichaRef.current = { id: cad.draft.id, dirty: cad.dirty };
  function abrirCliente(row: ClienteRow) {
    cad.open(row);
    setMode("cadastro");
    if (row.completo !== false) return;
    void clienteForm
      .carregar(row)
      .then((completo) => {
        if (fichaRef.current.id === row.id && !fichaRef.current.dirty) cad.open(completo);
      })
      .catch(() => {
        /* sem o completo, a ficha segue com a linha da lista e só envia o que ela trouxe */
      });
  }

  /* Abertura de fora (`openWindow("clientes-crud", { ctx: { clienteId } })`): carrega o cliente e abre a ficha. A janela
     é singleton: reabrir com outro cliente troca o `ctx` e o efeito roda de novo. */
  const clienteDeFora = (ctx as { clienteId?: number } | undefined)?.clienteId;
  React.useEffect(() => {
    if (!clienteDeFora) return;
    let vivo = true;
    void (async () => {
      try {
        const { data } = await api.get(`/clients/${clienteDeFora}`);
        const raw = data?.data ?? null;
        if (vivo && raw) abrirCliente(clienteForm.afterLoad(clienteForm.fromApi(raw)));
      } catch {
        /* sem o cliente a janela fica na lista; nada a fingir */
      }
    })();
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx]);

  function excluirDoRaioX(row: ClienteRow) {
    cad.open(row);
    setConfirm({ open: true, kind: "delete" });
  }

  function novoCliente() {
    cad.novo();
    setMode("cadastro");
    setTimeout(() => firstFieldRef.current?.focus(), 30);
  }

  function requestVoltar() {
    if (cad.dirty) {
      setConfirm({ open: true, kind: "discard-back" });
      return;
    }
    setMode("lista");
  }

  async function salvar() {
    try {
      const result = await cad.salvar();
      if (!result.ok) {
        const k = result.firstError;
        if (k) {
          const label = clienteForm.fields.find((f) => f.key === k)?.label ?? k;
          setToast(`Revise: ${label}.`);
          setTimeout(() => {
            const el = document.getElementById(`f-cliente-${k}`);
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.focus({ preventScroll: true });
            }
          }, 30);
        } else {
          setToast("Revise os campos obrigatórios.");
        }
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["clientes"] });
      setToast(clienteForm.savedToast(result.wasNew));
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível salvar. Tente novamente.");
    }
  }

  async function doExcluir() {
    try {
      await cad.excluir();
      await queryClient.invalidateQueries({ queryKey: ["clientes"] });
      setSel(null);
      setMode("lista");
      setToast(clienteForm.removedToast());
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível excluir. Tente novamente.");
    }
  }

  function handleConfirm() {
    const c = confirm;
    setConfirm({ open: false });
    if (!c.open) return;
    if (c.kind === "delete") doExcluir();
    else {
      cad.setDirty(false);
      setMode("lista");
    }
  }

  const confirmCopy = React.useMemo(() => {
    if (!confirm.open) return { title: "", desc: "", action: "" };
    if (confirm.kind === "delete") return clienteForm.deleteConfirm(cad.draft);
    return {
      title: "Descartar alterações?",
      desc: "Você tem alterações não salvas neste cadastro. Se continuar, elas serão perdidas.",
      action: "Descartar",
    };
  }, [confirm, cad.draft]);

  /* O Raio-X mostra a linha mais fresca da lista (depois de salvar, a lista é refeita). */
  const selAtual = sel ? (rows.find((r) => r.id === sel.id) ?? sel) : null;
  const progresso = React.useMemo(() => progressoPorSecao(clienteForm, cad.draft), [cad.draft]);
  const estreita = largura < 960;

  return (
    <div
      ref={raizRef}
      data-clientes-raiz
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--mdi-janela)] text-foreground"
    >
      <ListaView
        rows={rows}
        isLoading={isLoading}
        isError={isError}
        query={query}
        setQuery={setQuery}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        viewMode={viewMode}
        setViewMode={setViewMode}
        selecionadoId={selAtual?.id ?? null}
        onOpen={setSel}
        onEditar={abrirCliente}
        onNovo={novoCliente}
        raioX={
          selAtual && (
            <ClienteRaioX
              key={selAtual.id}
              row={selAtual}
              overlay={estreita}
              onClose={() => setSel(null)}
              onEditar={() => abrirCliente(selAtual)}
              onExcluir={() => excluirDoRaioX(selAtual)}
            />
          )
        }
      />

      {/* FICHA em largura total da janela (Hamilton, 02/11/2026: a gaveta de 560px não ficou boa) */}
      {mode === "cadastro" && (
        <div className="absolute inset-0 z-30 flex justify-end">
          <button
            type="button"
            aria-label="Fechar a ficha"
            tabIndex={-1}
            onClick={requestVoltar}
            className="absolute inset-0 cursor-default bg-black/40"
          />
          <div
            data-gaveta
            role="dialog"
            aria-label={cad.isNew ? "Novo cliente" : "Ficha do cliente"}
            className="anim-gaveta-in relative flex h-full w-full min-w-0 flex-col border-l border-white/15 bg-[var(--mdi-janela)] shadow-[-16px_0_40px_rgba(0,0,0,0.5)]"
          >
            <FichaHeader
              icon={Users}
              eyebrow={cad.isNew ? "Novo Cliente" : "Editando Cliente"}
              title={cad.isNew ? "Novo cliente" : clienteForm.displayName(cad.draft) || "—"}
              subtitle={cad.isNew ? "Comece pelo CNPJ" : `CNPJ ${cad.draft.cnpj || "—"}`}
              dirty={cad.dirty}
              onBack={requestVoltar}
              backLabel="Fechar"
            />
            <ClienteFichaViva draft={cad.draft} percentual={percentualGeral(progresso)} />

            {/* A ficha inteira — desenhada pela hierarquia de forms */}
            <FormRenderer
              form={clienteForm}
              cad={cad}
              onSubmit={salvar}
              firstFieldRef={firstFieldRef}
              progresso={progresso}
            />

            {/* Footer de ações */}
            <div className="flex items-center justify-end gap-2 border-t border-white/10 bg-[var(--mdi-nav)] px-4 py-2.5">
              <button
                type="button"
                onClick={() => !cad.isNew && setConfirm({ open: true, kind: "delete" })}
                disabled={cad.isNew}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-risk/40 bg-risk/10 px-3 text-[13px] font-semibold text-risk hover:bg-risk/20 focus:outline-none focus:ring-2 focus:ring-risk/50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden /> Excluir
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={requestVoltar}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] font-semibold text-foreground hover:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-white/30"
                >
                  <X className="h-4 w-4" aria-hidden /> Cancelar
                </button>
                {/* Raspa R1 (30/11/2026): «Imprimir ficha completa» do V1, no papel da casa (FinImpressao) */}
                {!cad.isNew && (
                  <BotaoImprimirFicha
                    clienteId={cad.draft.id}
                    vendedorId={cad.draft.vendedorId}
                    sujo={cad.dirty}
                  />
                )}
                {portalStatus.revogavel && !cad.isNew && (
                  <button
                    type="button"
                    onClick={() => setPortalOpen(true)}
                    title="Link do Portal do Lojista: gerar, reenviar ou revogar"
                    className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] font-semibold text-foreground hover:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-white/30"
                  >
                    <Share2 className="h-4 w-4" aria-hidden /> Portal
                  </button>
                )}
                <button
                  type="button"
                  onClick={salvar}
                  disabled={cad.saving}
                  title="Ctrl+S salva · Esc fecha"
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-4 text-[13px] font-semibold text-white hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-sh-red/60 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {cad.saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden />
                  )}
                  Salvar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Portal do Lojista */}
      {portalOpen && !cad.isNew && (
        <PortalModal
          clienteId={cad.draft.id}
          soRevogar={!portalLigado}
          onClose={() => setPortalOpen(false)}
        />
      )}

      {/* Toast (aria-live) */}
      <div
        className="pointer-events-none absolute bottom-6 left-1/2 z-40 -translate-x-1/2"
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

      {/* AlertDialog acessível */}
      <AlertDialog
        open={confirm.open}
        onOpenChange={(o) => {
          if (!o) setConfirm({ open: false });
        }}
      >
        <AlertDialogContent className="border-white/15 bg-[oklch(0.16_0.02_220)] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[17px]">{confirmCopy.title}</AlertDialogTitle>
            <AlertDialogDescription className="text-[14px] text-foreground/80">
              {confirmCopy.desc}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 border-white/15 bg-white/[0.04] text-[14px] font-semibold text-foreground hover:bg-white/[0.08]">
              Voltar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirm}
              className={`min-h-11 text-[14px] font-semibold text-white ${
                confirm.open && confirm.kind === "delete"
                  ? "bg-risk hover:bg-risk/90"
                  : "bg-sh-red hover:brightness-110"
              }`}
            >
              {confirmCopy.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* ============================================================
   LISTA — grid (tabela) por padrão, com opção de cards.
   Pele do tema base IRIS: título e contagem em serifa/tabular, texto
   >= 12px, teal = ativo, nome REDUZIDO como identificador (regra 8) e
   CNPJ sempre formatado (regra 7). Clicar na linha abre o Raio-X.
   ============================================================ */

function ListaView({
  rows,
  isLoading,
  isError,
  query,
  setQuery,
  statusFilter,
  setStatusFilter,
  viewMode,
  setViewMode,
  selecionadoId,
  onOpen,
  onEditar,
  onNovo,
  raioX,
}: {
  rows: ClienteRow[];
  isLoading: boolean;
  isError: boolean;
  query: string;
  setQuery: (v: string) => void;
  statusFilter: "todos" | Status;
  setStatusFilter: (v: "todos" | Status) => void;
  viewMode: "grid" | "cards";
  setViewMode: (v: "grid" | "cards") => void;
  selecionadoId: string | null;
  onOpen: (row: ClienteRow) => void;
  /** duplo clique na linha: abre a ficha (o clique simples abre o Raio-X) */
  onEditar: (row: ClienteRow) => void;
  onNovo: () => void;
  /** o Raio-X (ele mesmo decide se divide a largura com a grade ou flutua por cima) */
  raioX: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Hero — padrão da rodada des-fosco (imagem na LISTA, aurora na ficha) */}
      <div className="relative shrink-0 overflow-hidden border-b border-white/10">
        <img
          src="/cadastros-hero/clientes.webp"
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(to top, var(--mdi-janela) 0%, oklch(0.2 0.012 250 / 0.7) 46%, oklch(0.2 0.012 250 / 0.28) 100%)",
          }}
        />
        <div className="relative flex items-end justify-between gap-3 px-4 pb-3 pt-5 sm:px-5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-foreground/65">
              <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
              Cadastros
            </div>
            <h1 className="mt-0.5 truncate font-display text-[32px] font-normal leading-none text-foreground">
              Clientes
            </h1>
            <p className="mt-1 truncate text-[12.5px] text-foreground/75">
              A carteira que você atende — lojas, redes e políticas por indústria.
            </p>
          </div>
          <button
            type="button"
            onClick={onNovo}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-md bg-sh-red px-4 text-[13.5px] font-semibold text-white shadow-lg shadow-black/30 hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-sh-red/60"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Novo cliente
          </button>
        </div>
      </div>

      {/* Barra de busca e filtros */}
      <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-[var(--mdi-nav)] px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/60"
            aria-hidden
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nome, CNPJ ou cidade…"
            aria-label="Buscar clientes"
            className="h-9 w-full rounded-md border border-[var(--mdi-borda)] bg-[var(--mdi-input)] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/50 focus:border-iris focus:outline-none focus:ring-2 focus:ring-iris/30"
          />
        </div>

        <span className="shrink-0 rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 font-mono text-[12px] tabular-nums text-foreground/80">
          {isLoading ? "carregando…" : `${rows.length} registros`}
        </span>

        <div
          className="flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.03] p-1"
          role="tablist"
          aria-label="Filtrar por situação"
        >
          {(["todos", "ativo", "inativo"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={statusFilter === s}
              onClick={() => setStatusFilter(s)}
              className={`min-h-8 cursor-pointer rounded px-3 text-[12px] font-semibold capitalize transition ${
                statusFilter === s
                  ? "bg-white/[0.14] text-foreground"
                  : "text-foreground/70 hover:bg-white/[0.06]"
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.03] p-1">
          <button
            type="button"
            title="Ver como grade"
            aria-label="Ver como grade"
            onClick={() => setViewMode("grid")}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded transition ${
              viewMode === "grid"
                ? "bg-white/[0.14] text-foreground"
                : "text-foreground/70 hover:bg-white/[0.06]"
            }`}
          >
            <LayoutList className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Ver como cards"
            aria-label="Ver como cards"
            onClick={() => setViewMode("cards")}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded transition ${
              viewMode === "cards"
                ? "bg-white/[0.14] text-foreground"
                : "text-foreground/70 hover:bg-white/[0.06]"
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Conteúdo: grade + Raio-X (lado a lado, ou por cima em janela estreita) */}
      <div className="relative flex min-h-0 flex-1">
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col ${viewMode === "cards" ? "overflow-auto" : ""}`}
        >
          {isError && (
            <p className="p-8 text-center text-[13px] text-risk">
              Erro ao carregar clientes. Confira se o backend está no ar.
            </p>
          )}
          {!isError && viewMode === "cards" && !isLoading && rows.length === 0 && (
            <p className="p-8 text-center text-[13px] text-foreground/60">
              Nenhum cliente encontrado.
            </p>
          )}
          {!isError &&
            (viewMode === "grid" ? (
              <ClientesGrade
                rows={rows}
                isLoading={isLoading}
                resetKey={`${query}|${statusFilter}`}
                selecionadoId={selecionadoId}
                onOpen={onOpen}
                onEditar={onEditar}
              />
            ) : (
              rows.length > 0 && (
                <ClientesCards rows={rows} selecionadoId={selecionadoId} onOpen={onOpen} />
              )
            ))}
        </div>
        {raioX}
      </div>
    </div>
  );
}

/** Chave das larguras da grade (convenção dbgrid:<modulo>:v<N>; subir o N descarta as larguras salvas). */
const GRADE_CLIENTES = chaveGrade("clientes", 1);

/**
 * A grade de Clientes é a DbGrid padrão: colunas redimensionáveis (larguras lembradas), ordenação por clique
 * no cabeçalho (padrão = a ordem do servidor), setas/Enter, clique = Raio-X, duplo clique = ficha.
 * Silêncio ordena por dias desde a última compra; "nunca comprou" é o mais silencioso (valorOrdemSilencio).
 */
function ClientesGrade({
  rows,
  isLoading,
  resetKey,
  selecionadoId,
  onOpen,
  onEditar,
}: {
  rows: ClienteRow[];
  isLoading: boolean;
  resetKey: string;
  selecionadoId: string | null;
  onOpen: (row: ClienteRow) => void;
  onEditar: (row: ClienteRow) => void;
}) {
  const hoje = React.useMemo(() => new Date(), []);
  const cols = React.useMemo<DbGridCol<ClienteRow>[]>(
    () => [
      {
        key: "nome",
        label: "Cliente",
        w: 230,
        flex: true,
        sortVal: (r) => r.nomeReduzido || r.razao || "",
        render: (r) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-white/15 bg-petrol-deep text-[12px] font-bold text-foreground">
              {initials(clienteForm.displayName(r))}
            </div>
            <div className="min-w-0">
              <div className="truncate font-medium">{r.nomeReduzido || r.razao || "—"}</div>
              {r.razao && r.razao !== r.nomeReduzido && (
                <div className="truncate text-[12px] text-foreground/60">{r.razao}</div>
              )}
            </div>
          </div>
        ),
      },
      {
        key: "cnpj",
        label: "CNPJ",
        w: 170,
        mono: true,
        tabular: true,
        sortVal: (r) => onlyDigits(r.cnpj ?? ""),
        render: (r) => <span className="whitespace-nowrap">{maskCNPJ(r.cnpj) || "—"}</span>,
      },
      {
        key: "cidade",
        label: "Cidade",
        w: 160,
        sortVal: (r) => `${r.cidade ?? ""} ${r.uf ?? ""}`,
        render: (r) => (
          <span className="text-foreground/80">{r.cidade ? `${r.cidade} · ${r.uf}` : "—"}</span>
        ),
      },
      {
        key: "silencio",
        label: "Silêncio",
        w: 200,
        firstDir: -1, // 1º clique = os mais silenciosos primeiro (nunca comprou abre a lista)
        sortVal: (r) => valorOrdemSilencio(r.ultimaCompra, hoje),
        render: (r) => <SilencioCelula iso={r.ultimaCompra} hoje={hoje} />,
      },
      {
        key: "status",
        label: "Situação",
        w: 110,
        align: "center",
        sortVal: (r) => r.status,
        render: (r) => <StatusBadge status={r.status} />,
      },
    ],
    [hoje],
  );
  return (
    <DbGrid<ClienteRow>
      cols={cols}
      rows={rows}
      rowKey={(r) => r.id}
      storageKey={GRADE_CLIENTES}
      isLoading={isLoading}
      emptyText="Nenhum cliente encontrado."
      resetKey={resetKey}
      rowHeight={52}
      selectedKey={selecionadoId}
      onRowClick={onOpen}
      onRowDoubleClick={onEditar}
      keyboardNav
      ariaLabel="Lista de clientes"
      headerClassName="bg-[var(--mdi-titulo)] text-[12px] uppercase tracking-wider text-foreground/65"
    />
  );
}

function ClientesCards({
  rows,
  selecionadoId,
  onOpen,
}: {
  rows: ClienteRow[];
  selecionadoId: string | null;
  onOpen: (row: ClienteRow) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
      {rows.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => onOpen(r)}
          aria-pressed={r.id === selecionadoId}
          className={`flex cursor-pointer flex-col items-start gap-2 rounded-lg border p-3.5 text-left transition ${
            r.id === selecionadoId
              ? "border-iris/50 bg-iris/[0.08]"
              : "border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]"
          }`}
        >
          <div className="flex w-full items-start justify-between">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-white/15 bg-petrol-deep text-[12px] font-bold text-foreground">
              {initials(clienteForm.displayName(r))}
            </div>
            <StatusBadge status={r.status} />
          </div>
          <div className="min-w-0 w-full">
            <div className="truncate text-[13.5px] font-semibold">
              {r.nomeReduzido || r.razao || "—"}
            </div>
            {r.razao && r.razao !== r.nomeReduzido && (
              <div className="truncate text-[12px] text-foreground/60">{r.razao}</div>
            )}
            <div className="mt-0.5 flex items-center gap-1 text-[12px] text-foreground/65">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden />
              <span className="truncate">{r.cidade ? `${r.cidade} · ${r.uf}` : "—"}</span>
            </div>
            <div className="mt-1 truncate font-mono text-[12px] tabular-nums text-foreground/60">
              {maskCNPJ(r.cnpj) || "—"}
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}

/* ============ helpers ============ */

function StatusBadge({ status }: { status: Status }) {
  const map: Record<Status, { label: string; cls: string }> = {
    ativo: { label: "Ativo", cls: "bg-iris/15 text-iris border-iris/40" },
    inativo: { label: "Inativo", cls: "bg-white/[0.06] text-foreground/70 border-white/20" },
  };
  const m = map[status];
  return (
    <span
      className={`inline-block rounded border px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider ${m.cls}`}
    >
      {m.label}
    </span>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
