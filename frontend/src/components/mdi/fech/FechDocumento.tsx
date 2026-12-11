import * as React from "react";
import { ArrowRight, ExternalLink, Lock } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import type {
  AcaoDoDia,
  AcaoDoVendedor,
  BlocoDoVendedor,
  CabecaDaLista,
  CartaoDoRetrato,
  ComoAcharNoRepOne,
  DestinoNoDocumento,
  DocumentoDoFechamento,
  PorVendedorDoc,
  QuantoVale as QuantoValeDoc,
  SecaoDoDocumento,
  Trecho,
} from "@/lib/fechamentoDocumento";
import {
  FechAbas,
  FechCliente,
  FechGrade,
  FechPainel,
  FechRotulo,
  FechSegmento,
  FechSelo,
  FechTelefone,
  FechTrechos,
  type AbaDoFechamento,
} from "./FechKit";
import {
  COLS_ABAIXO_CLIENTES,
  COLS_ABAIXO_INDUSTRIAS,
  COLS_AMPLIAR,
  COLS_CONVERTER,
  COLS_FALTOU_LOJA,
  COLS_FALTOU_REDE,
  COLS_FIEIS,
  COLS_RECOMPRA,
  chaves,
  colsPorIndustria,
  colsPorVendedor,
} from "./FechColunas";
import { fmtData, fmtMoeda, fmtMoedaCurta, fmtValor } from "./fechFormato";

/* ============================================================
   As SEÇÕES do documento «Plano de fechamento» (F9b-casca) — componentes de APRESENTAÇÃO PUROS:
   recebem o contrato pronto (lib/fechamentoDocumento.ts; o adaptador lib/fechamentoAdaptador.ts converte o plano do
   servidor nele), não buscam dado e não fazem conta.
   O único estado é de tela (aba aberta, rede×loja, vendedor escolhido, a âncora de uma ação).
   F9b-ligação (28/11/2026): âncoras («Abrir» leva à aba E às linhas da ação), uma aba extra da janela («Visão geral»,
   a fila única), a coluna Vendedor só para o gestor e o documento inteiro em sequência para a impressão.
   F9c (29/11/2026): o título da ação em negrito (do servidor), grades com linha de 2 linhas (identificador quebra, nada
   cortado) e a seção «Como achar isso no RepOne» (aba «No RepOne»): cada atalho abre a janela certa ou a aba do plano.
   ============================================================ */

/* ── Retrato ── */

/** Os 5 cartões do retrato. O sinal (borda e cor do número) vem do servidor; o rótulo diz o que é. */
export function CartoesDoRetrato({ cartoes }: { cartoes: CartaoDoRetrato[] }) {
  return (
    <div className="fech-cartoes" role="list" aria-label="Retrato do mês">
      {cartoes.map((c) => (
        <div
          key={c.id}
          role="listitem"
          className={`fin-card fech-cartao${c.sinal !== "neutro" ? ` fech-cartao--${c.sinal}` : ""}`}
          data-sinal={c.sinal}
          data-cartao={c.id}
        >
          <div className="fech-cartao__rotulo">{c.rotulo}</div>
          {/* o número já escrito pelo servidor, quando vem; senão, o Intl formata o número do servidor */}
          <b className="fech-cartao__valor">{c.destaque ?? fmtValor(c.valor)}</b>
          <div className="fech-cartao__detalhe">{c.detalhe}</div>
        </div>
      ))}
    </div>
  );
}

/** «O que o retrato diz.» — um parágrafo, em trechos. */
export function LeituraDoRetrato({
  trechos,
  lide = "O que o retrato diz.",
}: {
  trechos: Trecho[];
  lide?: string;
}) {
  return (
    <div className="fin-card fech-caixa">
      <p className="fech-leitura">
        <span className="fech-leitura__lide">{lide}</span> <FechTrechos trechos={trechos} />
      </p>
    </div>
  );
}

/** O destino de uma ação: a âncora do servidor, ou só a seção (prévia). */
const destinoDe = (a: AcaoDoDia): DestinoNoDocumento | null =>
  a.destino ?? (a.lista ? { secao: a.lista, chaves: [] } : null);

