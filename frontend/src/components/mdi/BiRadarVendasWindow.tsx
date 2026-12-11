import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Handshake,
  MessageCircle,
  Phone,
  Rows3,
  Search,
  Sparkles,
  Target,
  RotateCcw,
  X,
} from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  SEM_FILTROS,
  agruparPorCidade,
  brlInteiro,
  chaveDoPar,
  filtrarFila,
  opcoesDosFiltros,
  temFiltro,
  textoDoPlacar,
  type FiltrosDaFila,
} from "@/lib/radarVendas";
import { DICAS, ROTULOS } from "@/lib/radarDicas";
import { CaptureSheet, type ClienteRef } from "./crm/CaptureSheet";
import { DbGrid, type DbGridCol } from "./DbGrid";
import {
  type RadarVendasItem,
  mensagemReconquista,
  moneyCompact,
  useRadarVendasData,
} from "./bi/radarVendasShared";
import { telLink, waLink, money } from "./CrmWindow";
import { Dica, DicaInfo } from "./bi/Dica";
import { RadarVendasPainel } from "./bi/RadarVendasPainel";
import { BiRaiz } from "./bi/BiRaiz";
import { superficiesDoRadar } from "./bi/superficiesJanelas";
import { FUNDO_DO_CARTAO } from "./bi/painel/canvas/superficieContexto";
import type { Superficie } from "./bi/painel/canvas/superficies";
import { CelulaParado } from "./bi/radarVendasPecas";
import { useFollowupsPendentes, usePlacarDoMes } from "./bi/radarVendasDados";

/* ============================================================
   BiRadarVendasWindow — "o que vender quando chegar lá": o par cliente × marca
   largada, ordenado por prioridade. É fila de TRABALHO, não relatório.

   Rodada de melhoria (03/11/2026, aprovada por Hamilton: "mexe com o bolso
   deles"). O que mudou e por quê:
     · a fila é uma DbGrid (regra 9) com colunas ROTULADAS: prioridade, cliente,
       marca (com o código da indústria), R$ em jogo, parado há (com a barra do
       ritmo do cliente) e as ações — o número solto sem nome saiu;
     · filtros por indústria, cidade e urgência, busca, e agrupar por cidade;
     · o "plano de ataque" virou atalho (chips) e deixou de ocupar altura;
     · clicar numa linha abre o painel lateral (padrão do Raio-X de Clientes) com
       tudo que o REP precisa antes de ligar — ver `bi/RadarVendasPainel.tsx`;
     · o placar do mês e a frase da IRIS ficam na faixa de cima, enxutos;
     · tooltips (ⓘ e balões) em português simples em tudo que não é óbvio.
   Anatomia da linha do card da HOME continua em `bi/radarVendasShared.tsx`
   (intacta). Grounding: corpus/referencia/bi-projetos/radar-de-vendas*.md.

   "% da meta" fica de fora de propósito — não é computável hoje; o "em jogo" é
   régua de prioridade, não previsão. Honestidade > placeholder.

   PENDÊNCIA DE BACKEND (registrada, fora deste escopo): o gate de "BI é gerência
   ou acima" (podeUsarBi) é só de UI; o servidor valida a permissão "bi" mas a
   regra de papel por rota ainda é dívida do control-plane.
   ============================================================ */

const GRADE_RADAR = chaveGrade("radar-vendas");
const LARGURA_PARA_DIVIDIR = 1240;
/** valor do <option> de "clientes sem cidade cadastrada" (a chave real é o texto vazio, que o <select> confundiria com "todas") */
const SEM_CIDADE = "__sem_cidade__";

