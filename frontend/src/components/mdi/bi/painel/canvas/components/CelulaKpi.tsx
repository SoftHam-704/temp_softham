import React from "react";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { Cartao } from "../../rotinas/tipos";
import { idDoDicionarioDoCartao } from "../../glossario";
import { seloDaAplicacao } from "../filtros/selo";
import { avisosExclusivosDoCartao } from "../mapeamento";
import { T } from "../tokens";
import { WidgetView } from "../widgets/WidgetView";
import { InfoCartao } from "./InfoCartao";
import { MenuAcoes } from "./MenuAcoes";
import { SeloDeMetrica } from "./SeloDeMetrica";
import { motivoDoCartao } from "../metricaDosCartoes";
import { FUNDO_DO_CARTAO, useSuperficie } from "../superficieContexto";

/**
 * Cartão KPI: número grande + variação. Toda a explicação (base, período, "contra R$ …", faixa, leitura, fonte, filtro
 * aplicado e aviso próprio) vai para o ⓘ — o cartão não carrega legenda cortada.
 */
export const CelulaKpi: React.FC<{
  c: Cartao;
  /** Colunas da grade de 12 (`gridColumn`); ausente = o pai posiciona. */
  span?: number;
  filtro: FiltroGlobal;
  /** Todos os cartões da aba: decidem quais avisos são só deste cartão. */
  todos: Cartao[];
  onPedirVariacao: (assunto: string) => void;
  onAbrirConstrutor: (spec: NonNullable<Cartao["spec"]>) => void;
}> = ({ c, span, filtro, todos, onPedirVariacao, onAbrirConstrutor }) => {
  const w = c.widgets[0];
  const kpi = w?.kind === "kpi" ? w : null;
  const selo = seloDaAplicacao(c.aplicacao, filtro);
  const superficie = useSuperficie(c.id);
  const seloDaMetrica = motivoDoCartao(c);
  return (
    <div
      id={c.id}
      data-widget="kpi"
      data-superficie={superficie}
      className="group relative rounded-xl border px-3.5 py-2.5 transition-transform duration-200 ease-[cubic-bezier(.2,.8,.2,1)] hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      style={{
        ...(span ? { gridColumn: `span ${span} / span ${span}` } : {}),
        background: FUNDO_DO_CARTAO,
        borderColor: T.borda,
      }}
    >
      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
        <MenuAcoes
          discreto
          onPedirVariacao={() => onPedirVariacao(c.titulo)}
          {...(c.spec ? { onAbrirConstrutor: () => onAbrirConstrutor(c.spec!) } : {})}
        />
        <InfoCartao
          titulo={c.titulo}
          explicacao={{
            apoio: kpi
              ? [kpi.sub, kpi.refRotulo, kpi.formula].filter((t): t is string => Boolean(t))
              : [],
            ...(kpi?.faixa ? { faixa: kpi.faixa } : {}),
            ...(c.leitura?.length ? { leitura: c.leitura } : {}),
            evidencia: c.evidencia,
            selo,
            avisos: avisosExclusivosDoCartao(todos, c),
            dicionarioId: idDoDicionarioDoCartao(c) ?? null,
          }}
        />
      </div>
      {w && <WidgetView w={w} compacto />}
      {/* o selo vai numa linha própria: no canto, ele cobriria o título do KPI (a célula é estreita) */}
      {seloDaMetrica && (
        <div className="mt-1 flex">
          <SeloDeMetrica selo={seloDaMetrica} />
        </div>
      )}
    </div>
  );
};
