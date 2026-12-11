/**
 * FAIXA junto do número (verde/âmbar/vermelho): contrato e calibração PUROS. Sem consulta, sem UI: a F5 liga nos KPIs.
 * Regra da casa: corte de mercado NUNCA entra sem `provisoria`; toda faixa nasce com a justificativa de cada corte e é
 * reavaliada contra os fechamentos reais (até 12 meses) para avisar quando ela é frouxa, inalcançável ou tem histórico curto.
 * Todos os indicadores estão em PERCENTUAL (100 = 100%).
 */
import { DIAS_PARA_INATIVO, LIMIAR_DE_TOM } from "../descobertas/pisos";

export type IndicadorDeFaixa = "atingimento_meta" | "pct_inativos" | "variacao" | "projecao_meta";
export type DirecaoDaFaixa = "maior_melhor" | "menor_melhor";
export type CorDaFaixa = "verde" | "ambar" | "vermelho" | "neutro";
export type AvisoDaFaixa = "frouxa" | "inalcancavel" | "historico_curto";

export interface CalibracaoDaFaixa {
  /** Quantos fechamentos mensais entraram (no máximo 12). */
  n12m: number;
  /** Quantas vezes cada cor teria acendido nesses fechamentos. */
  acendeu: { verde: number; ambar: number; vermelho: number };
  aviso?: AvisoDaFaixa;
}

/**
 * `cortes.ambar` é a fronteira do VERDE (maior_melhor: verde a partir dele; menor_melhor: verde até ele) e
 * `cortes.vermelho` é a fronteira do VERMELHO (maior_melhor: vermelho abaixo dele; menor_melhor: vermelho acima dele).
 */
export interface Faixa {
  indicador: IndicadorDeFaixa;
  direcao: DirecaoDaFaixa;
  cortes: { ambar: number; vermelho: number };
  /** Justificativa INTERNA dos cortes (diagnóstico; não chega à tela). */
  justificativa: string;
  /** Como ler a cor, em linguagem de produto: é o que o ⓘ mostra. Sem pessoa, decisão interna nem calibração. */
  explicacao: string;
  origem: "regra_existente" | "cliente" | "padrao_casa";
  provisoria: boolean;
  revisarEm?: string;
  /** Faixa SUSPENSA por decisão: o KPI fica neutro (sem cor, sem consulta da série) até remover este campo. */
  suspensa?: { motivo: string; revisarEm: string };
  calibracao: CalibracaoDaFaixa;
}

export type FaixaSemCalibracao = Omit<Faixa, "calibracao">;

/** Fechamentos mensais necessários para a calibração deixar de ser provisória. */
export const FECHAMENTOS_PARA_CALIBRAR = 12;

/** Cor do valor segundo a faixa; sem valor, neutro (nunca verde por omissão). */
export function corDaFaixa(
  valor: number | null | undefined,
  faixa: Pick<Faixa, "direcao" | "cortes">,
): CorDaFaixa {
  if (valor == null || !Number.isFinite(valor)) return "neutro";
  const { ambar, vermelho } = faixa.cortes;
  if (faixa.direcao === "maior_melhor") {
    if (valor >= ambar) return "verde";
    return valor < vermelho ? "vermelho" : "ambar";
  }
  if (valor <= ambar) return "verde";
  return valor > vermelho ? "vermelho" : "ambar";
}

/**
 * Reavalia o MESMO indicador como apareceria em cada fechamento mensal (série cronológica, até os 12 últimos) e devolve
 * a faixa calibrada. Precedência do aviso: histórico curto (a conclusão ainda é provisória) > verde que nunca acendeu
 * (inalcançável) > âmbar/vermelho que nunca acendeu (frouxa).
 */
export function calibrar(serie: readonly number[], faixa: FaixaSemCalibracao): Faixa {
  const valores = serie.filter((v) => Number.isFinite(v)).slice(-FECHAMENTOS_PARA_CALIBRAR);
  const acendeu = { verde: 0, ambar: 0, vermelho: 0 };
  for (const v of valores) {
    const cor = corDaFaixa(v, faixa);
    if (cor !== "neutro") acendeu[cor] += 1;
  }
  const curto = valores.length < FECHAMENTOS_PARA_CALIBRAR;
  let aviso: AvisoDaFaixa | undefined;
  if (curto) aviso = "historico_curto";
  else if (acendeu.verde === 0) aviso = "inalcancavel";
  else if (acendeu.ambar === 0 || acendeu.vermelho === 0) aviso = "frouxa";
  const calibracao: CalibracaoDaFaixa = { n12m: valores.length, acendeu };
  if (aviso) calibracao.aviso = aviso;
  return { ...faixa, provisoria: faixa.provisoria || curto, calibracao };
}

const num = (v: number) => {
  const t = (Math.round(v * 10) / 10).toFixed(1).replace(".", ",");
  return t.endsWith(",0") ? t.slice(0, -2) : t;
};
const pctTxt = (v: number) => `${num(v)}%`;

/** "Âmbar abaixo de 100% · vermelho abaixo de 80%" (menor_melhor: "acima de"). */
export function textoDaFaixa(faixa: Pick<Faixa, "direcao" | "cortes">): string {
  const lado = faixa.direcao === "maior_melhor" ? "abaixo" : "acima";
  return `Âmbar ${lado} de ${pctTxt(faixa.cortes.ambar)} · vermelho ${lado} de ${pctTxt(faixa.cortes.vermelho)}`.replace(
    /-(?=\d)/g,
    "−",
  );
}

