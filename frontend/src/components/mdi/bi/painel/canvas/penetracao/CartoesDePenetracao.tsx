import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import type { FiltroGlobal } from "../../filtros/tipos";
import { chaveDoFiltro } from "../../rotinas/entrada";
import type {
  ClasseDePenetracao,
  LinhaDeNaoCompra,
  NaoCompra,
  Penetracao,
  PenetracaoDoCliente,
  RespostaNaoCompra,
  RespostaPenetracao,
  ResumoDePenetracao,
} from "../../rotinas/penetracao.tipos";
import { Cartao } from "../components/Cartao";
import { useMetrica } from "../metrica";
import type { MotivoDaMetrica } from "../metricaDosCartoes";
import { seloDaAplicacao } from "../filtros/selo";
import { brl, brlCurto, num, pct } from "../formato";
import type { Servicos } from "../servicos";
import { mix, MONO, T } from "../tokens";
import { baixarCsv, gerarCsvNaoCompra, nomeDoArquivoNaoCompra } from "./csv";
import { maioresClientes, type ClienteNaMatriz } from "./linhas";
import { useCarga, type EstadoDaCarga, type Resultado } from "./useCarga";

const SEM_FONTE = "A fonte de dados não está configurada neste servidor.";
const LOTE = 30;
const LEGENDA = "Curva dentro de cada indústria: A e B são os itens de maior venda de cada uma.";

/** Resposta da server function → `Resultado` (sem dado real ou falha viram texto de erro). */
function resultadoDePenetracao(r: RespostaPenetracao): Resultado<Penetracao> {
  if (!r.dadosReais) return { ok: false, erro: SEM_FONTE };
  return r.ok ? { ok: true, dado: r.penetracao } : { ok: false, erro: r.erro };
}
function resultadoDeNaoCompra(r: RespostaNaoCompra): Resultado<NaoCompra> {
  if (!r.dadosReais) return { ok: false, erro: SEM_FONTE };
  return r.ok ? { ok: true, dado: r.naoCompra } : { ok: false, erro: r.erro };
}

/* ───────────────────────────── blocos de estado ───────────────────────────── */

/** Estes cartões têm carga PRÓPRIA (fora da rotina) e são só em valor: com a chave em peças/pedidos levam o selo (D-BI-09). */
const MOTIVO_SO_EM_VALOR: MotivoDaMetrica = {
  metrica: "valores",
  motivo: "este cartão ainda é só em valor",
};
const useSeloSoEmValor = () => (useMetrica().metrica === "valores" ? null : MOTIVO_SO_EM_VALOR);

const Calculando: React.FC<{ rotulo: string; linhas: number }> = ({ rotulo, linhas }) => (
  <div
    aria-busy="true"
    aria-label={rotulo}
    data-estado="carregando"
    className="space-y-2 px-1 py-1"
  >
    <p className="text-[13px]" style={{ color: T.textoFraco }}>
      calculando…
    </p>
    {Array.from({ length: linhas }, (_, i) => (
      <div
        key={i}
        className="h-6 animate-pulse rounded motion-reduce:animate-none"
        style={{ background: T.borda, width: `${100 - (i % 3) * 8}%` }}
      />
    ))}
  </div>
);

const ErroIsolado: React.FC<{ erro: string; onTentarDeNovo: () => void }> = ({
  erro,
  onTentarDeNovo,
}) => (
  <div role="alert" data-estado="erro" className="flex flex-wrap items-center gap-3 px-1 py-2">
    <p className="min-w-0 flex-1 text-[13.5px] leading-snug" style={{ color: T.texto }}>
      {erro} Nenhum número foi exibido para não mostrar dado incompleto.
    </p>
    <button
      type="button"
      onClick={onTentarDeNovo}
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[13.5px] font-semibold transition-colors hover:bg-[var(--bi-card-active)]"
      style={{ borderColor: T.borda, color: T.texto }}
    >
      <RefreshCw size={14} aria-hidden="true" />
      Tentar de novo
    </button>
  </div>
);

