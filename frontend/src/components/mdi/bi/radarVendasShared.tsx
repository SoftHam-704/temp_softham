import * as React from "react";
import { Target, RotateCcw, Phone, MessageCircle, Handshake } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { money, num, telLink, waLink } from "../CrmWindow";

/* ============================================================
   radarVendasShared — o Radar de Vendas tem DOIS lares agora: a janela
   completa (BiRadarVendasWindow, "ver todos") e o card do Portal Executivo
   (RadarVendasHomeCard, Estação 04 rodada 2 — "isso deveria fazer parte do
   portal inicial", Hamilton). Regra da casa (2ª ocorrência = anti-duplicação):
   as peças que os dois consomem — tipos, dados, leitura dos golpes, a linha
   de alvo, o card de golpe, a munição/mensagem de reconquista — moram AQUI,
   uma única vez. A janela e o card só desenham o layout que é deles.
   ============================================================ */

export type RadarVendasItem = {
  cli_codigo: string | number;
  cli_nome?: string;
  cli_nomred: string;
  cli_cidade?: string;
  cli_uf?: string;
  cli_fone1?: string;
  for_codigo?: string | number;
  industria_nome: string;
  dias_parado: number;
  valor_recuperavel: number;
  score: number;
  qtd_ped_marca: number;
  freq_dias?: number | null;
  ultima_compra_marca?: string;
  /* Aditivos (melhoria do Radar, 03/11/2026) — ausentes em respostas antigas; a home não os usa. */
  /** WhatsApp do cliente (regra firmada: Ligar = cli_fone1, WhatsApp = cli_fone3, sem um cair no outro) */
  cli_fone3?: string | null;
  /** AAAA-MM-DD da última compra do cliente em QUALQUER marca */
  ultima_compra_cliente?: string | null;
  /** outras marcas ativas que ele comprou nos últimos 120 dias */
  outras_marcas_em_dia?: number | null;
  /* Contas do SERVIDOR (20/11/2026): a tela só exibe. */
  /** posição do par na fila INTEIRA (1 = o mais prioritário; não muda quando se filtra) */
  posicao: number;
  /** valor já rendido ÷ vezes que comprou a marca */
  ticket_estimado: number;
  /** dias parado ÷ intervalo médio entre pedidos da marca; `null` = comprou só 1× */
  razao_ritmo: number | null;
};

export type RadarVendasKpis = {
  clientes_em_risco: number;
  oportunidade_total: number;
  marcas_adormecidas: number;
};

export type GolpeMarca = { industria: string; clientes: number; score: number };
export type GolpeUnica = { count: number; score: number };

export type RadarVendasResp = {
  success: boolean;
  total: number;
  kpis: RadarVendasKpis;
  data: RadarVendasItem[];
  /** "IRIS · <marca> é onde mais dinheiro está parado…" — pronta do servidor; `null` com a fila vazia */
  frase_iris: string | null;
  /** o "Plano de ataque", sobre a fila inteira */
  golpes: { marca: GolpeMarca | null; unica: GolpeUnica | null };
};
export type GolpeFiltro = { tipo: "marca"; industria: string } | { tipo: "unica" } | null;
const SEM_GOLPES: RadarVendasResp["golpes"] = { marca: null, unica: null };

/** Dinheiro humanizado (nunca número cru) — "R$ 820 mil" / "R$ 2,8 Mi". */
export function moneyCompact(v: number): string {
  const n = num(v);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `R$ ${(n / 1_000_000).toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} Mi`;
  }
  if (abs >= 1_000) {
    return `R$ ${Math.floor(n / 1_000).toLocaleString("pt-BR")} mil`;
  }
  return money(n);
}

/** O motivo na língua do REP: a marca largada, há quanto tempo, onde — e o
    sinal fraco de "comprou 1×" (compra única não projeta cadência). */
export function motivoVenda(it: RadarVendasItem): string {
  const partes: string[] = [`largou a ${it.industria_nome}`, `parado há ${it.dias_parado} dias`];
  if (it.cli_cidade) partes.push(`${it.cli_cidade}${it.cli_uf ? "/" + it.cli_uf : ""}`);
  if (it.qtd_ped_marca === 1) partes.push("comprou 1×");
  return partes.join(" · ");
}

