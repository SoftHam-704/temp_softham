import React, { useEffect, useId, useRef, useState } from "react";
import {
  Clock,
  Factory,
  Layers,
  ListFilter,
  Loader2,
  MapPin,
  Network,
  UserRound,
  Users,
  X,
} from "lucide-react";
import type { textosDoCarimbo } from "../../chart/carimbo";
import type { ContextoDoDado } from "../../chart/interpretar";
import type { DimDeOpcoes } from "../../filtros/consultas";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { Servicos } from "../servicos";
import { MONO, T, mix } from "../tokens";
import { SlicerMulti } from "./SlicerMulti";
import { SlicerPeriodo } from "./SlicerPeriodo";
import type { DimComNome } from "./useRotulos";

interface Props {
  filtro: FiltroGlobal;
  ativos: number;
  servicos: Servicos;
  ctx: ContextoDoDado | null;
  rotuloDe: (dim: DimComNome, id: number) => string | undefined;
  registrar: (dim: DimComNome, rotulos: Record<string, string>) => void;
  onDefinir: (f: FiltroGlobal) => void;
  onLimpar: () => void;
  atualizando: boolean;
  /** O "Atualizado em" dos resumos; `null` = nada aparece. */
  carimbo?: ReturnType<typeof textosDoCarimbo>;
}

const SLICERS: Array<{ dim: DimDeOpcoes; icone: typeof Factory }> = [
  { dim: "industria", icone: Factory },
  { dim: "cliente", icone: Users },
  { dim: "vendedor", icone: UserRound },
  { dim: "uf", icone: MapPin },
  { dim: "rede", icone: Network },
  { dim: "linha", icone: Layers },
];

/** O slicer dentro do painel ocupa a coluna inteira (no cabeçalho ele era uma pílula de largura própria). */
const SLICER_NA_COLUNA =
  "grid grid-cols-2 gap-2 [&_[data-slicer]]:w-full [&_[data-slicer]]:max-w-none [&_[data-slicer]]:justify-start [&_[data-slicer]>span:not([data-contagem])]:flex-1 [&_[data-slicer]>span:not([data-contagem])]:text-left [&_[data-slicer]>span:not([data-contagem])]:inline!";

/**
 * Os filtros globais no cabeçalho de 49 px: o PERÍODO fica à vista; os outros seis (indústria, cliente, vendedor, UF,
 * rede, linha) moram no painel do botão "Filtros (n)". O estado continua na URL (`useFiltroGlobal`): o painel só
 * ARRUMA os mesmos slicers. Eles ficam montados mesmo com o painel fechado (rascunho e rótulos não se perdem).
 */
