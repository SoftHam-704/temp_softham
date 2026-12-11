import * as React from "react";
import {
  CheckCheck,
  FileSpreadsheet,
  FileUp,
  ListRestart,
  ShoppingCart,
  Trash2,
  Upload,
} from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinHero, FinRaiz, FinTitulo } from "@/components/mdi/fin/FinKit";
import { PedBusca, PedParte, PedSelect, type PedOpcaoBusca } from "@/components/mdi/ped/PedKit";
import { baixarExcel } from "@/components/mdi/fin/finExcel";
import { chaveGrade } from "@/lib/dbGridCore";
import { useMdi } from "@/lib/mdi";
import {
  buscarClientes,
  defaults,
  listarIndustrias,
  listarTabelas,
  type ClienteBusca,
  type IndustriaBusca,
} from "@/lib/pedido/api";
import {
  bloqueioDoRascunho,
  conferirImportacao,
  criarRascunhoDaImportacao,
  filtrarPrevia,
  mensagemDoImportar,
  ROTULO_DO_ESTADO,
  textoDoRepetido,
  type ChaveDoImportar,
  type EstadoDaLinha,
  type FiltroDaPrevia,
  type LinhaCasada,
  type ResultadoDoCasar,
} from "@/lib/pedido/importar";
import {
  ErroDeLeitura,
  lerArquivoDoImportar,
  lerColado,
  LIMITE_LINHAS_DO_IMPORTAR,
  type LeituraDoArquivo,
  type LinhaDoArquivo,
} from "@/lib/pedido/importarArquivo";
import { planilhaNaoEncontrados } from "@/lib/planilhas/importarExcel";
import { cnpjMask, TAM_EDITOR } from "./tema";
import "./pedidos-fin.css";
import "./importar-pedido.css";

/* ============================================================
   «IMPORTAR PARA O PEDIDO» (Onda R4 B2) — a janela do funil (plano `R4-PLANO.md` §2.3). O V1 tinha 4 modais DENTRO do
   editor (XMS colar colunas, TXT, XML, Magic: `V1f/modules/pedidos/pages/ImportModals.tsx`) casando no navegador; aqui a
   janela só LÊ o arquivo (leitores em `lib/pedido/importarArquivo.ts`) e MOSTRA o que o servidor decide
   (`POST /orders/importar/casar`): estado e motivo de cada linha, produto com código, preço do MOTOR, divergência com o
   preço do arquivo, repetidos marcados e os contadores. «Criar rascunho» chama `/orders/importar/rascunho` (idempotente
   pelo id gerado UMA vez por conferência) e abre o editor com ele, como o painel IRIS. Nenhuma conta aqui.
   ============================================================ */

export interface CtxImportarPedido {
  cliente?: number;
  industria?: number;
  tabela?: string;
  clienteNome?: string;
  industriaNome?: string;
  abrirEm?: number;
}

type Modo = "colar" | "arquivo";
interface Colado {
  codigos: string;
  descricoes: string;
  quantidades: string;
  precos: string;
}
const COLADO_VAZIO: Colado = { codigos: "", descricoes: "", quantidades: "", precos: "" };

const ctxDe = (c: unknown): CtxImportarPedido =>
  c && typeof c === "object" ? (c as CtxImportarPedido) : {};

const TOM: Record<EstadoDaLinha, string> = {
  casado: "teal",
  aproximado: "ambar",
  nao_encontrado: "vermelho",
  invalida: "vermelho",
};

const fmtInt = (n: number) => n.toLocaleString("pt-BR");

