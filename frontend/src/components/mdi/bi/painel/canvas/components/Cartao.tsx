import React, { useLayoutEffect, useRef } from "react";
import { DISPLAY, mix, T } from "../tokens";
import type { Tom } from "../apresentacao";
import { fonteComPrefixo } from "../mapeamento";
import type { Selo } from "../filtros/selo";
import { FonteRecolhida } from "./blocos";
import { InfoCartao } from "./InfoCartao";
import { SeloDeMetrica } from "./SeloDeMetrica";
import { useMotivoDaMetrica, type MotivoDaMetrica } from "../metricaDosCartoes";
import { MenuAcoes } from "./MenuAcoes";
import { FUNDO_DO_CARTAO, useSuperficie } from "../superficieContexto";
import { acomodarCabecalho } from "./acomodarCabecalho";

/**
 * Tom da descoberta: alerta = vermelho, info = azul céu, celebra = esmeralda.
 * Âmbar fica reservado para aviso — nunca para achado.
 */
const COR_TOM: Record<Tom, string> = {
  alerta: T.vermelhoClaro,
  info: T.azulClaro,
  celebra: T.verdeClaro,
};

interface Props {
  id?: string;
  /** O título DESCRITIVO. Com `conclusao`, ele desce para subtítulo e o tooltip da conclusão. */
  titulo: string;
  /** Título que conclui (o que aconteceu): uma linha, peso 600, reticências; o descritivo vai no tooltip. */
  conclusao?: string;
  subtitulo?: string;
  /** Tipo do widget — exposto em data-widget para verificação automatizada. */
  tipo?: string;
  span: number;
  children: React.ReactNode;
  /** A origem do número ("Fonte: banco do RepOne • período"). */
  fonte?: string;
  tom?: Tom;
  destaque?: boolean;
  onPedirVariacao?: () => void;
  onAbrirConstrutor?: () => void;
  detalhes?: Array<{ rotulo: string; onClick: () => void }>;
  /** O que o cartão fez com o filtro global (só com filtro ativo). */
  selo?: Selo;
  /** Falhas da conferência automática (`Cartao.conferencia`): só aparece quando há falha. */
  conferencia?: { ok: boolean; falhas: string[] };
  /** Controles extras do cabeçalho (ex.: o seletor Gráfico | Tabela), antes do menu. */
  extra?: React.ReactNode;
  /** Entrada do dicionário (`glossario/`): com ela o cartão ganha o ⓘ que explica o que mostra e cada coluna. */
  dicionarioId?: string | undefined;
  /** Selo de métrica explícito (cartão de carga própria, fora da rotina); sem ele vale o do provedor da aba pelo `id`. */
  seloDaMetrica?: MotivoDaMetrica | null;
}

/** Cartão do canvas: cabeçalho + conteúdo + menu de ações + fonte. */
export const Cartao: React.FC<Props> = ({
  id,
  titulo,
  conclusao,
  subtitulo: subtituloDado,

  tipo,
  span,
  children,
  fonte,
  tom,
  destaque,
  onPedirVariacao,
  onAbrirConstrutor,
  detalhes,
  extra,
  selo,
  conferencia,
  dicionarioId,
  seloDaMetrica: seloExplicito,
}) => {
  const superficie = useSuperficie(id);
  const seloDoProvedor = useMotivoDaMetrica(id);
  const seloDaMetrica = seloExplicito ?? seloDoProvedor;
  // Com conclusão, o descritivo vira subtítulo (a descoberta relacionada e afins não têm conclusão).
  const subtitulo = conclusao ? titulo : subtituloDado;
  const cabecalho = useRef<HTMLElement>(null);
  // O título que conclui cabe INTEIRO: o selo vira ícone (SeloDeMetrica), depois o seletor Gráfico|Tabela, por fim 2 linhas.
  useLayoutEffect(() => {
    const el = cabecalho.current;
    return el ? acomodarCabecalho(el) : undefined;
  }, [conclusao, titulo]);
  return (
    <section
      id={id}
      data-widget={tipo}
      data-superficie={superficie}
      className="group relative flex min-h-0 min-w-0 flex-col rounded-xl border transition-colors"
      style={{
        gridColumn: `span ${span} / span ${span}`,
        background: FUNDO_DO_CARTAO,
        borderColor: destaque && tom ? mix(COR_TOM[tom], 40) : T.borda,
      }}
    >
      <header
        ref={cabecalho}
        className="group/cab flex shrink-0 items-start gap-2 px-3.5 pt-2 pb-1.5"
      >
        {tom && (
          <span
            className="mt-[6px] h-2 w-2 shrink-0 rounded-full"
            style={{ background: COR_TOM[tom] }}
          />
        )}
        <div className="min-w-0 flex-1">
          {conclusao ? (
            <h3
              data-titulo-conclui
              className="truncate text-[18px] leading-snug group-data-[duas-linhas]/cab:line-clamp-2 group-data-[duas-linhas]/cab:whitespace-normal"
              style={{ color: T.branco, fontFamily: DISPLAY, fontWeight: 400 }}
              title={`${conclusao} — ${titulo}`}
            >
              {conclusao}
            </h3>
          ) : (
            <h3
              data-titulo-cartao
              className="line-clamp-2 text-[18px] leading-snug"
              style={{ color: T.branco, fontFamily: DISPLAY, fontWeight: 400 }}
            >
              {titulo}
            </h3>
          )}
          {subtitulo && (
            <p
              className="mt-0.5 truncate text-[13px] opacity-80"
              style={{ color: T.textoFraco }}
              title={subtitulo}
            >
              {subtitulo}
            </p>
          )}
        </div>

        {extra}
        <SeloDeMetrica selo={seloDaMetrica} />
        {conferencia && !conferencia.ok && (
          <span
            data-selo-conferencia
            title={conferencia.falhas.join("\n")}
            className="mt-0.5 h-5 shrink-0 rounded px-1.5 text-[12px] leading-5 font-semibold"
            style={{ background: mix(T.ambarClaro, 18), color: T.ambarClaro }}
          >
            Conferir
          </span>
        )}
        {dicionarioId && <InfoCartao titulo={titulo} explicacao={{ dicionarioId }} />}
        <MenuAcoes
          onPedirVariacao={onPedirVariacao}
          onAbrirConstrutor={onAbrirConstrutor}
          {...(detalhes?.length ? { detalhes } : {})}
        />
      </header>

      <div className="min-h-0 flex-1 px-2.5 pb-2.5">{children}</div>

      {conferencia && !conferencia.ok && (
        <ul data-aviso-conferencia className="shrink-0 space-y-0.5 px-3.5 pt-0.5">
          {conferencia.falhas.map((falha) => (
            <li key={falha} className="text-[13px] leading-snug" style={{ color: T.ambarClaro }}>
              {falha}
            </li>
          ))}
        </ul>
      )}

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

      {fonte && <FonteRecolhida texto={fonteComPrefixo(fonte)} />}
    </section>
  );
};
