import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, ChevronLeft, Search } from "lucide-react";
import type { Descoberta, Resposta } from "../engine/types";
import { analiseDe } from "../engine/analise";
import type { FonteDeDados } from "../chart/fonte";
import type { ChartSpec } from "../chart/spec";
import { comSelecao, detalhesDe, type Detalhe } from "../chart/detalhar";
import { textosDoCarimbo } from "../chart/carimbo";
import { criarSalvo } from "../chart/salvos";
import { sugestoesDoCatalogo, type Sugestao } from "../chart/sugestoes";
import { useMeusGraficos } from "../chart/useMeusGraficos";
import type { Cartao as CartaoDaRotina, Rotina, RotinaId } from "../rotinas/tipos";
import { LENTE_NOME } from "./apresentacao";
import { BarraLateral } from "./components/BarraLateral";
import { FaixaDeNarrativas } from "./components/FaixaDeNarrativas";
import { AvisosPopover, Leitura } from "./components/blocos";
import { CelulaKpi } from "./components/CelulaKpi";
import { PAINEIS } from "./components/PaineisDeAba";
import { BarraPergunta, type PedidoDaBarra } from "./components/BarraPergunta";
import { CartaoDeDados } from "./components/CartaoDeDados";
import { CartaoPrincipal } from "./components/CartaoPrincipal";
import {
  EstadoCarregando,
  EstadoCarregandoAba,
  EstadoErro,
  EstadoRecusa,
  RotinaVazia,
} from "./components/estados";
import { ExplorarRelacionados } from "./components/ExplorarRelacionados";
import { FaixaPergunta, HistoricoMenu } from "./components/FaixaPergunta";
import { FaixaDeFiltros } from "./filtros/FaixaDeFiltros";
import { filtroAposClique } from "./filtros/interativo";
import { seloDaAplicacao } from "./filtros/selo";
import { useFiltroGlobal, type OrigemDoFiltro } from "./filtros/useFiltroGlobal";
import { useRotulos } from "./filtros/useRotulos";
import type { FiltroGlobal } from "../filtros/tipos";
import { idDoDicionarioDoCartao } from "../glossario";
import type { DimFiltravel } from "../engine/types";
import type { ChaveDeItem } from "./filtros/interativo";
import { MenuAcoes } from "./components/MenuAcoes";
import { InterruptorTema } from "./components/InterruptorTema";
import { PECA_EM_PORTUGUES } from "../config";
import { usePortalBi } from "../portal";
import {
  avisosDaResposta,
  avisosDaRotina,
  colunasDosCartoes,
  concluir,
  descricaoParaFixar,
  destinoDaAba,
  fraseDeVariacao,
  marcarSalvo,
  nomeParaFixar,
  primeiraAbaAtiva,
  specParaFixar,
  separarAvisos,
  tituloDaResposta,
  type Entrada,
  type LinhaDeAviso,
} from "./mapeamento";
import type { Servicos } from "./servicos";
import { DISPLAY, MONO, T, mix } from "./tokens";
import { useConversa } from "./useConversa";
import { useRotinas } from "./useRotinas";
import { FiltroInterativoContext } from "./widgets/FiltroInterativo";
import { CartoesDePenetracao } from "./penetracao/CartoesDePenetracao";
import { WidgetView } from "./widgets/WidgetView";
import { SuperficiesDaAba } from "./superficieContexto";
import { MotivosDaAba, mapaDosMotivos } from "./metricaDosCartoes";
import { ChaveDeMetrica } from "./components/ChaveDeMetrica";
import { useMetrica } from "./metrica";
import { superficiesDosCartoes } from "./superficies";

const ChartBuilder = lazy(() => import("../layout/ChartBuilder"));
const MeusGraficos = lazy(() => import("../layout/MeusGraficos"));

const GRADE: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
  gap: 10,
  alignContent: "start",
};
const LINHA_INTEIRA: React.CSSProperties = { gridColumn: "span 12 / span 12" };

/**
 * A LARGURA da janela do painel (não a do navegador): o painel mora numa janela MDI, então tudo que antes dependia do
 * viewport depende do tamanho do próprio contêiner. Abaixo de 1150 a resposta empilha em vez de espremer 7+5.
 */
const useLargura = (ref: React.RefObject<HTMLElement | null>) => {
  const [largura, setLargura] = useState(1280);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setLargura(el.clientWidth || 1280);
    const obs = new ResizeObserver(([e]) => {
      if (e) setLargura(Math.round(e.contentRect.width));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref]);
  return largura;
};

/* ─────────────────────────── Tela (a): uma aba ────────────────────────── */

interface AcoesDoCartao {
  onPedirVariacao: (assunto: string) => void;
  onAbrirConstrutor: (spec: ChartSpec) => void;
  onAcaoDaDescoberta: (rotulo: string, spec: ChartSpec) => void;
  /** "Detalhar por …": abre o gráfico da próxima dimensão (a casca soma a seleção do filtro global). */
  onDetalhar: (d: Detalhe) => void;
}

