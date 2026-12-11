import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ArrowLeftRight,
  ChartColumnBig,
  ChevronsLeft,
  ChevronsRight,
  Factory,
  LayoutDashboard,
  Lock,
  Package,
  Star,
  Target,
  Users,
  UsersRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { DISPLAY, MONO, T, mix } from "../tokens";
import type { AbaView, LinhaDeAviso } from "../mapeamento";
import { SeloDeAvisos } from "./SeloDeAvisos";

interface Props {
  abas: AbaView[];
  ativa: string;
  onSelecionar: (id: string) => void;
  /** Mostra o esqueleto (cinco itens) enquanto o resumo das abas carrega. */
  carregando?: boolean;
  /** A lista está com conteúdo de outro filtro: esmaece até o novo chegar. */
  velho?: boolean;
  /** Avisos que mudam o número/recorte da tela (o item ⚠ do rodapé; sem aviso, não aparece). */
  avisos?: LinhaDeAviso[];
  /** Quantos gráficos o viewer guardou (já no estado local); 0 não mostra contador. */
  totalSalvos?: number;
  onMontar?: () => void;
  onMeusGraficos?: () => void;
}

/** Item de ação do rodapé: ícone + rótulo; no trilho só o ícone (nome no title/aria-label) e o contador vira badge. */
const ItemDeAcao: React.FC<{
  icone: LucideIcon;
  rotulo: string;
  title: string;
  recolhida: boolean;
  onClick?: (() => void) | undefined;
  destaque?: boolean;
  contador?: number;
  dado: string;
}> = ({ icone: Icone, rotulo, title, recolhida, onClick, destaque, contador, dado }) => (
  <button
    type="button"
    {...{ [`data-${dado}`]: "" }}
    aria-label={contador ? `${rotulo} (${contador})` : rotulo}
    title={title}
    onClick={onClick}
    className={`relative flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border px-2 text-[13px] transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none ${
      recolhida ? "justify-center px-0" : ""
    }`}
    style={{
      background: destaque ? mix(T.terracotta, 14) : "transparent",
      borderColor: destaque ? mix(T.terracotta, 55) : "transparent",
      color: destaque ? T.branco : T.texto,
      fontWeight: destaque ? 700 : 500,
    }}
  >
    <Icone
      size={18}
      aria-hidden
      className="shrink-0"
      style={{ color: destaque ? T.terracottaClaro : T.textoFraco }}
    />
    {!recolhida && <span className="whitespace-nowrap">{rotulo}</span>}
    {contador !== undefined && contador > 0 && (
      <span
        data-contador
        aria-hidden
        className={
          recolhida
            ? "absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[12px] leading-none font-bold tabular-nums"
            : "ml-auto text-[12.5px] font-semibold tabular-nums"
        }
        style={
          recolhida
            ? { background: T.terracotta, color: "var(--bi-primary-foreground)" }
            : { fontFamily: MONO, color: T.terracottaClaro }
        }
      >
        {contador}
      </span>
    )}
  </button>
);

/** Um ícone por rotina; o mesmo vale para a barra aberta e para o trilho (só ícone, nome no title/aria-label). */
const ICONES: Record<string, LucideIcon> = {
  hoje: CalendarDays,
  visao_geral: LayoutDashboard,
  industrias: Factory,
  clientes: Users,
  curva_abc: ChartColumnBig,
  produtos: Package,
  metas: Target,
  equipe: UsersRound,
  sell_in_out: ArrowLeftRight,
};

/** Larguras da barra: aberta 200 px (192 até a F6; a Inter é mais larga que a Plus Jakarta e escondia a métrica do item ativo), trilho 64 px (padrão do menu lateral do RepOne V2). (A largura é local da barra: o BI NUNCA escreve no documento do RepOne.) */
export const LARGURA_ABERTA = 200;
export const LARGURA_TRILHO = 64;
const CHAVE_RECOLHIDA = "repone:bi:barra-lateral.recolhida";

/** Preferência por viewer: conveniência, nunca estado que importe (try/catch em toda leitura e escrita). `null` = sem escolha. */
function lerPreferencia(): boolean | null {
  try {
    const v = localStorage.getItem(CHAVE_RECOLHIDA);
    return v === "true" ? true : v === "false" ? false : null;
  } catch {
    return null;
  }
}