export function BiRadarVendasWindow() {
  const queryClient = useQueryClient();
  const { resp, isLoading, kpis, golpes, frase } = useRadarVendasData();
  /* Os 4 cartões de cima: tom de CATEGORIA (decidido pela janela); o alerta só vira papel com contagem > 0. */
  const SUPERFICIES_RADAR = React.useMemo(
    () =>
      superficiesDoRadar({
        clientesEmRisco: kpis ? kpis.clientes_em_risco : null,
        marcasParadas: kpis ? kpis.marcas_adormecidas : null,
      }),
    [kpis],
  );
  const placar = usePlacarDoMes();
  const fup = useFollowupsPendentes();

  const [filtros, setFiltros] = React.useState<FiltrosDaFila>(SEM_FILTROS);
  const [agrupar, setAgrupar] = React.useState(false);
  const [selKey, setSelKey] = React.useState<string | null>(null);
  const sheet = useSheetDaVisita();
  const abrirSheet = sheet.abrir;
  const [sheetCliente, setSheetCliente] = React.useState<ClienteRef | null>(null);

  /* Largura da janela: com folga o painel divide a largura com a grade; estreita, ele flutua por cima. */
  const raizRef = React.useRef<HTMLDivElement>(null);
  const [largura, setLargura] = React.useState(1300);
  React.useEffect(() => {
    const el = raizRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const estreita = largura < LARGURA_PARA_DIVIDIR;

  const items = React.useMemo(() => resp?.data ?? [], [resp]);
  const opcoes = React.useMemo(() => opcoesDosFiltros(items), [items]);

  const { rows, inicios } = React.useMemo(() => {
    /* a posição de cada par (na fila inteira) vem do servidor; a tela só ordena as linhas já recebidas por ela */
    const f = filtrarFila(items, filtros).sort((a, b) => a.posicao - b.posicao);
    return agrupar ? agruparPorCidade(f) : { rows: f, inicios: new Set<string>() };
  }, [items, filtros, agrupar]);

  const sel = React.useMemo(
    () => (selKey ? (items.find((it) => chaveDoPar(it) === selKey) ?? null) : null),
    [items, selKey],
  );

  /* Esc fecha o painel (fora de campos de texto e com a captura de visita fechada) */
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !selKey || sheet.aberta) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      setSelKey(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selKey, sheet.aberta]);

  function mudar(p: Partial<FiltrosDaFila>) {
    setFiltros((f) => ({ ...f, ...p }));
  }
  function alternarMarca(industria: string) {
    mudar({
      atalho:
        filtros.atalho?.tipo === "marca" && filtros.atalho.industria === industria
          ? null
          : { tipo: "marca", industria },
    });
  }
  function alternarUnica() {
    mudar({ atalho: filtros.atalho?.tipo === "unica" ? null : { tipo: "unica" } });
  }

  /* Pool de busca da CaptureSheet standalone — dedup por cliente (o mesmo cliente pode aparecer
     2x na fila, uma por marca largada). */
  const clientesBusca = React.useMemo<ClienteRef[]>(() => {
    const seen = new Map<string, ClienteRef>();
    for (const it of items) {
      const cod = String(it.cli_codigo);
      if (!seen.has(cod)) {
        seen.set(cod, {
          cli_codigo: it.cli_codigo,
          cli_nomred: it.cli_nomred,
          cli_cidade: it.cli_cidade,
          cli_uf: it.cli_uf,
        });
      }
    }
    return Array.from(seen.values());
  }, [items]);

  const abrirReconquista = React.useCallback(
    (it: RadarVendasItem) => {
      setSheetCliente({
        cli_codigo: it.cli_codigo,
        cli_nomred: it.cli_nomred,
        cli_cidade: it.cli_cidade,
        cli_uf: it.cli_uf,
      });
      abrirSheet();
    },
    [abrirSheet],
  );
  function onVisitaRegistrada() {
    // A visita registrada muda o dado dos dois lados do laço: o Radar de Vendas (a marca pode
    // sair da fila, o placar muda) e o CRM (Radar de Risco/Prometidos/visitas do cliente).
    void queryClient.invalidateQueries({ queryKey: ["bi", "radar-vendas"] });
    void queryClient.invalidateQueries({ queryKey: ["crm"] });
  }

  const textoPlacar = placar.data ? textoDoPlacar(placar.data, moneyCompact) : null;
  const semDados = !isLoading && !resp;

  return (
    <TooltipProvider delayDuration={150} skipDelayDuration={300}>
      <BiRaiz>
        <div
          ref={raizRef}
          data-radar-raiz
          className="relative flex h-full min-h-0 overflow-hidden bg-bi-frame text-bi-foreground"
        >
          {/* coluna da esquerda: faixa, filtros e a fila; o painel lateral ocupa a altura toda à direita */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Faixa de cima: o título, 3 KPIs, o placar do mês e a frase da IRIS — uma linha de leitura */}
            <div className="shrink-0 border-b border-bi-border bg-bi-panel px-4 pb-2.5 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
                <div className="min-w-0">
                  <h1 className="font-display text-[26px] font-normal leading-none text-bi-foreground">
                    Radar de Vendas
                  </h1>
                  <div className="mt-1 text-[12px] text-bi-muted">
                    Estatísticos · a marca que ele largou
                  </div>
                </div>
                <div className="flex flex-wrap items-stretch gap-2" data-radar-kpis>
                  <Kpi
                    tom="risk"
                    superficie={SUPERFICIES_RADAR["clientes-em-risco"]}
                    rotulo="Clientes em risco"
                    valor={kpis ? String(kpis.clientes_em_risco) : "—"}
                    dica={DICAS.kpiClientes}
                  />
                  <Kpi
                    tom="iris"
                    superficie={SUPERFICIES_RADAR["em-jogo"]}
                    rotulo="R$ em jogo"
                    valor={kpis ? moneyCompact(kpis.oportunidade_total) : "—"}
                    dica={DICAS.kpiEmJogo}
                  />
                  <Kpi
                    tom="attention"
                    superficie={SUPERFICIES_RADAR["marcas-paradas"]}
                    rotulo="Marcas paradas"
                    valor={kpis ? String(kpis.marcas_adormecidas) : "—"}
                    dica={DICAS.kpiMarcas}
                  />
                  <Kpi
                    tom="iris"
                    superficie={SUPERFICIES_RADAR["reconquistado"]}
                    rotulo="Reconquistado no mês"
                    valor={textoPlacar ? textoPlacar.destaque : "—"}
                    sub={
                      textoPlacar
                        ? textoPlacar.volume
                          ? `${textoPlacar.volume} · ${textoPlacar.contexto}`
                          : textoPlacar.contexto
                        : placar.isLoading
                          ? "lendo…"
                          : "sem leitura"
                    }
                    dica={DICAS.placar}
                    largo
                  />
                </div>
              </div>
              {frase && (
                <div className="mt-2 flex items-center gap-2 text-[12.5px] text-bi-muted">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-bi-ok" aria-hidden />
                  <span>
                    <span className="font-semibold text-bi-foreground">IRIS</span> · {frase}
                  </span>
                </div>
              )}
            </div>

            {/* Busca e filtros */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-bi-border px-4 py-2">
              <div className="relative w-[176px] shrink-0">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-bi-muted"
                  aria-hidden
                />
                <input
                  value={filtros.busca}
                  onChange={(e) => mudar({ busca: e.target.value })}
                  placeholder="Cliente, marca ou cidade…"
                  aria-label="Buscar na fila"
                  className="h-9 w-full rounded-md border border-bi-border bg-bi-canvas pl-9 pr-3 text-[13px] text-bi-foreground placeholder:text-bi-soft focus:border-bi-ring focus:outline-none focus:ring-2 focus:ring-bi-ring/30"
                />
              </div>
              <Seletor
                rotulo="Indústria"
                valor={filtros.industria ?? ""}
                onChange={(v) => mudar({ industria: v || null })}
                todas="Todas as indústrias"
                opcoes={opcoes.industrias.map((i) => ({
                  valor: i.codigo,
                  texto: `${i.codigo} · ${i.nome} (${i.qtd})`,
                }))}
              />
              <Seletor
                rotulo="Cidade"
                valor={
                  filtros.cidade === null ? "" : filtros.cidade === "" ? SEM_CIDADE : filtros.cidade
                }
                onChange={(v) => mudar({ cidade: v === "" ? null : v === SEM_CIDADE ? "" : v })}
                todas="Todas as cidades"
                opcoes={opcoes.cidades.map((c) => ({
                  valor: c.chave || SEM_CIDADE,
                  texto: `${c.rotulo} (${c.qtd})`,
                }))}
              />
              <Seletor
                rotulo="Urgência"
                valor={filtros.urgencia === "todas" ? "" : filtros.urgencia}
                onChange={(v) =>
                  mudar({ urgencia: v === "" ? "todas" : (v as FiltrosDaFila["urgencia"]) })
                }
                todas="Toda urgência"
                opcoes={[
                  { valor: "critico", texto: "Crítica · 240 dias ou mais" },
                  { valor: "atencao", texto: "Atenção · 120 a 239 dias" },
                ]}
              />
              <Dica texto={DICAS.agruparCidade}>
                <button
                  type="button"
                  onClick={() => setAgrupar((a) => !a)}
                  aria-pressed={agrupar}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[12.5px] font-semibold transition ${
                    agrupar
                      ? "border-bi-ok/50 bg-bi-ok/15 text-bi-foreground"
                      : "border-bi-border bg-bi-glass text-bi-foreground hover:bg-bi-active"
                  }`}
                >
                  <Rows3 className="h-4 w-4" aria-hidden />
                  Agrupar por cidade
                </button>
              </Dica>
              {temFiltro(filtros) && (
                <button
                  type="button"
                  onClick={() => setFiltros(SEM_FILTROS)}
                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md px-2 text-[12.5px] font-semibold text-sh-red hover:bg-sh-red/10"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                  Limpar filtros
                </button>
              )}
            </div>

            {/* Plano de ataque: atalhos para a fila (chips), não blocos que ocupam altura */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-bi-border px-4 py-1.5">
              {(golpes.marca || golpes.unica) && (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-bi-muted">
                  <Target className="h-3.5 w-3.5" aria-hidden />
                  Plano de ataque
                  <DicaInfo texto={DICAS.planoDeAtaque} sobre="Plano de ataque" />
                </span>
              )}
              {golpes.marca && (
                <Dica texto={DICAS.atalhoMarca}>
                  <span className="inline-flex">
                    <Chip
                      ativo={
                        filtros.atalho?.tipo === "marca" &&
                        filtros.atalho.industria === golpes.marca.industria
                      }
                      onClick={() => golpes.marca && alternarMarca(golpes.marca.industria)}
                      icon={Target}
                    >
                      {golpes.marca.industria} · {golpes.marca.clientes} clientes ·{" "}
                      {moneyCompact(golpes.marca.score)}
                    </Chip>
                  </span>
                </Dica>
              )}
              {golpes.unica && (
                <Dica texto={DICAS.atalhoUnica}>
                  <span className="inline-flex">
                    <Chip
                      ativo={filtros.atalho?.tipo === "unica"}
                      onClick={alternarUnica}
                      icon={RotateCcw}
                    >
                      Compraram 1× e sumiram · {golpes.unica.count} ·{" "}
                      {moneyCompact(golpes.unica.score)}
                    </Chip>
                  </span>
                </Dica>
              )}
              <span className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-bi-muted">
                {resp ? `${rows.length} de ${resp.total}` : ""}
              </span>
            </div>

            {/* A fila (DbGrid) */}
            <div className="flex min-h-0 flex-1 flex-col">
              {semDados ? (
                <p className="p-8 text-center text-[13px] text-bi-danger" role="alert">
                  Não foi possível ler o Radar. Confira se o servidor está no ar.
                </p>
              ) : (
                <FilaGrid
                  rows={rows}
                  isLoading={isLoading}
                  inicios={inicios}
                  agrupar={agrupar}
                  promessas={fup.porCliente}
                  selKey={selKey}
                  onSelecionar={(it) => setSelKey(chaveDoPar(it))}
                  onReconquistar={abrirReconquista}
                  vazio={
                    temFiltro(filtros)
                      ? "Nenhuma marca parada para estes filtros."
                      : "Nenhuma marca largada na sua carteira. Todos comprando a linha cheia."
                  }
                  resetKey={`${JSON.stringify(filtros)}|${agrupar}`}
                />
              )}
            </div>
          </div>
          {sel && (
            <RadarVendasPainel
              key={chaveDoPar(sel)}
              it={sel}
              posicao={sel.posicao}
              totalFila={resp?.total ?? items.length}
              overlay={estreita}
              onClose={() => setSelKey(null)}
              onReconquistar={abrirReconquista}
            />
          )}

          {/* A ponte BI→CRM: o mesmo bottom-sheet de captura de visita do CRM, já com o cliente do par
            preenchido — "descobrir" e "registrar" na mesma janela. */}
          {sheet.montada && (
            <CaptureSheet
              open={sheet.aberta}
              cliente={sheetCliente}
              clientesBusca={clientesBusca}
              onClose={sheet.fechar}
              onRegistered={onVisitaRegistrada}
            />
          )}
        </div>
      </BiRaiz>
    </TooltipProvider>
  );
}

/** A captura de visita só existe no DOM enquanto é usada (a folha fechada ficava fora da vista mas dentro da página,
 *  com a lista de clientes dentro). Montada fechada → abre no quadro seguinte (a folha sobe animada) → ao fechar,
 *  desce e só então sai do DOM. */
function useSheetDaVisita() {
  const [fase, setFase] = React.useState<"fechada" | "montada" | "aberta">("fechada");
  const t = React.useRef<number | undefined>(undefined);
  const abrir = React.useCallback(() => {
    window.clearTimeout(t.current);
    setFase("montada");
    t.current = window.setTimeout(() => setFase("aberta"), 30);
  }, []);
  const fechar = React.useCallback(() => {
    window.clearTimeout(t.current);
    setFase("montada");
    t.current = window.setTimeout(() => setFase("fechada"), 400);
  }, []);
  React.useEffect(() => () => window.clearTimeout(t.current), []);
  return { montada: fase !== "fechada", aberta: fase === "aberta", abrir, fechar };
}

/* ── A grade ───────────────────────────────────────────────────────────── */

function FilaGrid({
  rows,
  isLoading,
  inicios,
  agrupar,
  promessas,
  selKey,
  onSelecionar,
  onReconquistar,
  vazio,
  resetKey,
}: {
  rows: RadarVendasItem[];
  isLoading: boolean;
  inicios: Set<string>;
  agrupar: boolean;
  promessas: Map<string, unknown[]>;
  selKey: string | null;
  onSelecionar: (it: RadarVendasItem) => void;
  onReconquistar: (it: RadarVendasItem) => void;
  vazio: string;
  resetKey: string;
}) {
  const cols = React.useMemo<DbGridCol<RadarVendasItem>[]>(
    () => [
      {
        key: "prioridade",
        label: ROTULOS.prioridade,
        w: 118,
        firstDir: 1,
        sortVal: (r) => r.posicao,
        headerExtra: <DicaInfo texto={DICAS.prioridade} sobre="Prioridade" lado="bottom" />,
        render: (r) => (
          <span className="font-display text-[22px] leading-none tabular-nums text-bi-foreground">
            {r.posicao}º
          </span>
        ),
      },
      {
        key: "cliente",
        label: ROTULOS.cliente,
        w: 150,
        flex: true,
        sortVal: (r) => r.cli_nomred ?? "",
        render: (r) => {
          const temPromessa = (promessas.get(String(r.cli_codigo))?.length ?? 0) > 0;
          return (
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-medium">{r.cli_nomred || "—"}</span>
                {temPromessa && (
                  <Dica texto="Você tem uma promessa de retorno pendente com este cliente. Veja os detalhes ao abrir a linha.">
                    <span className="shrink-0 rounded border border-bi-amber/50 bg-bi-amber/10 px-1.5 py-px text-[12px] font-semibold text-bi-amber">
                      promessa
                    </span>
                  </Dica>
                )}
              </div>
              <div className="truncate text-[12px] text-bi-muted">
                {r.cli_cidade ? `${r.cli_cidade}${r.cli_uf ? ` · ${r.cli_uf}` : ""}` : "—"}
              </div>
            </div>
          );
        },
      },
      {
        key: "marca",
        label: ROTULOS.marca,
        w: 186,
        sortVal: (r) => r.industria_nome ?? "",
        headerExtra: <DicaInfo texto={DICAS.marca} sobre="Marca parada" lado="bottom" />,
        render: (r) => {
          const n = r.outras_marcas_em_dia;
          return (
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded border border-bi-border-hover bg-bi-glass px-1.5 py-px font-mono text-[12px] tabular-nums text-bi-foreground">
                  {r.for_codigo ?? "—"}
                </span>
                <span className="truncate font-medium">{r.industria_nome}</span>
              </div>
              {typeof n === "number" && (
                <Dica texto={DICAS.outrasMarcas}>
                  <div className={`truncate text-[12px] ${n > 0 ? "text-bi-ok" : "text-bi-amber"}`}>
                    {n > 0
                      ? `ainda compra ${n} ${n === 1 ? "outra" : "outras"}`
                      : "nenhuma outra em dia"}
                  </div>
                </Dica>
              )}
            </div>
          );
        },
      },
      {
        key: "emJogo",
        label: ROTULOS.emJogo,
        w: 124,
        align: "right",
        firstDir: -1,
        sortVal: (r) => Number(r.score) || 0,
        headerExtra: <DicaInfo texto={DICAS.emJogo} sobre="R$ em jogo" lado="bottom" />,
        render: (r) => {
          const q = Number(r.qtd_ped_marca) || 0;
          return (
            <Dica
              texto={`Já rendeu ${money(r.valor_recuperavel)} nesta marca, em ${q} ${q === 1 ? "pedido" : "pedidos"}.`}
            >
              <span className="font-semibold text-bi-foreground">
                {brlInteiro(Number(r.score) || 0)}
              </span>
            </Dica>
          );
        },
      },
      {
        key: "parado",
        label: ROTULOS.parado,
        w: 176,
        firstDir: -1,
        sortVal: (r) => Number(r.dias_parado) || 0,
        headerExtra: (
          <DicaInfo texto={`${DICAS.ritmo} ${DICAS.corDoPonto}`} sobre="Parado há" lado="bottom" />
        ),
        render: (r) => (
          <CelulaParado
            dias={Number(r.dias_parado) || 0}
            freq={r.freq_dias}
            razao={r.razao_ritmo}
          />
        ),
      },
      {
        key: "acoes",
        label: ROTULOS.acoes,
        w: 112,
        sortable: false,
        render: (r) => <AcoesDaLinha it={r} onReconquistar={onReconquistar} />,
      },
    ],
    [promessas, onReconquistar],
  );

  return (
    <DbGrid<RadarVendasItem>
      cols={cols}
      rows={rows}
      rowKey={chaveDoPar}
      storageKey={GRADE_RADAR}
      isLoading={isLoading}
      emptyText={vazio}
      resetKey={resetKey}
      rowHeight={50}
      selectedKey={selKey}
      onRowClick={onSelecionar}
      keyboardNav
      ariaLabel="Fila de reconquista"
      headerClassName="bg-bi-active text-[12px] uppercase tracking-wider text-bi-muted"
      rowClassName={(r) =>
        agrupar && inicios.has(chaveDoPar(r)) ? "border-t-2 border-t-bi-border-hover" : ""
      }
    />
  );
}

/** Ligar · WhatsApp · Vou reconquistar na própria linha (mouse). Sem foco de teclado aqui para não encher a ordem
 *  de Tab de botões: pelo teclado, Enter na linha abre o painel, que tem as três ações com nome por extenso. */
function AcoesDaLinha({
  it,
  onReconquistar,
}: {
  it: RadarVendasItem;
  onReconquistar: (it: RadarVendasItem) => void;
}) {
  const telHref = telLink(it.cli_fone1 ?? undefined);
  const waHref = waLink(it.cli_fone3 ?? undefined, mensagemReconquista(it));
  const base =
    "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-bi-border bg-bi-glass text-bi-foreground transition hover:bg-bi-active disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-bi-glass";
  return (
    <div className="flex items-center gap-1">
      <Dica texto={telHref ? DICAS.ligar : DICAS.ligarSem}>
        <span className="inline-flex">
          <button
            type="button"
            tabIndex={-1}
            disabled={!telHref}
            aria-label={`Ligar para ${it.cli_nomred}`}
            onClick={(e) => {
              e.stopPropagation();
              if (telHref) window.location.href = telHref;
            }}
            className={`${base} hover:text-sh-red`}
          >
            <Phone className="h-4 w-4" aria-hidden />
          </button>
        </span>
      </Dica>
      <Dica texto={waHref ? DICAS.whatsapp : DICAS.whatsappSem}>
        <span className="inline-flex">
          <button
            type="button"
            tabIndex={-1}
            disabled={!waHref}
            aria-label={`WhatsApp de ${it.cli_nomred} com mensagem pronta`}
            onClick={(e) => {
              e.stopPropagation();
              if (waHref) window.open(waHref, "_blank");
            }}
            className={`${base} hover:text-bi-ok`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
          </button>
        </span>
      </Dica>
      <Dica texto={DICAS.vouReconquistar}>
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Vou reconquistar ${it.cli_nomred}`}
          onClick={(e) => {
            e.stopPropagation();
            onReconquistar(it);
          }}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-sh-red text-white transition hover:brightness-110"
        >
          <Handshake className="h-4 w-4" aria-hidden />
        </button>
      </Dica>
    </div>
  );
}

