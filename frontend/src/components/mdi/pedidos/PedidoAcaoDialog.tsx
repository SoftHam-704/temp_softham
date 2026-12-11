import * as React from "react";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { CANAIS_TRANSMISSAO, novaChaveDeEnvio, type CanalTransmissao } from "@/lib/pedido/api";
import {
  ErroDeAcao,
  ROTULO_ACAO,
  executarAcao,
  type AcaoExecutavel,
  type OpcoesAcao,
  type ResultadoAcao,
} from "@/lib/pedido/ciclo";

/* ============================================================
   PedidoAcaoDialog — a CONFIRMAÇÃO de toda ação do ciclo de vida (F9b), dentro da janela da lista (sem sair dela).
   Um só componente para Duplicar, Excluir, Restaurar, Converter, Aceitar do portal, Transmitir e Reabrir transmissão:
   o texto explica o efeito em palavras de VENDAS; o botão chama o executor (`lib/pedido/ciclo.ts`), que lê a versão,
   chama a rota e devolve os avisos do servidor. Nada é calculado aqui e nada é apagado (excluir = exclusão LÓGICA).
   ============================================================ */

export interface AlvoDaAcao {
  pedido: string;
  industria: number;
  cliente: string;
  situacaoRotulo: string;
  /** texto já formatado (R$) */
  total: string;
  /** dd/mm/aaaa */
  data: string;
  /** o pedido já foi enviado à indústria? */
  transmitido?: boolean;
  /** a situação conta como venda (P/F)? só para o aviso de «sai do mês» */
  ehVenda?: boolean;
  /** aceite do J do portal: o que o servidor manda conferir (texto pronto; os mesmos avisos que o aceite devolve) */
  conferencias?: string[];
}

interface Textos {
  titulo: string;
  corpo: string[];
  confirmar: string;
  perigo?: boolean;
}

function textos(acao: AcaoExecutavel, a: AlvoDaAcao): Textos {
  const quem = `#${a.pedido} de ${a.cliente} (${a.situacaoRotulo}, ${a.total})`;
  switch (acao) {
    case "excluir":
      return {
        titulo: "Excluir pedido",
        corpo: [
          `Excluir o pedido ${quem}?`,
          "Esta venda sai do mês; pode ser restaurada. É exclusão LÓGICA: nada é apagado e o histórico fica registrado.",
          ...(a.transmitido
            ? ["Atenção: este pedido já foi enviado à indústria; ela não é avisada por aqui."]
            : []),
        ],
        confirmar: "Excluir pedido",
        perigo: true,
      };
    case "restaurar":
      return {
        titulo: "Restaurar pedido",
        corpo: [
          `Restaurar o pedido ${quem}?`,
          "O servidor não guarda em que situação ele estava: escolha abaixo. Pedido conta como venda; cotação não.",
        ],
        confirmar: "Restaurar pedido",
      };
    case "converter":
      return {
        titulo: "Converter cotação em pedido",
        corpo: [
          `A cotação ${quem} vira PEDIDO e passa a contar como venda de hoje.`,
          "Os itens NÃO são recalculados: o preço da tabela pode ter mudado desde a cotação. Se mudou, o servidor avisa logo depois.",
        ],
        confirmar: "Converter em pedido",
      };
    case "aceitar-portal":
      return {
        titulo: "Aceitar pedido do portal",
        corpo: [
          `Pedido do portal ${quem}.`,
          "Ao aceitar, você confirma que conferiu itens, quantidades e preços: ele passa a PEDIDO (venda) em seu nome.",
        ],
        confirmar: "Aceitar pedido",
      };
    case "duplicar":
      return {
        titulo: "Duplicar pedido",
        corpo: [
          `Criar uma cópia do pedido ${quem}.`,
          "A cópia nasce como COTAÇÃO, com número novo, e os preços são copiados SEM recalcular (podem estar desatualizados). O original não muda.",
        ],
        confirmar: "Duplicar pedido",
      };
    case "transmitir":
      return {
        titulo: "Registrar envio à indústria",
        corpo: [
          `Registrar que o pedido ${quem} foi enviado à indústria.`,
          "O sistema só ANOTA o envio (quem, quando, por qual canal); nada é enviado daqui. Depois do envio, o pedido fica travado para edição até você usar «Reabrir transmissão».",
        ],
        confirmar: "Registrar envio",
      };
    case "reabrir":
      return {
        titulo: "Reabrir transmissão",
        corpo: [
          `Reabrir a transmissão do pedido ${quem}.`,
          "Isso libera o pedido para EDIÇÃO; depois de alterar, ele precisa ser enviado de novo. Não restaura nem cancela o pedido.",
        ],
        confirmar: "Reabrir transmissão",
      };
  }
}