/** A MUNIÇÃO — por que ligar agora, em uma linha. */
export function municao(it: RadarVendasItem): string {
  return `Comprava ~${money(it.ticket_estimado)} por ciclo · parou há ${it.dias_parado} dias`;
}

/** Mensagem do WhatsApp — TEMPLATE honesto montado do próprio dado (indústria +
    dias parado). NÃO é redação de IA — a redação plena pelo copiloto da IRIS é
    camada futura; hoje é texto fixo, e o código não finge o contrário. */
export function mensagemReconquista(it: RadarVendasItem): string {
  const nome = it.cli_nomred?.trim();
  const saudacao = nome ? `Olá, ${nome}!` : "Olá!";
  return (
    `${saudacao} Vi que faz ${it.dias_parado} dias que você não leva ${it.industria_nome}. ` +
    `Tenho uma condição especial pra te trazer de volta essa linha — posso te mandar?`
  );
}

/** Dot de urgência: quanto mais parado, mais vermelho (nº5 da planta — o
    painel avisa sozinho). Limiar visual, não altera elegibilidade (essa é
    do backend: dias_marca > 120). */
export function urgenciaTone(diasParado: number): "risk" | "attention" {
  return diasParado >= 240 ? "risk" : "attention";
}

/** O hook ÚNICO de dados do Radar — só LÊ o que o servidor já calculou (fila, KPIs, golpes do plano de ataque, frase
    da IRIS, posição de cada par). Janela e card do home consomem o MESMO estado (mesma query key
    do React Query, então não duplica a requisição na tela).

    `enabled` (Estação 04, curadoria de insights): a Greeting agora lê
    `kpis.oportunidade_total`/`golpes` pra manchete SEM estar atrás do early-return
    de `podeUsarBi` que os outros lares (card/janela) já tinham — precisa poder
    desligar o fetch pra quem não tem BI. Default `true` preserva os 2 chamadores
    existentes (RadarVendasHomeCard/BiRadarVendasWindow, que só montam quando o
    BI já está entitled). */
export function useRadarVendasData(enabled = true) {
  const { data: resp, isLoading } = useQuery({
    queryKey: ["bi", "radar-vendas"],
    queryFn: async (): Promise<RadarVendasResp> => {
      const { data } = await api.get("/bi/radar-vendas");
      return data as RadarVendasResp;
    },
    enabled,
  });

  return {
    resp,
    isLoading,
    kpis: resp?.kpis,
    golpes: resp?.golpes ?? SEM_GOLPES,
    frase: resp?.frase_iris ?? null,
  };
}

/* ============================================================
   RadarGolpeCard — a jogada clicável (nº1 da transformação). Todo golpe
   filtra a fila; clicar de novo desliga (toggle). Usado pela janela (com
   onClick que filtra a lista) e pelo card do home (onClick que abre a
   janela já filtrada, ou navega direto — cada lar decide o próprio onClick).
   ============================================================ */
