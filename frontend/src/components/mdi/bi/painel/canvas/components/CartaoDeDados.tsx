import React, { useState } from "react";
import { BarChart3, LayoutGrid, Table2 } from "lucide-react";
import type { Widget } from "../../engine/types";
import type { Tom } from "../apresentacao";
import { corpoDoWidget, rotuloDaVisao } from "../mapeamento";
import { mix, T } from "../tokens";
import { WidgetView } from "../widgets/WidgetView";
import type { Selo } from "../filtros/selo";
import { TextoComNumeros } from "./blocos";
import { Cartao } from "./Cartao";

/** Seletor "Gráfico | Tabela": o mesmo dado em duas visões (todo gráfico tem a tabela por trás). */
export const SeletorDeVisao: React.FC<{
  rotulos: string[];
  atual: number;
  onTrocar: (i: number) => void;
}> = ({ rotulos, atual, onTrocar }) => {
  if (rotulos.length < 2) return null;
  return (
    <div
      className="flex h-7 shrink-0 items-center rounded-md border p-0.5"
      style={{ borderColor: T.borda }}
      role="group"
      data-seletor-visao
      aria-label="Visão do cartão"
      data-exclude-from-export="true"
    >
      {rotulos.map((rotulo, i) => {
        const Icone =
          rotulo === "Tabela" ? Table2 : rotulo === "Indicadores" ? LayoutGrid : BarChart3;
        return (
          <button
            key={`${i}-${rotulo}`}
            onClick={() => onTrocar(i)}
            aria-pressed={i === atual}
            aria-label={rotulo}
            title={rotulo}
            className="flex h-full cursor-pointer items-center gap-1 rounded px-2 text-[13px] transition-colors"
            style={{
              background: i === atual ? T.cardAtivo : "transparent",
              color: i === atual ? T.branco : T.textoFraco,
              fontWeight: i === atual ? 700 : 500,
            }}
          >
            {/* cartão estreito: o `Cartao` marca o cabeçalho com data-seletor-compacto e só o ícone fica */}
            <Icone
              size={14}
              aria-hidden
              className="hidden group-data-[seletor-compacto]/cab:block"
            />
            <span className="group-data-[seletor-compacto]/cab:hidden">{rotulo}</span>
          </button>
        );
      })}
    </div>
  );
};

interface Props {
  id?: string;
  titulo: string;
  /** Título que conclui (`Cartao.conclusao`); o `titulo` descritivo vira subtítulo. */
  conclusao?: string;
  subtitulo?: string;
  widgets: Widget[];
  leitura?: string[];
  evidencia?: string;
  selo?: Selo;
  conferencia?: { ok: boolean; falhas: string[] };
  span: number;
  tom?: Tom;
  destaque?: boolean;
  acao?: { rotulo: string; onClick: () => void };
  onPedirVariacao?: () => void;
  onAbrirConstrutor?: () => void;
  detalhes?: Array<{ rotulo: string; onClick: () => void }>;
  dicionarioId?: string | undefined;
}

/** Cartão de dados do canvas: a visão escolhida, as linhas de leitura (só aritmética) e a ação seguinte. */
export const CartaoDeDados: React.FC<Props> = ({ widgets, leitura, evidencia, acao, ...resto }) => {
  const [visao, setVisao] = useState(0);
  const atual = widgets[Math.min(visao, widgets.length - 1)];
  const corpo = corpoDoWidget(atual);

  return (
    <Cartao
      {...resto}
      tipo={atual?.kind}
      fonte={evidencia}
      extra={
        <SeletorDeVisao
          rotulos={widgets.map((w) => rotuloDaVisao(w))}
          atual={visao}
          onTrocar={setVisao}
        />
      }
    >
      <div className="flex min-h-0 flex-col gap-2">
        <div
          className="min-h-0"
          style={
            corpo.altura ? { height: corpo.altura } : { maxHeight: corpo.teto, overflowY: "auto" }
          }
        >
          {atual && <WidgetView w={atual} />}
        </div>
        {leitura && leitura.length > 0 && (
          <ul className="shrink-0 space-y-1">
            {leitura.slice(0, 3).map((l) => (
              <li
                key={l}
                className="flex gap-2 text-[13px] leading-snug"
                style={{ color: T.texto }}
              >
                <span
                  className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: T.textoFraco }}
                />
                <span>
                  <TextoComNumeros texto={l} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {acao && (
          <button
            onClick={acao.onClick}
            className="hover:bg-[color:var(--bi-card-active)] h-8 shrink-0 cursor-pointer self-start rounded-md border px-3 text-[13.5px] font-semibold transition-colors"
            style={{ borderColor: mix(T.terracotta, 47), color: T.terracottaClaro }}
          >
            {acao.rotulo}
          </button>
        )}
      </div>
    </Cartao>
  );
};