export function ImportarPedidoWindow({ ctx, winId }: { ctx?: unknown; winId?: string }) {
  const k0 = ctxDe(ctx);
  const { openWindow } = useMdi();

  /* ---------- cliente, indústria e tabela (os seletores do editor) ---------- */
  const [cliente, setCliente] = React.useState<{
    codigo: number;
    nome: string;
    sub: string;
  } | null>(
    k0.cliente
      ? { codigo: k0.cliente, nome: k0.clienteNome || `Cliente ${k0.cliente}`, sub: "" }
      : null,
  );
  const [industria, setIndustria] = React.useState<{ codigo: number; nome: string } | null>(
    k0.industria
      ? { codigo: k0.industria, nome: k0.industriaNome || `Indústria ${k0.industria}` }
      : null,
  );
  const [tabela, setTabela] = React.useState(k0.tabela ?? "");
  const [tabelas, setTabelas] = React.useState<string[]>([]);
  const [tabelaAviso, setTabelaAviso] = React.useState("");

  React.useEffect(() => {
    if (!industria) {
      setTabelas([]);
      return;
    }
    let vivo = true;
    listarTabelas(industria.codigo)
      .then((ts) => vivo && setTabelas(ts.map((t) => t.itab_tabela.trim())))
      .catch(() => vivo && setTabelas([]));
    return () => {
      vivo = false;
    };
  }, [industria]);

  /* a tabela do CLIENTE nesta indústria (os padrões do editor), quando o REP ainda não escolheu */
  const tabelaEscolhida = React.useRef(Boolean(k0.tabela));
  React.useEffect(() => {
    if (!cliente || !industria || tabelaEscolhida.current) return;
    let vivo = true;
    setTabelaAviso("");
    defaults(cliente.codigo, industria.codigo)
      .then((d) => {
        if (!vivo) return;
        const t = (d.ped_tabela ?? "").trim();
        if (t) setTabela(t);
        else setTabelaAviso("Este cliente não tem tabela nesta indústria: escolha uma.");
      })
      .catch((e) => vivo && setTabelaAviso(mensagemDoImportar(e)));
    return () => {
      vivo = false;
    };
  }, [cliente, industria]);

  /* o cliente escolhido (busca ou CNPJ da NF-e): a tabela volta a ser a dele nesta indústria */
  const escolherCliente = (c: ClienteBusca) => {
    tabelaEscolhida.current = false;
    setCliente({
      codigo: c.cli_codigo,
      nome: c.cli_nomred || c.cli_nome || String(c.cli_codigo),
      sub: [
        c.cli_cnpj ? cnpjMask(c.cli_cnpj) : "",
        [c.cli_cidade, c.cli_uf].filter(Boolean).join("/"),
      ]
        .filter(Boolean)
        .join(" · "),
    });
  };

  /* ---------- a entrada: colar colunas ou arquivo ---------- */
  const [modo, setModo] = React.useState<Modo>("colar");
  const [colado, setColado] = React.useState<Colado>(COLADO_VAZIO);
  const [arquivo, setArquivo] = React.useState<{ nome: string; leitura: LeituraDoArquivo } | null>(
    null,
  );
  const [lendo, setLendo] = React.useState(false);
  const [erroLeitura, setErroLeitura] = React.useState("");
  const [excluidas, setExcluidas] = React.useState<ReadonlySet<number>>(new Set());
  const [avisoCliente, setAvisoCliente] = React.useState("");

  const leitura: LeituraDoArquivo | null = React.useMemo(() => {
    if (modo === "arquivo") return arquivo?.leitura ?? null;
    const l = lerColado(colado);
    return l.linhas.length > 0 ? l : null;
  }, [modo, colado, arquivo]);
  const linhas: LinhaDoArquivo[] = React.useMemo(
    () => (leitura?.linhas ?? []).filter((l) => !excluidas.has(l.origem)),
    [leitura, excluidas],
  );
  const excedeLimite = linhas.length > LIMITE_LINHAS_DO_IMPORTAR;

  const inputArquivo = React.useRef<HTMLInputElement>(null);
  const abrirArquivo = async (f: File) => {
    setLendo(true);
    setErroLeitura("");
    setAvisoCliente("");
    try {
      const r = await lerArquivoDoImportar(f);
      setArquivo({ nome: f.name, leitura: r });
      setModo("arquivo");
      setExcluidas(new Set());
      /* NF-e: o destinatário identifica o cliente quando o REP ainda não escolheu (o FANIA do V1) — só com CNPJ idêntico */
      const doc = (r.nfe?.destinatario.documento ?? "").replace(/\D/g, "");
      if (!cliente && doc.length === 14) {
        const achados = await buscarClientes(doc).catch(() => [] as ClienteBusca[]);
        const iguais = achados.filter((c) => (c.cli_cnpj ?? "").replace(/\D/g, "") === doc);
        if (iguais.length === 1) {
          escolherCliente(iguais[0]!);
          setAvisoCliente("Cliente identificado pelo CNPJ do destinatário da nota.");
        } else
          setAvisoCliente(
            iguais.length === 0
              ? "O destinatário da nota não está na sua carteira: escolha o cliente."
              : "Há mais de um cliente com o CNPJ do destinatário: escolha o cliente.",
          );
      }
    } catch (e) {
      setErroLeitura(e instanceof ErroDeLeitura ? e.message : "Não foi possível ler este arquivo.");
    } finally {
      setLendo(false);
      if (inputArquivo.current) inputArquivo.current.value = "";
    }
  };

  /* ---------- prévia do servidor ---------- */
  const [resultado, setResultado] = React.useState<ResultadoDoCasar | null>(null);
  /* a foto das linhas que a prévia descreve (a posição `linha` do servidor indexa ESTA lista) */
  const [enviadas, setEnviadas] = React.useState<LinhaDoArquivo[]>([]);
  const [aceitos, setAceitos] = React.useState<ReadonlySet<number>>(new Set()); // por linha do ARQUIVO
  const [conferindo, setConferindo] = React.useState(false);
  const [erro, setErro] = React.useState("");
  const [filtro, setFiltro] = React.useState<FiltroDaPrevia>("todas");
  const [criando, setCriando] = React.useState(false);
  /* o rascunho que ESTA conferência gerou (o botão vira «Abrir rascunho»: nada de dois rascunhos da mesma prévia) */
  const [criado, setCriado] = React.useState<{ id: string; texto: string } | null>(null);
  const idDoRascunho = React.useRef<string | null>(null);
  const seq = React.useRef(0);

  const chave: ChaveDoImportar | null =
    cliente && industria && tabela
      ? { cliente: cliente.codigo, industria: industria.codigo, tabela }
      : null;

  /* qualquer mudança de contexto ou de entrada derruba a prévia (ela não descreve mais o que está na tela) */
  const limparPrevia = React.useCallback(() => {
    seq.current++;
    setResultado(null);
    setEnviadas([]);
    setAceitos(new Set());
    setFiltro("todas");
    setCriado(null);
    setErro("");
    idDoRascunho.current = null;
  }, []);
  const chaveTxt = chave ? `${chave.cliente}|${chave.industria}|${chave.tabela}` : "";
  React.useEffect(() => {
    limparPrevia();
  }, [chaveTxt, modo, colado, arquivo, limparPrevia]);
  React.useEffect(() => {
    setExcluidas(new Set()); // entrada nova = nenhuma linha excluída
  }, [colado, arquivo]);

  /** Devolve `false` quando o servidor recusou (a tela mantém a prévia anterior e mostra o motivo). */
  const conferir = async (
    ls: LinhaDoArquivo[],
    marcadas: ReadonlySet<number>,
  ): Promise<boolean> => {
    if (!chave || ls.length === 0 || ls.length > LIMITE_LINHAS_DO_IMPORTAR) return false;
    const minha = ++seq.current;
    setConferindo(true);
    setErro("");
    setCriado(null);
    const posicoes = ls.flatMap((l, i) => (marcadas.has(l.origem) ? [i + 1] : []));
    try {
      const r = await conferirImportacao(chave, ls, posicoes);
      if (minha !== seq.current) return true; // resposta velha: o REP mexeu depois
      setResultado(r);
      setEnviadas(ls);
      setAceitos(marcadas);
      idDoRascunho.current = crypto.randomUUID(); // UM id por conferência: o mesmo clique repetido = o mesmo rascunho
      return true;
    } catch (e) {
      if (minha === seq.current) setErro(mensagemDoImportar(e));
      return false;
    } finally {
      if (minha === seq.current) setConferindo(false);
    }
  };

  const origemDe = React.useCallback(
    (linha: number) => enviadas[linha - 1]?.origem ?? linha,
    [enviadas],
  );

  const alternarAceite = (l: LinhaCasada) => {
    if (l.estado !== "aproximado") return;
    const o = origemDe(l.linha);
    const n = new Set(aceitos);
    if (n.has(o)) n.delete(o);
    else n.add(o);
    /* a marca aparece na hora; a contagem e a consolidação chegam do servidor (recusou = a marca volta) */
    const antes = aceitos;
    setAceitos(n);
    void conferir(enviadas, n).then((ok) => {
      if (!ok) setAceitos(antes);
    });
  };
  const excluirLinha = (l: LinhaCasada) => {
    const o = origemDe(l.linha);
    const ex = new Set(excluidas);
    ex.add(o);
    setExcluidas(ex);
    const resto = enviadas.filter((x) => x.origem !== o);
    const marc = new Set([...aceitos].filter((x) => x !== o));
    if (resto.length === 0) limparPrevia();
    else void conferir(resto, marc);
  };

  const bloqueio = resultado ? bloqueioDoRascunho(resultado, origemDe) : null;
  const criarRascunho = async () => {
    if (!chave || !resultado || bloqueio || !idDoRascunho.current) return;
    setCriando(true);
    setErro("");
    const posicoes = enviadas.flatMap((l, i) => (aceitos.has(l.origem) ? [i + 1] : []));
    try {
      const r = await criarRascunhoDaImportacao(chave, enviadas, posicoes, idDoRascunho.current);
      openWindow("pedido-editor", { size: TAM_EDITOR, ctx: { rascunhoId: r.rascunho.id } });
      setCriado({
        id: r.rascunho.id,
        texto:
          `Rascunho criado com ${fmtInt(r.resumo.itens)} produto(s) e aberto no editor.` +
          (r.fora.length > 0
            ? ` ${fmtInt(r.fora.length)} linha(s) não encontrada(s) ficaram fora: baixe a lista para tratar.`
            : ""),
      });
      if (r.fora.length > 0) setFiltro("nao_encontrado");
    } catch (e) {
      setErro(mensagemDoImportar(e));
    } finally {
      setCriando(false);
    }
  };

  const baixarNaoEncontrados = () => {
    if (!resultado) return;
    const fora = resultado.linhas.filter((l) => l.estado === "nao_encontrado");
    const topo = [
      `${cliente?.nome ?? ""} · ${industria?.nome ?? ""} · tabela ${tabela}`,
      `Não encontrados na importação${arquivo && modo === "arquivo" ? ` de ${arquivo.nome}` : ""}`,
    ];
    void baixarExcel(
      `nao_encontrados_${cliente?.codigo ?? ""}_${industria?.codigo ?? ""}.xlsx`,
      planilhaNaoEncontrados(fora, enviadas, topo),
    );
  };

  const r = resultado;
  const titulo = cliente
    ? `Importar para o *pedido* · ${cliente.nome}`
    : "Importar para o *pedido*";
  return (
    <FinRaiz
      className="fin-janela ped-raiz pv1 pv1-imp"
      data-testid="ped-imp-janela"
      data-win={winId}
    >
      <FinHero compacto>
        <div className="pv1-lista__heroi">
          <FinTitulo as="h1" teal texto={titulo} className="text-[20px]" />
          <span className="pv1-mute pv1-imp__limite">
            Até {fmtInt(LIMITE_LINHAS_DO_IMPORTAR)} linhas por importação · o preço é sempre o da
            política do cliente
          </span>
        </div>
      </FinHero>

      <div className="pv1-imp__contexto fin-barra">
        <SeletorCliente
          cliente={cliente}
          onEscolher={escolherCliente}
          onTrocar={() => setCliente(null)}
        />
        <SeletorIndustria
          industria={industria}
          onEscolher={(i) => {
            tabelaEscolhida.current = false;
            setTabela("");
            setIndustria({
              codigo: i.for_codigo,
              nome: i.for_nomered || i.for_nome || String(i.for_codigo),
            });
          }}
          onTrocar={() => setIndustria(null)}
        />
        <div className="pv1-imp__tabela">
          <PedSelect
            rotulo="Tabela"
            valor={tabela}
            aria="Tabela de preços"
            desabilitado={!industria || tabelas.length === 0}
            opcoes={[
              ...(tabela && !tabelas.includes(tabela) ? [{ value: tabela, label: tabela }] : []),
              ...(tabela ? [] : [{ value: "", label: "—" }]),
              ...tabelas.map((t) => ({ value: t, label: t })),
            ]}
            onMudar={(v) => {
              tabelaEscolhida.current = true;
              setTabela(v);
            }}
          />
        </div>
        <div className="pv1-abas pv1-imp__modos" role="tablist" aria-label="De onde vêm as linhas">
          <button
            type="button"
            role="tab"
            aria-selected={modo === "colar"}
            className={`pv1-aba ${modo === "colar" ? "pv1-aba--on" : ""}`}
            data-testid="ped-imp-modo-colar"
            onClick={() => setModo("colar")}
          >
            Colar colunas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={modo === "arquivo"}
            className={`pv1-aba ${modo === "arquivo" ? "pv1-aba--on" : ""}`}
            data-testid="ped-imp-modo-arquivo"
            onClick={() => (arquivo ? setModo("arquivo") : inputArquivo.current?.click())}
          >
            Arquivo (TXT, CSV, XLSX, XML)
          </button>
          <input
            ref={inputArquivo}
            type="file"
            hidden
            accept=".txt,.csv,.tsv,.xlsx,.xml"
            data-testid="ped-imp-arquivo"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void abrirArquivo(f);
            }}
          />
        </div>
      </div>
      {(tabelaAviso || avisoCliente) && (
        <p className="pv1-imp__nota" role="status">
          {[avisoCliente, tabelaAviso].filter(Boolean).join(" ")}
        </p>
      )}

      <div className="pv1-imp__corpo">
        {r ? (
          <Previa
            r={r}
            enviadas={enviadas}
            filtro={filtro}
            setFiltro={setFiltro}
            aceitos={aceitos}
            origemDe={origemDe}
            conferindo={conferindo}
            onAceitar={alternarAceite}
            onExcluir={excluirLinha}
          />
        ) : modo === "colar" ? (
          <Colagem colado={colado} setColado={setColado} />
        ) : (
          <ResumoDoArquivo
            arquivo={arquivo}
            linhas={linhas.length}
            excluidas={excluidas.size}
            lendo={lendo}
            onTrocar={() => inputArquivo.current?.click()}
            onSoltar={(f) => void abrirArquivo(f)}
          />
        )}
      </div>

      <footer className="pv1-imp__rodape">
        <div className="pv1-imp__msgs">
          {erroLeitura && (
            <span className="pv1-modal__erro" role="alert" data-testid="ped-imp-erro-leitura">
              {erroLeitura}
            </span>
          )}
          {erro && (
            <span className="pv1-modal__erro" role="alert" data-testid="ped-imp-erro">
              {erro}
            </span>
          )}
          {excedeLimite && (
            <span className="pv1-modal__erro" role="alert" data-testid="ped-imp-limite">
              {fmtInt(linhas.length)} linhas: o limite é {fmtInt(LIMITE_LINHAS_DO_IMPORTAR)} por
              importação (o maior pedido medido tem 975). Divida o arquivo.
            </span>
          )}
          {!erro && r && bloqueio && (
            <span className="pv1-imp__bloqueio" data-testid="ped-imp-bloqueio">
              {bloqueio}
            </span>
          )}
          {criado && (
            <span className="pv1-imp__ok" role="status" data-testid="ped-imp-criado">
              {criado.texto}
            </span>
          )}
          {!r && !erro && !erroLeitura && !excedeLimite && (
            <span className="pv1-mute">
              {!chave
                ? "Escolha o cliente, a indústria e a tabela."
                : linhas.length === 0
                  ? "Cole as colunas ou abra um arquivo."
                  : `${fmtInt(linhas.length)} linha(s) prontas para conferir.`}
            </span>
          )}
        </div>
        {r && (
          <>
            <button
              type="button"
              className="fin-btn"
              data-testid="ped-imp-editar"
              title="Volta para as linhas coladas ou o arquivo (a prévia some)"
              onClick={limparPrevia}
            >
              <ListRestart size={14} aria-hidden /> Editar linhas
            </button>
            <button
              type="button"
              className="fin-btn"
              data-testid="ped-imp-excel"
              disabled={r.resumo.nao_encontrados === 0}
              title="A lista das linhas não encontradas, com o motivo, para tratar fora"
              onClick={baixarNaoEncontrados}
            >
              <FileSpreadsheet size={14} aria-hidden /> Baixar não encontrados
            </button>
          </>
        )}
        {!r && (
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            data-testid="ped-imp-conferir"
            disabled={!chave || linhas.length === 0 || excedeLimite || conferindo || lendo}
            onClick={() => void conferir(linhas, new Set())}
          >
            <CheckCheck size={14} aria-hidden /> {conferindo ? "Conferindo…" : "Conferir"}
          </button>
        )}
        {r && criado && (
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            data-testid="ped-imp-abrir"
            title="Abre de novo o rascunho criado por esta conferência"
            onClick={() =>
              openWindow("pedido-editor", { size: TAM_EDITOR, ctx: { rascunhoId: criado.id } })
            }
          >
            <ShoppingCart size={14} aria-hidden /> Abrir rascunho
          </button>
        )}
        {r && !criado && (
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            data-testid="ped-imp-criar"
            disabled={Boolean(bloqueio) || criando || conferindo}
            title={
              bloqueio ??
              "Cria um rascunho com os produtos casados e os aproximados aceitos, e o abre no editor"
            }
            onClick={() => void criarRascunho()}
          >
            <ShoppingCart size={14} aria-hidden />
            {criando ? "Criando…" : `Criar rascunho com ${fmtInt(r.resumo.itens)} produto(s)`}
          </button>
        )}
      </footer>
    </FinRaiz>
  );
}

