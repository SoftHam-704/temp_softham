import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Eye,
  TrendingDown,
  Clock,
  XCircle,
  Search,
  Phone,
  MapPin,
  Network,
  MessageCircle,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { inteiro } from "@/lib/metricasDosMapas";
import {
  AJUDA_ESTADO,
  AJUDA_TOPO,
  linhaDeNumeros,
  matrizDaFila,
  mensagemRetomada,
} from "@/lib/filaRisco";
import { gravarDaEmpresa, lerDaEmpresa } from "@/lib/armazemDaEmpresa";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  avaliarVisita,
  hojeLocalIso,
  lerGuardado,
  rotuloDeEstado,
  textoMudanca,
  type Foto,
  type Mudanca,
} from "@/lib/mudouDesdeAVisita";
import { Dica } from "@/components/ui/dica";
import { TooltipProvider } from "@/components/ui/tooltip";
import { telLink, waLink } from "./CrmWindow";

/* ============================================================
   CarteiraRiscoWindow — A FILA DE QUEM LIGAR HOJE.

   Entrega 1 da Carteira (`corpus/referencia/crm-projeto/crm-07-proposta-v2`).
   É "o produto": se só uma coisa do módulo for construída, é esta.

   ── POR QUE ESTA TELA EXISTE, E NÃO UM CRM ────────────────────────────────
   O CRM do V1 e o MVP do V2 morreram pela mesma causa, e ela foi MEDIDA em
   2026-08-26 (`crm-06-levantamento`):
     · resultado da visita preenchido: 31% → 7% em agosto;
     · notas em texto livre: 0 de 159;
     · 6 de 13 tabelas `crm_*` nasceram e continuam vazias.
   Ou seja: **software que pede digitação ao REP não é usado.** Duas vezes.

   Então esta janela não tem onde anotar nada. Ela ABRE COM A RESPOSTA —
   mesma inversão da `RoteirosWindow`: nada de formulário vazio, nada de
   "cadastre para começar". O primeiro contato do REP é uma lista de quem
   está indo embora, ordenada por dinheiro.

   ── O INVISÍVEL É O PRODUTO ───────────────────────────────────────────────
   `SANGRANDO` = compra no ritmo de sempre, e o volume desabou. Nenhum
   relatório acusa, nenhum alarme dispara — o cliente continua "comprando".
   Medido no lab: 21 clientes, R$ 578 mil. É o que só um cálculo enxerga, e é
   por isso que ele vem primeiro e com destaque próprio.

   ── O QUE ESTA TELA NÃO FINGE ─────────────────────────────────────────────
   • Cliente com menos de 3 compras NÃO recebe rótulo (`SEM_RITMO`): dois
     pontos não fazem uma reta. É a lei da base curta do V1.
   • "Nunca comprou" não é churn — é aquisição, e fica fora da fila.
   • O motivo vem PRONTO do backend. A tela não recalcula nem reescreve: se
     a frase mudar, muda no serviço, num lugar só.

   Backend: `GET /churn/carteira` (`churn.service.ts`, já provado).
   ============================================================ */

type EstadoChurn =
  "SANGRANDO" | "ENCOLHENDO" | "ATRASADO" | "PERDIDO" | "SAUDAVEL" | "SEM_RITMO" | "NUNCA_COMPROU";

type ClienteEmRisco = {
  clienteId: number;
  nome: string;
  cidade: string | null;
  uf: string | null;
  estado: EstadoChurn;
  ritmoDias: number | null;
  diasParado: number | null;
  atrasoRelativo: number | null;
  compras: number;
  faturamentoTotal: number;
  quedaVolume: number | null;
  valorEmRisco: number;
  /** Peças e pedidos nos últimos 180 dias e nos 180 anteriores, FIXOS no detalhe (E3a; vêm do servidor). */
  pecasRecente?: number;
  pecasAnterior?: number;
  pedidosRecente?: number;
  pedidosAnterior?: number;
  motivo: string;
  /** Só vem em `GET /churn/carteira` (a tela); nunca nas tools da IRIS. */
  telefone?: string | null;
};