/** "nos últimos 12 meses: verde 8×, âmbar 4×, vermelho 0×" + aviso em português claro. */
export function detalheDaFaixa(faixa: Faixa, serie?: readonly number[]): string {
  const { n12m, acendeu, aviso } = faixa.calibracao;
  if (n12m === 0) return "sem fechamentos para conferir esta faixa";
  const janela =
    n12m >= FECHAMENTOS_PARA_CALIBRAR ? "12 meses" : `${n12m} ${n12m === 1 ? "mês" : "meses"}`;
  const base = `nos últimos ${janela}: verde ${acendeu.verde}×, âmbar ${acendeu.ambar}×, vermelho ${acendeu.vermelho}×`;
  const valores = (serie ?? []).filter((v) => Number.isFinite(v)).slice(-FECHAMENTOS_PARA_CALIBRAR);
  const pior = valores.length
    ? faixa.direcao === "maior_melhor"
      ? Math.min(...valores)
      : Math.max(...valores)
    : undefined;
  const melhor = valores.length
    ? faixa.direcao === "maior_melhor"
      ? Math.max(...valores)
      : Math.min(...valores)
    : undefined;
  const com = (rotulo: string, v: number | undefined) =>
    v == null ? "" : ` (${rotulo} ${pctTxt(v)})`;
  const avisos: string[] = [];
  if (acendeu.verde === 0 && n12m > 0) avisos.push(`o verde não acendeu${com("melhor", melhor)}`);
  if (acendeu.ambar === 0 && acendeu.vermelho === 0) {
    avisos.push(
      `âmbar e vermelho não acenderam${com(faixa.direcao === "maior_melhor" ? "mín." : "máx.", pior)}`,
    );
  } else if (acendeu.vermelho === 0) {
    avisos.push(
      `o vermelho não acendeu${com(faixa.direcao === "maior_melhor" ? "mín." : "máx.", pior)}`,
    );
  } else if (acendeu.ambar === 0) {
    avisos.push("o âmbar não acendeu");
  }
  if (aviso === "inalcancavel")
    avisos.push("faixa inalcançável: o verde não foi alcançado em nenhum dos fechamentos");
  const partes = [base];
  if (aviso === "historico_curto") {
    partes.push(
      `histórico curto (${n12m} de ${FECHAMENTOS_PARA_CALIBRAR} fechamentos): faixa provisória`,
    );
  }
  partes.push(...avisos);
  return partes.join("; ");
}

/**
 * FAIXAS PADRÃO (versionadas em código, decisão B08). Cada corte tem a sua justificativa. A calibração NÃO mora aqui:
 * vem de `calibrar(serie, FAIXAS.x)` com os fechamentos reais do cliente.
 */
export const FAIXAS: Record<"atingimento_meta" | "pct_inativos" | "variacao", FaixaSemCalibracao> =
  {
    atingimento_meta: {
      indicador: "atingimento_meta",
      direcao: "maior_melhor",
      cortes: { ambar: 100, vermelho: 80 },
      explicacao: "Verde a partir de 100% da meta; vermelho abaixo de 80%; entre os dois, âmbar.",
      justificativa:
        "Verde a partir de 100% da meta (bateu); vermelho abaixo de 80% (distante demais para recuperar); entre os dois, âmbar. Regra já existente na tabela de metas.",
      origem: "regra_existente",
      provisoria: false,
    },
    pct_inativos: {
      indicador: "pct_inativos",
      direcao: "menor_melhor",
      cortes: { ambar: 0, vermelho: 10 },
      explicacao: `Cliente com mais de ${DIAS_PARA_INATIVO} dias sem comprar é inativo. Verde só sem nenhum inativo; âmbar com algum; vermelho acima de 10%. São cortes provisórios, a serem revisados com a sua equipe. A porcentagem usa a base inteira (clientes ativos + inativos).`,
      justificativa: `Cliente com mais de ${DIAS_PARA_INATIVO} dias sem comprar é inativo e acende alerta (decisão do Hamilton, 27/10/2026): verde só sem nenhum inativo, âmbar com algum. O vermelho acima de 10% é provisório: corte da casa calibrado pela série medida (em 27/10/2026 os 12 fechamentos ficaram entre 2% e 11%), NÃO é a meta do Rodrigo, que ainda não foi confirmada; denominador = base inteira (ativos + inativos).`,
      origem: "padrao_casa",
      provisoria: true,
      revisarEm: "2026-11-23",
    },
    variacao: {
      indicador: "variacao",
      direcao: "maior_melhor",
      cortes: { ambar: LIMIAR_DE_TOM * 100, vermelho: -LIMIAR_DE_TOM * 100 },
      explicacao:
        "Alta de 10% ou mais é verde; queda de mais de 10% é vermelho; entre os dois, âmbar.",
      justificativa:
        "Variação 12m × 12m: alta de 10% ou mais é verde, queda de mais de 10% é vermelho, entre os dois âmbar. Mesmo limiar que já decide o tom das descobertas.",
      origem: "regra_existente",
      provisoria: false,
      suspensa: {
        motivo:
          "Sem faixa de cor: base de comparação ainda imatura: o ano-base tem poucos pedidos; a faixa volta quando houver 24 meses de histórico consistente (previsto meados de 2027).",
        revisarEm: "2027-06-30",
      },
    },
  };

/** Indicadores que NÃO ganham faixa: sem direção intrínseca, qualquer corte seria opinião (decisão B09). */
export const SEM_FAIXA: ReadonlyArray<{ indicador: string; justificativa: string }> = [
  {
    indicador: "ticket_medio",
    justificativa:
      "Ticket maior não é melhor nem pior por si: depende do mix e do porte do cliente. Sem direção intrínseca, não há verde nem vermelho honesto.",
  },
  {
    indicador: "n_clientes",
    justificativa:
      "Número de clientes não tem direção intrínseca: mais clientes com menos compra por cliente pode ser pior. Sem meta do cliente, não ganha faixa.",
  },
];
