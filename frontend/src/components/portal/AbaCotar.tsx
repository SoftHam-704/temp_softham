import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle,
  Download,
  FileText,
  Info,
  Package,
  RotateCcw,
  Send,
} from "lucide-react";
import {
  ErroDoPortal,
  chamarPortal,
  novaChaveDeEnvio,
  type IndustriaDoPortal,
  type LinhaDaPrevia,
  type Painel,
  type PedidoEnviado,
  type Politica,
  type PreviaDaCotacao,
} from "./portalApi";
import { usePortalDados, type EstadoDeDados } from "./usePortalDados";
import { Carregando, EstadoVazio } from "./pecas";
import { GavetaDeAtalho, type ModoDoAtalho } from "./GavetaDeAtalho";

/** A prévia que está na tela: o texto que a gerou e a chave do envio (uma por prévia: o mesmo envio repetido é o MESMO pedido). */
interface PreviaNaTela {
  previa: PreviaDaCotacao;
  texto: string;
  chave: string;
}

const FRASE_DO_REENVIO =
  "Se o pedido já tiver chegado ao seu representante, ele não é repetido: o mesmo envio não vira dois pedidos.";

function LinhaDaPrevia({ l }: { l: LinhaDaPrevia }) {
  const ok = l.situacao === "ok";
  return (
    <div
      className={`pl-item ${ok ? "" : "pl-item-ruim"}`}
      data-testid="linha-previa"
      data-situacao={l.situacao}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="pl-item-cod" style={ok ? undefined : { color: "var(--pl-vermelho)" }}>
          {l.codigo ?? l.digitado}
        </div>
        {ok ? (
          <div className="pl-mudo" style={{ overflowWrap: "anywhere" }}>
            {l.produto}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: "var(--pl-vermelho)", fontWeight: 600 }}>
            {l.situacao_txt}
          </div>
        )}
        {l.arredondada && l.aviso_txt && (
          <div className="pl-etiqueta">
            <Package size={12} aria-hidden /> Ajustado: {l.quantidade_digitada_txt} para{" "}
            {l.quantidade_txt}
          </div>
        )}
        {l.arredondada && l.aviso_txt && <div className="pl-mudo">{l.aviso_txt}</div>}
      </div>
      {ok && (
        <div className="pl-item-dir">
          <div className="pl-valor">{l.preco_txt}</div>
          <div className="pl-mudo pl-mono">
            × {l.quantidade_txt} = {l.total_txt}
          </div>
        </div>
      )}
    </div>
  );
}