/** Itens "Detalhar por …" do menu de um cartão que nasce de uma `ChartSpec`. */
const detalhesDoCartao = (spec: ChartSpec | undefined, onDetalhar: (d: Detalhe) => void) => {
  const itens = spec
    ? detalhesDe(spec).map((d) => ({ rotulo: d.rotulo, onClick: () => onDetalhar(d) }))
    : [];
  return itens.length ? { detalhes: itens } : {};
};

const GradeAba: React.FC<
  {
    rotina: Rotina;
    filtro: FiltroGlobal;
    servicos?: Servicos;
    onLimpar?: () => void;
    /** Janela estreita: a faixa de narrativas mostra 1 frase na linha (o resto vai no "+N"). */
    estreito?: boolean;
    onAbrirAba: (id: string) => void;
  } & AcoesDoCartao
> = ({ rotina, filtro, servicos, onLimpar, estreito, onAbrirAba, ...acoes }) => {
  if (!rotina.ativa || rotina.cartoes.length === 0) {
    return (
      <RotinaVazia
        rotulo={rotina.titulo}
        {...(rotina.motivo ? { motivo: rotina.motivo } : {})}
        {...(onLimpar ? { onLimpar } : {})}
      />
    );
  }
  // Visão Geral, Hoje, Indústrias e Clientes abrem num painel de UMA tela; os cartões que ele já mostra não se repetem na grade.
  const painel = PAINEIS[rotina.id];
  const cartoes = painel
    ? rotina.cartoes.filter((c) => !painel.idsNaDobra.includes(c.id))
    : rotina.cartoes;
  const spans = colunasDosCartoes(cartoes);
  /* F3 (BI no padrão da IRIS): a superfície de cada cartão, na ordem em que a aba os mostra (a dobra primeiro). */
  const superficies = superficiesDosCartoes(rotina.cartoes, painel?.idsNaDobra ?? []);
  /* D-BI-09: o selo de métrica de cada cartão que não segue a chave (o servidor diz qual e por quê). */
  const motivos = mapaDosMotivos(rotina.cartoes);

  return (
    <SuperficiesDaAba.Provider value={superficies}>
      <MotivosDaAba.Provider value={motivos}>
        <div style={GRADE} data-aba={rotina.id}>
          {painel ? (
            <painel.Painel
              cartoes={rotina.cartoes}
              narrativas={rotina.narrativas ?? []}
              filtro={filtro}
              {...(servicos ? { servicos } : {})}
              onPedirVariacao={acoes.onPedirVariacao}
              onAbrirConstrutor={acoes.onAbrirConstrutor}
              onDetalhar={acoes.onDetalhar}
              onAbrirAba={onAbrirAba}
              onAcaoDaDescoberta={acoes.onAcaoDaDescoberta}
            />
          ) : (
            rotina.narrativas &&
            rotina.narrativas.length > 0 && (
              <div style={LINHA_INTEIRA}>
                <FaixaDeNarrativas
                  narrativas={rotina.narrativas}
                  filtro={filtro}
                  visiveis={estreito ? 1 : 2}
                />
              </div>
            )
          )}
          {cartoes.map((c, i) => {
            const span = spans[i] ?? 6;
            if (c.tamanho === "kpi")
              return (
                <CelulaKpi
                  key={c.id}
                  c={c}
                  span={span}
                  filtro={filtro}
                  todos={rotina.cartoes}
                  onPedirVariacao={acoes.onPedirVariacao}
                  onAbrirConstrutor={acoes.onAbrirConstrutor}
                />
              );
            const d = c.descoberta;
            const selo = seloDaAplicacao(c.aplicacao, filtro);
            return (
              <CartaoDeDados
                key={c.id}
                id={c.id}
                titulo={c.titulo}
                {...(c.conclusao ? { conclusao: c.conclusao } : {})}
                {...(d
                  ? {
                      subtitulo: `descoberta relacionada · ${LENTE_NOME[d.lente]}`,
                      tom: d.tom,
                      destaque: true,
                    }
                  : {})}
                widgets={c.widgets}
                dicionarioId={idDoDicionarioDoCartao(c)}
                {...(c.leitura ? { leitura: c.leitura } : {})}
                evidencia={c.evidencia}
                {...(selo ? { selo } : {})}
                {...(c.conferencia ? { conferencia: c.conferencia } : {})}
                span={span}
                {...(d?.acao
                  ? {
                      acao: {
                        rotulo: d.acao.rotulo,
                        onClick: () => acoes.onAcaoDaDescoberta(d.acao!.rotulo, d.acao!.spec),
                      },
                    }
                  : {})}
                onPedirVariacao={() => acoes.onPedirVariacao(d ? LENTE_NOME[d.lente] : c.titulo)}
                {...(c.spec ? { onAbrirConstrutor: () => acoes.onAbrirConstrutor(c.spec!) } : {})}
                {...detalhesDoCartao(c.spec, acoes.onDetalhar)}
              />
            );
          })}
          {rotina.id === "curva_abc" && servicos?.penetracao && (
            <CartoesDePenetracao servicos={servicos} filtro={filtro} />
          )}
        </div>
      </MotivosDaAba.Provider>
    </SuperficiesDaAba.Provider>
  );
};

