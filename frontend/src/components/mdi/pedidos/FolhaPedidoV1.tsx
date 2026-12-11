import * as React from "react";
import { createPortal } from "react-dom";
import type { CampoFolha, FolhaDoPedido } from "@/lib/pedido/impressao";
import "./folha-pedido.css";

/* ============================================================
   FOLHA DO PEDIDO no papel — modelos 13 (A4 paisagem) e 1 (A4 retrato) do V1 (raspa R2, item 4), na ORDEM e com a
   INFORMAÇÃO do V1 (`RepOne/src/modules/pedidos/pages/OrderPdfReport.tsx`: cabeçalho :1030-1131, caixa do cliente do 13
   :3806-3842, cliente do 1 :1139-1227, cobrança/transportadora :1254-1321, observações :1322-1334, itens :301-380 / :2037-2112,
   totais :2226-2288 / :1337-1385, rodapé «Gerado em» / «Página X de Y» :1391-1396). Identidade = o papel do V2 (`.fin-papel`):
   vermelho só onde o V1 sinaliza (condição de pagamento, frete, vendedor, cotação). Fonte mínima 12 px também no papel (o V1
   usava 7–8 pt; a lei da casa é ≥ 12 px).
   Mecanismo de impressão da casa (`fin/FinImpressao.tsx`): portal filho de <body> com `fin-impressao` e `<html
   data-fin-imprime>` (o `@media print` esconde o resto do app). Tudo é TEXTO do servidor: a tela não calcula nada.
   ============================================================ */

const classes = (c: CampoFolha, base: string) =>
  [
    base,
    c.vermelho ? "pvf-vermelho" : "",
    c.forte ? "pvf-forte" : "",
    c.sublinhado ? "pvf-sublinhado" : "",
    c.azul ? "pvf-azul" : "",
  ]
    .filter(Boolean)
    .join(" ");

function Campo({ c }: { c: CampoFolha }) {
  return (
    <span className="pvf-campo" style={c.peso ? { flex: c.peso } : undefined}>
      <span className={c.rotuloVermelho ? "pvf-rot pvf-vermelho" : "pvf-rot"}>{c.rotulo}</span>{" "}
      <span className={classes(c, "pvf-val")}>{c.valor}</span>
    </span>
  );
}

function Linhas({ linhas }: { linhas: CampoFolha[][] }) {
  return (
    <>
      {linhas.map((l, i) => (
        <div key={i} className="pvf-linha">
          {l.map((c, j) => (
            <Campo key={j} c={c} />
          ))}
        </div>
      ))}
    </>
  );
}

/** Subtotal do bloco: as colunas vazias da esquerda viram UMA célula com o rótulo (V1 OPR:2103-2108 «Sub-total:» a 65%),
 *  para o rótulo não quebrar letra a letra na coluna estreita «Sq:». */
function SubtotalDoBloco({
  valores,
  cols,
  rotulo,
}: {
  valores: string[];
  cols: FolhaDoPedido["colunas"];
  rotulo: string;
}) {
  const primeiro = valores.findIndex((v) => v !== "");
  const inicio = primeiro < 0 ? valores.length : primeiro;
  return (
    <tr className="pvf-subtotal">
      {inicio > 0 && (
        <td colSpan={inicio} className="pvf-al--right">
          {rotulo}
        </td>
      )}
      {valores.slice(inicio).map((v, i) => (
        <td key={i} className={`pvf-al--${cols[inicio + i]?.alinhar ?? "left"}`}>
          {v}
        </td>
      ))}
    </tr>
  );
}