/** Painel petróleo «O que fazer amanhã cedo»: as ações em frases; cada uma pode abrir a lista (e as linhas) dela. */
export function PainelOQueFazer({
  titulo,
  acoes,
  onIr,
}: {
  titulo: string;
  acoes: AcaoDoDia[];
  onIr?: (d: DestinoNoDocumento) => void;
}) {
  return (
    <section className="fech-agora" aria-labelledby="fech-agora-titulo">
      <h2 id="fech-agora-titulo" className="fech-agora__titulo">
        {titulo}
      </h2>
      <ol className="fech-agora__lista">
        {acoes.map((a, i) => {
          const d = destinoDe(a);
          return (
            <li key={i} className="fech-agora__item" data-acao-do-dia={i + 1}>
              <span className="fech-agora__num" aria-hidden>
                {i + 1}
              </span>
              <span className="fech-agora__texto">
                {a.titulo && (
                  <>
                    <b>{a.titulo}</b>{" "}
                  </>
                )}
                {a.texto}
              </span>
              {d && onIr ? (
                <button
                  type="button"
                  className="fech-agora__ir"
                  data-ir={d.secao}
                  onClick={() => onIr(d)}
                  aria-label={`Abrir a lista da ação ${i + 1}`}
                >
                  Abrir <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** «Quanto vale de verdade»: os números com a nota ao lado + a leitura honesta. F10: no cartão de PAPEL branco do
 *  Financeiro (`fin-papel`, o contraste do «Saldo previsto») — é o dinheiro que fecha o mês. */
export function QuantoVale({ dados }: { dados: QuantoValeDoc }) {
  return (
    <div className="fin-card fin-papel fech-caixa">
      <dl className="fech-valor">
        {dados.linhas.map((l) => (
          <div key={l.id} className="fech-valor__linha" data-valor={l.id}>
            <dt>{l.rotulo}</dt>
            <dd className={`fech-valor__num${l.destaque ? " fech-valor__num--destaque" : ""}`}>
              {fmtMoeda(l.valor)}
            </dd>
            <dd className="fech-valor__nota">{l.nota}</dd>
          </div>
        ))}
      </dl>
      {dados.leitura.length > 0 && (
        <p className="fech-nota" style={{ marginTop: 8 }}>
          <b>Leitura honesta:</b> <FechTrechos trechos={dados.leitura} />
        </p>
      )}
    </div>
  );
}

/* ── Listas ── */

/** Título + nota de regra/taxa de uma lista (como no documento). */
export function CabecaDaListaView({ cabeca }: { cabeca: CabecaDaLista }) {
  return (
    <header>
      <h2 className="fech-h2">
        {cabeca.numero ? `${cabeca.numero}. ` : ""}
        {cabeca.titulo}
      </h2>
      <p className="fech-nota" style={{ marginTop: 4 }}>
        <FechTrechos trechos={cabeca.nota} />
      </p>
      {cabeca.recorte && <div className="fech-recorte">{cabeca.recorte}</div>}
    </header>
  );
}

/** F9c: a linha da grade tem altura para DUAS linhas de texto (13px × 1,45 = 18,85px cada, mais o respiro): o
 *  identificador que não cabe numa linha quebra em vez de levar reticências. */
const ALTURA_DE_DUAS_LINHAS = 44;
/** F9c: o «Ampliar» mostra até 5 produtos em selos (22px + 4px de vão): três fileiras, mais o respiro. */
const ALTURA_DO_AMPLIAR = 3 * 26 + 8;

/** Uma tabela de trabalho: a DbGrid com a pele da grade do Financeiro. Colunas configuráveis (FechColunas.tsx).
 *  `ancora` = as chaves (do servidor) das linhas que uma ação apontou: ficam marcadas e a grade rola até a primeira. */
export function TabelaDaLista<T extends Record<string, unknown>>({
  modulo,
  cols,
  rows,
  rowKey,
  ariaLabel,
  teto,
  rowHeight = ALTURA_DE_DUAS_LINHAS,
  vazio = "Nada nesta lista agora.",
  ancora,
  chaveDaAncora,
}: {
  /** parte da chave de larguras: dbgrid:fechamento-doc-<modulo>:v1 */
  modulo: string;
  cols: DbGridCol<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  ariaLabel: string;
  teto?: boolean;
  rowHeight?: number;
  vazio?: string;
  ancora?: string[];
  /** a chave do servidor de uma linha (padrão: a própria rowKey) */
  chaveDaAncora?: (r: T) => string | undefined;
}) {
  const marcadas = ancora && ancora.length > 0 ? new Set(ancora) : null;
  const daAncora = chaveDaAncora ?? rowKey;
  const primeira = marcadas ? rows.find((r) => marcadas.has(daAncora(r) ?? "")) : undefined;
  return (
    <FechGrade teto={teto} data-grade={modulo}>
      <DbGrid<T>
        cols={cols}
        rows={rows}
        rowKey={rowKey}
        storageKey={chaveGrade("fechamento-doc-" + modulo)}
        rowHeight={rowHeight}
        ariaLabel={ariaLabel}
        headerClassName="fech-grade__cab"
        footerClassName="fech-grade__rod"
        emptyText={vazio}
        {...(marcadas
          ? {
              selectedKey: primeira ? rowKey(primeira) : null,
              rolarParaSelecionada: true,
              rowClassName: (r: T) => (marcadas.has(daAncora(r) ?? "") ? "fech-linha--ancora" : ""),
            }
          : {})}
      />
    </FechGrade>
  );
}

/* ── Por vendedor ── */

const chaveDoBloco = (b: BlocoDoVendedor) =>
  b.chave ?? (b.vendedor.id == null ? "sem-dono" : String(b.vendedor.id));

/** As ações de UM vendedor (cartões), com o cabeçalho dele. Usado na aba e na folha impressa. */
export function AcoesDoBloco({ bloco, nota }: { bloco: BlocoDoVendedor; nota?: Trecho[] }) {
  return (
    <div className="fech-bloco" aria-live="polite" data-bloco={chaveDoBloco(bloco)}>
      <header>
        <h3 className="fech-h3">
          {bloco.titulo ??
            `${bloco.vendedor.nome} — ${fmtMoedaCurta(bloco.emJogo)} em jogo em ${bloco.clientes} clientes`}
        </h3>
        <p className="fech-nota" style={{ marginTop: 2 }}>
          {bloco.resumo}
        </p>
      </header>
      <ol className="fech-acoes" aria-label={`Ações de ${bloco.vendedor.nome}`}>
        {bloco.acoes.map((a: AcaoDoVendedor) => (
          <li key={a.ordem} className="fech-acao">
            <span className="fech-acao__ordem">{a.ordem}</span>
            <div className="fech-acao__cliente">
              <FechCliente cliente={a.cliente} />
              <span className="fech-tags">
                {a.motivos.map((m) => (
                  <FechSelo key={m.rotulo} tom={m.id === "converter" ? "ok" : "neutro"}>
                    {m.rotulo}
                  </FechSelo>
                ))}
              </span>
            </div>
            <ul className="fech-acao__oferecer" aria-label="O que oferecer">
              {a.oferecer.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
            <span className="fech-acao__emjogo">
              <FechRotulo className="block">Em jogo</FechRotulo>
              {fmtMoeda(a.emJogo)}
            </span>
            <FechTelefone contato={a.contato} cliente={a.cliente} />
          </li>
        ))}
      </ol>
      {nota && nota.length > 0 && (
        <p className="fech-nota">
          <FechTrechos trechos={nota} />
        </p>
      )}
    </div>
  );
}

/** «Por vendedor — as 10 primeiras ações de cada um»: escolhe o vendedor à esquerda; as ações em cartões à direita.
 *  `inicial` = a chave do vendedor que uma ação apontou (âncora). */
export function BlocoPorVendedor({
  dados,
  inicial = null,
}: {
  dados: PorVendedorDoc;
  inicial?: string | null;
}) {
  const [sel, setSel] = React.useState<string | null>(inicial);
  const atual = dados.blocos.find((b) => chaveDoBloco(b) === sel) ?? dados.blocos[0];
  if (!atual) return <p className="fech-nota">Nenhuma ação por vendedor neste mês.</p>;
  return (
    <div className="fech-vendedores">
      <nav className="fech-vendedores__lista" aria-label="Vendedores">
        {dados.blocos.map((b) => (
          <button
            key={chaveDoBloco(b)}
            type="button"
            className="fech-vendedor"
            data-vendedor-bloco={chaveDoBloco(b)}
            aria-pressed={b === atual}
            onClick={() => setSel(chaveDoBloco(b))}
          >
            <span className="fech-vendedor__nome">{b.vendedor.nome}</span>
            <span className="fech-vendedor__meta">
              {fmtMoedaCurta(b.emJogo)} em jogo · {b.clientes} clientes
            </span>
          </button>
        ))}
      </nav>
      <AcoesDoBloco bloco={atual} nota={dados.nota} />
    </div>
  );
}

/** «O que não deu para medir» — honestidade do método, um item por linha. */
export function OQueNaoDeuParaMedir({ itens, rodape }: { itens: Trecho[][]; rodape?: string }) {
  return (
    <div className="fin-card fech-caixa">
      <ul className="fech-lista-simples">
        {itens.map((t, i) => (
          <li key={i}>
            <FechTrechos trechos={t} />
          </li>
        ))}
      </ul>
      {rodape && (
        <p className="fech-recorte" style={{ marginTop: 10 }}>
          {rodape}
        </p>
      )}
    </div>
  );
}

/* ── Como achar isso no RepOne (F9c) ── */

/** Os atalhos da seção «Como achar»: quem monta a janela recebe o clique (`onAbrir`); o atalho de SEÇÃO o documento resolve. */
export interface ComoAcharDoDocumento {
  dados: ComoAcharNoRepOne;
  onAbrir: (atalhoId: string) => void;
}

/**
 * «Como achar isso no RepOne»: o caminho no menu, o que se acha lá e os atalhos. O atalho que o usuário não pode abrir
 * aparece DESLIGADO, com o motivo escrito ao lado (não some sem explicação). `papel` = a folha impressa (sem botões).
 */
export function ComoAcharView({
  dados,
  onAbrir,
  onSecao,
  papel,
}: {
  dados: ComoAcharNoRepOne;
  onAbrir?: (atalhoId: string) => void;
  onSecao?: (s: SecaoDoDocumento) => void;
  papel?: boolean;
}) {
  return (
    <div className="fin-card fech-caixa">
      <ul className="fech-achar">
        {dados.itens.map((it) => (
          <li key={it.id} className="fech-achar__item" data-achar={it.id}>
            <div className="fech-achar__texto">
              <b className="fech-achar__caminho">{it.caminho.join(" › ")}</b>
              <span> — {it.texto}</span>
            </div>
            {!papel && it.atalhos.length > 0 && (
              <div className="fech-achar__atalhos">
                {it.atalhos.map((a) =>
                  a.disponivel ? (
                    <button
                      key={a.id}
                      type="button"
                      className="fin-btn fech-botao fech-botao--compacto"
                      data-atalho={a.id}
                      data-secao-do-plano={a.secao}
                      onClick={() => (a.secao ? onSecao?.(a.secao) : onAbrir?.(a.id))}
                      aria-label={`${a.rotulo}: ${it.caminho.join(" › ")}`}
                    >
                      {a.secao ? (
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      ) : (
                        <ExternalLink className="h-4 w-4" aria-hidden />
                      )}
                      {a.rotulo}
                    </button>
                  ) : (
                    <span key={a.id} className="fech-achar__bloqueado">
                      <button
                        type="button"
                        className="fin-btn fech-botao fech-botao--compacto"
                        data-atalho={a.id}
                        disabled
                        aria-describedby={`fech-achar-motivo-${a.id}`}
                      >
                        <Lock className="h-4 w-4" aria-hidden />
                        {a.rotulo}
                      </button>
                      <span id={`fech-achar-motivo-${a.id}`} className="fech-achar__motivo">
                        {a.motivo}
                      </span>
                    </span>
                  ),
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {dados.nota && <p className="fech-nota">{dados.nota}</p>}
    </div>
  );
}

/* ── O documento inteiro, em abas ── */

const PREFIXO = "fech-doc";

/** A aba que a JANELA acrescenta ao documento (a fila única, «Visão geral»), com o conteúdo dela. */
export interface AbaExtraDoDocumento {
  rotulo: string;
  /** contagem do servidor, só exibida */
  conta?: number | null;
  /** o conteúdo; recebe as chaves que uma ação apontou nesta aba (âncora) */
  render: (ancora: string[]) => React.ReactNode;
}

/** Monta as abas na ordem do documento; a lista 4 e «Por vendedor» só existem para o gestor (o servidor não as manda
 *  ao REP). A aba extra da janela vai por último: o documento começa no Retrato, como o HTML. */
function abasDo(
  doc: DocumentoDoFechamento,
  extra?: AbaExtraDoDocumento,
  comoAchar?: ComoAcharDoDocumento,
): AbaDoFechamento<SecaoDoDocumento>[] {
  const gestor = doc.cabecalho.escopo === "gestor";
  const abas: AbaDoFechamento<SecaoDoDocumento>[] = [
    { id: "retrato", rotulo: "Retrato" },
    { id: "valor", rotulo: "Quanto vale" },
    { id: "l1", rotulo: "Converter", numero: "1" },
    { id: "l2", rotulo: "Fiéis", numero: "2" },
    { id: "l2b", rotulo: "Indústria que faltou", numero: "2b" },
    { id: "l3", rotulo: "Recompra", numero: "3" },
  ];
  if (doc.listas.abaixoDaMeta) abas.push({ id: "l4", rotulo: "Indústrias", numero: "4" });
  abas.push({ id: "l5", rotulo: "Ampliar", numero: "5" });
  if (gestor) abas.push({ id: "vend", rotulo: "Por vendedor" });
  abas.push({ id: "nao-medido", rotulo: "O que não deu para medir" });
  /* F9c: «Como achar isso no RepOne» — a seção final do documento («No RepOne», como na barra de links do HTML) */
  if (comoAchar) abas.push({ id: "repone", rotulo: "No RepOne" });
  if (extra) abas.push({ id: "geral", rotulo: extra.rotulo, conta: extra.conta });
  return abas;
}

/** As colunas de uma lista para o escopo: sem «Vendedor» para o REP (a carteira é dele; o servidor nem manda).
 *  F10: a largura que a coluna Vendedor ocupava passa para o PISO da primeira coluna elástica (o identificador): numa
 *  janela estreita o nome do cliente do REP tem a mesma folga que o gestor tem com o vendedor ao lado, e a grade mínima
 *  é a mesma nos dois escopos (acima de 1278 nada muda: a elástica já toma a sobra). */
function doEscopo<T>(cols: DbGridCol<T>[], gestor: boolean): DbGridCol<T>[] {
  if (gestor) return cols;
  const vendedor = cols.find((c) => c.key === "vendedor");
  const elastica = cols.find((c) => c.flex);
  return cols
    .filter((c) => c !== vendedor)
    .map((c) => (vendedor && c === elastica ? { ...c, w: c.w + vendedor.w } : c));
}

/**
 * O documento «Plano de fechamento» em abas (a barra de links do HTML). Cada lista ocupa a altura inteira da janela e
 * a grade rola por dentro (sem trilho visível). `inicial` só serve para prévia/captura; `extra` é a aba da janela.
 */
export function DocumentoDoFechamentoView({
  doc,
  inicial = "retrato",
  extra,
  comoAchar,
}: {
  doc: DocumentoDoFechamento;
  inicial?: SecaoDoDocumento;
  extra?: AbaExtraDoDocumento;
  /** F9c: a seção «Como achar isso no RepOne» (a janela monta os atalhos com as permissões do usuário) */
  comoAchar?: ComoAcharDoDocumento;
}) {
  const abas = React.useMemo(() => abasDo(doc, extra, comoAchar), [doc, extra, comoAchar]);
  const [aba, setAba] = React.useState<SecaoDoDocumento>(
    abas.some((a) => a.id === inicial) ? inicial : "retrato",
  );
  /** a âncora da última ação aberta (vale só na seção dela; trocar de aba à mão a desfaz) */
  const [ancora, setAncora] = React.useState<DestinoNoDocumento | null>(null);
  const [faltouPor, setFaltouPor] = React.useState<"rede" | "loja">("rede");
  const [retratoPor, setRetratoPor] = React.useState<"industria" | "vendedor">("industria");
  const gestor = doc.cabecalho.escopo === "gestor";
  /* a meta é direito à parte da equipe (D-17): gestor sem o papel não recebe as chaves, então as colunas nem nascem */
  const comMeta = doc.porIndustria.linhas.some((l) => l.meta !== undefined);
  const colsInd = React.useMemo(
    () => colsPorIndustria(doc.porIndustria.periodos, comMeta),
    [doc.porIndustria.periodos, comMeta],
  );
  const colsVend = React.useMemo(
    () => (doc.porVendedor ? colsPorVendedor(doc.porVendedor.periodos) : []),
    [doc.porVendedor],
  );
  const corpo = React.useRef<HTMLDivElement>(null);
  const ir = (s: SecaoDoDocumento) => {
    setAba(s);
    setAncora(null);
    if (corpo.current) corpo.current.scrollTop = 0;
  };
  const irPara = (d: DestinoNoDocumento) => {
    if (!abas.some((a) => a.id === d.secao)) return;
    setAba(d.secao);
    setAncora(d);
    if (d.secao === "l2b") setFaltouPor("rede");
    if (corpo.current) corpo.current.scrollTop = 0;
  };
  const chavesDa = (s: SecaoDoDocumento) => (ancora && ancora.secao === s ? ancora.chaves : []);
  const L = doc.listas;

  return (
    <>
      <FechAbas itens={abas} ativo={aba} onIr={ir} prefixo={PREFIXO} />
      <div className="fech-corpo" ref={corpo}>
        {aba === "retrato" && (
          <FechPainel prefixo={PREFIXO} id="retrato">
            <CartoesDoRetrato cartoes={doc.retrato.cartoes} />
            <div className="fech-retrato-corpo">
              <LeituraDoRetrato trechos={doc.retrato.leitura} />
              <PainelOQueFazer
                titulo={doc.retrato.tituloDasAcoes}
                acoes={doc.retrato.acoes}
                onIr={irPara}
              />
            </div>
          </FechPainel>
        )}

        {aba === "valor" && (
          <FechPainel prefixo={PREFIXO} id="valor" grade>
            <h2 className="fech-h2">Quanto vale de verdade</h2>
            <QuantoVale dados={doc.quantoVale} />
            {doc.porVendedor ? (
              <FechSegmento
                rotulo="Retrato"
                valor={retratoPor}
                onMudar={setRetratoPor}
                opcoes={[
                  { id: "industria", rotulo: "Retrato por indústria" },
                  { id: "vendedor", rotulo: "Retrato por vendedor" },
                ]}
              />
            ) : (
              <h3 className="fech-h3">Retrato por indústria</h3>
            )}
            {retratoPor === "vendedor" && doc.porVendedor ? (
              <TabelaDaLista
                modulo="por-vendedor"
                cols={colsVend}
                rows={doc.porVendedor.linhas}
                rowKey={chaves.porVendedor}
                ariaLabel="Retrato por vendedor"
              />
            ) : (
              <TabelaDaLista
                modulo="por-industria"
                cols={colsInd}
                rows={doc.porIndustria.linhas}
                rowKey={chaves.porIndustria}
                ariaLabel="Retrato por indústria"
              />
            )}
            {retratoPor === "industria" && doc.porIndustria.nota && (
              <p className="fech-nota">{doc.porIndustria.nota}</p>
            )}
            {retratoPor === "vendedor" && doc.porVendedor?.nota && (
              <p className="fech-nota">{doc.porVendedor.nota}</p>
            )}
          </FechPainel>
        )}

        {aba === "l1" && (
          <FechPainel prefixo={PREFIXO} id="l1" grade>
            <CabecaDaListaView cabeca={L.converter} />
            <TabelaDaLista
              modulo="converter"
              cols={doEscopo(COLS_CONVERTER, gestor)}
              rows={L.converter.linhas}
              rowKey={chaves.converter}
              ariaLabel="Lista 1: converter"
              ancora={chavesDa("l1")}
            />
          </FechPainel>
        )}

        {aba === "l2" && (
          <FechPainel prefixo={PREFIXO} id="l2" grade>
            <CabecaDaListaView cabeca={L.fieis} />
            <TabelaDaLista
              modulo="fieis"
              cols={doEscopo(COLS_FIEIS, gestor)}
              rows={L.fieis.linhas}
              rowKey={chaves.fiel}
              ariaLabel="Lista 2: fiéis"
              ancora={chavesDa("l2")}
            />
          </FechPainel>
        )}

        {aba === "l2b" && (
          <FechPainel prefixo={PREFIXO} id="l2b" grade>
            <CabecaDaListaView cabeca={L.faltou} />
            <FechSegmento
              rotulo="Agrupar"
              valor={faltouPor}
              onMudar={setFaltouPor}
              opcoes={[
                { id: "rede", rotulo: "Agrupado por rede" },
                { id: "loja", rotulo: "Uma linha por loja" },
              ]}
            />
            {faltouPor === "rede" ? (
              <TabelaDaLista
                modulo="faltou-rede"
                cols={doEscopo(COLS_FALTOU_REDE, gestor)}
                rows={L.faltou.porRede}
                rowKey={chaves.faltouRede}
                ariaLabel="Lista 2b agrupada por rede"
                ancora={chavesDa("l2b")}
              />
            ) : (
              <TabelaDaLista
                modulo="faltou-loja"
                cols={doEscopo(COLS_FALTOU_LOJA, gestor)}
                rows={L.faltou.porLoja}
                rowKey={chaves.faltouLoja}
                ariaLabel="Lista 2b por loja"
                ancora={chavesDa("l2b")}
                chaveDaAncora={(r) => r.chave}
              />
            )}
          </FechPainel>
        )}

        {aba === "l3" && (
          <FechPainel prefixo={PREFIXO} id="l3" grade>
            <CabecaDaListaView cabeca={L.recompra} />
            <TabelaDaLista
              modulo="recompra"
              cols={doEscopo(COLS_RECOMPRA, gestor)}
              rows={L.recompra.linhas}
              rowKey={chaves.recompra}
              ariaLabel="Lista 3: recompra"
              ancora={chavesDa("l3")}
            />
          </FechPainel>
        )}

        {aba === "l4" && L.abaixoDaMeta && (
          <FechPainel prefixo={PREFIXO} id="l4" grade>
            <CabecaDaListaView cabeca={L.abaixoDaMeta} />
            <TabelaDaLista
              modulo="abaixo-industrias"
              cols={COLS_ABAIXO_INDUSTRIAS}
              rows={L.abaixoDaMeta.industrias}
              rowKey={chaves.abaixoIndustria}
              ariaLabel="Indústrias abaixo da meta"
              teto
            />
            <TabelaDaLista
              modulo="abaixo-clientes"
              cols={COLS_ABAIXO_CLIENTES}
              rows={L.abaixoDaMeta.clientes}
              rowKey={chaves.ultimaSemana}
              ariaLabel="Clientes de reta final dessas indústrias"
              ancora={chavesDa("l4")}
            />
          </FechPainel>
        )}

        {aba === "l5" && (
          <FechPainel prefixo={PREFIXO} id="l5" grade>
            <CabecaDaListaView cabeca={L.ampliar} />
            <TabelaDaLista
              modulo="ampliar"
              cols={doEscopo(COLS_AMPLIAR, gestor)}
              rows={L.ampliar.linhas}
              rowKey={chaves.ampliar}
              ariaLabel="Lista 5: ampliar"
              rowHeight={ALTURA_DO_AMPLIAR}
              ancora={chavesDa("l5")}
            />
          </FechPainel>
        )}

        {aba === "vend" && (
          <FechPainel prefixo={PREFIXO} id="vend" grade>
            <h2 className="fech-h2">Por vendedor — as 10 primeiras ações de cada um</h2>
            <BlocoPorVendedor
              key={chavesDa("vend")[0] ?? "todos"}
              dados={doc.acoesPorVendedor}
              inicial={chavesDa("vend")[0] ?? null}
            />
          </FechPainel>
        )}

        {aba === "nao-medido" && (
          <FechPainel prefixo={PREFIXO} id="nao-medido">
            <h2 className="fech-h2" style={{ marginBottom: 10 }}>
              O que não deu para medir
            </h2>
            <OQueNaoDeuParaMedir
              itens={doc.naoMedido}
              rodape={`Gerado em ${fmtData(doc.cabecalho.geradoEm)} a partir do banco do RepOne, só leitura.`}
            />
          </FechPainel>
        )}

        {aba === "repone" && comoAchar && (
          <FechPainel prefixo={PREFIXO} id="repone">
            <h2 className="fech-h2" style={{ marginBottom: 10 }}>
              Como achar isso no RepOne
            </h2>
            <ComoAcharView dados={comoAchar.dados} onAbrir={comoAchar.onAbrir} onSecao={ir} />
          </FechPainel>
        )}

        {aba === "geral" && extra && (
          <FechPainel prefixo={PREFIXO} id="geral" grade>
            {extra.render(chavesDa("geral"))}
          </FechPainel>
        )}
      </div>
    </>
  );
}

/* ── O documento inteiro, em SEQUÊNCIA (a folha impressa, como o HTML) ── */

/** Uma seção da folha: o título e o conteúdo; quebra de página só entre seções grandes. */
function SecaoImpressa({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section className="fech-folha__secao" data-secao-impressa={id}>
      {children}
    </section>
  );
}

/**
 * Todas as seções do documento uma depois da outra (Retrato, Quanto vale e os retratos, as listas, por vendedor, o que
 * não deu para medir) — o que vai para o papel. Mesmas peças e colunas da tela; a grade, sem altura fixa, mostra todas as
 * linhas (a virtualização da DbGrid acompanha a altura do recipiente).
 */
export function DocumentoImpresso({
  doc,
  comoAchar,
}: {
  doc: DocumentoDoFechamento;
  /** F9c: «Como achar isso no RepOne», só o texto (no papel não há botão) */
  comoAchar?: ComoAcharNoRepOne | null;
}) {
  const gestor = doc.cabecalho.escopo === "gestor";
  const L = doc.listas;
  const c = doc.cabecalho;
  return (
    <div className="fech-folha">
      <header className="fech-folha__cab">
        <h1 className="fech-folha__titulo">
          {c.titulo}
          {c.empresa && <span> — {c.empresa}</span>}
        </h1>
        <p className="fech-nota">{c.subtitulo}</p>
      </header>
      <SecaoImpressa id="retrato">
        <CartoesDoRetrato cartoes={doc.retrato.cartoes} />
        <LeituraDoRetrato trechos={doc.retrato.leitura} />
        <PainelOQueFazer titulo={doc.retrato.tituloDasAcoes} acoes={doc.retrato.acoes} />
      </SecaoImpressa>
      <SecaoImpressa id="valor">
        <h2 className="fech-h2">Quanto vale de verdade</h2>
        <QuantoVale dados={doc.quantoVale} />
        <h3 className="fech-h3">Retrato por indústria</h3>
        <TabelaDaLista
          modulo="por-industria"
          cols={colsPorIndustria(
            doc.porIndustria.periodos,
            doc.porIndustria.linhas.some((l) => l.meta !== undefined),
          )}
          rows={doc.porIndustria.linhas}
          rowKey={chaves.porIndustria}
          ariaLabel="Retrato por indústria"
        />
        {doc.porIndustria.nota && <p className="fech-nota">{doc.porIndustria.nota}</p>}
        {doc.porVendedor && (
          <>
            <h3 className="fech-h3">Retrato por vendedor</h3>
            <TabelaDaLista
              modulo="por-vendedor"
              cols={colsPorVendedor(doc.porVendedor.periodos)}
              rows={doc.porVendedor.linhas}
              rowKey={chaves.porVendedor}
              ariaLabel="Retrato por vendedor"
            />
            {doc.porVendedor.nota && <p className="fech-nota">{doc.porVendedor.nota}</p>}
          </>
        )}
      </SecaoImpressa>
      <SecaoImpressa id="l1">
        <CabecaDaListaView cabeca={L.converter} />
        <TabelaDaLista
          modulo="converter"
          cols={doEscopo(COLS_CONVERTER, gestor)}
          rows={L.converter.linhas}
          rowKey={chaves.converter}
          ariaLabel="Lista 1: converter"
        />
      </SecaoImpressa>
      <SecaoImpressa id="l2">
        <CabecaDaListaView cabeca={L.fieis} />
        <TabelaDaLista
          modulo="fieis"
          cols={doEscopo(COLS_FIEIS, gestor)}
          rows={L.fieis.linhas}
          rowKey={chaves.fiel}
          ariaLabel="Lista 2: fiéis"
        />
      </SecaoImpressa>
      <SecaoImpressa id="l2b">
        <CabecaDaListaView cabeca={L.faltou} />
        <h3 className="fech-h3">Agrupado por rede</h3>
        <TabelaDaLista
          modulo="faltou-rede"
          cols={doEscopo(COLS_FALTOU_REDE, gestor)}
          rows={L.faltou.porRede}
          rowKey={chaves.faltouRede}
          ariaLabel="Lista 2b agrupada por rede"
        />
        <h3 className="fech-h3">Uma linha por loja</h3>
        <TabelaDaLista
          modulo="faltou-loja"
          cols={doEscopo(COLS_FALTOU_LOJA, gestor)}
          rows={L.faltou.porLoja}
          rowKey={chaves.faltouLoja}
          ariaLabel="Lista 2b por loja"
        />
      </SecaoImpressa>
      <SecaoImpressa id="l3">
        <CabecaDaListaView cabeca={L.recompra} />
        <TabelaDaLista
          modulo="recompra"
          cols={doEscopo(COLS_RECOMPRA, gestor)}
          rows={L.recompra.linhas}
          rowKey={chaves.recompra}
          ariaLabel="Lista 3: recompra"
        />
      </SecaoImpressa>
      {L.abaixoDaMeta && (
        <SecaoImpressa id="l4">
          <CabecaDaListaView cabeca={L.abaixoDaMeta} />
          <TabelaDaLista
            modulo="abaixo-industrias"
            cols={COLS_ABAIXO_INDUSTRIAS}
            rows={L.abaixoDaMeta.industrias}
            rowKey={chaves.abaixoIndustria}
            ariaLabel="Indústrias abaixo da meta"
          />
          <TabelaDaLista
            modulo="abaixo-clientes"
            cols={COLS_ABAIXO_CLIENTES}
            rows={L.abaixoDaMeta.clientes}
            rowKey={chaves.ultimaSemana}
            ariaLabel="Clientes de reta final dessas indústrias"
          />
        </SecaoImpressa>
      )}
      <SecaoImpressa id="l5">
        <CabecaDaListaView cabeca={L.ampliar} />
        <TabelaDaLista
          modulo="ampliar"
          cols={doEscopo(COLS_AMPLIAR, gestor)}
          rows={L.ampliar.linhas}
          rowKey={chaves.ampliar}
          ariaLabel="Lista 5: ampliar"
          rowHeight={ALTURA_DO_AMPLIAR}
        />
      </SecaoImpressa>
      {gestor && doc.acoesPorVendedor.blocos.length > 0 && (
        <SecaoImpressa id="vend">
          <h2 className="fech-h2">Por vendedor — as 10 primeiras ações de cada um</h2>
          {doc.acoesPorVendedor.blocos.map((b) => (
            <AcoesDoBloco key={chaveDoBloco(b)} bloco={b} />
          ))}
          <p className="fech-nota">
            <FechTrechos trechos={doc.acoesPorVendedor.nota} />
          </p>
        </SecaoImpressa>
      )}
      <SecaoImpressa id="nao-medido">
        <h2 className="fech-h2">O que não deu para medir</h2>
        <OQueNaoDeuParaMedir
          itens={doc.naoMedido}
          rodape={`Gerado em ${fmtData(doc.cabecalho.geradoEm)} a partir do banco do RepOne, só leitura.`}
        />
      </SecaoImpressa>
      {comoAchar && (
        <SecaoImpressa id="repone">
          <h2 className="fech-h2">Como achar isso no RepOne</h2>
          <ComoAcharView dados={comoAchar} papel />
        </SecaoImpressa>
      )}
    </div>
  );
}