export function RadarGolpeCard({
  icon: Icon,
  tone,
  title,
  subtitle,
  ctaLabel,
  active,
  onClick,
}: {
  icon: React.ElementType;
  tone: "risk" | "attention";
  title: string;
  subtitle: string;
  ctaLabel: string;
  active: boolean;
  onClick: () => void;
}) {
  const toneClass = tone === "risk" ? "text-risk" : "text-attention";
  const toneBg = tone === "risk" ? "bg-risk/12" : "bg-attention/12";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full min-w-[220px] flex-1 cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-3 text-left transition ${
        active
          ? "border-sh-red/50 bg-sh-red/10"
          : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
      }`}
    >
      <div className={`shrink-0 rounded-md p-2 ${toneBg} ${toneClass}`}>
        <Icon className="h-4 w-4" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold leading-tight text-foreground">
          {title}
        </div>
        <div className="truncate text-[12px] text-foreground/55">{subtitle}</div>
      </div>
      <span
        className={`shrink-0 rounded-md px-2.5 py-1.5 text-[12px] font-semibold ${
          active ? "bg-sh-red text-white" : "bg-white/10 text-foreground/80"
        }`}
      >
        {active ? "Filtrando" : ctaLabel}
      </span>
    </button>
  );
}

/** Ícone + tom prontos pro golpe de "marca concentrada" (o cartão nº1, a
    manchete de ataque). Evita repetir Target/risk nos dois lares. */
export const GOLPE_MARCA_ICON = Target;
export const GOLPE_UNICA_ICON = RotateCcw;

export function golpeMarcaLabel(g: GolpeMarca): { title: string; subtitle: string } {
  return {
    title: `${g.industria} — ${g.clientes} cliente${g.clientes === 1 ? "" : "s"} largaram`,
    subtitle: `${moneyCompact(g.score)} em jogo · ${g.clientes} ligaç${g.clientes === 1 ? "ão" : "ões"}`,
  };
}
export function golpeUnicaLabel(g: GolpeUnica): { title: string; subtitle: string } {
  return {
    title: `${g.count} clientes compraram 1× e sumiram`,
    subtitle: `${moneyCompact(g.score)} em jogo · lote de reativação`,
  };
}

/* ============================================================
   RadarAlvoRow — a linha da fila (um par cliente × marca largada). Score é
   herói (é o que ordena a fila), munição é o "porquê agora", ações SEMPRE
   visíveis (Ligar · WhatsApp · Vou reconquistar). Usada pela janela (lista
   inteira) e pelo card do home (top 2-3) — MESMA linha, dois lares.
   ============================================================ */
export function RadarAlvoRow({
  it,
  onReconquistar,
  compact,
}: {
  it: RadarVendasItem;
  onReconquistar: (it: RadarVendasItem) => void;
  /** Card do home: menos respiro vertical, sem perder nenhuma ação. */
  compact?: boolean;
}) {
  const tone = urgenciaTone(it.dias_parado);
  const dotTone = tone === "risk" ? "bg-risk" : "bg-attention";
  const telHref = telLink(it.cli_fone1);
  const waHref = waLink(it.cli_fone1, mensagemReconquista(it));

  function ligar(e: React.MouseEvent) {
    e.stopPropagation();
    if (telHref) window.location.href = telHref;
  }
  function whatsapp(e: React.MouseEvent) {
    e.stopPropagation();
    if (waHref) window.open(waHref, "_blank");
  }
  function reconquistar(e: React.MouseEvent) {
    e.stopPropagation();
    onReconquistar(it);
  }

  return (
    <div
      className={`${compact ? "py-2.5" : "border-t border-hair px-5 py-3"} transition-colors hover:bg-white/[0.035]`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotTone}`}
          aria-label={tone === "risk" ? "silêncio prolongado" : "marca parada"}
          title={`parado há ${it.dias_parado} dias`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <div
              className={`truncate font-medium leading-tight text-foreground ${compact ? "text-[13.5px]" : "text-[15px]"}`}
            >
              {it.cli_nomred || "—"}
            </div>
            <div className="shrink-0 text-right">
              <div
                className={`font-mono font-semibold tabular-nums text-iris ${compact ? "text-[13px]" : "text-[14.5px]"}`}
                title="Score de prioridade (urgência × dinheiro) — é isto que ordena a fila"
              >
                {num(it.score).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
              </div>
              {!compact && (
                <div className="text-[12px] text-foreground/45">
                  já rendeu {money(it.valor_recuperavel)}
                </div>
              )}
            </div>
          </div>
          <div className="truncate text-[12px] text-foreground/55">{motivoVenda(it)}</div>
          {!compact && <div className="truncate text-[12px] text-foreground/40">{municao(it)}</div>}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {telHref && (
              <button
                type="button"
                onClick={ligar}
                title="Ligar"
                aria-label={`Ligar para ${it.cli_nomred}`}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.03] px-2 text-[12px] font-semibold text-foreground/75 transition hover:bg-white/10 hover:text-sh-red"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden />
                Ligar
              </button>
            )}
            {waHref && (
              <button
                type="button"
                onClick={whatsapp}
                title="WhatsApp com mensagem pronta"
                aria-label={`WhatsApp de ${it.cli_nomred} com mensagem pronta`}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.03] px-2 text-[12px] font-semibold text-foreground/75 transition hover:bg-white/10 hover:text-iris"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                WhatsApp
              </button>
            )}
            <button
              type="button"
              onClick={reconquistar}
              title="Registrar o retorno deste cliente"
              aria-label={`Vou reconquistar ${it.cli_nomred}`}
              className="ml-auto inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-2.5 text-[12px] font-semibold text-white transition hover:brightness-110"
            >
              <Handshake className="h-3.5 w-3.5" aria-hidden />
              Vou reconquistar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