/* ──────────────────── Tela (b): pergunta respondida ───────────────────── */

const CartaoDescoberta: React.FC<
  { d: Descoberta; span: number; filtro: FiltroGlobal } & AcoesDoCartao
> = ({ d, span, filtro, onPedirVariacao, onAbrirConstrutor, onAcaoDaDescoberta }) => {
  const selo = d.aplicacao ? seloDaAplicacao(d.aplicacao, filtro) : null;
  return (
    <CartaoDeDados
      titulo={d.titulo}
      subtitulo={`descoberta relacionada · ${LENTE_NOME[d.lente]}`}
      widgets={d.widgets}
      dicionarioId={idDoDicionarioDoCartao({ id: d.id, descoberta: d })}
      leitura={d.leitura}
      evidencia={d.evidencia}
      {...(selo ? { selo } : {})}
      span={span}
      tom={d.tom}
      destaque
      {...(d.acao
        ? {
            acao: {
              rotulo: d.acao.rotulo,
              onClick: () => onAcaoDaDescoberta(d.acao!.rotulo, d.acao!.spec),
            },
          }
        : {})}
      onPedirVariacao={() => onPedirVariacao(LENTE_NOME[d.lente])}
      {...(d.acao ? { onAbrirConstrutor: () => onAbrirConstrutor(d.acao!.spec) } : {})}
    />
  );
};

const RespostaPronta: React.FC<{ resposta: Resposta; estreito: boolean } & AcoesDoCartao> = ({
  resposta,
  estreito,
  ...acoes
}) => {
  const descobertas = [...(resposta.descobertas ?? [])].sort((a, b) => b.peso - a.peso);
  const [primeira, ...demais] = descobertas;
  const explorar = [...(resposta.explorar ?? [])].sort((a, b) => b.peso - a.peso);
  const leitura = useMemo(() => analiseDe(resposta), [resposta]);
  // O selo fala do filtro que a resposta USOU (guardado nela), não do que está na faixa agora.
  const filtroDaResposta = resposta.filtro ?? {};
  const selo = resposta.aplicacao ? seloDaAplicacao(resposta.aplicacao, filtroDaResposta) : null;
  const regra = resposta.analise?.split(/(?<=\.)\s+/).filter(Boolean) ?? [];
  // Os cartões da 2ª linha em diante dividem a grade de 12: um a sós ocupa meia largura, junto da leitura.
  const embaixo = demais.length + (leitura.length > 0 ? 1 : 0) + (regra.length > 0 ? 1 : 0);

  return (
    <div style={GRADE} data-tela="resposta">
      <CartaoPrincipal
        resposta={resposta}
        span={primeira ? (estreito ? 12 : 7) : 12}
        {...(selo ? { selo } : {})}
        onPedirVariacao={() => acoes.onPedirVariacao(tituloDaResposta(resposta))}
        {...(resposta.spec
          ? { onAbrirConstrutor: () => acoes.onAbrirConstrutor(resposta.spec!) }
          : {})}
        {...detalhesDoCartao(resposta.spec, acoes.onDetalhar)}
      />

      {primeira && (
        <CartaoDescoberta
          d={primeira}
          span={estreito ? 12 : 5}
          filtro={filtroDaResposta}
          {...acoes}
        />
      )}

      {demais.map((d) => (
        <CartaoDescoberta key={d.id} d={d} span={6} filtro={filtroDaResposta} {...acoes} />
      ))}

      {leitura.length > 0 && (
        <div
          style={{
            gridColumn: `span ${embaixo % 2 === 1 ? 6 : 12} / span ${embaixo % 2 === 1 ? 6 : 12}`,
            alignSelf: "start",
          }}
        >
          <Leitura linhas={leitura} />
        </div>
      )}
      {regra.length > 0 && (
        <div style={{ gridColumn: "span 6 / span 6", alignSelf: "start" }}>
          <Leitura titulo="Regra de negócio" linhas={regra} />
        </div>
      )}

      <ExplorarRelacionados total={explorar.length}>
        {explorar.map((d) => (
          <CartaoDescoberta key={d.id} d={d} span={6} filtro={filtroDaResposta} {...acoes} />
        ))}
      </ExplorarRelacionados>
    </div>
  );
};

