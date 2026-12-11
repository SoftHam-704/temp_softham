import * as React from "react";
import { AlertTriangle, CheckCircle2, Inbox } from "lucide-react";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import type { RevisaoDoPortal } from "@/lib/pedido/api";

/* ============================================================
   RevisaoPortalDialog — o REP confere o J que o lojista mandou pelo portal (rodada «melhorias do lado do REP», achado 7
   da F6). Por cima da janela da lista (o mesmo `.pv1-modal` das ações), cabe no piso 1366x768 sem barra de rolagem:
   à esquerda o que conferir (avisos do servidor, os MESMOS que o aceite devolve) e os dados do cadastro do cliente na
   indústria; à direita o texto do lojista, linha a linha, com as que ficaram fora marcadas e o motivo.
   Tudo é texto do servidor: nada é calculado aqui. O texto do lojista é dado (o React escapa), nunca instrução.
   ============================================================ */

export interface AlvoDaRevisao {
  pedido: string;
  cliente: string;
  /** o pedido ainda está em J (dá para aceitar daqui) */
  emJ: boolean;
  comprador?: string | null;
  email?: string | null;
  cliind?: string | null;
  vendedor?: string | null;
  revisao: RevisaoDoPortal;
}

export function RevisaoPortalDialog({
  alvo,
  onFechar,
  onAceitar,
}: {
  alvo: AlvoDaRevisao;
  onFechar: () => void;
  /** abre a confirmação do aceite (a mesma da lista) */
  onAceitar?: () => void;
}) {
  const { revisao: r } = alvo;
  const fora = new Map(r.fora_do_pedido.map((f) => [f.linha, f]));
  const fechar = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    fechar.current?.focus();
  }, []);
  const dados = [
    { rot: "Comprador", val: alvo.comprador },
    { rot: "E-mail do comprador", val: alvo.email },
    { rot: "Cód. do cliente na indústria", val: alvo.cliind },
    { rot: "Vendedor", val: alvo.vendedor },
  ].filter((d) => (d.val ?? "").trim() !== "");

  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Conferir o pedido do portal"
      data-testid="ped-portal-revisao"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-rev">
        <FinRotulo>
          Pedido {alvo.pedido} · {alvo.cliente}
        </FinRotulo>
        <h2 className="pv1-modal__titulo">
          {alvo.emJ ? "Conferir o pedido do portal" : "O que o lojista enviou pelo portal"}
        </h2>

        <div className="pv1-rev__corpo">
          <section className="pv1-rev__col" aria-label="O que conferir">
            {alvo.emJ && (
              <>
                <h3 className="pv1-rev__tit">Para conferir antes de aceitar</h3>
                {r.conferencias.length === 0 ? (
                  <p className="pv1-rev__ok" data-testid="ped-portal-sem-conferencia">
                    <CheckCircle2 size={15} aria-hidden /> Nada além de itens, quantidades e preços.
                  </p>
                ) : (
                  <ul className="pv1-rev__avisos" data-testid="ped-portal-conferencias">
                    {r.conferencias.map((a, i) => (
                      <li key={`${a.codigo}-${i}`}>
                        <AlertTriangle size={14} aria-hidden />
                        <span>{a.mensagem}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {dados.length > 0 && (
              <>
                <h3 className="pv1-rev__tit">Do pedido</h3>
                <dl className="pv1-rev__dados" data-testid="ped-portal-dados">
                  {dados.map((d) => (
                    <div key={d.rot}>
                      <dt>{d.rot}</dt>
                      <dd>{d.val}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </section>

          <section className="pv1-rev__col" aria-label="O que o lojista digitou">
            <h3 className="pv1-rev__tit">
              O que o lojista digitou · {r.texto.length} {r.texto.length === 1 ? "linha" : "linhas"}
              {r.fora_do_pedido.length > 0 ? ` · ${r.fora_do_pedido.length} fora do pedido` : ""}
            </h3>
            {r.texto.length === 0 ? (
              <p className="pv1-mute">O texto do lojista não foi registrado neste pedido.</p>
            ) : (
              <ol className="pv1-rev__linhas" data-testid="ped-portal-texto">
                {r.texto.map((t, i) => {
                  const f = fora.get(i + 1);
                  return (
                    <li
                      key={i}
                      className={f ? "pv1-rev__linha pv1-rev__linha--fora" : "pv1-rev__linha"}
                      data-fora={f ? "sim" : undefined}
                    >
                      <span className="pv1-rev__n">{i + 1}</span>
                      <span className="pv1-rev__txt">{t}</span>
                      {f && <span className="pv1-rev__motivo">{f.situacao_txt}</span>}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <div className="pv1-modal__botoes">
          <button
            ref={fechar}
            type="button"
            className="fin-btn"
            onClick={onFechar}
            data-testid="ped-portal-fechar"
          >
            Fechar
          </button>
          {alvo.emJ && onAceitar && (
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              onClick={onAceitar}
              data-testid="ped-portal-aceitar"
            >
              <Inbox size={14} aria-hidden /> Aceitar pedido
            </button>
          )}
        </div>
      </FinCard>
    </div>
  );
}