type Resumo = {
  ativos: number;
  comRitmo: number;
  semRitmo: number;
  nuncaCompraram: number;
  sangrando: number;
  encolhendo: number;
  atrasados: number;
  perdidos: number;
  saudaveis: number;
  valorEmRiscoTotal: number;
  invisivel: { clientes: number; valor: number };
  /** Por onde começar: quantos clientes cobrem 65% do risco. */
  concentracao: { clientes: number; valor: number; percentual: number } | null;
  /** Clientes em risco (sangrando + encolhendo + atrasados + perdidos), pronto do servidor. */
  emRiscoClientes: number;
};

/** Rede com 2+ lojas em risco. Regra e medições em `redesEmRisco.ts`. */
type RedeEmRisco = {
  nome: string;
  lojas: { clienteId: number; nome: string; valorEmRisco: number }[];
  valorEmRisco: number;
  paradoMin: number | null;
  paradoMax: number | null;
  pararamJuntas: boolean;
};

type Resposta = {
  success: boolean;
  emRisco: ClienteEmRisco[];
  redes: RedeEmRisco[];
  resumo: Resumo;
  referencia: {
    hoje: string;
    janelaDias: number;
    pedidosDescartadosPorData: number;
    /** Em risco na carteira INTEIRA — a concentração fala deste número. */
    emRiscoTotal: number;
    /** Fora da lista entregue. > 0 ⇒ a tela precisa dizer isso. */
    emRiscoOcultos: number;
  };
};

/** Ordem de GRAVIDADE, não alfabética — a mesma do `churn.service.ts`.
 *  SANGRANDO antes de PERDIDO de propósito: quem perdeu já perdeu; quem
 *  está sangrando ainda atende o telefone. */