/** Resposta que mora numa aba fixa (ex.: a meta): o texto curto e o caminho até a aba. */
const RespostaDeAba: React.FC<{ resposta: Resposta; onAbrir: () => void }> = ({
  resposta,
  onAbrir,
}) => (
  <div
    className="mx-auto mt-6 max-w-[640px] rounded-xl border px-5 py-4"
    style={{ background: T.card, borderColor: T.borda }}
    data-tela="aba-indicada"
  >
    <p className="text-[15px]" style={{ color: T.texto }}>
      {resposta.texto}
    </p>
    <button
      type="button"
      onClick={onAbrir}
      className="hover:bg-[color:var(--bi-card-active)] mt-3 cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] transition-colors"
      style={{ borderColor: T.borda, color: T.terracottaClaro, fontFamily: MONO }}
    >
      Abrir a aba
    </button>
  </div>
);

const TelaPergunta: React.FC<
  {
    entrada: Entrada;
    estreito: boolean;
    sugestoes: Sugestao[];
    onSugestao: (s: Sugestao) => void;
    onTentarDeNovo: () => void;
    onAbrirAba: (id: string) => void;
  } & AcoesDoCartao
> = ({ entrada, estreito, sugestoes, onSugestao, onTentarDeNovo, onAbrirAba, ...acoes }) => {
  if (entrada.estado === "carregando") return <EstadoCarregando />;
  if (entrada.estado === "erro" || !entrada.resposta)
    return (
      <EstadoErro
        onTentarDeNovo={onTentarDeNovo}
        {...(entrada.erro ? { mensagem: entrada.erro } : {})}
      />
    );
  if (entrada.resposta.recusa)
    return (
      <EstadoRecusa resposta={entrada.resposta} sugestoes={sugestoes} onSugestao={onSugestao} />
    );
  if (entrada.resposta.abrirAba) {
    const aba = entrada.resposta.abrirAba;
    return <RespostaDeAba resposta={entrada.resposta} onAbrir={() => onAbrirAba(aba)} />;
  }
  return <RespostaPronta resposta={entrada.resposta} estreito={estreito} {...acoes} />;
};

/* ────────────────────────── Tela (c): canvas vazio ────────────────────── */

const TelaVazia: React.FC<{ sugestoes: Sugestao[]; onSugestao: (s: Sugestao) => void }> = ({
  sugestoes,
  onSugestao,
}) => (
  <div className="flex h-full flex-col items-center justify-center px-4">
    <div
      className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl"
      style={{ background: T.cardAtivo, border: `1px solid ${T.borda}` }}
    >
      <Search size={24} style={{ color: T.terracottaClaro }} />
    </div>

    <h1 className="text-[28px]" style={{ color: T.branco, fontFamily: DISPLAY, fontWeight: 400 }}>
      O que você quer ver?
    </h1>
    <p className="mt-1.5 text-[14px]" style={{ color: T.textoFraco }}>
      Pergunte em português. A resposta abre como uma tela de cartões, não como uma conversa.
    </p>

    {sugestoes.length > 0 && (
      <div className="mt-5 grid w-full max-w-[820px] grid-cols-3 gap-2">
        {sugestoes.slice(0, 6).map((s) => (
          <button
            key={s.rotulo}
            onClick={() => onSugestao(s)}
            className="hover:bg-[color:var(--bi-card-active)] cursor-pointer rounded-xl border px-3 py-2.5 text-left text-[13.5px] leading-snug transition-colors"
            style={{ background: T.card, borderColor: T.borda, color: T.texto }}
          >
            {s.rotulo}
          </button>
        ))}
      </div>
    )}

    <p className="mt-4 text-[13px]" style={{ color: T.textoFraco, fontFamily: MONO }}>
      ou use as abas acima para abrir uma rotina fixa
    </p>
  </div>
);

/* ─────────────────────────────── Casca ────────────────────────────────── */

type Tela = "aba" | "pergunta" | "vazio";

/** De onde veio um detalhe: de uma aba, ou de outra resposta (a trilha encadeia). */
type Origem = { tipo: "aba"; rotulo: string } | { tipo: "entrada"; id: number; rotulo: string };

export interface CanvasAppProps {
  fonte: FonteDeDados;
  servicos: Servicos;
  /** Onde o filtro global mora. Ausente = memória (é o caso da janela do RepOne: o filtro nunca vai para a URL). */
  origemDoFiltro?: OrigemDoFiltro;
  /** Avisos da empresa vindos de `/bi/painel/capacidades` (ex.: "a análise de metas ainda não está disponível"). */
  avisosDaEmpresa?: string[];
}

