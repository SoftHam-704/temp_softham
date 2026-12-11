import * as React from "react";
import { Copy, FileSpreadsheet, RefreshCw, ShoppingCart, Sparkles } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinHero, FinRaiz, FinTitulo } from "@/components/mdi/fin/FinKit";
import { useMdi } from "@/lib/mdi";
import { chaveGrade } from "@/lib/dbGridCore";
import { expandirMixDoCliente, type SugestaoDeMix } from "@/lib/pedido/api";
import {
  criarRascunhoDoPainel,
  itensMarcados,
  lerAnalise,
  lerBriefing,
  lerRecomprar,
  mensagemDoPainel,
  type AnaliseDoPainel,
  type BriefingDaIris,
  type ItemRecomprar,
  type MesDoHistorico,
  type PainelRecomprar,
} from "@/lib/pedido/iris";
import {
  baixarPlanilhaDoPainel,
  planilhaMix,
  planilhaRecomprar,
} from "@/lib/planilhas/recomprarExcel";
import { TAM_EDITOR } from "./tema";
import "./pedidos-fin.css";
import "./iris-pedido.css";

/* ============================================================
   PAINEL IRIS DO PEDIDO (raspa R2, item 13) — o painel lateral do V1 (`RepOne/src/modules/pedidos/pages/IrisPanel.tsx`,
   aberto pelo botão «IRIS» do detalhe do pedido) como janela MDI: abas Recomprar · Expandir mix · IRIS Analisa e a faixa
   «IRIS · Briefing de visita». Recomprar = a REGRA DO PAINEL DO V1 (parados há 30+ dias, urgência CRÍTICO/ALTA/ATENÇÃO,
   quantidade = média) — decisão da R2, reversível. O que o V2 corrige: preço do MOTOR para o cliente (não o bruto cru),
   contagens certas (o V1 mostrava ALTA como ATENÇÃO), e «Criar pedido com N produtos» LEVA cliente, indústria, itens e
   quantidades a um RASCUNHO (o V1 descartava). A IRIS só fala do que os detectores medem; sem IA a tela mostra os números.
   Nenhuma conta aqui: tudo é texto do servidor.
   ============================================================ */

export interface CtxIrisPedido {
  cliente: number;
  industria: number;
  tabela?: string;
  clienteNome?: string;
  industriaNome?: string;
}

type Aba = "recomprar" | "mix" | "analisa";

function ctxValido(c: unknown): CtxIrisPedido | null {
  const x = c as Partial<CtxIrisPedido> | undefined;
  return x && typeof x.cliente === "number" && typeof x.industria === "number"
    ? (x as CtxIrisPedido)
    : null;
}

export function IrisPedidoWindow({ ctx, winId }: { ctx?: unknown; winId?: string }) {
  const k = ctxValido(ctx);
  if (!k) {
    return (
      <FinRaiz className="fin-janela pv1 pv1-iris">
        <p className="pv1-vazio">
          Abra a IRIS a partir de um pedido (detalhe da lista de pedidos).
        </p>
      </FinRaiz>
    );
  }
  return <Painel k={k} winId={winId} />;
}