const ESTADOS: {
  chave: EstadoChurn;
  rotulo: string;
  icone: typeof AlertTriangle;
  cor: string;
}[] = [
  { chave: "SANGRANDO", rotulo: "Sangrando", icone: Eye, cor: "text-rose-400" },
  { chave: "ENCOLHENDO", rotulo: "Encolhendo", icone: TrendingDown, cor: "text-amber-400" },
  { chave: "ATRASADO", rotulo: "Atrasado", icone: Clock, cor: "text-sky-400" },
  { chave: "PERDIDO", rotulo: "Perdido", icone: XCircle, cor: "text-zinc-400" },
];

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export function CarteiraRiscoWindow() {
  const [filtro, setFiltro] = React.useState<EstadoChurn | "TODOS">("TODOS");
  const [busca, setBusca] = React.useState("");
  const [exportando, setExportando] = React.useState(false);

  const { data, isLoading, isError, error } = useQuery<Resposta>({
    queryKey: ["churn", "carteira"],
    queryFn: async () => (await api.get("/churn/carteira")).data,
    /* A análise varre a carteira inteira; não é dado que muda a cada minuto.
       5 min evita refazer o cálculo a cada foco de janela no MDI. */
    staleTime: 5 * 60 * 1000,
  });

  const lista = React.useMemo(() => {
    const base = data?.emRisco ?? [];
    const porEstado = filtro === "TODOS" ? base : base.filter((c) => c.estado === filtro);
    const termo = busca.trim().toLowerCase();
    if (!termo) return porEstado;
    return porEstado.filter(
      (c) => c.nome.toLowerCase().includes(termo) || (c.cidade ?? "").toLowerCase().includes(termo),
    );
  }, [data, filtro, busca]);

  /* ── "O que mudou desde que você olhou": compara com a última visita de OUTRO dia (foto leve no navegador) ── */
  const userId = useAuthStore((st) => st.user?.id);
  const [mudanca, setMudanca] = React.useState<Mudanca | null>(null);
  const [verQuem, setVerQuem] = React.useState(false);
  const fotoJaGuardada = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!data) return;
    // uma vez por carga de dados: re-render não pode comparar a foto consigo mesma
    const assinatura = `${data.referencia.hoje}|${data.emRisco.length}|${data.resumo.valorEmRiscoTotal}`;
    if (fotoJaGuardada.current === assinatura) return;
    fotoJaGuardada.current = assinatura;
    const dia = hojeLocalIso();
    const foto: Foto = {
      dia,
      completa: data.referencia.emRiscoOcultos === 0,
      itens: data.emRisco.map((c) => ({
        id: c.clienteId,
        nome: c.nome,
        estado: c.estado,
        valor: c.valorEmRisco,
      })),
    };
    const chave = `repone.carteira.visita.v1.${userId ?? "anon"}`;
    try {
      const { proximo, mudanca: m } = avaliarVisita(
        lerGuardado(lerDaEmpresa(window.localStorage, chave)),
        foto,
      );
      gravarDaEmpresa(window.localStorage, chave, JSON.stringify(proximo));
      setMudanca(m);
    } catch {
      setMudanca(null); // sem storage (janela anônima, bloqueado): a fila segue funcionando, só sem a comparação
    }
  }, [data, userId]);

  const exportar = async () => {
    setExportando(true);
    try {
      const { exportarExcel } = await import("@/lib/pivot/exportarExcel");
      await exportarExcel(
        matrizDaFila(lista),
        `carteira-em-risco_${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
    } catch (e) {
      toast.error(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    } finally {
      setExportando(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Analisando a carteira…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <AlertTriangle className="h-8 w-8 text-rose-400" aria-hidden />
        <p className="text-sm font-medium">Não foi possível analisar a carteira.</p>
        <p className="text-xs text-muted-foreground">
          {error instanceof Error ? error.message : "Tente novamente em instantes."}
        </p>
      </div>
    );
  }

  const r = data!.resumo;

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col overflow-hidden">
        {/* ── O TOPO: o número que faz o REP parar o que está fazendo ───────── */}
        <div className="shrink-0 border-b border-border/60 px-4 py-3">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <Dica texto={AJUDA_TOPO.valor} lado="bottom">
                <div className="w-fit cursor-help text-2xl font-semibold tabular-nums text-rose-400">
                  {brl(r.valorEmRiscoTotal)}
                </div>
              </Dica>
              <div className="text-xs text-muted-foreground">
                em risco · {r.emRiscoClientes} de {r.ativos} clientes ativos
              </div>
              {/* 🔴 POR ONDE COMEÇAR. O R$ sozinho não dizia se era muito — e a
                métrica não sustenta uma faixa de alerta calibrada (medido:
                ver `carteira-em-risco-por-que-nao-tem-faixa.md`). O que ela
                sustenta é isto: ligar para N pessoas cobre a maior parte. */}
              {r.concentracao && (
                <Dica texto={AJUDA_TOPO.concentracao} lado="bottom">
                  <div className="mt-0.5 w-fit cursor-help text-xs font-medium text-amber-300/90">
                    {r.concentracao.clientes} clientes concentram {r.concentracao.percentual}% disso
                    {/* A concentração fala da carteira INTEIRA. Se a lista veio
                    cortada, dizer isso é o que reconcilia os dois números —
                    senão a tela promete 11 clientes numa fila de 10, e o REP
                    procura um nome que não está lá. */}
                    {data!.referencia.emRiscoOcultos > 0 && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · lista mostrando {data!.emRisco.length} de {data!.referencia.emRiscoTotal}
                      </span>
                    )}
                  </div>
                </Dica>
              )}
            </div>

            {/* O INVISÍVEL ganha destaque próprio: é o que nenhum relatório mostra. */}
            {r.invisivel.clientes > 0 && (
              /* `shrink-0` + `whitespace-nowrap`: medido em 1366×768 (o PISO da
               casa) o texto truncava em "o volume cai". Card que corta a
               própria explicação é pior que card nenhum. */
              <Dica texto={AJUDA_TOPO.invisiveis} lado="bottom">
                <div className="shrink-0 cursor-help rounded-md border border-rose-500/30 bg-rose-500/5 px-3 py-1.5">
                  <div className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-rose-300">
                    <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {r.invisivel.clientes} clientes invisíveis
                  </div>
                  <div className="whitespace-nowrap text-xs text-muted-foreground">
                    {brl(r.invisivel.valor)} · compram no ritmo, o volume caiu
                  </div>
                </div>
              </Dica>
            )}
          </div>
        </div>

        {/* ── O QUE MUDOU desde a última visita (só aparece havendo base de comparação confiável) ── */}
        {mudanca ? (
          <div className="shrink-0 border-b border-border/60 bg-iris/[0.05] px-4 py-1.5 text-xs">
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 leading-snug">{textoMudanca(mudanca, hojeLocalIso())}</p>
              {!mudanca.semMudanca ? (
                <button
                  type="button"
                  onClick={() => setVerQuem((v) => !v)}
                  aria-expanded={verQuem}
                  className="shrink-0 rounded px-1.5 py-0.5 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
                >
                  {verQuem ? "esconder" : "ver quem"}
                </button>
              ) : null}
            </div>
            {verQuem ? (
              <ul className="mt-1 space-y-0.5 text-[12px] text-muted-foreground">
                {mudanca.entraram.slice(0, 5).map((i) => (
                  <li key={`e${i.id}`}>
                    <span className="text-rose-300">entrou</span> · {i.nome} (
                    {rotuloDeEstado(i.estado)}, {brl(i.valor)})
                  </li>
                ))}
                {mudanca.mudaram.slice(0, 5).map((i) => (
                  <li key={`m${i.id}`}>
                    <span className="text-amber-300">mudou</span> · {i.nome}: {rotuloDeEstado(i.de)}{" "}
                    → {rotuloDeEstado(i.para)}
                  </li>
                ))}
                {mudanca.sairam.slice(0, 5).map((i) => (
                  <li key={`s${i.id}`}>
                    <span className="text-iris">saiu</span> · {i.nome} (estava{" "}
                    {rotuloDeEstado(i.estado)}, {brl(i.valor)})
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {/* ── 🔴 AS REDES: várias lojas do mesmo dono paradas ao mesmo tempo ──
          O achado que a lista linha-a-linha esconde. Medido em 2026-08-27: o
          GRUPO DELLAS tem duas lojas paradas há 151 dias EXATOS e vale
          R$ 466.115 — 29% do risco da carteira inteira, em UM telefonema.
          Ordenadas por valor; a que mais dói primeiro. */}
        {data!.redes.length > 0 && (
          <div className="shrink-0 border-b border-border/60 px-4 py-2">
            <Dica texto={AJUDA_TOPO.redes} lado="right">
              <div className="mb-1.5 flex w-fit cursor-help items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Network className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Redes com mais de uma loja parada
              </div>
            </Dica>
            {/* Rola na horizontal quando não cabe — o trilho fica oculto pela
              regra global de styles.css, e a altura (o gargalo em 1366×768)
              não cresce. */}
            <div className="flex gap-2 overflow-x-auto">
              {data!.redes.map((rede) => (
                <div
                  key={rede.nome}
                  className={`shrink-0 rounded-md border px-2.5 py-1.5 ${
                    rede.pararamJuntas
                      ? "border-rose-500/40 bg-rose-500/5"
                      : "border-border/60 bg-foreground/[0.03]"
                  }`}
                  title={rede.lojas.map((l) => l.nome).join(" · ")}
                >
                  <div className="flex items-baseline gap-2 whitespace-nowrap">
                    <span className="text-xs font-medium text-foreground">{rede.nome}</span>
                    <span className="text-xs tabular-nums text-rose-400">
                      {brl(rede.valorEmRisco)}
                    </span>
                  </div>
                  <div className="whitespace-nowrap text-xs text-muted-foreground">
                    {rede.lojas.length} lojas ·{" "}
                    {/* "Pararam JUNTAS" é afirmação forte: só sai quando todas
                      têm data e a diferença é de até 7 dias. Caso contrário,
                      mostra a faixa e deixa o REP concluir. */}
                    {rede.pararamJuntas ? (
                      <span className="text-rose-300">pararam juntas há {rede.paradoMin} dias</span>
                    ) : (
                      <>
                        parados {rede.paradoMin}
                        {rede.paradoMax !== rede.paradoMin && `–${rede.paradoMax}`} dias
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Filtros por estado + busca ────────────────────────────────────── */}
        {/* `flex-wrap` + a busca com `min-w`: em 1366×768 a busca com `ml-auto`
          sobrepunha o botão "Perdido". Agora ela desce de linha em vez de
          cobrir os filtros. */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-border/60 px-4 py-2">
          <button
            type="button"
            onClick={() => setFiltro("TODOS")}
            className={`rounded px-2 py-1 text-xs transition-colors ${
              filtro === "TODOS"
                ? "bg-foreground/10 font-medium text-foreground"
                : "text-muted-foreground hover:bg-foreground/5"
            }`}
          >
            Todos ({data!.emRisco.length})
          </button>

          {ESTADOS.map(({ chave, rotulo, icone: Icone, cor }) => {
            const n = data!.emRisco.filter((c) => c.estado === chave).length;
            if (n === 0) return null;
            return (
              <Dica key={chave} texto={AJUDA_ESTADO[chave]}>
                <button
                  type="button"
                  onClick={() => setFiltro(chave)}
                  className={`flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors ${
                    filtro === chave
                      ? "bg-foreground/10 font-medium text-foreground"
                      : "text-muted-foreground hover:bg-foreground/5"
                  }`}
                >
                  <Icone className={`h-3.5 w-3.5 ${cor}`} aria-hidden />
                  {rotulo} ({n})
                </button>
              </Dica>
            );
          })}

          <Dica texto={AJUDA_TOPO.excel}>
            <button
              type="button"
              onClick={exportar}
              disabled={exportando || lista.length === 0}
              className="ml-auto flex items-center gap-1 rounded border border-border/60 px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Excel
            </button>
          </Dica>

          <div className="relative min-w-[11rem]">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Cliente ou cidade"
              className="w-full rounded border border-border/60 bg-transparent py-1 pl-7 pr-2 text-xs outline-none focus:border-foreground/30"
            />
          </div>
        </div>

        {/* ── A FILA ────────────────────────────────────────────────────────── */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {lista.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
              <p className="text-sm text-muted-foreground">
                {busca || filtro !== "TODOS"
                  ? "Nenhum cliente neste recorte."
                  : "Nenhum cliente em risco na carteira."}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border/40">
              {lista.map((c) => {
                const est = ESTADOS.find((e) => e.chave === c.estado);
                const Icone = est?.icone ?? AlertTriangle;
                return (
                  <li
                    key={c.clienteId}
                    className="flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-foreground/[0.03]"
                  >
                    <Icone
                      className={`mt-0.5 h-4 w-4 shrink-0 ${est?.cor ?? "text-muted-foreground"}`}
                      aria-hidden
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="truncate text-sm font-medium">{c.nome}</span>
                        {c.cidade && (
                          <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
                            <MapPin className="h-3 w-3" aria-hidden />
                            {c.cidade}
                            {c.uf ? `/${c.uf}` : ""}
                          </span>
                        )}
                      </div>
                      {/* O motivo vem PRONTO do backend — a tela não reescreve. */}
                      <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                        {c.motivo}
                      </p>
                      {/* Os números que a frase cita, à vista — o REP confere sem ler o parágrafo. */}
                      <Dica texto={AJUDA_TOPO.linhaDeNumeros} lado="bottom">
                        <p className="mt-0.5 w-fit cursor-help font-mono text-[12px] text-muted-foreground/70">
                          {linhaDeNumeros(c)}
                        </p>
                      </Dica>
                      {c.pecasRecente !== undefined && c.pedidosRecente !== undefined ? (
                        <Dica texto={AJUDA_TOPO.pecasEPedidos} lado="bottom">
                          <p className="mt-0.5 w-fit cursor-help font-mono text-[12px] text-muted-foreground/70">
                            {inteiro(c.pecasRecente)} peças · {inteiro(c.pedidosRecente)}{" "}
                            {c.pedidosRecente === 1 ? "pedido" : "pedidos"}
                            {c.pecasAnterior !== undefined && c.pedidosAnterior !== undefined
                              ? ` (antes: ${inteiro(c.pecasAnterior)} peças · ${inteiro(c.pedidosAnterior)} ${c.pedidosAnterior === 1 ? "pedido" : "pedidos"})`
                              : ""}
                          </p>
                        </Dica>
                      ) : null}
                    </div>

                    {/* AÇÃO: abre a conversa com texto pronto (só fatos). Nada é enviado sozinho — o REP revisa
                      e aperta enviar no próprio WhatsApp. */}
                    <div className="flex w-[72px] shrink-0 items-center justify-end gap-1">
                      {(() => {
                        const wa = waLink(c.telefone ?? undefined, mensagemRetomada(c));
                        const tel = telLink(c.telefone ?? undefined);
                        return (
                          <>
                            {wa ? (
                              <Dica texto={AJUDA_TOPO.whatsapp}>
                                <a
                                  href={wa}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={`Chamar ${c.nome} no WhatsApp`}
                                  className="flex h-7 w-7 items-center justify-center rounded border border-border/60 text-iris hover:bg-foreground/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                                </a>
                              </Dica>
                            ) : null}
                            {tel ? (
                              <a
                                href={tel}
                                aria-label={`Ligar para ${c.nome}`}
                                title={c.telefone ?? "Ligar"}
                                className="flex h-7 w-7 items-center justify-center rounded border border-border/60 text-muted-foreground hover:bg-foreground/5 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
                              >
                                <Phone className="h-3.5 w-3.5" aria-hidden />
                              </a>
                            ) : (
                              <span
                                className="px-1 text-[12px] text-muted-foreground/50"
                                title="Cliente sem telefone no cadastro"
                              >
                                sem fone
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    <div className="shrink-0 text-right">
                      <Dica texto={AJUDA_TOPO.valorDaLinha} lado="left">
                        <div className="cursor-help text-sm font-semibold tabular-nums text-rose-400">
                          {brl(c.valorEmRisco)}
                        </div>
                      </Dica>
                      <div className="text-[12px] text-muted-foreground">{c.compras} compras</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* ── O RODAPÉ QUE NÃO DEIXA A TELA MENTIR ──────────────────────────── */}
        <div className="shrink-0 border-t border-border/60 px-4 py-1.5 text-[12px] leading-relaxed text-muted-foreground">
          Janela de {data!.referencia.janelaDias} dias ·{" "}
          <strong className="font-medium">{r.semRitmo}</strong> clientes ficaram sem classificação
          (menos de 3 compras: não dá para afirmar ritmo) ·{" "}
          <strong className="font-medium">{r.nuncaCompraram}</strong> nunca compraram (é aquisição,
          não perda)
          {data!.referencia.pedidosDescartadosPorData > 0 && (
            <>
              {" "}
              · {data!.referencia.pedidosDescartadosPorData} pedido(s) fora da fila por data
              inválida
            </>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