export function AbaCotar({
  token,
  industria,
  texto,
  aoMudarTexto,
  painel,
  aoAdicionar,
  aoErro,
  aoEnviado,
  aoVerPedidos,
  aoBaixarTabela,
  baixandoTabela,
  erroDaTabela,
}: {
  token: string;
  industria: IndustriaDoPortal | null;
  texto: string;
  aoMudarTexto: (t: string) => void;
  painel: EstadoDeDados<Painel>;
  aoAdicionar: (linhas: string[]) => void;
  aoErro: (e: ErroDoPortal) => void;
  aoEnviado: () => void;
  aoVerPedidos: () => void;
  aoBaixarTabela: () => void;
  baixandoTabela: boolean;
  erroDaTabela: string;
}) {
  const politica = usePortalDados<Politica>(
    token,
    industria ? `/politica?industria=${industria.id}` : null,
    aoErro,
  );
  const [previa, setPrevia] = useState<PreviaNaTela | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [enviado, setEnviado] = useState<PedidoEnviado | null>(null);
  const [atalho, setAtalho] = useState<ModoDoAtalho | null>(null);

  // trocou de indústria: a prévia e o resultado da outra não valem mais
  useEffect(() => {
    setPrevia(null);
    setEnviado(null);
    setErro("");
    setAviso("");
  }, [industria?.id]);

  function tratar(e: unknown, aoPrevia?: PreviaNaTela): void {
    if (!(e instanceof ErroDoPortal)) {
      setErro("Não foi possível concluir agora. Tente de novo.");
      return;
    }
    if (e.tipo === "link") {
      aoErro(e);
      return;
    }
    if (e.tipo === "previa_mudou" && e.previa && aoPrevia) {
      setPrevia({
        previa: e.previa as PreviaDaCotacao,
        texto: aoPrevia.texto,
        chave: novaChaveDeEnvio(),
      });
      setAviso(e.texto);
      return;
    }
    // falha na hora do envio: a prévia e a chave ficam, e a pessoa sabe que repetir é seguro
    const noEnvio =
      aoPrevia !== undefined &&
      (e.tipo === "sem_conexao" || e.tipo === "instantes" || e.tipo === "outro");
    setErro(noEnvio ? `${e.texto} ${FRASE_DO_REENVIO}` : e.texto);
  }

  async function calcular() {
    if (!industria || calculando) return;
    setCalculando(true);
    setErro("");
    setAviso("");
    try {
      const r = await chamarPortal<PreviaDaCotacao>(token, "POST", "/cotacao/previa", {
        corpo: { industria: industria.id, texto },
      });
      setPrevia({ previa: r.dados, texto, chave: novaChaveDeEnvio() });
    } catch (e) {
      tratar(e);
    } finally {
      setCalculando(false);
    }
  }

  async function enviar() {
    if (!industria || !previa || enviando) return;
    setEnviando(true);
    setErro("");
    setAviso("");
    try {
      const r = await chamarPortal<PedidoEnviado>(token, "POST", "/cotacao", {
        corpo: { industria: industria.id, texto: previa.texto, previa_id: previa.previa.previa_id },
        cabecalhos: { "Idempotency-Key": previa.chave },
      });
      setEnviado(r.dados);
      setPrevia(null);
      aoMudarTexto("");
      aoEnviado();
    } catch (e) {
      tratar(e, previa);
    } finally {
      setEnviando(false);
    }
  }

  if (!industria) {
    return (
      <EstadoVazio
        icone={<Building2 size={26} aria-hidden />}
        titulo="Selecione uma indústria"
        texto="Escolha a indústria acima para pedir uma cotação."
      />
    );
  }

  if (enviado) {
    return (
      <div className="pl-sucesso" role="status" data-testid="enviado">
        <CheckCircle size={36} color="var(--pl-verde)" aria-hidden />
        <h2>Cotação enviada ao seu representante</h2>
        {enviado.reenvio && (
          <p>
            <strong>Este pedido já tinha sido enviado: é o mesmo, nenhum outro foi criado.</strong>
          </p>
        )}
        <p>
          Pedido <strong className="pl-mono">{enviado.pedido}</strong> · {enviado.data_txt}
        </p>
        <p>
          <span className="pl-chip" style={{ background: "#fff3bf", color: "#6b5200" }}>
            {enviado.situacao_txt}
          </span>
        </p>
        <p>
          {enviado.itens} {enviado.itens === 1 ? "produto" : "produtos"} · {enviado.liquido_txt}{" "}
          (com IPI {enviado.com_ipi_txt})
        </p>
        <p>Seu representante vai conferir e dar andamento.</p>
        <div className="pl-btn-linha" style={{ justifyContent: "center" }}>
          <button type="button" className="pl-btn pl-btn-escuro" onClick={aoVerPedidos}>
            Ver meus pedidos
          </button>
          <button type="button" className="pl-btn pl-btn-claro" onClick={() => setEnviado(null)}>
            Fazer nova cotação
          </button>
        </div>
      </div>
    );
  }

  const p = politica.dados?.politica ?? null;
  const catalogoUrl = industria.catalogo_url?.trim();
  const desatualizada = previa !== null && previa.texto !== texto;
  const mixPronto = (painel.dados?.ultimo_pedido?.itens.length ?? 0) > 0;
  const esquecidos = painel.dados?.esquecidos.length ?? 0;

  return (
    <>
      {politica.carregando ? (
        <Carregando />
      ) : (
        p && (
          <div className="pl-politica">
            <div className="pl-card-t">
              <Info size={14} aria-hidden /> Sua condição exclusiva
            </div>
            <dl className="pl-politica-grade" style={{ margin: 0 }}>
              {p.tabela && (
                <div>
                  <dt>Tabela</dt>
                  <dd>{p.tabela}</dd>
                </div>
              )}
              {p.comprador && (
                <div>
                  <dt>Comprador</dt>
                  <dd>{p.comprador}</dd>
                </div>
              )}
              {p.transportadora && (
                <div>
                  <dt>Transportadora</dt>
                  <dd>{p.transportadora}</dd>
                </div>
              )}
              {p.frete && (
                <div>
                  <dt>Frete</dt>
                  <dd>{p.frete}</dd>
                </div>
              )}
              {p.prazo && (
                <div>
                  <dt>Prazo</dt>
                  <dd>{p.prazo}</dd>
                </div>
              )}
              {p.descontos.length > 0 && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <dt>Descontos</dt>
                  <dd>
                    {p.descontos.map((d, i) => (
                      <span key={i} className="pl-desconto">
                        {d}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )
      )}

      <div className="pl-card">
        <h2 className="pl-h">Cole os códigos que precisa</h2>
        <p className="pl-mudo" style={{ margin: "0 0 4px" }}>
          Um produto por linha: o código e a quantidade (exemplo:{" "}
          <span className="pl-mono">ABC123 10</span>).
        </p>

        <div className="pl-atalhos">
          <button
            type="button"
            className="pl-atalho pl-atalho-mix"
            disabled={!mixPronto}
            onClick={() => setAtalho("mix")}
          >
            <strong>
              <RotateCcw size={14} aria-hidden /> Repetir meu mix
            </strong>
            <span>
              {mixPronto
                ? `${painel.dados?.ultimo_pedido?.itens.length} produtos · último pedido há ${painel.dados?.ultimo_pedido?.dias} dias`
                : painel.carregando
                  ? "Carregando…"
                  : "Nenhum pedido anterior nesta indústria"}
            </span>
          </button>
          <button
            type="button"
            className="pl-atalho pl-atalho-esq"
            disabled={esquecidos === 0}
            onClick={() => setAtalho("esquecidos")}
          >
            <strong>
              <AlertTriangle size={14} aria-hidden /> Esquecidos
            </strong>
            <span>
              {esquecidos} {esquecidos === 1 ? "item" : "itens"} · mais de 90 dias
            </span>
          </button>
          <button
            type="button"
            className="pl-atalho pl-atalho-cat"
            onClick={() => setAtalho("catalogo")}
          >
            <strong>
              <FileText size={14} aria-hidden /> Catálogo
            </strong>
            <span>Ver todos os produtos</span>
          </button>
        </div>

        <textarea
          className="pl-textarea"
          value={texto}
          onChange={(e) => aoMudarTexto(e.target.value)}
          placeholder={"Ex.:\n123456 10\nABC-789 2"}
          rows={7}
          aria-label="Códigos e quantidades"
          data-testid="caixa-cotacao"
        />
        <button
          type="button"
          className="pl-btn pl-btn-primario pl-btn-bloco"
          style={{ marginTop: 12 }}
          disabled={calculando || !texto.trim()}
          onClick={() => void calcular()}
          data-testid="calcular"
        >
          {calculando ? (
            <>
              <span className="pl-giro" aria-hidden /> Calculando…
            </>
          ) : (
            "Calcular"
          )}
        </button>
        <p className="pl-mudo" style={{ margin: "8px 0 0", textAlign: "center" }}>
          Nada é enviado ainda: primeiro você confere os preços.
        </p>
        <div className="pl-btn-linha">
          <button
            type="button"
            className="pl-btn pl-btn-claro pl-btn-pequeno"
            disabled={baixandoTabela}
            onClick={aoBaixarTabela}
            data-testid="baixar-tabela"
          >
            <Download size={14} aria-hidden />{" "}
            {baixandoTabela ? "Preparando…" : "Tabela de preços (PDF)"}
          </button>
          {catalogoUrl && /^https?:\/\//i.test(catalogoUrl) && (
            <a
              className="pl-btn pl-btn-escuro pl-btn-pequeno"
              href={catalogoUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Download size={14} aria-hidden /> Baixar catálogo
            </a>
          )}
        </div>
        {erroDaTabela && <div className="pl-erro">{erroDaTabela}</div>}
      </div>

      {erro && (
        <div className="pl-erro" role="alert" data-testid="erro-cotacao">
          {erro}
        </div>
      )}
      {aviso && (
        <div className="pl-aviso" role="status" data-testid="aviso-cotacao">
          {aviso}
        </div>
      )}

      {previa && (
        <div
          className="pl-card"
          style={{ padding: 0, overflow: "hidden", marginTop: 12 }}
          data-testid="previa"
        >
          <div className="pl-card-t" style={{ padding: "14px 16px 0" }}>
            Confira antes de enviar · {previa.previa.industria.nome}
          </div>
          <div style={{ padding: "0 16px 8px" }} className="pl-mudo">
            {previa.previa.totais.itens} {previa.previa.totais.itens === 1 ? "produto" : "produtos"}{" "}
            no pedido
            {previa.previa.totais.fora > 0 &&
              ` · ${previa.previa.totais.fora} com problema (não entram)`}
          </div>
          {previa.previa.linhas.map((l) => (
            <LinhaDaPrevia key={l.linha} l={l} />
          ))}
          {previa.previa.totais.itens > 0 && (
            <div className="pl-totais">
              <div>
                <span className="pl-mudo">Total estimado</span>
                <span className="pl-valor" style={{ fontSize: 20 }} data-testid="total-liquido">
                  {previa.previa.totais.liquido_txt}
                </span>
              </div>
              <div>
                <span className="pl-mudo">Com IPI</span>
                <span className="pl-valor" style={{ fontSize: 14 }}>
                  {previa.previa.totais.com_ipi_txt}
                </span>
              </div>
            </div>
          )}
          <div style={{ padding: "12px 16px" }}>
            {desatualizada && (
              <div className="pl-aviso" style={{ marginTop: 0, marginBottom: 10 }}>
                Você mudou os códigos. Calcule de novo para conferir antes de enviar.
              </div>
            )}
            {!previa.previa.pode_enviar && previa.previa.totais.itens > 0 && (
              <div className="pl-aviso" style={{ marginTop: 0, marginBottom: 10 }}>
                O envio não está disponível agora. Fale com o seu representante.
              </div>
            )}
            {previa.previa.totais.itens === 0 && (
              <div className="pl-aviso" style={{ marginTop: 0, marginBottom: 10 }}>
                Nenhum produto pode ser enviado. Corrija os códigos acima e calcule de novo.
              </div>
            )}
            <button
              type="button"
              className="pl-btn pl-btn-primario pl-btn-bloco"
              disabled={enviando || desatualizada || !previa.previa.pode_enviar}
              onClick={() => void enviar()}
              data-testid="enviar"
            >
              {enviando ? (
                <>
                  <span className="pl-giro" aria-hidden /> Enviando…
                </>
              ) : (
                <>
                  <Send size={15} aria-hidden /> Enviar ao representante
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {atalho && (
        <GavetaDeAtalho
          modo={atalho}
          token={token}
          industria={industria}
          painel={painel.dados}
          aoConfirmar={aoAdicionar}
          aoFechar={() => setAtalho(null)}
          aoErro={aoErro}
        />
      )}
    </>
  );
}