/** Texto do rodapé no CSS do @page (aspas e barras escapadas). */
const cssTexto = (t: string) => `"${t.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function FolhaPedidoV1({
  folha: f,
  onImpresso,
}: {
  folha: FolhaDoPedido;
  /** o diálogo do navegador fechou (imprimiu ou cancelou) */
  onImpresso: () => void;
}) {
  /* abre o diálogo do navegador depois de os logotipos decodificarem (a imagem não sai em branco) */
  React.useEffect(() => {
    const raiz = document.documentElement;
    raiz.setAttribute("data-fin-imprime", "1");
    window.addEventListener("afterprint", onImpresso);
    let cancelado = false;
    let id = 0;
    const logos = [f.cabecalho.logo_rep, f.cabecalho.logo_industria].filter(
      (x): x is string => !!x,
    );
    void Promise.all(
      logos.map((src) => {
        const img = new Image();
        img.src = src;
        return img.decode().catch(() => undefined);
      }),
    ).then(() => {
      if (cancelado) return;
      id = requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    });
    return () => {
      cancelado = true;
      cancelAnimationFrame(id);
      window.removeEventListener("afterprint", onImpresso);
      raiz.removeAttribute("data-fin-imprime");
    };
  }, [f, onImpresso]);

  if (typeof document === "undefined") return null;
  const m13 = f.modelo === 13;
  const pagina = `@page { size: A4 ${m13 ? "landscape" : "portrait"}; margin: 8mm 8mm 12mm;
    @bottom-left { content: ${cssTexto(`Gerado em: ${f.gerado_em}`)}; font: 12px Inter, sans-serif; color: gray; }
    @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 12px Inter, sans-serif; color: gray; } }`;
  const cols = f.colunas;
  return createPortal(
    <div
      className={`fin-raiz fin-papel fin-impressao pvf pvf--m${f.modelo}`}
      data-fin-impressao
      data-testid="ped-folha"
      data-modelo={f.modelo}
    >
      <style>{pagina}</style>

      {/* cabeçalho: logo do REP · dados do REP · logo da indústria */}
      <header className="pvf-cab">
        <div className="pvf-logo">
          {f.cabecalho.logo_rep ? <img src={f.cabecalho.logo_rep} alt="" /> : null}
        </div>
        <div className={m13 ? "pvf-rep pvf-rep--centro" : "pvf-rep"}>
          <b className="pvf-rep__nome">{f.cabecalho.nome}</b>
          {f.cabecalho.linhas.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
        <div className="pvf-logo pvf-logo--ind">
          {f.cabecalho.logo_industria ? <img src={f.cabecalho.logo_industria} alt="" /> : null}
        </div>
      </header>

      {/* barra de informação: 13 = 4 colunas empilhadas; 1 = 3 células numa linha */}
      <div className={m13 ? "pvf-barra" : "pvf-barra pvf-barra--1"} data-testid="ped-folha-barra">
        {f.barra.map((col, i) => (
          <div key={i} className="pvf-barra__col">
            {col.map((c, j) => (
              <Campo key={j} c={c} />
            ))}
          </div>
        ))}
      </div>

      <section className="pvf-caixa" data-testid="ped-folha-cliente">
        <h3 className="pvf-caixa__titulo">{f.cliente.titulo}</h3>
        <Linhas linhas={f.cliente.linhas} />
      </section>

      {!m13 && (
        <div className="pvf-par">
          {f.cobranca && (
            <section className="pvf-caixa">
              <h3 className="pvf-caixa__titulo">{f.cobranca.titulo}</h3>
              <Linhas linhas={f.cobranca.linhas} />
            </section>
          )}
          <section className="pvf-caixa">
            <h3 className="pvf-caixa__titulo">{f.transportadora.titulo}</h3>
            <Linhas linhas={f.transportadora.linhas} />
          </section>
        </div>
      )}
      {!m13 && (
        <section className="pvf-obs1">
          <span className="pvf-vermelho">{f.observacoes.titulo}</span>
          {f.observacoes.pedido_industria && (
            <b className="pvf-azul"> Nº PEDIDO INDÚSTRIA: {f.observacoes.pedido_industria}</b>
          )}
          <p>{f.observacoes.texto}</p>
        </section>
      )}

      {/* itens: um bloco por desconto/grupo, com subtotal */}
      <table className="pvf-itens" data-testid="ped-folha-itens">
        <colgroup>
          {cols.map((c) => (
            <col key={c.id} style={c.largura ? { width: `${c.largura}%` } : undefined} />
          ))}
        </colgroup>
        {f.grupos.map((g, gi) => (
          <tbody key={gi}>
            {g.categoria && (
              <tr className="pvf-categoria">
                <td colSpan={cols.length}>{g.categoria}</td>
              </tr>
            )}
            <tr className="pvf-grupo">
              <td colSpan={cols.length}>
                <span className={m13 ? "" : "pvf-vermelho"}>Descontos:</span> {g.descontos}
                {g.grupo ? (m13 ? ` | Grupo: ${g.grupo}` : ` - Grupo: ${g.grupo}`) : ""}
              </td>
            </tr>
            {/* o V1 repete a linha de títulos em CADA bloco, logo abaixo da faixa (OPR:325-338, :2055-2064) */}
            <tr className="pvf-th">
              {cols.map((c) => (
                <th key={c.id} className={`pvf-al--${c.alinhar}`}>
                  {c.titulo}
                </th>
              ))}
            </tr>
            {g.linhas.map((l, li) => (
              <React.Fragment key={li}>
                <tr className="pvf-item">
                  {l.celulas.map((v, ci) => (
                    <td
                      key={ci}
                      className={`pvf-al--${cols[ci]?.alinhar ?? "left"}${cols[ci]?.codigo ? " pvf-cod" : ""}`}
                    >
                      {v}
                    </td>
                  ))}
                </tr>
                {l.sublinha && (
                  <tr className="pvf-sub">
                    <td colSpan={cols.length}>
                      {l.sublinha.compl && <b className="pvf-azul">COMPL: {l.sublinha.compl}</b>}
                      {l.sublinha.orig && <span> ORIG: {l.sublinha.orig}</span>}
                      {l.sublinha.aplicacao && <span> {l.sublinha.aplicacao}</span>}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
            <SubtotalDoBloco valores={g.subtotal} cols={cols} rotulo={m13 ? "" : "Sub-total:"} />
          </tbody>
        ))}
      </table>

      {m13 ? (
        <div className="pvf-rodape13" data-testid="ped-folha-totais">
          <div className="pvf-rodape13__esq">
            <div className="pvf-caixas">
              {f.totais.map((t) => (
                <div key={t.rotulo} className="pvf-caixinha">
                  <span className="pvf-caixinha__tit">{t.rotulo}</span>
                  <b>{t.valor}</b>
                </div>
              ))}
            </div>
            <section className="pvf-caixa">
              <h3 className="pvf-caixa__titulo pvf-caixa__titulo--cinza">{f.observacoes.titulo}</h3>
              <p className="pvf-obs13">{f.observacoes.texto}</p>
            </section>
          </div>
          <section className="pvf-caixa pvf-rodape13__dir">
            <h3 className="pvf-caixa__titulo pvf-caixa__titulo--cinza">
              {f.transportadora.titulo}
            </h3>
            <Linhas linhas={f.transportadora.linhas} />
          </section>
        </div>
      ) : (
        <div className="pvf-rodape1" data-testid="ped-folha-totais">
          <div>
            {f.totais.map((t) => (
              <Campo key={t.rotulo} c={t} />
            ))}
          </div>
          <div>
            {f.totais_qtd.map((t) => (
              <Campo key={t.rotulo} c={t} />
            ))}
          </div>
          <div>
            <span className="pvf-rot">Vendedor:</span>{" "}
            <b className="pvf-vermelho pvf-grande">{f.vendedor}</b>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
