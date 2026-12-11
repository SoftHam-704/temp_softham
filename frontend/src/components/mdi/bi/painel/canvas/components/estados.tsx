import React from "react";
import { CircleAlert, FileText, Inbox, RefreshCw } from "lucide-react";
import type { Resposta } from "../../engine/types";
import type { Sugestao } from "../../chart/sugestoes";
import { MONO, mix, T } from "../tokens";
import { WidgetView } from "../widgets/WidgetView";

const GRADE: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
  gap: 10,
  alignContent: "start",
};

/* ─────────────────────── Esqueleto (sem salto) ────────────────────────── */

const Bloco: React.FC<{ altura: number; span: number }> = ({ altura, span }) => (
  <div
    className="animate-pulse rounded-xl border"
    style={{
      gridColumn: `span ${span} / span ${span}`,
      minHeight: altura,
      background: T.card,
      borderColor: T.borda,
    }}
  >
    <div className="space-y-2 p-3">
      <div className="h-3 rounded" style={{ width: "38%", background: T.borda }} />
      <div className="h-6 rounded" style={{ width: "62%", background: T.borda }} />
    </div>
  </div>
);

/** Mesmas posições e alturas da tela de resposta: nada salta quando ela chega. */
export const EstadoCarregando: React.FC = () => (
  <div style={GRADE} aria-busy="true" aria-label="Carregando resposta" data-estado="carregando">
    <Bloco span={7} altura={340} />
    <Bloco span={5} altura={340} />
    <Bloco span={6} altura={250} />
    <Bloco span={6} altura={250} />
  </div>
);

/** Esqueleto de uma aba: a fila de indicadores e os cartões médios, nas alturas da grade. */
export const EstadoCarregandoAba: React.FC = () => (
  <div style={GRADE} aria-busy="true" aria-label="Carregando a rotina" data-estado="carregando">
    <Bloco span={3} altura={124} />
    <Bloco span={3} altura={124} />
    <Bloco span={3} altura={124} />
    <Bloco span={3} altura={124} />
    <Bloco span={6} altura={250} />
    <Bloco span={6} altura={250} />
  </div>
);

/* ──────────────────────────────── Erro ────────────────────────────────── */

export const EstadoErro: React.FC<{ onTentarDeNovo: () => void; mensagem?: string }> = ({
  onTentarDeNovo,
  mensagem,
}) => (
  <div className="flex h-full items-center justify-center px-4 py-6" data-estado="erro">
    <section
      className="w-full max-w-[520px] rounded-xl border px-5 py-5"
      style={{ background: T.card, borderColor: mix(T.vermelho, 40) }}
      role="alert"
    >
      <div className="flex items-start gap-3">
        <CircleAlert size={20} style={{ color: T.vermelhoClaro, marginTop: 2 }} />
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold" style={{ color: T.branco }}>
            Não foi possível carregar a resposta
          </h2>
          <p className="mt-1 text-[13.5px] leading-snug" style={{ color: T.texto }}>
            {mensagem ?? "A consulta não terminou."} Nenhum número foi exibido para não mostrar dado
            incompleto.
          </p>
          <button
            onClick={onTentarDeNovo}
            className="hover:bg-[color:var(--bi-card-active)] mt-3 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[13.5px] font-semibold transition-colors"
            style={{ borderColor: T.borda, color: T.texto }}
          >
            <RefreshCw size={14} />
            Tentar de novo
          </button>
        </div>
      </div>
    </section>
  </div>
);

/* ─────────────────────────────── Recusa ───────────────────────────────── */

/**
 * A recusa honesta: o motor escreveu o motivo (`texto`) e o que o BI sabe responder (`limites`). Quando há ações
 * sugeridas (especificações já validadas), elas aparecem como atalhos que não passam pelo Jev.
 */
export const EstadoRecusa: React.FC<{
  resposta: Resposta;
  sugestoes: Sugestao[];
  onSugestao: (s: Sugestao) => void;
}> = ({ resposta, sugestoes, onSugestao }) => (
  <div style={GRADE} data-estado="recusa">
    <section
      className="rounded-xl border px-4 py-3.5"
      style={{ gridColumn: "span 12 / span 12", background: T.card, borderColor: T.borda }}
    >
      <div className="flex items-start gap-3">
        <FileText size={18} style={{ color: T.textoFraco, marginTop: 2 }} />
        <div className="min-w-0">
          <h2 className="text-[15px] leading-snug font-bold" style={{ color: T.branco }}>
            {resposta.texto}
          </h2>
          {resposta.limites && resposta.limites.length > 0 && (
            <ul className="mt-2 space-y-1">
              {resposta.limites.map((l) => (
                <li
                  key={l}
                  className="flex gap-2 text-[13px] leading-snug"
                  style={{ color: T.textoFraco }}
                >
                  <span
                    className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: T.textoFraco }}
                  />
                  {l}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>

    {resposta.widgets.map((w, i) => (
      <section
        key={i}
        className="flex min-h-0 flex-col rounded-xl border px-3 pt-2.5 pb-3"
        style={{ gridColumn: "span 12 / span 12", background: T.card, borderColor: T.borda }}
      >
        <h3 className="mb-2 text-[14px] font-bold" style={{ color: T.branco }}>
          {w.title}
        </h3>
        <div className="min-h-0 flex-1">
          <WidgetView w={w} />
        </div>
      </section>
    ))}

    {sugestoes.length > 0 && (
      <div
        style={{ gridColumn: "span 12 / span 12" }}
        className="flex flex-wrap items-center gap-2"
      >
        <span className="text-[13px]" style={{ color: T.textoFraco }}>
          O que o BI responde:
        </span>
        {sugestoes.slice(0, 4).map((s) => (
          <button
            key={s.rotulo}
            onClick={() => onSugestao(s)}
            className="hover:bg-[color:var(--bi-card-active)] h-8 cursor-pointer rounded-full border px-3 text-[13px] transition-colors"
            style={{ borderColor: T.borda, color: T.texto }}
          >
            {s.rotulo}
          </button>
        ))}
      </div>
    )}
  </div>
);

/* ─────────────────────────── Rotina sem dado ──────────────────────────── */

export const RotinaVazia: React.FC<{
  rotulo: string;
  motivo?: string;
  /** Com filtro ativo: o motivo pode ser o próprio recorte, então oferece sair dele. */
  onLimpar?: () => void;
}> = ({ rotulo, motivo, onLimpar }) => (
  <div className="flex h-full flex-col items-center justify-center px-4 py-10" data-estado="vazio">
    <div
      className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
      style={{ background: T.cardAtivo, border: `1px solid ${T.borda}` }}
    >
      <Inbox size={22} style={{ color: T.textoFraco }} />
    </div>
    <h2 className="text-[16px] font-bold" style={{ color: T.branco }}>
      {rotulo} ainda não tem dados
    </h2>
    <p className="mt-1 max-w-[420px] text-center text-[13.5px]" style={{ color: T.textoFraco }}>
      {motivo ?? "Esta rotina não tem fonte ligada."}
    </p>
    {onLimpar && (
      <button
        type="button"
        onClick={onLimpar}
        className="mt-3 h-8 cursor-pointer rounded-md border px-3 text-[13px] font-semibold hover:bg-[var(--bi-card-active)]"
        style={{ borderColor: T.borda, color: T.terracottaClaro }}
      >
        Limpar filtros
      </button>
    )}
    <p className="mt-3 text-[13px]" style={{ color: T.textoFraco, fontFamily: MONO }}>
      as outras abas continuam funcionando
    </p>
  </div>
);