export function PedidoAcaoDialog({
  acao,
  alvo,
  onFechar,
  onConcluida,
}: {
  acao: AcaoExecutavel;
  alvo: AlvoDaAcao;
  onFechar: () => void;
  onConcluida: (r: ResultadoAcao) => void;
}) {
  const t = textos(acao, alvo);
  /* UMA chave por confirmação: clique duplo em «Duplicar» = um pedido só (o servidor devolve o mesmo, sem duplicar) */
  const chave = React.useRef(novaChaveDeEnvio());
  const [motivo, setMotivo] = React.useState("");
  const [para, setPara] = React.useState("C");
  const [canal, setCanal] = React.useState<CanalTransmissao>("whatsapp");
  const [destinatarios, setDestinatarios] = React.useState("");
  const [observacao, setObservacao] = React.useState("");
  const [executando, setExecutando] = React.useState(false);
  const [erro, setErro] = React.useState<ErroDeAcao | null>(null);
  const [feito, setFeito] = React.useState<ResultadoAcao | null>(null);
  const cancelar = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    cancelar.current?.focus();
  }, []);

  const confirmar = async () => {
    if (executando || feito) return;
    setErro(null);
    setExecutando(true);
    const opcoes: OpcoesAcao = {
      ...(motivo.trim() ? { motivo: motivo.trim() } : {}),
      ...(acao === "restaurar" ? { para } : {}),
      ...(acao === "duplicar" ? { chave: chave.current } : {}),
      ...(acao === "transmitir"
        ? {
            envio: {
              canal,
              destinatarios: destinatarios
                .split(/[;,]/)
                .map((d) => d.trim())
                .filter(Boolean),
              observacao: observacao.trim() || undefined,
            },
          }
        : {}),
    };
    try {
      const r = await executarAcao(
        acao,
        { pedido: alvo.pedido, industria: alvo.industria },
        opcoes,
      );
      setFeito(r);
      onConcluida(r);
    } catch (e) {
      setErro(
        e instanceof ErroDeAcao ? e : new ErroDeAcao("ERRO", "Não foi possível concluir agora.", 0),
      );
    } finally {
      setExecutando(false);
    }
  };

  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t.titulo}
      data-testid="ped-acao-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao">
        <FinRotulo>Pedido {alvo.pedido}</FinRotulo>
        <h2 className="pv1-modal__titulo">{t.titulo}</h2>
        {t.corpo.map((p, i) => (
          <p key={i} className="pv1-modal__texto">
            {p}
          </p>
        ))}

        {!feito && acao === "aceitar-portal" && (alvo.conferencias?.length ?? 0) > 0 && (
          <div className="pv1-modal__conferir" data-testid="ped-acao-conferir">
            <p>Antes de aceitar, confira:</p>
            <ul>
              {alvo.conferencias!.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        {!feito && acao === "restaurar" && (
          <label className="pv1-modal__campo">
            <span>Voltar como</span>
            <select
              value={para}
              onChange={(e) => setPara(e.target.value)}
              data-testid="ped-acao-para"
            >
              <option value="C">Cotação (não conta como venda)</option>
              <option value="P">Pedido (conta como venda)</option>
            </select>
          </label>
        )}
        {!feito && acao === "transmitir" && (
          <>
            <label className="pv1-modal__campo">
              <span>Canal do envio</span>
              <select
                value={canal}
                onChange={(e) => setCanal(e.target.value as CanalTransmissao)}
                data-testid="ped-acao-canal"
              >
                {CANAIS_TRANSMISSAO.map((c) => (
                  <option key={c.valor} value={c.valor}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <label className="pv1-modal__campo">
              <span>Destinatários (opcional, separe por vírgula)</span>
              <input value={destinatarios} onChange={(e) => setDestinatarios(e.target.value)} />
            </label>
            <label className="pv1-modal__campo">
              <span>
                Observação{canal === "outro" ? " (obrigatória para «Outro»)" : " (opcional)"}
              </span>
              <input
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                data-testid="ped-acao-observacao"
              />
            </label>
          </>
        )}
        {!feito && acao !== "duplicar" && acao !== "transmitir" && (
          <label className="pv1-modal__campo">
            <span>Motivo (opcional)</span>
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
          </label>
        )}

        {erro && (
          <p className="pv1-modal__erro" role="alert" data-testid="ped-acao-erro">
            {erro.message}
          </p>
        )}
        {feito && (
          <div className="pv1-modal__ok" role="status" data-testid="ped-acao-feito">
            <p>
              {acao === "duplicar"
                ? `Pedido ${feito.pedido.ped_pedido} criado como COTAÇÃO.`
                : `${ROTULO_ACAO[acao]}: feito.`}
            </p>
            {feito.avisos.map((a, i) => (
              <p key={`${a.codigo}-${i}`} className="pv1-modal__aviso">
                {a.mensagem}
              </p>
            ))}
          </div>
        )}

        <div className="pv1-modal__botoes">
          {!feito ? (
            <>
              <button
                ref={cancelar}
                type="button"
                className="fin-btn"
                onClick={onFechar}
                disabled={executando}
                data-testid="ped-acao-cancelar"
              >
                Cancelar
              </button>
              <button
                type="button"
                className={`fin-btn ${t.perigo ? "pv1-m--vermelho pv1-acao" : "fin-btn--cheio"}`}
                onClick={() => void confirmar()}
                disabled={executando}
                data-testid="ped-acao-confirmar"
              >
                {executando ? "Aguarde…" : t.confirmar}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              onClick={onFechar}
              data-testid="ped-acao-fechar"
            >
              Fechar
            </button>
          )}
        </div>
      </FinCard>
    </div>
  );
}