function Painel({ k, winId }: { k: CtxIrisPedido; winId?: string }) {
  const { openWindow, closeWindow } = useMdi();
  const [aba, setAba] = React.useState<Aba>("recomprar");
  const [rev, setRev] = React.useState(0);

  /* Recomprar (e a tabela que o servidor resolveu, usada pelo Expandir mix e pelo rascunho) */
  const [rc, setRc] = React.useState<PainelRecomprar | null>(null);
  const [rcErro, setRcErro] = React.useState("");
  React.useEffect(() => {
    setRc(null);
    setRcErro("");
    const ac = new AbortController();
    lerRecomprar(k, ac.signal)
      .then(setRc)
      .catch((e) => {
        if (!ac.signal.aborted)
          setRcErro(mensagemDoPainel(e, "Não foi possível ler o Recomprar agora."));
      });
    return () => ac.abort();
  }, [k, rev]);
  const tabela = k.tabela || rc?.tabela || "";

  /* seleção comum às abas: código → quantidade (texto); os CRÍTICOS chegam marcados (V1 IP:488-496) */
  const [marcados, setMarcados] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    if (!rc) return;
    setMarcados(
      Object.fromEntries(
        rc.itens.filter((i) => i.preselecionado).map((i) => [i.codigo, i.quantidade]),
      ),
    );
  }, [rc]);
  const marcar = (codigo: string, qtd: string, on: boolean) =>
    setMarcados((m) => {
      const n = { ...m };
      if (on) n[codigo] = qtd;
      else delete n[codigo];
      return n;
    });
  const nMarcados = Object.keys(marcados).length;

  /* Expandir mix (carrega só quando o REP abre a aba) */
  const [mix, setMix] = React.useState<SugestaoDeMix[] | null>(null);
  const [mixMsg, setMixMsg] = React.useState("");
  React.useEffect(() => {
    if (aba !== "mix" || !tabela) return;
    setMix(null);
    setMixMsg("");
    const ac = new AbortController();
    expandirMixDoCliente(k.cliente, k.industria, tabela, {}, ac.signal)
      .then((m) => {
        setMix(m.itens);
        setMixMsg(
          m.itens.length === 0
            ? m.vazio
            : m.truncado
              ? `Mostrando as ${m.limite} primeiras sugestões.`
              : "",
        );
      })
      .catch((e) => {
        if (!ac.signal.aborted) {
          setMix([]);
          setMixMsg(mensagemDoPainel(e, "Não foi possível ler as sugestões agora."));
        }
      });
    return () => ac.abort();
  }, [aba, k, tabela, rev]);

  /* faixa de briefing: abre sozinha (como o V1), com cache no servidor */
  const [br, setBr] = React.useState<BriefingDaIris | null>(null);
  const [brErro, setBrErro] = React.useState("");
  React.useEffect(() => {
    setBr(null);
    setBrErro("");
    const ac = new AbortController();
    lerBriefing(k, ac.signal)
      .then(setBr)
      .catch((e) => {
        if (!ac.signal.aborted)
          setBrErro(mensagemDoPainel(e, "O briefing não pôde ser montado agora."));
      });
    return () => ac.abort();
  }, [k, rev]);

  /* IRIS Analisa: só no clique (o V1 também esperava o botão: poupa chamada ao provedor) */
  const [an, setAn] = React.useState<AnaliseDoPainel | null>(null);
  const [anCarregando, setAnCarregando] = React.useState(false);
  const [anErro, setAnErro] = React.useState("");
  const analisar = async () => {
    setAnCarregando(true);
    setAnErro("");
    try {
      setAn(await lerAnalise(k));
    } catch (e) {
      setAnErro(mensagemDoPainel(e, "A análise não pôde ser feita agora."));
    } finally {
      setAnCarregando(false);
    }
  };

  /* «Criar pedido com N produtos» → rascunho do REP → abre o editor com ele */
  const [criando, setCriando] = React.useState(false);
  const [criarErro, setCriarErro] = React.useState("");
  const idDoRascunho = React.useRef<string | null>(null);
  const chaveDaSelecao = JSON.stringify(marcados);
  React.useEffect(() => {
    idDoRascunho.current = null; // seleção nova = rascunho novo; o mesmo clique repetido = o mesmo rascunho
  }, [chaveDaSelecao]);
  const criarPedido = async () => {
    if (!tabela || nMarcados === 0) return;
    setCriando(true);
    setCriarErro("");
    idDoRascunho.current ??= crypto.randomUUID();
    /* os marcados podem vir das duas abas; a mesma linha de código entra uma vez (a quantidade é a que o REP deixou) */
    const todos = [...(rc?.itens ?? []), ...(mix ?? [])];
    const vistos = new Set<string>();
    const lista = todos.filter((i) => {
      if (vistos.has(i.codigo)) return false;
      vistos.add(i.codigo);
      return true;
    });
    try {
      const r = await criarRascunhoDoPainel(
        { cliente: k.cliente, industria: k.industria, tabela },
        itensMarcados(lista, new Set(Object.keys(marcados)), marcados),
        idDoRascunho.current,
      );
      openWindow("pedido-editor", { size: TAM_EDITOR, ctx: { rascunhoId: r.id } });
      if (winId) closeWindow(winId);
    } catch (e) {
      setCriarErro(mensagemDoPainel(e, "Não foi possível criar o rascunho agora."));
    } finally {
      setCriando(false);
    }
  };

  const topoExcel = [
    `${k.clienteNome ?? `Cliente ${k.cliente}`} · ${k.industriaNome ?? rc?.industria ?? ""}`,
    `Tabela ${tabela}`,
  ];
  const exportar = () => {
    if (aba === "mix" && mix)
      void baixarPlanilhaDoPainel(
        `expandir_mix_${k.cliente}_${k.industria}.xlsx`,
        planilhaMix(mix, topoExcel),
      );
    else if (rc)
      void baixarPlanilhaDoPainel(
        `recomprar_${k.cliente}_${k.industria}.xlsx`,
        planilhaRecomprar(rc.itens, topoExcel),
      );
  };

  const titulo = `IRIS · *${k.clienteNome ?? `cliente ${k.cliente}`}*`;
  return (
    <FinRaiz className="fin-janela pv1 pv1-iris" data-testid="ped-iris">
      <FinHero compacto>
        <div className="pv1-lista__heroi">
          <FinTitulo as="h1" teal texto={titulo} className="text-[20px]" />
          <div className="pv1-lista__heroi-acoes">
            <span className="pv1-mute">{k.industriaNome ?? rc?.industria ?? ""}</span>
            <button
              type="button"
              className="pv1-icone"
              aria-label="Atualizar"
              title="Atualizar"
              onClick={() => setRev((n) => n + 1)}
            >
              <RefreshCw size={14} aria-hidden />
            </button>
          </div>
        </div>
      </FinHero>

      <FaixaBriefing br={br} erro={brErro} />

      <div className="pv1-abas pv1-iris__abas" role="tablist">
        {(
          [
            ["recomprar", "Recomprar"],
            ["mix", "Expandir mix"],
            ["analisa", "IRIS Analisa"],
          ] as const
        ).map(([v, t]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={aba === v}
            className={`pv1-aba ${aba === v ? "pv1-aba--on" : ""}`}
            data-testid={`ped-iris-aba-${v}`}
            onClick={() => setAba(v)}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="pv1-iris__corpo">
        {aba === "recomprar" && (
          <AbaRecomprar rc={rc} erro={rcErro} marcados={marcados} marcar={marcar} />
        )}
        {aba === "mix" && <AbaMix mix={mix} msg={mixMsg} marcados={marcados} marcar={marcar} />}
        {aba === "analisa" && (
          <AbaAnalisa
            an={an}
            carregando={anCarregando}
            erro={anErro}
            onAnalisar={() => void analisar()}
          />
        )}
      </div>

      <footer className="pv1-iris__rodape">
        {criarErro && (
          <span className="pv1-modal__erro" role="alert" data-testid="ped-iris-erro">
            {criarErro}
          </span>
        )}
        <span className="pv1-mute" data-testid="ped-iris-marcados">
          {nMarcados === 0 ? "Nenhum produto marcado" : `${nMarcados} produto(s) marcado(s)`}
        </span>
        {aba !== "analisa" && (
          <button
            type="button"
            className="fin-btn"
            data-testid="ped-iris-excel"
            disabled={aba === "mix" ? !mix || mix.length === 0 : !rc || rc.itens.length === 0}
            onClick={exportar}
          >
            <FileSpreadsheet size={14} aria-hidden /> Exportar Excel
          </button>
        )}
        <button
          type="button"
          className="fin-btn fin-btn--cheio"
          data-testid="ped-iris-criar"
          disabled={nMarcados === 0 || criando || !tabela}
          title="Leva o cliente, a indústria e os produtos marcados (com as quantidades) a um rascunho que você revisa e grava"
          onClick={() => void criarPedido()}
        >
          <ShoppingCart size={14} aria-hidden />
          {criando ? "Criando…" : `Criar pedido com ${nMarcados} produto(s)`}
        </button>
      </footer>
    </FinRaiz>
  );
}

function FaixaBriefing({ br, erro }: { br: BriefingDaIris | null; erro: string }) {
  return (
    <div className="pv1-iris__briefing" data-testid="ped-iris-briefing" role="status">
      <Sparkles size={15} aria-hidden />
      <b>IRIS · Briefing de visita</b>
      <span className="pv1-iris__briefing-texto">
        {erro ? erro : !br ? "Gerando briefing…" : (br.texto ?? br.mensagem ?? "")}
      </span>
    </div>
  );
}

/** Minigráfico dos 6 meses (as alturas vêm do servidor; a tela só desenha). */
function Barras({ h }: { h: MesDoHistorico[] }) {
  return (
    <span
      className="pv1-iris__barras"
      aria-label={h.map((m) => `${m.rotulo}: ${m.quantidade}`).join(", ")}
    >
      {h.map((m) => (
        <i
          key={m.mes}
          style={{ height: `${Math.max(2, m.altura)}%` }}
          title={`${m.rotulo}: ${m.quantidade}`}
        />
      ))}
    </span>
  );
}

function CaixaQtd({
  codigo,
  padrao,
  marcados,
  marcar,
}: {
  codigo: string;
  padrao: string;
  marcados: Record<string, string>;
  marcar: (c: string, q: string, on: boolean) => void;
}) {
  const on = codigo in marcados;
  return (
    <span className="pv1-iris__qtd" onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        checked={on}
        aria-label={`Marcar ${codigo}`}
        onChange={(e) => marcar(codigo, marcados[codigo] ?? padrao, e.target.checked)}
      />
      <input
        className="pv1-iris__qtd-campo"
        value={marcados[codigo] ?? padrao}
        inputMode="decimal"
        aria-label={`Quantidade de ${codigo}`}
        onChange={(e) => marcar(codigo, e.target.value.replace(/[^\d,]/g, ""), true)}
      />
    </span>
  );
}

type LinhaRc = ItemRecomprar & Record<string, unknown>;
type LinhaMix = SugestaoDeMix & Record<string, unknown>;

const TOM_URG: Record<string, string> = {
  critica: "pv1-iris__urg--critica",
  alta: "pv1-iris__urg--alta",
  atencao: "pv1-iris__urg--atencao",
};

function AbaRecomprar({
  rc,
  erro,
  marcados,
  marcar,
}: {
  rc: PainelRecomprar | null;
  erro: string;
  marcados: Record<string, string>;
  marcar: (c: string, q: string, on: boolean) => void;
}) {
  if (erro) return <p className="pv1-vazio pv1-vazio--erro">{erro}</p>;
  if (!rc) return <p className="pv1-vazio">Carregando…</p>;
  const c = rc.contagens;
  const cols: DbGridCol<LinhaRc>[] = [
    {
      key: "qtd",
      label: "Qtd",
      w: 108,
      sortable: false,
      render: (r) => (
        <CaixaQtd codigo={r.codigo} padrao={r.quantidade} marcados={marcados} marcar={marcar} />
      ),
    },
    {
      key: "codigo",
      label: "Código",
      w: 104,
      render: (r) => <span className="ped-cod">{r.codigo}</span>,
    },
    { key: "nome", label: "Produto", w: 200, flex: true },
    {
      key: "selo",
      label: "Urgência",
      w: 130,
      sortVal: (r) => r.dias_sem_compra,
      firstDir: -1,
      render: (r) => <span className={`pv1-iris__urg ${TOM_URG[r.urgencia] ?? ""}`}>{r.selo}</span>,
    },
    { key: "ultima_compra", label: "Última", w: 92 },
    { key: "frequencia_txt", label: "Frequência", w: 130 },
    { key: "embalagem", label: "Emb.", w: 56, align: "right" },
    {
      key: "historico",
      label: "6 meses",
      w: 84,
      sortable: false,
      render: (r) => <Barras h={r.historico} />,
    },
    {
      key: "preco_txt",
      label: "Preço",
      w: 96,
      align: "right",
      render: (r) => <span title={r.motivo_do_preco}>{r.preco_txt}</span>,
    },
  ];
  return (
    <>
      <div className="pv1-stats pv1-iris__kpis" aria-label="Resumo do Recomprar">
        <div className="pv1-stats__item pv1-m--vermelho">
          <span className="pv1-stats__rot">Críticos</span>
          <span className="pv1-stats__val" data-testid="ped-iris-criticos">
            {c.criticos}
          </span>
        </div>
        <div className="pv1-stats__item pv1-m--ambar">
          <span className="pv1-stats__rot">Alta</span>
          <span className="pv1-stats__val">{c.altas}</span>
        </div>
        <div className="pv1-stats__item pv1-m--ambar">
          <span className="pv1-stats__rot">Atenção</span>
          <span className="pv1-stats__val">{c.atencao}</span>
        </div>
        <div
          className="pv1-stats__item pv1-m--vermelho"
          title="Preço deste cliente × quantidade sugerida, só dos críticos"
        >
          <span className="pv1-stats__rot">Em risco</span>
          <span className="pv1-stats__val">{rc.em_risco_txt}</span>
        </div>
        <div className="pv1-stats__item pv1-m--teal">
          <span className="pv1-stats__rot">Produtos</span>
          <span className="pv1-stats__val">{c.produtos}</span>
        </div>
      </div>
      <p className="pv1-mute pv1-iris__info">
        {rc.total_pedidos} pedido(s) de venda (P/F) · produtos parados há {rc.limiares.atencao}+
        dias · crítico a partir de {rc.limiares.critica} dias
        {rc.truncado ? ` · mostrando os ${rc.limite} mais urgentes` : ""}
      </p>
      {rc.avisos.map((a) => (
        <p key={a} className="pv1-modal__aviso">
          {a}
        </p>
      ))}
      <div className="pv1-iris__grade">
        <DbGrid<LinhaRc>
          cols={cols}
          rows={rc.itens.map((i) => ({ ...i }))}
          rowKey={(r) => r.codigo}
          storageKey={chaveGrade("pedido-iris-recomprar")}
          rowHeight={30}
          headerClassName="fin-grade__cab"
          ariaLabel="Produtos para recomprar"
          emptyText={rc.vazio}
        />
      </div>
    </>
  );
}

function AbaMix({
  mix,
  msg,
  marcados,
  marcar,
}: {
  mix: SugestaoDeMix[] | null;
  msg: string;
  marcados: Record<string, string>;
  marcar: (c: string, q: string, on: boolean) => void;
}) {
  if (!mix) return <p className="pv1-vazio">{msg || "Carregando…"}</p>;
  const cols: DbGridCol<LinhaMix>[] = [
    {
      key: "qtd",
      label: "Qtd",
      w: 108,
      sortable: false,
      render: (r) => (
        <CaixaQtd codigo={r.codigo} padrao={r.quantidade} marcados={marcados} marcar={marcar} />
      ),
    },
    {
      key: "codigo",
      label: "Código",
      w: 104,
      render: (r) => <span className="ped-cod">{r.codigo}</span>,
    },
    { key: "nome", label: "Produto", w: 220, flex: true },
    { key: "selo", label: "Selo", w: 92 },
    {
      key: "resumo",
      label: "Carteira",
      w: 130,
      render: (r) => <span title={r.motivo}>{r.resumo}</span>,
    },
    {
      key: "preco_txt",
      label: "Preço",
      w: 96,
      align: "right",
      render: (r) => <span title={r.motivo_do_preco}>{r.preco_txt}</span>,
    },
  ];
  return (
    <>
      {msg && <p className="pv1-mute pv1-iris__info">{msg}</p>}
      <div className="pv1-iris__grade">
        <DbGrid<LinhaMix>
          cols={cols}
          rows={mix.map((m) => ({ ...m }))}
          rowKey={(r) => r.codigo}
          storageKey={chaveGrade("pedido-iris-mix")}
          rowHeight={30}
          headerClassName="fin-grade__cab"
          ariaLabel="Produtos para expandir o mix"
          emptyText={msg || "Sem sugestões."}
        />
      </div>
    </>
  );
}

function AbaAnalisa({
  an,
  carregando,
  erro,
  onAnalisar,
}: {
  an: AnaliseDoPainel | null;
  carregando: boolean;
  erro: string;
  onAnalisar: () => void;
}) {
  const [copiado, setCopiado] = React.useState(false);
  const n = an?.numeros;
  const a = an?.analise;
  return (
    <div className="pv1-iris__analisa" data-testid="ped-iris-analisa">
      <div className="pv1-iris__analisa-topo">
        <button
          type="button"
          className="fin-btn fin-btn--cheio"
          onClick={onAnalisar}
          disabled={carregando}
          data-testid="ped-iris-analisar"
        >
          <Sparkles size={14} aria-hidden />{" "}
          {carregando ? "Analisando…" : an ? "Analisar de novo" : "Analisar com IRIS"}
        </button>
        {erro && <span className="pv1-modal__erro">{erro}</span>}
        {an?.mensagem && <span className="pv1-modal__aviso">{an.mensagem}</span>}
      </div>
      {n && (
        <dl className="pv1-dados pv1-iris__numeros" data-testid="ped-iris-numeros">
          <div>
            <dt>Vendas 12 meses</dt>
            <dd>
              {n.faturamento_12m}
              {n.variacao_12m ? ` (${n.variacao_12m})` : ""}
            </dd>
          </div>
          <div>
            <dt>12 meses anteriores</dt>
            <dd>{n.faturamento_12m_anterior}</dd>
          </div>
          <div>
            <dt>Pedidos em 12 meses</dt>
            <dd>{n.pedidos_12m}</dd>
          </div>
          <div>
            <dt>Último pedido</dt>
            <dd>
              {n.ultimo_pedido ?? "—"}
              {n.dias_desde_o_ultimo_pedido != null
                ? ` (há ${n.dias_desde_o_ultimo_pedido} dias)`
                : ""}
            </dd>
          </div>
          <div>
            <dt>Parados ({n.dias_para_parado}+ dias)</dt>
            <dd>
              {n.produtos_parados} · críticos {n.criticos}
            </dd>
          </div>
          <div>
            <dt>Nunca comprados (tabela)</dt>
            <dd>{n.produtos_nunca_comprados}</dd>
          </div>
        </dl>
      )}
      {a && (
        <div className="pv1-iris__texto">
          <section>
            <h3>Raio-X do cliente</h3>
            <p>{a.raio_x}</p>
          </section>
          <section>
            <h3>Oportunidade principal</h3>
            <p>{a.oportunidade_principal}</p>
          </section>
          <section>
            <h3>Alertas</h3>
            <ul>
              {a.alertas.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {an.produtos_identificados.length > 0 && (
              <p className="pv1-mute">
                Produtos identificados:{" "}
                {an.produtos_identificados
                  .map((p) => `${p.codigo} (${p.dias_sem_compra}d)`)
                  .join(" · ")}
              </p>
            )}
          </section>
          <section>
            <h3>Argumentos de venda</h3>
            <ul>
              {a.argumentos.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
          <section>
            <h3>Frase de abertura</h3>
            <p className="pv1-iris__frase">
              «{a.frase_abertura}»{" "}
              <button
                type="button"
                className="fin-btn"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(a.frase_abertura)
                    .then(() => setCopiado(true))
                    .catch(() => setCopiado(false));
                }}
              >
                <Copy size={13} aria-hidden /> {copiado ? "Copiado!" : "Copiar"}
              </button>
            </p>
          </section>
        </div>
      )}
      {!an && !carregando && !erro && (
        <p className="pv1-mute">
          A IRIS lê os pedidos deste cliente nesta indústria (12 meses, parados, nunca comprados) e
          escreve o raio-x, os alertas, os argumentos e a frase de abertura — só com os números
          medidos.
        </p>
      )}
    </div>
  );
}
