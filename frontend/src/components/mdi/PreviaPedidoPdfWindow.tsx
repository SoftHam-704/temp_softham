import * as React from "react";
import { isAxiosError } from "axios";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  FileUp,
  Loader2,
  ScanSearch,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";

const LIMITE_PDF_BYTES = 20 * 1024 * 1024;

type Produto = {
  id: string;
  codigo: string;
  descricao: string;
};

type Match =
  | {
      estado: "resolvido";
      regra: "de_para_cliente" | "exato" | "normalizado" | "sufixo_tecnico" | "conversao";
      produto: Produto;
      deParaId?: string;
    }
  | { estado: "ambiguo"; candidatos: Produto[] }
  | { estado: "nao_encontrado" };

type ItemPrevia = {
  codigoCliente: string;
  codigoFabrica: string;
  descricao: string;
  quantidade: number;
  unidade: string;
  valorUnitario: string;
  valorTotal: string;
  match: Match;
  evidencia: { offsetInicio: number; trecho: string };
};

type PreviaPronta = {
  estado: "pronta";
  layout: "solopes-v1" | "ia-texto-v1";
  resumo: {
    itens: number;
    codigosFabricaDistintos: number;
    pecas: number;
    semFinanceiro: boolean;
    casados: number;
    ambiguos: number;
    naoEncontrados: number;
  };
  itens: ItemPrevia[];
  avisoDeCusto?: string | null;
};

type PreviaRecusada = {
  estado: "recusada";
  codigo: string;
  mensagem: string;
};

type FalhaDaTela = { titulo: string; detalhe: string };

type ClienteDoContexto = {
  cli_codigo: number;
  cli_nomred: string | null;
  cli_nome: string | null;
  cli_fantasia: string | null;
};

type IndustriaDoContexto = {
  for_codigo: number;
  for_nomered: string | null;
  for_nome: string | null;
};

const rotuloDaRegra: Record<Extract<Match, { estado: "resolvido" }>["regra"], string> = {
  de_para_cliente: "Escolha lembrada para este cliente",
  exato: "Código informado",
  normalizado: "Código normalizado",
  sufixo_tecnico: "Tipo técnico removido",
  conversao: "Código de conversão",
};

function mensagemDeFalha(status: number | undefined, codigo: string | undefined): FalhaDaTela {
  if (status === 401)
    return { titulo: "Sessão necessária", detalhe: "Entre novamente para conferir um pedido." };
  if (status === 403)
    return {
      titulo: "Catálogo indisponível",
      detalhe: "Esta sessão não está autorizada para o laboratório.",
    };
  if (status === 413 || codigo === "PDF_MAIOR_QUE_LIMITE") {
    return { titulo: "Arquivo acima do limite", detalhe: "Envie um PDF de até 20 MB." };
  }
  if (status === 415 || codigo === "TIPO_DE_ARQUIVO_INVALIDO") {
    return { titulo: "Tipo de arquivo inválido", detalhe: "Envie somente um PDF digital." };
  }
  if (codigo === "CONTEXTO_DA_PREVIA_INVALIDO") {
    return {
      titulo: "Contexto obrigatório",
      detalhe: "Escolha o cliente e a indústria antes de enviar o PDF.",
    };
  }
  if (codigo === "CONTEXTO_DA_PREVIA_NAO_ENCONTRADO") {
    return {
      titulo: "Contexto indisponível",
      detalhe: "O cliente ou a indústria não está disponível nesta sessão.",
    };
  }
  if (codigo === "PDF_IA_LIMITE_DIARIO_ATINGIDO" || status === 429) {
    return {
      titulo: "Limite diário atingido",
      detalhe: "Você já usou as análises de PDF por IA disponíveis hoje. Tente novamente amanhã.",
    };
  }
  if (codigo === "PDF_IA_DESLIGADA" || codigo === "PDF_IA_CONTRATO_DE_DADOS_NAO_CONFIRMADO") {
    return {
      titulo: "Análise assistida indisponível",
      detalhe: "A análise por IA ainda não foi ativada com segurança neste ambiente.",
    };
  }
  if (codigo?.startsWith("PDF_IA_")) {
    return {
      titulo: "Análise assistida não concluída",
      detalhe: "Nenhuma informação foi aproveitada. A prévia continua bloqueada para conferência.",
    };
  }
  return {
    titulo: "Não foi possível gerar a prévia",
    detalhe: "O arquivo não foi guardado. Tente novamente.",
  };
}