const Vazio: React.FC<{ texto: string }> = ({ texto }) => (
  <p
    data-estado="vazio"
    className="px-1 py-6 text-center text-[13.5px] leading-snug"
    style={{ color: T.textoFraco }}
  >
    {texto}
  </p>
);

/** Conteúdo esmaecido enquanto o dado de outra consulta ainda está na tela. */
const Esmaecivel: React.FC<{ velho: boolean; children: React.ReactNode }> = ({
  velho,
  children,
}) => (
  <div
    aria-busy={velho}
    data-atualizando={velho ? "sim" : undefined}
    className="transition-opacity duration-200 motion-reduce:transition-none"
    style={{ opacity: velho ? 0.5 : 1 }}
  >
    {children}
  </div>
);

/** Mensagem de quando não há linha: o motivo escrito pela API (período inaplicável, sem venda, nenhum item…). */
const motivoVazio = (avisos: string[], periodo: string, preferir: string): string => {
  if (periodo === "não se aplica" && avisos[0]) return avisos[0];
  return avisos.find((a) => a.includes(preferir)) ?? avisos[0] ?? "Sem dados.";
};

/* ───────────────────────────── penetração ───────────────────────────── */

const Barra: React.FC<{ valor: number }> = ({ valor }) => (
  <div
    aria-hidden="true"
    className="mt-1 h-1 overflow-hidden rounded-full"
    style={{ background: mix(T.textoFraco, 22) }}
  >
    <div
      className="h-full rounded-full"
      style={{ width: `${Math.max(0, Math.min(100, valor))}%`, background: T.terracotta }}
    />
  </div>
);

const CelulaDaClasse: React.FC<{
  classe: ClasseDePenetracao;
  l: PenetracaoDoCliente | undefined;
}> = ({ classe, l }) =>
  l ? (
    <>
      <span className="tabular-nums">
        {classe}: {num(l.comprados)} de {num(l.universo)} ({pct(l.pct, 0)})
      </span>
      <Barra valor={l.pct} />
    </>
  ) : (
    <span style={{ color: T.textoFraco }}>{classe}: —</span>
  );

const CelulaDoResumo: React.FC<{
  classe: ClasseDePenetracao;
  r: ResumoDePenetracao | undefined;
}> = ({ classe, r }) =>
  r && r.pctCarteira !== null ? (
    <>
      <span className="font-bold tabular-nums" style={{ color: T.branco }}>
        {classe}: {num(r.comprados)} de {num(r.universo)} ({pct(r.pctCarteira, 0)})
      </span>
      <Barra valor={r.pctCarteira} />
      <span className="mt-0.5 block text-[13px] tabular-nums" style={{ color: T.textoFraco }}>
        média {pct(r.mediaDosClientes ?? 0, 0)} · mediana {pct(r.mediana ?? 0, 0)}
      </span>
    </>
  ) : (
    <span style={{ color: T.textoFraco }}>{classe}: —</span>
  );

const TH = "px-2 py-1.5 text-left text-[13px] font-semibold whitespace-nowrap";
const itensDe = (l: PenetracaoDoCliente | undefined) => (l ? l.universo - l.comprados : 0);