export const FaixaDeFiltros: React.FC<Props> = ({
  filtro,
  ativos,
  servicos,
  ctx,
  rotuloDe,
  registrar,
  onDefinir,
  onLimpar,
  atualizando,
  carimbo,
}) => {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!aberto) return;
    painel.current?.focus();
    // A lista de um slicer abre num portal (fora do painel): clicar nela não é "clicar fora".
    const noSlicer = (alvo: EventTarget | null) =>
      alvo instanceof Element && !!alvo.closest("[data-radix-popper-content-wrapper]");
    const fora = (e: MouseEvent) => {
      if (raiz.current?.contains(e.target as Node) || noSlicer(e.target)) return;
      setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Com a lista de um slicer aberta, o Esc é dela (cancela a seleção); o painel fica.
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return;
      setAberto(false);
      botao.current?.focus();
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const dosSlicers = ativos - (filtro.anos?.length || filtro.meses?.length ? 1 : 0);

  return (
    <div
      ref={raiz}
      role="toolbar"
      aria-label="Filtros globais"
      data-faixa="filtros"
      className="relative flex shrink-0 items-center gap-1.5"
    >
      <SlicerPeriodo
        compacto
        filtro={filtro}
        ctx={ctx}
        onAplicar={(p) => onDefinir({ anos: p.anos, meses: p.meses })}
      />

      <button
        ref={botao}
        type="button"
        data-filtros-botao
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-haspopup="dialog"
        aria-controls={`${id}-painel`}
        aria-label={dosSlicers > 0 ? `Filtros (${dosSlicers} ativos)` : "Filtros"}
        title="Indústria, cliente, vendedor, UF, rede e linha"
        className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[13px] whitespace-nowrap transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
        style={{
          background: dosSlicers > 0 ? mix(T.terracotta, 14) : aberto ? T.cardAtivo : T.painel,
          borderColor: dosSlicers > 0 ? mix(T.terracotta, 60) : T.borda,
          color: T.branco,
        }}
      >
        <ListFilter size={15} aria-hidden style={{ color: T.textoFraco }} />
        Filtros
        <span
          data-filtrado
          className="tabular-nums"
          style={{ fontFamily: MONO, color: dosSlicers > 0 ? T.terracottaClaro : T.textoFraco }}
        >
          {dosSlicers}
        </span>
      </button>

      {ativos > 0 && (
        <button
          type="button"
          onClick={onLimpar}
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-[13px] whitespace-nowrap hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]"
          style={{ color: T.texto }}
        >
          <X size={14} aria-hidden />
          Limpar
        </button>
      )}

      {atualizando && (
        <span
          data-atualizando
          role="status"
          className="flex shrink-0 items-center gap-1 text-[13px] whitespace-nowrap"
          style={{ color: T.textoFraco }}
        >
          <Loader2 size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />
          <span className="@max-[1399px]:sr-only">atualizando…</span>
        </span>
      )}

      {carimbo && (
        <span
          className="flex shrink-0 items-center gap-1.5 text-[13px] whitespace-nowrap"
          style={{ color: carimbo.atraso ? T.ambarClaro : T.textoFraco }}
          title={`Último refresh dos resumos: ${carimbo.completo}; os números refletem esse momento${carimbo.atraso ? ` (${carimbo.atraso})` : ""}`}
          data-atualizado-em
          data-atrasado={carimbo.atraso ? "" : undefined}
        >
          <Clock size={14} aria-hidden />
          <span>
            <span className="@max-[1499px]:sr-only">Atualizado em </span>
            <span className="tabular-nums" style={{ fontFamily: MONO }}>
              <span className="@max-[1399px]:hidden">{carimbo.data} </span>
              {carimbo.hora}
            </span>
            {carimbo.atraso && (
              <span className="@max-[1499px]:sr-only">{` · ${carimbo.atraso}`}</span>
            )}
          </span>
        </span>
      )}

      <div
        ref={painel}
        id={`${id}-painel`}
        role="group"
        aria-label="Filtros: indústria, cliente, vendedor, UF, rede e linha"
        tabIndex={-1}
        hidden={!aberto}
        data-painel-filtros
        className="absolute top-[calc(100%+9px)] right-0 z-40 w-[460px] max-w-[92vw] rounded-xl border p-3 shadow-2xl outline-none"
        style={{ background: T.cardAtivo, borderColor: T.borda }}
      >
        <div className="mb-2 flex items-center justify-between">
          <h2
            className="text-[13px] font-semibold tracking-[0.06em] uppercase"
            style={{ color: T.textoFraco }}
          >
            Filtros
          </h2>
          {ativos > 0 && (
            <button
              type="button"
              onClick={onLimpar}
              className="flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[13px] hover:bg-[var(--bi-card)]"
              style={{ color: T.terracottaClaro }}
              aria-label="Limpar filtros"
            >
              <X size={13} aria-hidden />
              Limpar tudo
            </button>
          )}
        </div>

        <div className={SLICER_NA_COLUNA}>
          {SLICERS.map(({ dim, icone }) => (
            <SlicerMulti
              key={dim}
              dim={dim}
              icone={icone}
              filtro={filtro}
              servicos={servicos}
              rotuloDe={rotuloDe}
              onAplicar={(valores, rotulos) => {
                if (dim === "industria" || dim === "cliente" || dim === "vendedor")
                  registrar(dim, rotulos);
                onDefinir({ [dim]: valores } as FiltroGlobal);
              }}
            />
          ))}
        </div>

        <ul
          aria-label="Ajuda dos filtros"
          className="mt-3 space-y-1 border-t pt-2 text-[13px] leading-snug"
          style={{ borderColor: T.borda, color: T.textoFraco }}
        >
          <li>
            Escolha em cada botão e feche: o filtro vale ao fechar (Enter aplica, Esc cancela).
          </li>
          <li>Espaço marca o item destacado; as setas movem.</li>
          <li>Linha de produto: um item pode estar em mais de uma linha.</li>
          <li>As listas respeitam os outros filtros: só aparece o que tem venda no recorte.</li>
          <li>Cada cartão diz o que aplicou. Alguns usam janela própria (ex.: últimos 28 dias).</li>
        </ul>
      </div>
    </div>
  );
};