/**
 * A métrica nunca tira espaço do rótulo: se o valor não cabe inteiro ao lado dele, some (opacity 0, ainda medido) e o
 * valor segue no title do item. Truncar com reticências mostraria um número errado.
 */
const Metrica: React.FC<{ valor: string; sel: boolean }> = ({ valor, sel }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [cabe, setCabe] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setCabe(el.scrollWidth <= el.clientWidth + 1);
  }, [valor]);
  return (
    <span
      ref={ref}
      aria-hidden={!cabe}
      className="ml-auto min-w-0 overflow-hidden text-right text-[12.5px] font-semibold whitespace-nowrap tabular-nums"
      style={{
        fontFamily: MONO,
        color: sel ? T.terracottaClaro : T.textoFraco,
        opacity: cabe ? 1 : 0,
      }}
    >
      {valor}
    </span>
  );
};

/**
 * Navegação lateral: lista plana de ícone + rótulo + métrica viva. Aberta (208 px) ou recolhida em trilho (64 px, só ícone com
 * tooltip). Item ativo com `aria-current="page"` e filete terracota; aba desligada fica visível, com cadeado e o motivo no title.
 * Teclado: setas para cima/baixo, Home e End movem o foco (um só item no tab-order); Enter/Espaço abrem.
 */
export const BarraLateral: React.FC<Props> = ({
  abas,
  ativa,
  onSelecionar,
  carregando,
  velho,
  avisos = [],
  totalSalvos = 0,
  onMontar,
  onMeusGraficos,
}) => {
  const lista = useRef<HTMLUListElement>(null);
  const [preferencia, setPreferencia] = useState(lerPreferencia);
  const recolhida = preferencia ?? false; // padrão: ABERTA, com os nomes visíveis; recolher é uma escolha do viewer
  const largura = recolhida ? LARGURA_TRILHO : LARGURA_ABERTA;

  const alternar = () => {
    const nova = !recolhida;
    setPreferencia(nova);
    try {
      localStorage.setItem(CHAVE_RECOLHIDA, String(nova));
    } catch {
      /* a preferência é conveniência: falhar aqui não pode travar a barra */
    }
  };

  const aoTeclar = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const botoes = [...(lista.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = botoes.findIndex((b) => b === document.activeElement);
    if (i < 0 || botoes.length === 0) return;
    const destino =
      e.key === "ArrowDown"
        ? (i + 1) % botoes.length
        : e.key === "ArrowUp"
          ? (i - 1 + botoes.length) % botoes.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? botoes.length - 1
              : -1;
    if (destino < 0) return;
    e.preventDefault();
    botoes[destino]!.focus();
  };

  const selecionada =
    abas.find((a) => a.id === ativa && a.ativa)?.id ?? abas.find((a) => a.ativa)?.id;

  return (
    <aside
      data-barra-lateral
      data-recolhida={recolhida ? "" : undefined}
      className="relative flex min-h-0 shrink-0 flex-col border-r"
      style={{
        width: largura,
        background: T.painel,
        borderColor: T.borda,
        opacity: velho ? 0.6 : 1,
      }}
    >
      <div
        data-marca
        className={`flex h-[52px] shrink-0 items-center gap-2.5 border-b ${
          recolhida ? "justify-center px-0" : "px-3"
        }`}
        style={{ borderColor: T.borda }}
      >
        <img
          src="/iris-avatar.png"
          alt={recolhida ? "RepOne BI" : ""}
          width={32}
          height={32}
          className="size-8 shrink-0 rounded-full object-cover"
          style={{ boxShadow: `0 0 0 2px ${T.painel}, 0 0 0 3.5px ${T.terracottaClaro}` }}
        />
        {!recolhida && (
          <span
            className="text-[20px] leading-none whitespace-nowrap"
            style={{ color: T.branco, fontFamily: DISPLAY, fontWeight: 400 }}
          >
            RepOne <span style={{ color: T.terracottaClaro }}>BI</span>
          </span>
        )}
      </div>
      <nav
        aria-label="Rotinas fixas"
        aria-busy={carregando || velho}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-2"
      >
        {carregando ? (
          <div className="flex flex-col gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="h-9 animate-pulse rounded-lg motion-reduce:animate-none"
                style={{ background: T.card }}
              />
            ))}
          </div>
        ) : (
          <ul ref={lista} className="m-0 flex list-none flex-col gap-0.5 p-0" onKeyDown={aoTeclar}>
            {abas.map((aba) => {
              const sel = aba.id === ativa && aba.ativa;
              const desativada = !aba.ativa;
              const Icone = ICONES[aba.id] ?? LayoutDashboard;
              const title = desativada
                ? `${aba.rotulo}: ${aba.motivo ?? "indisponível"}`
                : aba.metrica
                  ? `${aba.rotulo} · ${aba.metrica.rotulo}: ${aba.metrica.valor}`
                  : `Abrir ${aba.rotulo}`;
              return (
                <li key={aba.id}>
                  <button
                    type="button"
                    aria-current={sel ? "page" : undefined}
                    aria-disabled={desativada}
                    aria-label={desativada ? `${aba.rotulo} (desligada)` : aba.rotulo}
                    tabIndex={aba.id === selecionada ? 0 : -1}
                    title={title}
                    onClick={() => !desativada && onSelecionar(aba.id)}
                    className={`relative flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left transition-colors duration-200 motion-reduce:transition-none ${
                      recolhida ? "justify-center px-0" : ""
                    } ${
                      desativada
                        ? "cursor-not-allowed opacity-70"
                        : "cursor-pointer hover:bg-[var(--bi-card-active)]"
                    }`}
                    style={{
                      background: sel ? T.card : undefined,
                      boxShadow: sel ? `inset 0 0 0 1px ${T.borda}` : undefined,
                    }}
                  >
                    {sel && (
                      <span
                        aria-hidden
                        data-indicador="ativa"
                        className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full"
                        style={{ background: T.terracottaClaro }}
                      />
                    )}
                    <Icone
                      size={18}
                      aria-hidden
                      style={{ color: sel ? T.terracottaClaro : T.textoFraco, flexShrink: 0 }}
                    />
                    {!recolhida && (
                      <>
                        <span
                          className="shrink-0 text-[13px] whitespace-nowrap"
                          style={{
                            color: sel ? T.branco : desativada ? T.textoFraco : T.texto,
                            fontWeight: sel ? 600 : 500,
                          }}
                        >
                          {aba.rotulo}
                        </span>
                        {desativada ? (
                          <Lock
                            size={13}
                            aria-label="Aba desligada"
                            style={{ color: T.textoFraco, flexShrink: 0 }}
                          />
                        ) : (
                          aba.metrica && <Metrica valor={aba.metrica.valor} sel={sel} />
                        )}
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
      <div
        data-rodape
        className="flex shrink-0 flex-col gap-1 border-t p-2"
        style={{ borderColor: T.borda }}
      >
        <SeloDeAvisos linhas={avisos} recolhida={recolhida} />
        <ItemDeAcao
          icone={Wrench}
          rotulo="Montar gráfico"
          title="Montar o gráfico escolhendo cada parte"
          recolhida={recolhida}
          onClick={onMontar}
          dado="montar-grafico"
        />
        <ItemDeAcao
          icone={Star}
          rotulo="Meus gráficos"
          title="Gráficos que você guardou"
          recolhida={recolhida}
          onClick={onMeusGraficos}
          destaque
          contador={totalSalvos}
          dado="meus-graficos"
        />
        <button
          type="button"
          onClick={alternar}
          aria-expanded={!recolhida}
          aria-label={recolhida ? "Expandir barra lateral" : "Recolher barra lateral"}
          title={recolhida ? "Expandir barra lateral" : "Recolher barra lateral"}
          className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg text-[13px] transition-colors hover:bg-[var(--bi-card-active)] motion-reduce:transition-none ${
            recolhida ? "justify-center" : "px-2.5"
          }`}
          style={{ color: T.textoFraco }}
        >
          {recolhida ? (
            <ChevronsRight size={18} aria-hidden />
          ) : (
            <>
              <ChevronsLeft size={18} aria-hidden />
              <span>Recolher</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
