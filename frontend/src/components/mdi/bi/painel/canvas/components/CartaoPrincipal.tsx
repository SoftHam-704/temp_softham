import React, { useRef, useState } from "react";
import type { Resposta } from "../../engine/types";
import {
  corpoDoWidget,
  fonteComPrefixo,
  partesDaResposta,
  rotuloDaVisao,
  tituloDaResposta,
} from "../mapeamento";
import type { Selo } from "../filtros/selo";
import { EXPORTACAO_DISPONIVEL } from "../../utils/exportInsight";
import { DISPLAY, T } from "../tokens";
import { WidgetView } from "../widgets/WidgetView";
import { CrachaCamada, FonteRecolhida, Fontes, Gerencia, SeloConfianca } from "./blocos";
import { SeletorDeVisao } from "./CartaoDeDados";
import { InfoCartao } from "./InfoCartao";
import { MenuAcoes } from "./MenuAcoes";
import { FUNDO_DO_CARTAO } from "../superficieContexto";

interface Props {
  resposta: Resposta;
  span: number;
  /** O que a resposta fez com o filtro global (só com filtro ativo). */
  selo?: Selo;
  onPedirVariacao?: () => void;
  onAbrirConstrutor?: () => void;
  detalhes?: Array<{ rotulo: string; onClick: () => void }>;
}

/** O cartão grande da resposta: camada, confiança, fontes, os indicadores e o gráfico (ou a tabela) do pedido. */
export const CartaoPrincipal: React.FC<Props> = ({
  resposta,
  span,
  selo,
  onPedirVariacao,
  onAbrirConstrutor,
  detalhes,
}) => {
  const { kpis, visoes, soIndicadores } = partesDaResposta(resposta.widgets);
  const [visao, setVisao] = useState(0);
  // Só indicadores + a tabela por trás: "Indicadores | Tabela". Com gráfico: "Gráfico | Tabela" e os indicadores ficam no topo.
  const rotulos = soIndicadores ? ["Indicadores", "Tabela"] : visoes.map((w) => rotuloDaVisao(w));
  const mostrarKpis = !soIndicadores || visao === 0;
  const atual = soIndicadores
    ? visao === 1
      ? visoes[0]
      : undefined
    : visoes[Math.min(visao, visoes.length - 1)];
  const corpo = corpoDoWidget(atual);
  const ref = useRef<HTMLElement>(null);
  const [ocupado, setOcupado] = useState<"png" | "pdf" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const exportar = async (tipo: "png" | "pdf") => {
    if (!ref.current || ocupado) return;
    setOcupado(tipo);
    try {
      const ex = await import("../../utils/exportInsight");
      if (tipo === "png") await ex.exportPng(ref.current, resposta.camada);
      else
        await ex.exportPdf(ref.current, {
          title: resposta.texto,
          layer: resposta.camada,
          ...(resposta.footnote ? { footnote: resposta.footnote } : {}),
        });
      setAviso(tipo === "png" ? "Imagem gerada" : "PDF gerado");
    } catch {
      setAviso("Não foi possível exportar");
    } finally {
      setOcupado(null);
      window.setTimeout(() => setAviso(null), 2500);
    }
  };

  return (
    <section
      ref={ref}
      data-area="principal"
      data-superficie="escura"
      className="flex min-h-0 min-w-0 flex-col rounded-xl border"
      style={{
        gridColumn: `span ${span} / span ${span}`,
        alignSelf: "start",
        background: FUNDO_DO_CARTAO,
        borderColor: T.borda,
      }}
    >
      <header className="shrink-0 px-3.5 pt-2.5 pb-2">
        <div className="flex items-start gap-2">
          <h2
            className="min-w-0 flex-1 text-[20px] leading-snug"
            style={{ color: T.branco, fontFamily: DISPLAY, fontWeight: 400 }}
          >
            {tituloDaResposta(resposta)}
          </h2>
          <SeletorDeVisao rotulos={rotulos} atual={visao} onTrocar={setVisao} />
          <InfoCartao
            titulo={tituloDaResposta(resposta)}
            explicacao={{ dicionarioId: "pergunta.grafico_livre" }}
          />
          <MenuAcoes
            onPedirVariacao={onPedirVariacao}
            onAbrirConstrutor={onAbrirConstrutor}
            {...(detalhes?.length ? { detalhes } : {})}
          />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5">
          <CrachaCamada camada={resposta.camada} />
          <SeloConfianca nivel={resposta.confianca} />
          <Fontes uses={resposta.uses} />
          {EXPORTACAO_DISPONIVEL && resposta.widgets.length > 0 && (
            <span className="ml-auto">
              <Gerencia ocupado={ocupado} aviso={aviso} onExportar={exportar} />
            </span>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2.5 pb-2.5">
        {mostrarKpis && kpis.length > 0 && (
          <div
            className="grid shrink-0 gap-2"
            style={{ gridTemplateColumns: `repeat(${Math.min(kpis.length, 3)}, minmax(0, 1fr))` }}
          >
            {kpis.slice(0, 3).map((k, i) => (
              <div
                key={i}
                className="min-w-0 rounded-lg border px-2.5 py-1.5"
                style={{ background: T.painel, borderColor: T.borda }}
              >
                <WidgetView w={k} grande={soIndicadores} />
              </div>
            ))}
          </div>
        )}

        {atual && (
          <div
            className="min-w-0 rounded-lg border px-1.5 py-1.5"
            style={{
              background: T.painel,
              borderColor: T.borda,
              ...(corpo.altura
                ? { height: corpo.altura + 28 }
                : { maxHeight: corpo.teto, overflowY: "auto" as const }),
            }}
          >
            <WidgetView w={atual} />
          </div>
        )}
      </div>

      {selo && (
        <p
          data-selo-aplicacao
          title={selo.dica}
          className="shrink-0 truncate px-3.5 pt-0.5 text-[13px]"
          style={{ color: T.textoFraco }}
        >
          {selo.texto}
        </p>
      )}

      {resposta.footnote && <FonteRecolhida texto={fonteComPrefixo(resposta.footnote)} />}
    </section>
  );
};
