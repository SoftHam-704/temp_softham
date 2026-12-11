import * as React from "react";
import { Search } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { maskCNPJ } from "@/lib/br-format";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  buscarClientes,
  duplicarParaRascunho,
  listarVendedores,
  mensagemDoErro,
  normalizarErro,
  trocarCliente,
  type ClienteBusca,
  type CorpoDaTroca,
  type ItemDaPrevia,
  type PedidoGravado,
  type PreviaDaTroca,
  type Rascunho,
  type VendedoresAtribuiveis,
} from "@/lib/pedido/api";
import { codigoNumerico, fmtDecimalTexto, fmtReais, qtdLegivel } from "@/lib/pedido/formato";
import { sentidoDaDiferenca } from "@/lib/pedido/troca";

/* ============================================================
   TrocaDeClienteDialog (Onda 1 B2) — dois caminhos, a MESMA tela:
     · «Trocar cliente»  : o pedido GRAVADO passa a ser de outro cliente (a versão que a tela viu vai no If-Match);
     · «Duplicar para outro cliente» (D-CV-08): cria um RASCUNHO com os itens do pedido, preços do cliente novo.
   Escolhe o cliente → o SERVIDOR reprecifica todos os itens pelo motor e devolve a PRÉVIA da diferença (preço antes/depois por
   item, totais, o que muda no cabeçalho, vendedor) SEM gravar. Só o botão de confirmar grava, com o `previa_id` da prévia que
   o REP viu; se algo mudou no meio, o servidor recusa (409) e a tela mostra a prévia nova. Esta tela não faz conta: tudo vem pronto.
   ============================================================ */

export interface AlvoDaTroca {
  pedido: string;
  industria: number;
  /** a versão do pedido que a lista leu (só a troca usa: vai no If-Match) */
  versao: number;
  clienteCodigo: number;
  cliente: string;
  modo: "trocar" | "duplicar";
}

type LinhaPrevia = { [K in keyof ItemDaPrevia]: ItemDaPrevia[K] };

const GRADE_TROCA = chaveGrade("pedido-troca-cliente");

const TEXTOS = {
  trocar: {
    titulo: "Trocar o cliente do pedido",
    resumo:
      "O pedido passa a ser do cliente que você escolher e TODOS os itens são recalculados com a tabela, os descontos e o canal dele. Você vê a diferença antes de gravar.",
    confirmar: "Gravar a troca",
    feito: "Cliente trocado.",
  },
  duplicar: {
    titulo: "Duplicar para outro cliente",
    resumo:
      "Cria um RASCUNHO (ainda não é pedido) com os itens deste pedido, nos preços do cliente que você escolher. O pedido de origem não muda. Você revisa e grava na janela de pedidos.",
    confirmar: "Criar o rascunho",
    feito: "Rascunho criado.",
  },
} as const;