/* ================================ seletores ================================ */

function SeletorCliente({
  cliente,
  onEscolher,
  onTrocar,
}: {
  cliente: { codigo: number; nome: string; sub: string } | null;
  onEscolher: (c: ClienteBusca) => void;
  onTrocar: () => void;
}) {
  const [texto, setTexto] = React.useState("");
  const [opcoes, setOpcoes] = React.useState<(PedOpcaoBusca & { c: ClienteBusca })[]>([]);
  const [busca, setBusca] = React.useState(false);
  React.useEffect(() => {
    if (texto.trim().length < 2) {
      setOpcoes([]);
      return;
    }
    let vivo = true;
    setBusca(true);
    const t = window.setTimeout(() => {
      buscarClientes(texto.trim())
        .then(
          (lista) =>
            vivo &&
            setOpcoes(
              lista.map((c) => ({
                chave: String(c.cli_codigo),
                principal: c.cli_nomred || c.cli_nome || String(c.cli_codigo),
                apoio: [
                  c.cli_cnpj ? cnpjMask(c.cli_cnpj) : "",
                  [c.cli_cidade, c.cli_uf].filter(Boolean).join("/"),
                ]
                  .filter(Boolean)
                  .join(" · "),
                c,
              })),
            ),
        )
        .catch(() => vivo && setOpcoes([]))
        .finally(() => vivo && setBusca(false));
    }, 250);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [texto]);
  if (cliente) {
    return (
      <button
        type="button"
        className="ped-parte__troca pv1-imp__parte"
        title="Clique para trocar o cliente"
        onClick={onTrocar}
        data-testid="ped-imp-cliente"
      >
        <PedParte rotulo="Cliente" nome={cliente.nome}>
          <span>{cliente.sub || `código ${cliente.codigo}`}</span>
        </PedParte>
      </button>
    );
  }
  return (
    <div className="pv1-imp__parte">
      <PedBusca
        rotulo="Cliente"
        texto={texto}
        opcoes={opcoes}
        carregando={busca}
        placeholder="Nome, CNPJ ou código"
        aria="Buscar cliente"
        onTexto={setTexto}
        onEscolher={(o) => {
          onEscolher((o as PedOpcaoBusca & { c: ClienteBusca }).c);
          setTexto("");
        }}
      />
    </div>
  );
}

function SeletorIndustria({
  industria,
  onEscolher,
  onTrocar,
}: {
  industria: { codigo: number; nome: string } | null;
  onEscolher: (i: IndustriaBusca) => void;
  onTrocar: () => void;
}) {
  const [texto, setTexto] = React.useState("");
  const [todas, setTodas] = React.useState<IndustriaBusca[]>([]);
  React.useEffect(() => {
    let vivo = true;
    listarIndustrias()
      .then((l) => vivo && setTodas(l))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  const opcoes = React.useMemo(() => {
    const q = texto.trim().toLowerCase();
    return todas
      .filter(
        (i) =>
          !q ||
          (i.for_nomered ?? "").toLowerCase().includes(q) ||
          (i.for_nome ?? "").toLowerCase().includes(q) ||
          String(i.for_codigo) === q,
      )
      .slice(0, 8)
      .map((i) => ({
        chave: String(i.for_codigo),
        principal: i.for_nomered || i.for_nome || String(i.for_codigo),
        apoio: i.for_nome && i.for_nome !== i.for_nomered ? i.for_nome : `código ${i.for_codigo}`,
        i,
      }));
  }, [todas, texto]);
  if (industria) {
    return (
      <button
        type="button"
        className="ped-parte__troca pv1-imp__parte"
        title="Clique para trocar a indústria"
        onClick={onTrocar}
        data-testid="ped-imp-industria"
      >
        <PedParte rotulo="Indústria" nome={industria.nome}>
          <span className="ped-cod">{`cód. ${industria.codigo}`}</span>
        </PedParte>
      </button>
    );
  }
  return (
    <div className="pv1-imp__parte">
      <PedBusca
        rotulo="Indústria"
        texto={texto}
        opcoes={opcoes}
        placeholder="Nome ou código"
        aria="Buscar indústria"
        onTexto={setTexto}
        onEscolher={(o) => {
          onEscolher((o as PedOpcaoBusca & { i: IndustriaBusca }).i);
          setTexto("");
        }}
      />
    </div>
  );
}

/* ================================ entrada ================================ */

const COLUNAS_COLADAS: { campo: keyof Colado; rotulo: string; dica: string }[] = [
  { campo: "codigos", rotulo: "Código", dica: "um por linha (ou o bloco da planilha)" },
  { campo: "descricoes", rotulo: "Descrição", dica: "opcional" },
  { campo: "quantidades", rotulo: "Quantidade", dica: "1000 para mil · 1,5 para um e meio" },
  { campo: "precos", rotulo: "Preço", dica: "opcional: só para conferir" },
];

/** «Colar colunas» (o XMS do V1): quatro caixas alinhadas pela linha, rolando juntas. */
function Colagem({ colado, setColado }: { colado: Colado; setColado: (c: Colado) => void }) {
  const caixas = React.useRef<(HTMLTextAreaElement | null)[]>([]);
  const rolar = (i: number) => {
    const top = caixas.current[i]?.scrollTop ?? 0;
    caixas.current.forEach((c, j) => {
      if (c && j !== i && c.scrollTop !== top) c.scrollTop = top;
    });
  };
  const contar = (t: string) => t.split("\n").filter((l) => l.trim() !== "").length;
  return (
    <div className="pv1-imp__colagem" data-testid="ped-imp-colagem">
      {COLUNAS_COLADAS.map((c, i) => (
        <label key={c.campo} className={`pv1-imp__coluna pv1-imp__coluna--${c.campo}`}>
          <span className="pv1-imp__coluna-cab">
            <b>{c.rotulo}</b>
            <span className="pv1-mute">
              {contar(colado[c.campo]) > 0 ? `${fmtInt(contar(colado[c.campo]))} linha(s)` : c.dica}
            </span>
          </span>
          <textarea
            ref={(el) => {
              caixas.current[i] = el;
            }}
            className="pv1-imp__caixa"
            wrap="off"
            spellCheck={false}
            value={colado[c.campo]}
            aria-label={`Colar ${c.rotulo.toLowerCase()}`}
            data-testid={`ped-imp-colar-${c.campo}`}
            onScroll={() => rolar(i)}
            onChange={(e) => setColado({ ...colado, [c.campo]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}

function ResumoDoArquivo({
  arquivo,
  linhas,
  excluidas,
  lendo,
  onTrocar,
  onSoltar,
}: {
  arquivo: { nome: string; leitura: LeituraDoArquivo } | null;
  linhas: number;
  excluidas: number;
  lendo: boolean;
  onTrocar: () => void;
  onSoltar: (f: File) => void;
}) {
  const l = arquivo?.leitura;
  return (
    <div
      className="pv1-imp__arquivo"
      data-testid="ped-imp-resumo-arquivo"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files?.[0];
        if (f) onSoltar(f);
      }}
    >
      {lendo ? (
        <p className="pv1-vazio">Lendo o arquivo…</p>
      ) : !arquivo || !l ? (
        <div className="pv1-vazio">
          <Upload size={22} aria-hidden />
          <span>
            Solte aqui um .txt, .csv, .xlsx ou o .xml da NF-e — ou clique em «Abrir arquivo».
          </span>
          <button type="button" className="fin-btn" onClick={onTrocar}>
            <FileUp size={14} aria-hidden /> Abrir arquivo
          </button>
        </div>
      ) : (
        <dl className="pv1-dados pv1-imp__dados">
          <div>
            <dt>Arquivo</dt>
            <dd className="pv1-imp__nome" title={arquivo.nome}>
              {arquivo.nome}
            </dd>
          </div>
          <div>
            <dt>Linhas de produto</dt>
            <dd data-testid="ped-imp-linhas-lidas">
              {fmtInt(linhas)}
              {excluidas > 0 ? ` (${fmtInt(excluidas)} excluída(s))` : ""}
            </dd>
          </div>
          <div className="pv1-imp__dados-largo">
            <dt>Colunas lidas</dt>
            <dd>{l.colunas}</dd>
          </div>
          {l.nfe && (
            <div className="pv1-imp__dados-largo">
              <dt>NF-e {l.nfe.numero}</dt>
              <dd>
                de {l.nfe.emitente.nome || "—"} ({cnpjMask(l.nfe.emitente.documento)}) para{" "}
                {l.nfe.destinatario.nome || "—"} ({cnpjMask(l.nfe.destinatario.documento)})
              </dd>
            </div>
          )}
          {l.avisos.map((a) => (
            <p key={a} className="pv1-imp__nota pv1-imp__dados-largo">
              {a}
            </p>
          ))}
          <div className="pv1-imp__dados-largo">
            <button type="button" className="fin-btn" onClick={onTrocar}>
              <FileUp size={14} aria-hidden /> Trocar arquivo
            </button>
          </div>
        </dl>
      )}
    </div>
  );
}

/* ================================ prévia ================================ */

type LinhaGrade = LinhaCasada & { origem: number; doArquivo: string; qtd: string } & Record<
    string,
    unknown
  >;

const FILTROS: {
  f: FiltroDaPrevia;
  rot: string;
  tom: string;
  chave: keyof ResultadoDoCasar["resumo"];
}[] = [
  { f: "casado", rot: "Casadas", tom: "teal", chave: "casados" },
  { f: "aproximado", rot: "Aproximadas", tom: "ambar", chave: "aproximados" },
  { f: "nao_encontrado", rot: "Não encontradas", tom: "vermelho", chave: "nao_encontrados" },
  { f: "invalida", rot: "Inválidas", tom: "vermelho", chave: "invalidas" },
  { f: "todas", rot: "Total de linhas", tom: "neutro", chave: "linhas" },
];

function Previa({
  r,
  enviadas,
  filtro,
  setFiltro,
  aceitos,
  origemDe,
  conferindo,
  onAceitar,
  onExcluir,
}: {
  r: ResultadoDoCasar;
  enviadas: LinhaDoArquivo[];
  filtro: FiltroDaPrevia;
  setFiltro: (f: FiltroDaPrevia) => void;
  aceitos: ReadonlySet<number>;
  origemDe: (linha: number) => number;
  conferindo: boolean;
  onAceitar: (l: LinhaCasada) => void;
  onExcluir: (l: LinhaCasada) => void;
}) {
  const rows: LinhaGrade[] = filtrarPrevia(r.linhas, filtro).map((l) => {
    const o = enviadas[l.linha - 1];
    const q = o?.quantidade;
    return {
      ...l,
      origem: o?.origem ?? l.linha,
      doArquivo: [l.codigo ?? "", l.descricao ?? ""].filter(Boolean).join(" · "),
      qtd: l.quantidade_txt ?? (q === null || q === undefined ? "" : String(q)),
    };
  });
  const cols: DbGridCol<LinhaGrade>[] = [
    { key: "origem", label: "Linha", w: 64, align: "right" },
    {
      key: "doArquivo",
      label: "No arquivo",
      w: 160,
      render: (x) => <span title={x.doArquivo}>{x.doArquivo || "—"}</span>,
    },
    { key: "qtd", label: "Qtd", w: 64, align: "right" },
    {
      key: "estado",
      label: "Situação",
      w: 124,
      render: (x) => (
        <span className={`pv1-selo pv1-selo--${TOM[x.estado]}`} data-estado={x.estado}>
          {ROTULO_DO_ESTADO[x.estado]}
        </span>
      ),
    },
    {
      key: "aceito",
      label: "Aceitar",
      w: 92,
      sortable: false,
      render: (x) =>
        x.estado === "aproximado" ? (
          <label className="pv1-imp__aceitar" onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={aceitos.has(x.origem)}
              disabled={conferindo}
              aria-label={`Aceitar a linha ${x.origem} (${x.produto?.codigo ?? ""})`}
              data-testid="ped-imp-aceitar"
              onChange={() => onAceitar(x)}
            />
            aceitar
          </label>
        ) : null,
    },
    {
      key: "produto",
      label: "Produto (código)",
      w: 210,
      flex: true,
      sortVal: (x) => x.produto?.codigo ?? "",
      render: (x) =>
        x.produto ? (
          <span className="pv1-imp__produto" title={`${x.produto.codigo} ${x.produto.nome ?? ""}`}>
            <span className="ped-cod">{x.produto.codigo}</span> {x.produto.nome ?? ""}
          </span>
        ) : (
          <span className="pv1-mute">—</span>
        ),
    },
    {
      key: "motivo",
      label: "Regra / motivo",
      w: 220,
      sortVal: (x) => x.motivo ?? x.regra_txt ?? "",
      render: (x) => {
        const rep = textoDoRepetido(x, r.itens, r.regra_do_repetido, origemDe);
        const t = [x.motivo ?? x.regra_txt ?? "", rep].filter(Boolean).join(" · ");
        return (
          <span
            className={rep ? "pv1-v--ambar" : ""}
            title={t}
            data-repetido={rep ? "sim" : undefined}
          >
            {t}
          </span>
        );
      },
    },
    { key: "preco_txt", label: "Preço", w: 96, align: "right" },
    {
      key: "preco_arquivo_txt",
      label: "Arquivo diz",
      w: 108,
      align: "right",
      render: (x) =>
        x.preco_arquivo_txt ? (
          <span
            className={x.preco_diverge ? "pv1-v--ambar pv1-imp__diverge" : "pv1-mute"}
            title={
              x.preco_diverge
                ? `O arquivo diz ${x.preco_arquivo_txt}; a política dá ${x.preco_txt ?? "—"}. Vale a política.`
                : "Igual ao preço da política"
            }
          >
            {x.preco_arquivo_txt}
          </span>
        ) : null,
    },
    {
      key: "excluir",
      label: "",
      w: 40,
      sortable: false,
      render: (x) => (
        <button
          type="button"
          className="pv1-icone"
          aria-label={`Excluir a linha ${x.origem} da importação`}
          title="Excluir esta linha da importação (ex.: cabeçalho, linha errada)"
          disabled={conferindo}
          onClick={(e) => {
            e.stopPropagation();
            onExcluir(x);
          }}
        >
          <Trash2 size={13} aria-hidden />
        </button>
      ),
    },
  ];
  return (
    <>
      <div className="pv1-stats pv1-imp__kpis" aria-label="Resumo da conferência">
        {FILTROS.map((x) => (
          <button
            key={x.f}
            type="button"
            className={`pv1-stats__item pv1-m--${x.tom} pv1-imp__kpi ${filtro === x.f ? "pv1-imp__kpi--on" : ""}`}
            aria-pressed={filtro === x.f}
            data-testid={`ped-imp-kpi-${x.f}`}
            onClick={() => setFiltro(filtro === x.f ? "todas" : x.f)}
          >
            <span className="pv1-stats__rot">{x.rot}</span>
            <span className="pv1-stats__val">
              {fmtInt(r.resumo[x.chave])}
              {x.f === "aproximado" && r.resumo.aproximados > 0 ? (
                <span className="pv1-imp__sub"> · {fmtInt(r.resumo.aceitos)} aceita(s)</span>
              ) : null}
            </span>
          </button>
        ))}
        <div
          className="pv1-stats__item pv1-m--teal"
          title="Produtos que entram no rascunho (repetidos consolidados)"
        >
          <span className="pv1-stats__rot">Entram no rascunho</span>
          <span className="pv1-stats__val" data-testid="ped-imp-itens">
            {fmtInt(r.resumo.itens)}
          </span>
        </div>
      </div>
      <p className="pv1-mute pv1-imp__info">
        Tabela {r.tabela}
        {r.resumo.repetidos > 0
          ? ` · ${fmtInt(r.resumo.repetidos)} linha(s) repetida(s): ${r.regra_do_repetido}`
          : ""}
        {r.resumo.aproximados > 0 ? " · aproximado só entra com «aceitar» marcado" : ""}
        {conferindo ? " · conferindo…" : ""}
      </p>
      <div className="pv1-imp__grade">
        <DbGrid<LinhaGrade>
          cols={cols}
          rows={rows}
          rowKey={(x) => String(x.linha)}
          storageKey={chaveGrade("pedido-importar")}
          rowHeight={30}
          headerClassName="fin-grade__cab"
          ariaLabel="Prévia da importação"
          emptyText="Nenhuma linha nesta situação."
          rowClassName={(x) => `pv1-imp__linha--${x.estado}`}
        />
      </div>
    </>
  );
}