function BadgeMatch({ match }: { match: Match }) {
  if (match.estado === "resolvido") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-iris/15 px-2 py-1 text-[12px] font-semibold text-iris-bright">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Identificado
      </span>
    );
  }
  if (match.estado === "ambiguo") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-attention/15 px-2 py-1 text-[12px] font-semibold text-attention">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Decisão humana
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-risk/15 px-2 py-1 text-[12px] font-semibold text-risk">
      <XCircle className="h-3.5 w-3.5" aria-hidden /> Não encontrado
    </span>
  );
}

function LinhaItem({ item, indice }: { item: ItemPrevia; indice: number }) {
  const [aberta, setAberta] = React.useState(false);
  const produto = item.match.estado === "resolvido" ? item.match.produto : null;

  return (
    <li className="border-b border-white/[0.08] last:border-0">
      <div className="grid min-w-[860px] grid-cols-[44px_150px_minmax(250px,1fr)_120px_200px_110px] items-center gap-3 px-5 py-3">
        <span className="font-mono text-[12px] text-foreground/40">
          {String(indice + 1).padStart(3, "0")}
        </span>
        <div>
          <p className="font-mono text-[12px] font-semibold text-foreground">
            {item.codigoFabrica}
          </p>
          <p className="mt-0.5 text-[12px] text-foreground/45">ERP: {item.codigoCliente}</p>
        </div>
        <div className="min-w-0">
          <p className="truncate text-[12.5px] text-foreground/80" title={item.descricao}>
            {item.descricao}
          </p>
          {produto ? (
            <p
              className="mt-0.5 truncate font-mono text-[12px] text-foreground/45"
              title={produto.descricao}
            >
              {produto.codigo} · {produto.descricao}
            </p>
          ) : item.match.estado === "ambiguo" ? (
            <p className="mt-0.5 text-[12px] text-attention/85">
              {item.match.candidatos.length} candidatos no catálogo
            </p>
          ) : (
            <p className="mt-0.5 text-[12px] text-risk/80">
              Sem equivalente no catálogo disponível
            </p>
          )}
        </div>
        <span className="font-mono text-[12px] text-foreground/75">
          {item.quantidade} {item.unidade}
        </span>
        <div>
          <BadgeMatch match={item.match} />
          {item.match.estado === "resolvido" && (
            <p className="mt-1 text-[12px] text-foreground/45">{rotuloDaRegra[item.match.regra]}</p>
          )}
        </div>
        <button
          type="button"
          aria-expanded={aberta}
          onClick={() => setAberta((valor) => !valor)}
          className="inline-flex items-center justify-self-end gap-1 text-[12px] font-semibold text-foreground/60 hover:text-iris focus:outline-none focus:ring-1 focus:ring-iris"
        >
          Evidência{" "}
          {aberta ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>
      {aberta && (
        <div className="mx-5 mb-3 ml-[194px] rounded-lg border border-white/[0.09] bg-black/15 px-3 py-2.5">
          {item.match.estado === "ambiguo" && (
            <div className="mb-2 border-b border-white/[0.08] pb-2">
              <p className="text-[12px] font-semibold text-attention">
                Candidatos para conferência humana
              </p>
              <ul className="mt-1 space-y-0.5 text-[12px] text-foreground/65">
                {item.match.candidatos.map((candidato) => (
                  <li key={candidato.id}>
                    {candidato.codigo} · {candidato.descricao}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[12px] text-foreground/45">
                Esta prévia não escolhe nem grava a decisão.
              </p>
            </div>
          )}
          <p className="font-mono text-[12px] uppercase tracking-wide text-foreground/40">
            Trecho lido · posição {item.evidencia.offsetInicio}
          </p>
          <p className="mt-1 break-words font-mono text-[12px] leading-5 text-foreground/70">
            {item.evidencia.trecho}
          </p>
        </div>
      )}
    </li>
  );
}

export function PreviaPedidoPdfWindow() {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = React.useState<File | null>(null);
  const [previa, setPrevia] = React.useState<PreviaPronta | null>(null);
  const [recusa, setRecusa] = React.useState<PreviaRecusada | null>(null);
  const [falha, setFalha] = React.useState<FalhaDaTela | null>(null);
  const [enviando, setEnviando] = React.useState(false);
  const [analisandoComIa, setAnalisandoComIa] = React.useState(false);
  const [buscaCliente, setBuscaCliente] = React.useState("");
  const [clientes, setClientes] = React.useState<ClienteDoContexto[]>([]);
  const [cliente, setCliente] = React.useState<ClienteDoContexto | null>(null);
  const [industrias, setIndustrias] = React.useState<IndustriaDoContexto[]>([]);
  const [industriaId, setIndustriaId] = React.useState<number | null>(null);
  const [carregandoClientes, setCarregandoClientes] = React.useState(false);

  React.useEffect(() => {
    let ativa = true;
    void api
      .get<{ data: IndustriaDoContexto[] }>("/suppliers")
      .then(({ data }) => {
        if (ativa) setIndustrias(data.data);
      })
      .catch(() => {
        if (ativa) setIndustrias([]);
      });
    return () => {
      ativa = false;
    };
  }, []);

  React.useEffect(() => {
    const termo = buscaCliente.trim();
    if (cliente || termo.length < 2) {
      setClientes([]);
      return;
    }

    let ativa = true;
    const atraso = window.setTimeout(() => {
      setCarregandoClientes(true);
      void api
        .get<{ data: ClienteDoContexto[] }>("/clients", {
          params: { search: termo, limit: 8, active: "true" },
        })
        .then(({ data }) => {
          if (ativa) setClientes(data.data);
        })
        .catch(() => {
          if (ativa) setClientes([]);
        })
        .finally(() => {
          if (ativa) setCarregandoClientes(false);
        });
    }, 250);

    return () => {
      ativa = false;
      window.clearTimeout(atraso);
    };
  }, [buscaCliente, cliente]);

  function limpar() {
    setArquivo(null);
    setPrevia(null);
    setRecusa(null);
    setFalha(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function enviar(arquivoEscolhido: File) {
    if (!cliente || industriaId === null) {
      setFalha({
        titulo: "Contexto obrigatório",
        detalhe: "Escolha o cliente e a indústria antes de enviar o PDF.",
      });
      return;
    }
    setArquivo(arquivoEscolhido);
    setPrevia(null);
    setRecusa(null);
    setFalha(null);
    if (arquivoEscolhido.size > LIMITE_PDF_BYTES) {
      setFalha({ titulo: "Arquivo acima do limite", detalhe: "Envie um PDF de até 20 MB." });
      return;
    }

    setEnviando(true);
    try {
      const { data } = await api.post<PreviaPronta>("/orders/previa-pdf", arquivoEscolhido, {
        headers: { "Content-Type": "application/pdf" },
        params: { cli_codigo: cliente.cli_codigo, industria_id: industriaId },
      });
      setPrevia(data);
    } catch (erro) {
      if (isAxiosError<PreviaRecusada & { code?: string }>(erro)) {
        if (erro.response?.status === 422 && erro.response.data?.estado === "recusada") {
          setRecusa(erro.response.data);
        } else {
          setFalha(mensagemDeFalha(erro.response?.status, erro.response?.data?.code));
        }
      } else {
        setFalha(mensagemDeFalha(undefined, undefined));
      }
    } finally {
      setEnviando(false);
    }
  }

  async function analisarComIa() {
    if (!arquivo || !cliente || industriaId === null) return;
    setFalha(null);
    setAnalisandoComIa(true);
    try {
      const { data } = await api.post<PreviaPronta>("/orders/previa-pdf/analisar-com-ia", arquivo, {
        headers: { "Content-Type": "application/pdf" },
        params: { cli_codigo: cliente.cli_codigo, industria_id: industriaId },
      });
      setRecusa(null);
      setPrevia(data);
    } catch (erro) {
      if (isAxiosError<{ code?: string }>(erro)) {
        setFalha(mensagemDeFalha(erro.response?.status, erro.response?.data?.code));
      } else {
        setFalha(mensagemDeFalha(undefined, undefined));
      }
    } finally {
      setAnalisandoComIa(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[oklch(0.14_0.02_220)]">
      <div className="shrink-0 border-b border-white/[0.1] bg-[linear-gradient(135deg,oklch(0.175_0.035_220),oklch(0.135_0.02_220))] px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-iris">
              Prévia de pedido
            </p>
            <h2 className="mt-1 text-[18px] font-semibold text-foreground">Conferência de PDF</h2>
            <p className="mt-1 text-[12px] text-foreground/55">
              Leitura local e efêmera. Nenhum pedido é criado nesta etapa.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {previa && (
              <span className="rounded-full border border-iris/25 bg-iris/10 px-2.5 py-1 text-[12px] font-semibold text-iris-bright">
                layout {previa.layout}
              </span>
            )}
            <button
              type="button"
              onClick={limpar}
              className="h-8 rounded-md border border-white/15 px-3 text-[12px] font-semibold text-foreground/70 hover:bg-white/[0.06]"
            >
              Nova prévia
            </button>
          </div>
        </div>
      </div>

      {!previa && !recusa && !falha && (
        <div className="flex min-h-0 flex-1 items-center justify-center p-8">
          <div className="w-full max-w-xl space-y-4">
            <section className="rounded-xl border border-white/[0.1] bg-white/[0.035] p-4">
              <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/45">
                Contexto da conferência
              </p>
              <p className="mt-1 text-[12px] leading-5 text-foreground/60">
                O PDF não escolhe o escopo. Confirme cliente e indústria antes do envio.
              </p>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="relative">
                  <label
                    className="text-[12px] font-medium text-foreground/70"
                    htmlFor="pdf-cliente"
                  >
                    Cliente
                  </label>
                  {cliente ? (
                    <div className="mt-1 flex min-h-9 items-center justify-between gap-2 rounded-md border border-iris/30 bg-iris/[0.08] px-2.5 text-[12px] text-foreground">
                      <span className="truncate">
                        {cliente.cli_nomred ??
                          cliente.cli_fantasia ??
                          cliente.cli_nome ??
                          `Cliente ${cliente.cli_codigo}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCliente(null);
                          setBuscaCliente("");
                        }}
                        className="shrink-0 text-[12px] font-semibold text-iris-bright hover:underline"
                      >
                        Trocar
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        id="pdf-cliente"
                        value={buscaCliente}
                        onChange={(event) => setBuscaCliente(event.target.value)}
                        placeholder="Buscar cliente"
                        autoComplete="off"
                        className="mt-1 h-9 w-full rounded-md border border-white/[0.13] bg-black/[0.16] px-2.5 text-[12px] text-foreground outline-none placeholder:text-foreground/35 focus:border-iris/60"
                      />
                      {(clientes.length > 0 || carregandoClientes) && (
                        <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-white/[0.12] bg-[oklch(0.16_0.025_220)] shadow-xl">
                          {carregandoClientes && clientes.length === 0 ? (
                            <p className="px-2.5 py-2 text-[12px] text-foreground/50">Buscando…</p>
                          ) : (
                            clientes.map((opcao) => (
                              <button
                                type="button"
                                key={opcao.cli_codigo}
                                onClick={() => {
                                  setCliente(opcao);
                                  setClientes([]);
                                }}
                                className="block w-full border-b border-white/[0.07] px-2.5 py-2 text-left text-[12px] text-foreground/75 last:border-0 hover:bg-white/[0.06]"
                              >
                                <span className="font-medium">
                                  {opcao.cli_nomred ?? opcao.cli_fantasia ?? opcao.cli_nome}
                                </span>
                                <span className="ml-1.5 font-mono text-foreground/40">
                                  #{opcao.cli_codigo}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div>
                  <label
                    className="text-[12px] font-medium text-foreground/70"
                    htmlFor="pdf-industria"
                  >
                    Indústria
                  </label>
                  <select
                    id="pdf-industria"
                    value={industriaId ?? ""}
                    onChange={(event) =>
                      setIndustriaId(event.target.value ? Number(event.target.value) : null)
                    }
                    className="mt-1 h-9 w-full rounded-md border border-white/[0.13] bg-[oklch(0.145_0.02_220)] px-2.5 text-[12px] text-foreground outline-none focus:border-iris/60"
                  >
                    <option value="">Selecionar indústria</option>
                    {industrias.map((opcao) => (
                      <option key={opcao.for_codigo} value={opcao.for_codigo}>
                        {opcao.for_nomered ?? opcao.for_nome ?? `Indústria ${opcao.for_codigo}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            <label
              className={`flex w-full flex-col items-center rounded-2xl border border-dashed px-8 py-10 text-center transition-colors ${
                cliente && industriaId !== null
                  ? "cursor-pointer border-iris/45 bg-iris/[0.04] hover:bg-iris/[0.08]"
                  : "cursor-not-allowed border-white/[0.12] bg-white/[0.02] opacity-60"
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                accept="application/pdf,.pdf"
                disabled={!cliente || industriaId === null || enviando || analisandoComIa}
                className="sr-only"
                onChange={(event) => {
                  const escolhido = event.target.files?.[0];
                  if (escolhido) void enviar(escolhido);
                }}
              />
              {enviando || analisandoComIa ? (
                <Loader2 className="h-9 w-9 animate-spin text-iris" aria-hidden />
              ) : (
                <FileUp className="h-9 w-9 text-iris" aria-hidden />
              )}
              <span className="mt-4 text-[15px] font-semibold text-foreground">
                {analisandoComIa
                  ? "Analisando com IA…"
                  : enviando
                    ? "Lendo o PDF…"
                    : "Selecionar pedido em PDF"}
              </span>
              <span className="mt-2 max-w-sm text-[12px] leading-5 text-foreground/55">
                Somente PDF digital, até 20 MB. O arquivo é processado em memória e descartado ao
                fim da resposta.
              </span>
            </label>
          </div>
        </div>
      )}

      {(recusa || falha) && (
        <div className="flex min-h-0 flex-1 items-center justify-center p-8">
          <div className="w-full max-w-xl rounded-2xl border border-attention/30 bg-attention/[0.06] p-7 text-center">
            <FileSearch className="mx-auto h-9 w-9 text-attention" aria-hidden />
            <h3 className="mt-4 text-[17px] font-semibold text-foreground">
              {recusa ? "Este PDF ainda não pode ser lido" : falha!.titulo}
            </h3>
            <p className="mt-2 text-[13px] leading-6 text-foreground/65">
              {recusa?.mensagem ?? falha!.detalhe}
            </p>
            {recusa && (
              <p className="mt-2 font-mono text-[12px] uppercase tracking-wide text-foreground/40">
                {recusa.codigo}
              </p>
            )}
            {recusa?.codigo === "LAYOUT_NAO_RECONHECIDO" && arquivo && (
              <div className="mt-5 rounded-lg border border-iris/25 bg-iris/[0.06] px-4 py-3 text-left">
                <p className="text-[12px] font-semibold text-iris-bright">
                  Tentar análise assistida
                </p>
                <p className="mt-1 text-[12px] leading-5 text-foreground/60">
                  A análise envia somente o texto extraído para o provedor aprovado. Ela não cria
                  pedido, não aplica preço e ainda exige sua conferência.
                </p>
                <button
                  type="button"
                  disabled={analisandoComIa}
                  onClick={() => void analisarComIa()}
                  className="mt-3 h-9 rounded-md border border-iris/40 bg-iris/15 px-3 text-[12px] font-semibold text-iris-bright hover:bg-iris/25 disabled:opacity-60"
                >
                  {analisandoComIa ? "Analisando…" : "Analisar com IA"}
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={limpar}
              className="mt-6 h-9 rounded-md bg-iris px-4 text-[12px] font-semibold text-background hover:brightness-110"
            >
              Escolher outro PDF
            </button>
          </div>
        </div>
      )}

      {previa && (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid gap-3 border-b border-white/[0.08] p-5 md:grid-cols-4">
            {[
              { rotulo: "Itens lidos", valor: previa.resumo.itens },
              { rotulo: "Peças", valor: previa.resumo.pecas },
              {
                rotulo:
                  previa.resumo.casados === 0
                    ? "Cobertura deste catálogo"
                    : "Identificados no catálogo",
                valor: previa.resumo.casados === 0 ? "Sem correspondências" : previa.resumo.casados,
                informativo: previa.resumo.casados === 0,
              },
              {
                rotulo: "Para conferência",
                valor: previa.resumo.ambiguos + previa.resumo.naoEncontrados,
              },
            ].map((indicador) => (
              <div
                key={indicador.rotulo}
                className={`rounded-xl border px-4 py-3 ${
                  indicador.informativo
                    ? "border-iris/20 bg-iris/[0.055]"
                    : "border-white/[0.09] bg-white/[0.035]"
                }`}
              >
                <p className="font-mono text-[12px] uppercase tracking-[0.13em] text-foreground/45">
                  {indicador.rotulo}
                </p>
                <p
                  className={`mt-1 font-light ${
                    indicador.informativo
                      ? "text-[14px] font-medium text-iris-bright"
                      : "text-[24px] tabular-nums text-foreground"
                  }`}
                >
                  {indicador.valor}
                </p>
              </div>
            ))}
          </div>

          {previa.resumo.semFinanceiro && (
            <div className="mx-5 mt-4 flex items-start gap-2 rounded-lg border border-attention/25 bg-attention/[0.06] px-3 py-2.5 text-[12px] text-foreground/70">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-attention" aria-hidden />
              {previa.layout === "ia-texto-v1"
                ? "A IA só propôs itens e quantidades. Valores do arquivo não foram usados; preço continua sendo decidido pela tabela do sistema."
                : "Este pedido foi emitido sem valores financeiros. A prévia confere itens e quantidades."}
            </div>
          )}
          {previa.layout === "ia-texto-v1" && (
            <div className="mx-5 mt-4 flex items-start gap-2 rounded-lg border border-iris/25 bg-iris/[0.055] px-3 py-2.5 text-[12px] text-foreground/70">
              <ScanSearch className="mt-0.5 h-4 w-4 shrink-0 text-iris" aria-hidden />
              Este layout foi lido com assistência de IA. Confira cada item pela evidência antes de
              qualquer etapa futura.
            </div>
          )}
          {previa.avisoDeCusto && (
            <div className="mx-5 mt-4 flex items-start gap-2 rounded-lg border border-attention/25 bg-attention/[0.06] px-3 py-2.5 text-[12px] text-foreground/70">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-attention" aria-hidden />
              {previa.avisoDeCusto}
            </div>
          )}
          {previa.resumo.casados === 0 && (
            <div className="mx-5 mt-4 flex items-start gap-2 rounded-lg border border-white/[0.1] bg-white/[0.035] px-3 py-2.5 text-[12px] text-foreground/65">
              <ScanSearch className="mt-0.5 h-4 w-4 shrink-0 text-iris" aria-hidden />O layout foi
              reconhecido, mas nenhum código pertence ao catálogo disponível nesta sessão. Isto não
              altera o PDF nem cria um pedido.
            </div>
          )}

          <div className="mx-5 mt-4 overflow-hidden rounded-xl border border-white/[0.1] bg-black/[0.12]">
            <div className="flex min-w-[860px] items-center gap-2 border-b border-white/[0.08] px-5 py-3 text-[12px] font-semibold uppercase tracking-[0.14em] text-foreground/45">
              <ShieldCheck className="h-3.5 w-3.5 text-iris" aria-hidden />
              Itens extraídos com evidência de origem
            </div>
            <ul>
              {previa.itens.map((item, indice) => (
                <LinhaItem key={`${item.codigoFabrica}-${indice}`} item={item} indice={indice} />
              ))}
            </ul>
          </div>
          <p className="mx-5 my-4 text-[12px] text-foreground/45">
            Prévia somente para conferência. Não salva correções, não persiste o arquivo e não
            transmite pedido.
          </p>
        </div>
      )}
    </div>
  );
}