/* ── Peças da faixa ────────────────────────────────────────────────────── */

function Kpi({
  tom,
  superficie,
  rotulo,
  valor,
  sub,
  dica,
  largo,
}: {
  tom: "risk" | "attention" | "iris";
  superficie?: Superficie | undefined;
  rotulo: string;
  valor: string;
  sub?: string;
  dica: string;
  largo?: boolean;
}) {
  const borda =
    tom === "risk"
      ? "border-l-bi-danger"
      : tom === "attention"
        ? "border-l-bi-amber"
        : "border-l-bi-ok";
  return (
    <div
      data-superficie={superficie}
      style={{ background: FUNDO_DO_CARTAO }}
      className={`rounded-md border border-l-[3px] border-bi-border px-3 py-1.5 ${borda} ${
        largo ? "min-w-[210px]" : "min-w-[120px]"
      }`}
    >
      <div className="flex items-center gap-1 whitespace-nowrap text-[12px] font-semibold uppercase tracking-wide text-bi-muted">
        {rotulo}
        <DicaInfo texto={dica} sobre={rotulo} lado="bottom" />
      </div>
      <div className="font-display text-[22px] font-normal leading-tight tabular-nums text-bi-foreground">
        {valor}
      </div>
      {sub && (
        <div className="truncate text-[12px] leading-tight text-bi-muted" title={sub}>
          {sub}
        </div>
      )}
    </div>
  );
}

function Chip({
  ativo,
  onClick,
  icon: Icon,
  children,
}: {
  ativo: boolean;
  onClick: () => void;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={`inline-flex h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition ${
        ativo
          ? "border-sh-red/60 bg-sh-red/15 text-bi-foreground"
          : "border-bi-border-hover bg-bi-glass text-bi-foreground hover:bg-bi-active"
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">{children}</span>
      {ativo && <X className="h-3.5 w-3.5 shrink-0" aria-hidden />}
    </button>
  );
}

function Seletor({
  rotulo,
  valor,
  onChange,
  todas,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  todas: string;
  opcoes: { valor: string; texto: string }[];
}) {
  return (
    <select
      aria-label={rotulo}
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      className={`h-9 w-[152px] cursor-pointer rounded-md border bg-bi-canvas px-2.5 text-[13px] text-bi-foreground focus:border-bi-ring focus:outline-none focus:ring-2 focus:ring-bi-ring/30 ${
        valor !== "" ? "border-bi-ok/50" : "border-bi-border"
      }`}
    >
      <option value="">{todas}</option>
      {opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.texto}
        </option>
      ))}
    </select>
  );
}