export const CanvasApp: React.FC<CanvasAppProps> = ({
  fonte,
  servicos,
  origemDoFiltro,
  avisosDaEmpresa = [],
}) => {
  const gf = useFiltroGlobal(origemDoFiltro);
  const { metrica } = useMetrica();
  const rot = useRotinas(servicos, gf.filtro, metrica);
  const nomes = useRotulos(rot.servicos, gf.filtro);
  const conv = useConversa(rot.servicos, fonte, gf.filtro);
  const salvos = useMeusGraficos();
  const raizRef = useRef<HTMLDivElement>(null);
  const largura = useLargura(raizRef);
  const portal = usePortalBi();
  const estreito = largura < 1150;

  const [tela, setTela] = useState<Tela>("aba");
  const [abaAtiva, setAbaAtiva] = useState<RotinaId | null>(null);
  const [pedido, setPedido] = useState<PedidoDaBarra>({ texto: "", n: 0 });
  const [grafico, setGrafico] = useState<{ spec?: ChartSpec; id?: string; nome?: string } | null>(
    null,
  );
  const [meus, setMeus] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const avisar = (texto: string) => {
    setAviso(texto);
    window.setTimeout(() => setAviso(null), 2600);
  };

  /* A primeira aba ligada abre sozinha; cada aba consulta na primeira visita. */
  const resumo = rot.resumo;
  // Atualização funcional: se o clique do usuário numa aba chegar antes deste efeito rodar, o clique vence (o efeito
  // lia `abaAtiva === null` de um render velho e depois sobrescrevia a escolha com a primeira aba).
  useEffect(() => {
    if (resumo.estado === "pronto")
      setAbaAtiva((atual) => atual ?? (primeiraAbaAtiva(resumo.abas) as RotinaId | null));
  }, [resumo]);
  const { abrir, porAba } = rot;
  useEffect(() => {
    if (abaAtiva && tela === "aba") abrir(abaAtiva, porAba);
    // `porAba` fora de propósito: só reage à troca de aba/tela/filtro (o erro é refeito pelo botão, não em laço).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abaAtiva, tela, abrir, rot.chave]);

  /*
   * O canvas rola por dentro, sem trilho; a pílula "Mais abaixo" no pé avisa que há mais cartões (e rola uma tela ao
   * clicar). Antes era um esmaecimento (máscara) no rodapé: com as superfícies por sinal, ele virava uma faixa escura
   * sobre o cartão claro (PAPEL), porque o esmaecido revela o fundo escuro do canvas (BI-superficies-F3/F4).
   */
  const mainRef = useRef<HTMLElement>(null);
  const [temMais, setTemMais] = useState(false);
  const medirRolagem = () => {
    const el = mainRef.current;
    if (el) setTemMais(el.scrollHeight - el.scrollTop - el.clientHeight > 6);
  };
  useEffect(medirRolagem);
  const rolarUmaTela = () => {
    const el = mainRef.current;
    if (!el) return;
    const semMovimento = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ top: el.clientHeight * 0.8, behavior: semMovimento ? "auto" : "smooth" });
  };

  const sugestoes = useMemo(() => (fonte.ctx ? sugestoesDoCatalogo(fonte.ctx) : []), [fonte.ctx]);
  const dadosAte = fonte.ctx?.ultimoDia;
  // "22/10/2026" vira "22/10" em janela estreita (o ano fica no mesmo texto, só escondido por CSS)
  const dataCurta = /^(\d{2}\/\d{2})(\/\d{4})$/.exec(dadosAte ?? "")?.slice(1) ?? [
    dadosAte ?? "—",
    "",
  ];
  // "Atualizado em": só com carimbo válido; sem ele não se mostra nada (nem "—")
  const carimbo = fonte.ctx?.atualizadoEm
    ? textosDoCarimbo(fonte.ctx.atualizadoEm, fonte.ctx.idadeMin)
    : null;
  const fontePronta = fonte.estado === "real";

  const perguntar = (q: string) => {
    setTela("pergunta");
    conv.perguntar(q);
  };
  const sugerir = (s: Sugestao) => {
    setTela("pergunta");
    conv.perguntarSugestao(s);
  };
  const pedirVariacao = (assunto: string) => {
    const texto = fraseDeVariacao(assunto);
    if (texto) setPedido((p) => ({ texto, n: p.n + 1 }));
  };
  const abrirConstrutor = (spec: ChartSpec) => setGrafico({ spec });

  const ativa = conv.ativa;
  const salvoVivo = ativa?.salvoId ? salvos.lista.some((g) => g.id === ativa.salvoId) : false;
  const specFixavel = specParaFixar(ativa);
  const fixar = () => {
    if (!ativa) return;
    if (salvoVivo && ativa.salvoId) {
      salvos.remover(ativa.salvoId);
      conv.atualizar((l) => marcarSalvo(l, ativa.id, undefined));
      return avisar('Tirado de "Meus gráficos".');
    }
    if (!specFixavel || !fonte.ctx) return;
    // Com filtro global, "Fixar" guarda a spec EFETIVA (filtros já fundidos) e declara isso no nome e na descrição.
    const descricao = descricaoParaFixar(ativa);
    const g = {
      ...criarSalvo(nomeParaFixar(ativa), specFixavel, fonte.ctx.max),
      fixado: true,
      ...(descricao ? { descricao } : {}),
    };
    salvos.salvar(g);
    conv.atualizar((l) => marcarSalvo(l, ativa.id, g.id));
    avisar(
      salvos.persistiu
        ? 'Guardado em "Meus gráficos".'
        : 'Guardado em "Meus gráficos" só até fechar esta página.',
    );
  };

  const reabrir = (id: number) => {
    conv.reabrir(id);
    setTela("pergunta");
  };

  const rotinaAtual = abaAtiva ? porAba[abaAtiva] : undefined;

  /* Clique no item do gráfico: troca o filtro global daquela dimensão (liga/desliga; Ctrl/⌘ soma). */
  const filtroInterativo = useMemo(
    () => ({
      filtro: gf.filtro,
      aoFiltrar: (dim: DimFiltravel, chave: ChaveDeItem, soma: boolean) =>
        gf.definir(filtroAposClique(gf.filtro, dim, chave, soma)),
    }),
    [gf],
  );

  /* "Detalhar": abre o gráfico da próxima dimensão como uma nova entrada e guarda de onde veio (trilha + "Voltar"). */
  const [trilhas, setTrilhas] = useState<Record<number, Origem>>({});
  const origemPendente = useRef<Origem | null>(null);
  const detalhar = (d: Detalhe) => {
    origemPendente.current =
      tela === "pergunta" && ativa
        ? { tipo: "entrada", id: ativa.id, rotulo: ativa.pergunta }
        : {
            tipo: "aba",
            rotulo: rotinaAtual?.estado === "pronto" ? rotinaAtual.rotina.titulo : "a aba",
          };
    setTela("pergunta");
    conv.perguntarSpec(`Detalhe: ${d.titulo}`, comSelecao(d, gf.filtro));
  };
  const idDaEntrada = conv.ativaId;
  useEffect(() => {
    const origem = origemPendente.current;
    if (!origem || idDaEntrada == null) return;
    if (origem.tipo === "entrada" && origem.id === idDaEntrada) return;
    origemPendente.current = null;
    setTrilhas((t) => ({ ...t, [idDaEntrada]: origem }));
  }, [idDaEntrada]);
  const trilha = tela === "pergunta" && ativa ? trilhas[ativa.id] : undefined;
  const voltarDoDetalhe = () => {
    if (!trilha) return;
    if (trilha.tipo === "aba") setTela("aba");
    else conv.reabrir(trilha.id);
  };

  const acoes = {
    onPedirVariacao: pedirVariacao,
    onAbrirConstrutor: abrirConstrutor,
    onAcaoDaDescoberta: (rotulo: string, spec: ChartSpec) => {
      setTela("pergunta");
      conv.perguntarSpec(rotulo, spec);
    },
    onDetalhar: detalhar,
  };
  const abas = resumo.estado === "pronto" ? resumo.abas : [];
  // Conteúdo de outro filtro ainda na tela: esmaecido até o novo chegar.
  const resumoVelho = resumo.estado === "pronto" && resumo.chave !== rot.chave;
  const abaVelha = rotinaAtual?.estado === "pronto" && rotinaAtual.chave !== rot.chave;
  const atualizando = (resumoVelho || abaVelha) && tela !== "pergunta";

  /* Cada aviso vai a UM lugar: faixa fina (muda o número), popover do cabeçalho (metodologia) ou o próprio cabeçalho ("Dados até"). */
  const avisos = useMemo(() => {
    if (tela === "aba" && rotinaAtual?.estado === "pronto" && rotinaAtual.rotina.ativa)
      return separarAvisos(avisosDaRotina(rotinaAtual.rotina.cartoes));
    if (tela === "pergunta" && ativa?.estado === "pronto" && ativa.resposta)
      return separarAvisos(avisosDaResposta(ativa.resposta));
    return separarAvisos({ dado: [], pedido: [] });
  }, [tela, rotinaAtual, ativa]);

  const irParaAba = (id: string) => {
    setAbaAtiva(id as RotinaId);
    setTela("aba");
  };

  /* Resposta que aponta para uma aba (ex.: a meta): troca para ela uma vez; aba inativa vira recusa com o motivo. */
  const jaEncaminhadas = useRef<Set<number>>(new Set());
  const respostaAtiva = ativa?.estado === "pronto" ? ativa.resposta : undefined;
  const idAtivo = ativa?.id;
  useEffect(() => {
    if (idAtivo === undefined || !respostaAtiva?.abrirAba || jaEncaminhadas.current.has(idAtivo))
      return;
    const destino = destinoDaAba(respostaAtiva, abas);
    if (!destino) return;
    jaEncaminhadas.current.add(idAtivo);
    if (destino.tipo === "abrir") {
      irParaAba(destino.id);
      avisar(respostaAtiva.texto);
    } else conv.atualizar((l) => concluir(l, idAtivo, destino.resposta));
    // irParaAba/avisar/conv.atualizar só usam setState estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idAtivo, respostaAtiva, abas]);

  return (
    <div
      ref={raizRef}
      className="bi-raiz @container relative flex h-full w-full flex-col overflow-hidden"
      style={{ background: T.canvasBase, borderColor: T.borda }}
      data-casca="canvas"
    >
      <div className="flex min-h-0 flex-1 flex-col" style={{ background: T.masterFrame }}>
        {/* Cabeçalho único de 49 px: período + Filtros (n) + carimbo · dados até · ⓘ · tema (a marca vive na barra lateral) */}
        <header
          className="relative z-30 flex h-[49px] shrink-0 items-center gap-2.5 border-b px-3.5"
          style={{ background: T.painel, borderColor: T.borda }}
        >
          <div className="min-w-0 flex-1" />

          <div className="flex shrink-0 items-center gap-2">
            <FaixaDeFiltros
              filtro={gf.filtro}
              ativos={gf.ativos}
              servicos={rot.servicos}
              ctx={fonte.ctx}
              rotuloDe={nomes.rotuloDe}
              registrar={nomes.registrar}
              onDefinir={gf.definir}
              onLimpar={gf.limpar}
              atualizando={atualizando}
              carimbo={carimbo}
            />
            <span
              className="flex items-center gap-1.5 text-[13px] whitespace-nowrap"
              style={{ color: T.textoFraco }}
              title="Data da última venda no banco"
            >
              <CalendarDays size={14} aria-hidden className="@min-[1300px]:hidden" />
              <span data-dados-ate>
                <span className="@max-[1299px]:sr-only">Dados até </span>
                <span className="tabular-nums" style={{ fontFamily: MONO }}>
                  {dataCurta[0]}
                  <span className="@max-[1499px]:hidden">{dataCurta[1]}</span>
                </span>
              </span>
            </span>
            <AvisosPopover
              linhas={[
                ...avisosDaEmpresa.map((texto): LinhaDeAviso => ({ tipo: "dado", texto })),
                ...avisos.popover,
              ]}
            />
            <ChaveDeMetrica />
            <InterruptorTema />
            {tela !== "pergunta" && conv.entradas.length > 0 && (
              <HistoricoMenu
                compacto
                historico={conv.entradas}
                ativaId={conv.ativaId}
                onReabrir={reabrir}
              />
            )}
          </div>
        </header>

        {/* Corpo: barra lateral de rotinas + coluna do canvas */}
        <div className="flex min-h-0 flex-1">
          <BarraLateral
            abas={abas}
            ativa={tela === "aba" ? (abaAtiva ?? "") : ""}
            onSelecionar={irParaAba}
            carregando={resumo.estado === "carregando"}
            velho={resumoVelho}
            avisos={avisos.inline}
            totalSalvos={salvos.lista.length}
            onMontar={() => setGrafico({})}
            onMeusGraficos={() => setMeus(true)}
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Faixa da pergunta */}
            {tela === "pergunta" && ativa && (
              <FaixaPergunta
                pergunta={ativa.pergunta}
                historico={conv.entradas}
                ativaId={conv.ativaId}
                fixada={salvoVivo}
                podeFixar={specFixavel !== null}
                onFixar={fixar}
                onReabrir={reabrir}
                onLimpar={() => setTela("vazio")}
              />
            )}

            {/* Trilha do detalhe: de onde veio e o caminho de volta */}
            {trilha && ativa && (
              <nav
                aria-label="Trilha do detalhe"
                data-trilha-detalhe
                className="mx-3.5 mb-1 flex h-8 shrink-0 items-center gap-2 text-[13px]"
                style={{ color: T.textoFraco }}
              >
                <button
                  type="button"
                  onClick={voltarDoDetalhe}
                  className="hover:bg-[color:var(--bi-card-active)] flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]"
                  style={{ borderColor: T.borda, color: T.terracottaClaro }}
                >
                  <ChevronLeft size={14} aria-hidden />
                  Voltar
                </button>
                <span className="min-w-0 truncate" title={`${trilha.rotulo} › ${ativa.pergunta}`}>
                  {trilha.rotulo} <span aria-hidden>›</span>{" "}
                  <span style={{ color: T.branco }}>{ativa.pergunta}</span>
                </span>
              </nav>
            )}

            {/* Canvas */}
            <FiltroInterativoContext.Provider value={filtroInterativo}>
              <div className="relative flex min-h-0 flex-1 flex-col">
                <main
                  ref={mainRef}
                  onScroll={medirRolagem}
                  className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2"
                  style={{
                    // contêiner de tamanho: a dobra da Visão Geral mede 100cqh (a altura útil do canvas)
                    containerType: "size",
                  }}
                >
                  {tela === "aba" && resumo.estado === "carregando" && <EstadoCarregandoAba />}
                  {tela === "aba" && resumo.estado === "erro" && (
                    <EstadoErro onTentarDeNovo={rot.tentarResumoDeNovo} mensagem={resumo.erro} />
                  )}
                  {tela === "aba" && resumo.estado === "pronto" && abaAtiva && (
                    <>
                      {(!rotinaAtual || rotinaAtual.estado === "carregando") && (
                        <EstadoCarregandoAba />
                      )}
                      {rotinaAtual?.estado === "erro" && (
                        <EstadoErro
                          onTentarDeNovo={() => void rot.carregarAba(abaAtiva)}
                          mensagem={rotinaAtual.erro}
                        />
                      )}
                      {rotinaAtual?.estado === "pronto" && (
                        <div
                          data-atualizando-aba={abaVelha ? "sim" : undefined}
                          aria-busy={abaVelha}
                          className="h-full transition-opacity duration-200 motion-reduce:transition-none"
                          style={{ opacity: abaVelha ? 0.5 : 1 }}
                        >
                          <GradeAba
                            rotina={rotinaAtual.rotina}
                            filtro={gf.filtro}
                            servicos={rot.servicos}
                            estreito={estreito}
                            onAbrirAba={irParaAba}
                            {...(gf.ativos > 0 ? { onLimpar: gf.limpar } : {})}
                            {...acoes}
                          />
                        </div>
                      )}
                    </>
                  )}
                  {tela === "pergunta" && ativa && (
                    <TelaPergunta
                      entrada={ativa}
                      estreito={largura < 1300}
                      sugestoes={sugestoes}
                      onSugestao={sugerir}
                      onTentarDeNovo={() => conv.tentarDeNovo(ativa.id)}
                      onAbrirAba={irParaAba}
                      {...acoes}
                    />
                  )}
                  {tela === "aba" && resumo.estado === "pronto" && !abaAtiva && gf.ativos > 0 && (
                    <RotinaVazia
                      rotulo="Esta seleção"
                      {...(abas[0]?.motivo ? { motivo: abas[0].motivo } : {})}
                      onLimpar={gf.limpar}
                    />
                  )}
                  {(tela === "vazio" ||
                    (tela === "pergunta" && !ativa) ||
                    (tela === "aba" &&
                      resumo.estado === "pronto" &&
                      !abaAtiva &&
                      gf.ativos === 0)) && <TelaVazia sugestoes={sugestoes} onSugestao={sugerir} />}
                </main>
                {temMais && (
                  <button
                    type="button"
                    data-mais-abaixo
                    onClick={rolarUmaTela}
                    aria-label="Há mais cartões abaixo — rolar"
                    className="absolute right-5 bottom-1.5 z-10 flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[12px] shadow-lg transition-colors hover:bg-[color:var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]"
                    style={{ background: T.card, borderColor: T.borda, color: T.textoFraco }}
                  >
                    Mais abaixo
                    <ChevronDown size={14} aria-hidden />
                  </button>
                )}
              </div>
            </FiltroInterativoContext.Provider>

            {/* Barra de pergunta fixa */}
            <BarraPergunta
              sugestoes={tela === "vazio" ? [] : sugestoes}
              pedido={pedido}
              ocupado={conv.ocupado}
              desligada={!fontePronta}
              semTexto={!PECA_EM_PORTUGUES}
              onPerguntar={perguntar}
              onSugestao={sugerir}
            />
          </div>
        </div>
      </div>

      {aviso && (
        <div
          role="status"
          className="absolute bottom-[84px] left-1/2 z-50 -translate-x-1/2 rounded-lg border px-3.5 py-2 text-[13px] shadow-2xl"
          style={{ background: T.cardAtivo, borderColor: T.borda, color: T.texto }}
        >
          {aviso}
        </div>
      )}

      {grafico &&
        portal &&
        createPortal(
          <Suspense fallback={null}>
            <ChartBuilder
              key={grafico.id ?? JSON.stringify(grafico.spec ?? "novo")}
              fonte={fonte}
              onClose={() => setGrafico(null)}
              onAdicionar={(r) => {
                conv.adicionarPronta(tituloDaResposta(r), r);
                setTela("pergunta");
                setGrafico(null);
              }}
              onSalvar={salvos.salvar}
              {...(grafico.spec
                ? {
                    inicial: {
                      spec: grafico.spec,
                      ...(grafico.id ? { id: grafico.id } : {}),
                      ...(grafico.nome ? { nome: grafico.nome } : {}),
                    },
                  }
                : {})}
            />
          </Suspense>,
          portal,
        )}
      {meus &&
        portal &&
        createPortal(
          <Suspense fallback={null}>
            <MeusGraficos
              fonte={fonte}
              lista={salvos.lista}
              persistiu={salvos.persistiu}
              onClose={() => setMeus(false)}
              onNovo={() => {
                setMeus(false);
                setGrafico({});
              }}
              onAbrir={(g, spec) => {
                setMeus(false);
                setGrafico({ spec, id: g.id, nome: g.nome });
              }}
              onAdicionar={(r) => {
                setMeus(false);
                conv.adicionarPronta(tituloDaResposta(r), r);
                setTela("pergunta");
              }}
              onFixar={salvos.alternarFixado}
              onRenomear={salvos.renomear}
              onRemover={salvos.remover}
            />
          </Suspense>,
          portal,
        )}
    </div>
  );
};