export function TrocaDeClienteDialog({
  alvo,
  onFechar,
  onTrocado,
  onRascunho,
  onAbrirRascunho,
}: {
  alvo: AlvoDaTroca;
  onFechar: () => void;
  /** a troca foi gravada: a lista recarrega */
  onTrocado: (p: PedidoGravado) => void;
  /** o rascunho foi criado */
  onRascunho: (r: Rascunho) => void;
  onAbrirRascunho: (r: Rascunho) => void;
}) {
  const t = TEXTOS[alvo.modo];
  const [busca, setBusca] = React.useState("");
  const [achados, setAchados] = React.useState<ClienteBusca[]>([]);
  const [cliente, setCliente] = React.useState<ClienteBusca | null>(null);
  const [previa, setPrevia] = React.useState<PreviaDaTroca | null>(null);
  const [carregando, setCarregando] = React.useState(false);
  const [gravando, setGravando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [feito, setFeito] = React.useState<{ pedido?: PedidoGravado; rascunho?: Rascunho } | null>(
    null,
  );
  const [vendedores, setVendedores] = React.useState<VendedoresAtribuiveis | null>(null);
  const [vendedor, setVendedor] = React.useState("");
  const [motivo, setMotivo] = React.useState("");
  const cancelar = React.useRef<HTMLButtonElement>(null);

  /* busca de cliente com atraso; a resposta velha nunca sobrescreve a nova */
  React.useEffect(() => {
    const texto = busca.trim();
    if (cliente || texto.length < 2) {
      setAchados([]);
      return;
    }
    let vivo = true;
    const timer = window.setTimeout(() => {
      buscarClientes(texto)
        .then((l) => vivo && setAchados(l))
        .catch(() => vivo && setAchados([]));
    }, 300);
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [busca, cliente]);

  React.useEffect(() => {
    cancelar.current?.focus();
  }, []);

  const corpoDe = (cli: ClienteBusca, extra: Partial<CorpoDaTroca> = {}): CorpoDaTroca => ({
    cliente: cli.cli_codigo,
    ...(vendedor ? { vendedor: codigoNumerico(vendedor), vendedor_motivo: motivo.trim() } : {}),
    ...extra,
  });

  const chamar = (corpo: CorpoDaTroca) =>
    alvo.modo === "trocar"
      ? trocarCliente(alvo.pedido, alvo.industria, alvo.versao, corpo)
      : duplicarParaRascunho(alvo.pedido, alvo.industria, corpo);

  const pedirPrevia = async (cli: ClienteBusca): Promise<void> => {
    setCarregando(true);
    setErro(null);
    try {
      const r = await chamar(corpoDe(cli));
      setPrevia(r.previa);
      if (r.previa.vendedor.pode_escolher && !vendedores) {
        listarVendedores()
          .then(setVendedores)
          .catch(() => setVendedores(null));
      }
    } catch (e) {
      setPrevia(null);
      setErro(mensagemDoErro(normalizarErro(e)));
    } finally {
      setCarregando(false);
    }
  };

  const escolher = (cli: ClienteBusca) => {
    setCliente(cli);
    setAchados([]);
    setAviso(null);
    setVendedor("");
    setMotivo("");
    void pedirPrevia(cli);
  };

  const outroCliente = () => {
    setCliente(null);
    setPrevia(null);
    setErro(null);
    setAviso(null);
    setBusca("");
  };

  const confirmar = async (): Promise<void> => {
    if (!cliente || !previa || gravando) return;
    setGravando(true);
    setErro(null);
    try {
      const r = await chamar(corpoDe(cliente, { confirmar: true, previa_id: previa.previa_id }));
      if ("pedido" in r && r.pedido) {
        setFeito({ pedido: r.pedido });
        onTrocado(r.pedido);
      } else if ("rascunho" in r && r.rascunho) {
        setFeito({ rascunho: r.rascunho });
        onRascunho(r.rascunho);
      }
    } catch (e) {
      const n = normalizarErro(e);
      if (n.codigo === "PREVIA_MUDOU") {
        // algo mudou entre a prévia e a confirmação: nada foi gravado; mostra a prévia nova para o REP conferir de novo
        setAviso(n.mensagem);
        await pedirPrevia(cliente);
      } else {
        setErro(mensagemDoErro(n));
      }
    } finally {
      setGravando(false);
    }
  };

  const colunas = React.useMemo<DbGridCol<LinhaPrevia>[]>(
    () => [
      {
        key: "produto",
        label: "Produto",
        w: 250,
        flex: true,
        sortVal: (i) => i.produto,
        render: (i) => (
          <span title={i.erro?.mensagem ?? i.nome ?? ""}>
            <b className="pv1-mono">{i.produto}</b> <span className="pv1-mute">{i.nome ?? ""}</span>
            {i.era_manual && !i.erro && <span className="pv1-mute"> · preço digitado</span>}
            {i.erro && <span className="pv1-troca__erro-item"> · {i.erro.mensagem}</span>}
          </span>
        ),
      },
      {
        key: "quantidade",
        label: "Qtd",
        w: 70,
        align: "right",
        sortable: false,
        render: (i) => <span className="pv1-mono">{qtdLegivel(i.quantidade)}</span>,
      },
      {
        key: "puniliq_antes",
        label: "Preço antes",
        w: 104,
        align: "right",
        sortable: false,
        render: (i) => <span className="pv1-mono">{fmtDecimalTexto(i.puniliq_antes) || "—"}</span>,
      },
      {
        key: "puniliq_depois",
        label: "Preço depois",
        w: 108,
        align: "right",
        sortable: false,
        render: (i) => (
          <b className="pv1-mono">{i.erro ? "—" : fmtDecimalTexto(i.puniliq_depois) || "—"}</b>
        ),
      },
      {
        key: "totliquido_antes",
        label: "Total antes",
        w: 112,
        align: "right",
        sortable: false,
        render: (i) => (
          <span className="pv1-mono">{fmtDecimalTexto(i.totliquido_antes) || "—"}</span>
        ),
      },
      {
        key: "totliquido_depois",
        label: "Total depois",
        w: 116,
        align: "right",
        sortable: false,
        render: (i) => (
          <b className="pv1-mono">{i.erro ? "—" : fmtDecimalTexto(i.totliquido_depois) || "—"}</b>
        ),
      },
      {
        key: "diferenca",
        label: "Diferença",
        w: 104,
        align: "right",
        sortable: false,
        render: (i) =>
          i.diferenca === null ? (
            <span className="pv1-mute">—</span>
          ) : (
            <span className={`pv1-mono pv1-troca__dif--${sentidoDaDiferenca(i.diferenca)}`}>
              {fmtDecimalTexto(i.diferenca)}
            </span>
          ),
      },
    ],
    [],
  );

  const sentido = previa ? sentidoDaDiferenca(previa.totais.diferenca_liquido) : "igual";

  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t.titulo}
      data-testid="ped-troca-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-troca">
        <div className="pv1-troca__cab">
          <div>
            <FinRotulo>
              Pedido {alvo.pedido} · {alvo.cliente}
            </FinRotulo>
            <h2 className="pv1-modal__titulo">{t.titulo}</h2>
          </div>
        </div>
        <p className="pv1-modal__texto">{t.resumo}</p>
        <div className="pv1-troca__corpo">
          {!feito && (
            <>
              {cliente ? (
                <div className="pv1-troca__quem" data-testid="ped-troca-quem">
                  <span className="pv1-mute">Para</span>
                  <b>{cliente.cli_nomred || cliente.cli_nome}</b>
                  <span className="pv1-mono pv1-mute">#{cliente.cli_codigo}</span>
                  {cliente.cli_cnpj && (
                    <span className="pv1-mono pv1-mute">{maskCNPJ(cliente.cli_cnpj)}</span>
                  )}
                  <button
                    type="button"
                    className="fin-btn"
                    onClick={outroCliente}
                    disabled={gravando}
                    data-testid="ped-troca-outro"
                  >
                    Escolher outro
                  </button>
                </div>
              ) : (
                <>
                  <label className="pv1-troca__busca">
                    <Search size={14} aria-hidden />
                    <input
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Nome, fantasia, CNPJ ou código do cliente"
                      aria-label="Buscar o cliente"
                      data-testid="ped-troca-busca"
                      autoComplete="off"
                    />
                  </label>
                  {busca.trim().length >= 2 && achados.length === 0 && (
                    <p className="pv1-mute">Nenhum cliente da sua carteira com esse texto.</p>
                  )}
                  {achados.length > 0 && (
                    <ul className="pv1-troca__achados" aria-label="Clientes encontrados">
                      {achados.map((c) => (
                        <li key={c.cli_codigo}>
                          <button
                            type="button"
                            className="pv1-troca__achado"
                            onClick={() => escolher(c)}
                            data-testid="ped-troca-achado"
                          >
                            <b>{c.cli_nomred || c.cli_nome}</b>
                            <span className="pv1-mono pv1-mute">#{c.cli_codigo}</span>
                            {c.cli_cnpj && (
                              <span className="pv1-mono pv1-mute">{maskCNPJ(c.cli_cnpj)}</span>
                            )}
                            <span className="pv1-mute">
                              {[c.cli_cidade, c.cli_uf].filter(Boolean).join(" / ")}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}

              {carregando && (
                <p className="pv1-mute" role="status">
                  Calculando os preços do cliente novo…
                </p>
              )}
              {aviso && (
                <p
                  className="pv1-modal__aviso pv1-troca__aviso"
                  role="status"
                  data-testid="ped-troca-aviso"
                >
                  {aviso} Confira a prévia nova abaixo.
                </p>
              )}

              {previa && !carregando && (
                <>
                  <div className="pv1-troca__totais" data-testid="ped-troca-totais">
                    <div className="pv1-troca__total">
                      Total líquido antes
                      <b>{fmtReais(previa.totais.antes.liquido)}</b>
                    </div>
                    <div className="pv1-troca__total">
                      Total líquido depois
                      <b>{fmtReais(previa.totais.depois.liquido)}</b>
                    </div>
                    <div className={`pv1-troca__total pv1-troca__total--${sentido}`}>
                      {sentido === "menor"
                        ? "Fica mais barato"
                        : sentido === "maior"
                          ? "Fica mais caro"
                          : "Sem diferença"}
                      <b data-testid="ped-troca-diferenca">
                        {fmtReais(previa.totais.diferenca_liquido)}
                      </b>
                    </div>
                  </div>
                  <p className="pv1-modal__texto" data-testid="ped-troca-resumo">
                    {previa.itens_que_mudam === 0
                      ? "Nenhum preço muda para este cliente."
                      : `${previa.itens_que_mudam} de ${previa.itens.length} item(ns) mudam de preço.`}{" "}
                    Tabela: <b>{previa.tabela.antes ?? "—"}</b> → <b>{previa.tabela.depois}</b>.
                    Vendedor: <b>{previa.vendedor.depois.nome ?? previa.vendedor.depois.codigo}</b>
                    {previa.vendedor.excecao
                      ? " (exceção com motivo)"
                      : " (da carteira do cliente)"}
                    .
                  </p>
                  <div
                    className="fin-grade pv1-troca__grade"
                    style={{ height: `${Math.min(previa.itens.length * 34 + 40, 232)}px` }}
                    data-testid="ped-troca-itens"
                  >
                    <DbGrid<LinhaPrevia>
                      cols={colunas}
                      rows={previa.itens}
                      rowKey={(i) => `${i.ite_lancto ?? i.produto}`}
                      storageKey={GRADE_TROCA}
                      rowHeight={34}
                      headerClassName="fin-grade__cab"
                      ariaLabel="Itens do pedido com o preço do cliente novo"
                      rowClassName={(i) =>
                        i.erro ? "pv1-troca__linha--erro" : i.muda ? "pv1-troca__linha--muda" : ""
                      }
                    />
                  </div>
                  {previa.muda_no_cabecalho.length > 0 && (
                    <p className="pv1-troca__lista" aria-label="O que muda no cabeçalho">
                      <b>Muda no pedido:</b> {previa.muda_no_cabecalho.join(" · ")}
                    </p>
                  )}
                  {previa.avisos.length > 0 && (
                    <p className="pv1-troca__lista pv1-troca__aviso" aria-label="Avisos">
                      {previa.avisos
                        .map((a) => `${a.produto ? `${a.produto}: ` : ""}${a.mensagem}`)
                        .join(" ")}
                    </p>
                  )}
                  {previa.vendedor.pode_escolher &&
                    vendedores &&
                    vendedores.vendedores.length > 0 && (
                      <div className="pv1-troca__vendedor">
                        <label className="pv1-modal__campo">
                          <span>Vendedor (exceção)</span>
                          <select
                            value={vendedor}
                            onChange={(e) => setVendedor(e.target.value)}
                            data-testid="ped-troca-vendedor"
                          >
                            <option value="">
                              Da carteira:{" "}
                              {previa.vendedor.padrao.nome ?? previa.vendedor.padrao.codigo}
                            </option>
                            {vendedores.vendedores.map((v) => (
                              <option key={v.codigo} value={String(v.codigo)}>
                                {v.nome}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="pv1-modal__campo">
                          <span>Motivo da exceção</span>
                          <input
                            value={motivo}
                            onChange={(e) => setMotivo(e.target.value)}
                            disabled={!vendedor}
                            maxLength={200}
                            placeholder="Ex.: venda feita por outro vendedor"
                          />
                        </label>
                        <button
                          type="button"
                          className="fin-btn"
                          disabled={carregando || (!!vendedor && motivo.trim() === "")}
                          onClick={() => cliente && void pedirPrevia(cliente)}
                        >
                          Atualizar prévia
                        </button>
                      </div>
                    )}
                  {!previa.pode_gravar && (
                    <p className="pv1-troca__recusa" role="alert" data-testid="ped-troca-bloqueio">
                      {previa.itens_recusados} item(ns) não têm preço para este cliente (linhas em
                      vermelho). Escolha outro cliente ou ajuste a tabela dele; nada foi gravado.
                    </p>
                  )}
                </>
              )}
            </>
          )}

          {erro && (
            <p className="pv1-modal__erro" role="alert" data-testid="ped-troca-erro">
              {erro}
            </p>
          )}

          {feito && (
            <div className="pv1-modal__ok" role="status" data-testid="ped-troca-feito">
              <p>
                {t.feito}{" "}
                {feito.pedido
                  ? `O pedido ${feito.pedido.ped_pedido} agora é de ${previa?.cliente_depois.nome ?? "outro cliente"}.`
                  : "Ainda NÃO é pedido: não tem número e não foi à indústria."}
              </p>
              {(feito.pedido?.avisos ?? []).map((a, i) => (
                <p key={`${a.codigo}-${i}`} className="pv1-modal__aviso">
                  {a.mensagem}
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="pv1-modal__botoes">
          {!feito ? (
            <>
              <button
                ref={cancelar}
                type="button"
                className="fin-btn"
                onClick={onFechar}
                disabled={gravando}
                data-testid="ped-troca-cancelar"
              >
                Cancelar
              </button>
              <button
                type="button"
                className="fin-btn fin-btn--cheio"
                onClick={() => void confirmar()}
                disabled={!previa || carregando || gravando || !previa.pode_gravar}
                data-testid="ped-troca-confirmar"
              >
                {gravando ? "Aguarde…" : t.confirmar}
              </button>
            </>
          ) : (
            <>
              {feito.rascunho && (
                <button
                  type="button"
                  className="fin-btn fin-btn--cheio"
                  onClick={() => feito.rascunho && onAbrirRascunho(feito.rascunho)}
                  data-testid="ped-troca-abrir-rascunho"
                >
                  Abrir o rascunho
                </button>
              )}
              <button
                type="button"
                className="fin-btn"
                onClick={onFechar}
                data-testid="ped-troca-fechar"
              >
                Fechar
              </button>
            </>
          )}
        </div>
      </FinCard>
    </div>
  );
}