const TabelaDePenetracao: React.FC<{
  p: Penetracao;
  selecionado: number | null;
  onSelecionar: (c: ClienteNaMatriz) => void;
}> = ({ p, selecionado, onSelecionar }) => {
  const clientes = useMemo(() => maioresClientes(p.linhas), [p.linhas]);
  const resumo = (c: ClasseDePenetracao) => p.resumo.find((r) => r.classe === c);
  return (
    <table className="w-full table-fixed border-collapse text-[13.5px]" style={{ color: T.texto }}>
      <caption className="sr-only">Penetração dos maiores clientes na curva ABC</caption>
      <thead style={{ color: T.textoFraco }}>
        <tr>
          <th scope="col" className={TH} style={{ width: "26%" }}>
            Cliente
          </th>
          <th scope="col" className={`${TH} text-right`} style={{ width: 96 }}>
            Faturamento
          </th>
          <th scope="col" className={TH}>
            A (maior venda)
          </th>
          <th scope="col" className={TH}>
            B
          </th>
          <th scope="col" className={`${TH} text-right`} style={{ width: 112 }}>
            Não compra A/B
          </th>
        </tr>
      </thead>
      <tbody>
        <tr data-linha="resumo" style={{ background: mix(T.terracotta, 8) }}>
          <th
            scope="row"
            className="px-2 py-1.5 text-left align-top text-[13.5px] font-bold"
            style={{ color: T.branco }}
          >
            Carteira
            <span className="block text-[13px] font-normal" style={{ color: T.textoFraco }}>
              {num(p.clientes)} clientes ativos
            </span>
          </th>
          <td className="px-2 py-1.5" />
          <td className="px-2 py-1.5 align-top">
            <CelulaDoResumo classe="A" r={resumo("A")} />
          </td>
          <td className="px-2 py-1.5 align-top">
            <CelulaDoResumo classe="B" r={resumo("B")} />
          </td>
          <td className="px-2 py-1.5" />
        </tr>
        {clientes.map((c) => {
          const sel = c.clienteId === selecionado;
          return (
            <tr
              key={c.clienteId}
              data-linha="cliente"
              aria-selected={sel}
              onClick={() => onSelecionar(c)}
              className="cursor-pointer border-t transition-colors hover:bg-[var(--bi-card-active)]"
              style={{
                borderColor: T.borda,
                background: sel ? T.cardAtivo : undefined,
                boxShadow: sel ? `inset 3px 0 0 ${T.terracotta}` : undefined,
              }}
            >
              <th scope="row" className="px-2 py-1 text-left align-top font-normal">
                <button
                  type="button"
                  aria-pressed={sel}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelecionar(c);
                  }}
                  className="block w-full cursor-pointer truncate rounded text-left"
                  style={{ color: T.branco, fontWeight: sel ? 700 : 500 }}
                  title={c.cliente}
                >
                  {c.cliente}
                </button>
              </th>
              <td
                className="px-2 py-1 text-right align-top whitespace-nowrap tabular-nums"
                title={brl(c.faturamento)}
              >
                {brlCurto(c.faturamento)}
              </td>
              <td className="px-2 py-1 align-top">
                <CelulaDaClasse classe="A" l={c.A} />
              </td>
              <td className="px-2 py-1 align-top">
                <CelulaDaClasse classe="B" l={c.B} />
              </td>
              <td
                className="px-2 py-1 text-right align-top tabular-nums"
                title={`A: ${num(itensDe(c.A))} · B: ${num(itensDe(c.B))}`}
              >
                {num(c.naoCompra)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

export interface PropsDosCartoes {
  servicos: Pick<Servicos, "penetracao" | "naoCompra">;
  filtro: FiltroGlobal;
}

/**
 * Os dois cartões novos da aba Curva ABC. Cada um tem a sua carga assíncrona (server function própria): os cartões
 * da rotina não esperam por eles e o erro de um não derruba os outros.
 */
export const CartoesDePenetracao: React.FC<PropsDosCartoes> = ({ servicos, filtro }) => {
  const chave = chaveDoFiltro(filtro);
  const [cliente, setCliente] = useState<{ id: number; nome: string } | null>(null);
  const filtroRef = useRef(filtro);
  filtroRef.current = filtro;
  const aberto = useRef<HTMLDivElement>(null);

  const pen = useCarga<Penetracao>(servicos.penetracao ? chave : null, async () =>
    resultadoDePenetracao(await servicos.penetracao!(filtroRef.current)),
  );
  const nao = useCarga<NaoCompra>(
    servicos.naoCompra && cliente ? `${chave}|${cliente.id}` : null,
    async () => resultadoDeNaoCompra(await servicos.naoCompra!(filtroRef.current, cliente!.id)),
  );

  // O cartão novo abre abaixo da tabela: traz-se à vista (sem animação).
  useEffect(() => {
    if (cliente) aberto.current?.scrollIntoView?.({ block: "nearest" });
  }, [cliente]);

  const selecionar = (c: ClienteNaMatriz) => setCliente({ id: c.clienteId, nome: c.cliente });
  const seloSoEmValor = useSeloSoEmValor();
  const e = pen.estado;
  const seloPen = e.estado === "pronto" ? seloDaAplicacao(e.dado.aplicacao, filtro) : null;

  return (
    <>
      <Cartao
        tipo="curva_abc.penetracao"
        titulo="Penetração dos clientes na curva ABC"
        dicionarioId="curva_abc.penetracao"
        subtitulo={
          e.estado === "pronto" && e.dado.rotuloPeriodo
            ? `15 maiores clientes por faturamento no recorte · ${e.dado.rotuloPeriodo}`
            : "15 maiores clientes por faturamento no recorte"
        }
        span={12}
        seloDaMetrica={seloSoEmValor}
        {...(seloPen ? { selo: seloPen } : {})}
      >
        {e.estado === "carregando" && <Calculando rotulo="Calculando a penetração" linhas={6} />}
        {e.estado === "erro" && <ErroIsolado erro={e.erro} onTentarDeNovo={pen.tentarDeNovo} />}
        {e.estado === "pronto" && (
          <Esmaecivel velho={e.chave !== chave}>
            {e.dado.linhas.length === 0 ? (
              <Vazio texto={motivoVazio(e.dado.avisos, e.dado.aplicacao.periodo, "Sem venda")} />
            ) : (
              <>
                <TabelaDePenetracao
                  p={e.dado}
                  selecionado={cliente?.id ?? null}
                  onSelecionar={selecionar}
                />
                <p
                  className="px-2 pt-1.5 text-[13px] leading-snug"
                  style={{ color: T.textoFraco }}
                  title={e.dado.avisos[0]}
                >
                  {LEGENDA}
                </p>
              </>
            )}
          </Esmaecivel>
        )}
      </Cartao>

      {cliente && (
        <div
          ref={aberto}
          style={{ gridColumn: "span 12 / span 12" }}
          className="flex min-w-0 flex-col"
        >
          <CartaoNaoCompra
            nome={cliente.nome}
            estado={nao.estado}
            chave={`${chave}|${cliente.id}`}
            clienteId={cliente.id}
            filtro={filtro}
            onTentarDeNovo={nao.tentarDeNovo}
          />
        </div>
      )}
    </>
  );
};

/* ───────────────────────────── não compra ───────────────────────────── */

const CartaoNaoCompra: React.FC<{
  nome: string;
  estado: EstadoDaCarga<NaoCompra>;
  chave: string;
  clienteId: number;
  filtro: FiltroGlobal;
  onTentarDeNovo: () => void;
}> = ({ nome, estado, chave, clienteId, filtro, onTentarDeNovo }) => {
  const [visiveis, setVisiveis] = useState(LOTE);
  const seloSoEmValor = useSeloSoEmValor();
  useEffect(() => setVisiveis(LOTE), [clienteId]);
  // Dado de OUTRO cliente nunca fica na tela (só o do mesmo cliente, de outro filtro, fica esmaecido).
  const dado = estado.estado === "pronto" && estado.dado.clienteId === clienteId ? estado : null;
  const carregando = estado.estado === "carregando" || (estado.estado === "pronto" && !dado);
  const selo = dado ? seloDaAplicacao(dado.dado.aplicacao, filtro) : null;

  const exportar = () => {
    if (!dado) return;
    baixarCsv(gerarCsvNaoCompra(dado.dado.linhas), nomeDoArquivoNaoCompra(nome, new Date()));
  };
  const botao = (
    <button
      type="button"
      onClick={exportar}
      disabled={!dado || dado.dado.linhas.length === 0}
      className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-semibold transition-colors hover:bg-[var(--bi-card-active)] disabled:cursor-not-allowed disabled:opacity-50"
      style={{ borderColor: mix(T.terracotta, 47), color: T.terracottaClaro }}
      data-exclude-from-export="true"
    >
      <Download size={14} aria-hidden="true" />
      Exportar CSV
    </button>
  );

  return (
    <Cartao
      tipo="curva_abc.nao_compra"
      titulo={`Itens A e B que ${nome} não leva`}
      dicionarioId="curva_abc.nao_compra"
      {...(dado?.dado.rotuloPeriodo ? { subtitulo: `Recorte ${dado.dado.rotuloPeriodo}` } : {})}
      span={12}
      seloDaMetrica={seloSoEmValor}
      extra={botao}
      {...(selo ? { selo } : {})}
    >
      {carregando && <Calculando rotulo="Calculando os itens que o cliente não leva" linhas={5} />}
      {estado.estado === "erro" && (
        <ErroIsolado erro={estado.erro} onTentarDeNovo={onTentarDeNovo} />
      )}
      {dado && (
        <Esmaecivel velho={dado.chave !== chave}>
          {dado.dado.linhas.length === 0 ? (
            <Vazio
              texto={motivoVazio(dado.dado.avisos, dado.dado.aplicacao.periodo, "Nenhum item")}
            />
          ) : (
            <ListaDeNaoCompra
              d={dado.dado}
              visiveis={visiveis}
              onMais={() => setVisiveis((v) => v + LOTE)}
            />
          )}
        </Esmaecivel>
      )}
    </Cartao>
  );
};

const ListaDeNaoCompra: React.FC<{ d: NaoCompra; visiveis: number; onMais: () => void }> = ({
  d,
  visiveis,
  onMais,
}) => {
  const mostradas: LinhaDeNaoCompra[] = d.linhas.slice(0, visiveis);
  return (
    <div>
      <p className="px-2 pb-1 text-[13px]" style={{ color: T.textoFraco }}>
        {num(d.linhas.length)} itens, do maior valor na curva para o menor · mostrando{" "}
        {num(mostradas.length)}
      </p>
      {d.cortou && (
        <p
          role="status"
          data-aviso="cortou"
          className="mx-2 mb-1 rounded px-2 py-1 text-[13px] leading-snug"
          style={{ background: mix(T.ambarClaro, 14), color: T.ambarClaro }}
        >
          Lista cortada nos {num(d.limite)} itens de maior valor: há mais itens A/B que o cliente
          não leva. O CSV traz os mesmos {num(d.limite)}.
        </p>
      )}
      <div
        tabIndex={0}
        role="region"
        aria-label="Itens que o cliente não leva"
        className="overflow-y-auto rounded"
        style={{ maxHeight: 336 }}
      >
        <table
          className="w-full table-fixed border-collapse text-[13.5px]"
          style={{ color: T.texto }}
        >
          <thead className="sticky top-0" style={{ background: T.card, color: T.textoFraco }}>
            <tr>
              <th scope="col" className={TH} style={{ width: 120 }}>
                Código
              </th>
              <th scope="col" className={TH}>
                Item (descrição · indústria)
              </th>
              <th scope="col" className={TH} style={{ width: 64 }}>
                Classe
              </th>
              <th scope="col" className={`${TH} text-right`} style={{ width: 140 }}>
                Valor na curva
              </th>
            </tr>
          </thead>
          <tbody>
            {mostradas.map((l) => (
              <tr
                key={`${l.industriaId}|${l.codigo}`}
                data-linha="item"
                className="border-t"
                style={{ borderColor: T.borda }}
              >
                <td
                  className="whitespace-nowrap px-2 py-1 font-semibold"
                  style={{ fontFamily: MONO, color: T.branco }}
                >
                  {l.codigo}
                </td>
                <td
                  className="truncate px-2 py-1"
                  title={`${l.codigo} · ${l.produto} · ${l.industria}`}
                >
                  {l.produto ? `${l.produto} · ` : ""}
                  <span style={{ color: T.textoFraco }}>{l.industria}</span>
                </td>
                <td className="px-2 py-1 font-bold" style={{ color: T.branco }}>
                  {l.classe}
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{brl(l.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {visiveis < d.linhas.length && (
          <button
            type="button"
            onClick={onMais}
            className="my-1.5 ml-2 h-8 cursor-pointer rounded-md border px-3 text-[13px] font-semibold transition-colors hover:bg-[var(--bi-card-active)]"
            style={{ borderColor: T.borda, color: T.texto }}
          >
            Mostrar mais {num(Math.min(LOTE, d.linhas.length - visiveis))}
          </button>
        )}
      </div>
    </div>
  );
};
