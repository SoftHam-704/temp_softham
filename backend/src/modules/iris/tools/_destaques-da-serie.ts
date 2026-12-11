/**
 * Os DESTAQUES de uma série mensal, calculados no servidor (F4.1, 09/12/2026) — atrás de `IRIS_GUARDA_TEXTO`.
 *
 * Por que existe: pedir no prompt que a IRIS «ache» o melhor mês de cabeça não segura este modelo (ele escreveu que o
 * pico de 2026 foi junho quando julho passou). Aqui o servidor entrega o melhor mês, o pior, o último mês fechado e a
 * tendência prontos; o conferidor (`guardaDoTexto.ts`) usa EXATAMENTE as mesmas contas para reprovar a frase que as
 * desmente. Uma conta, dois usos: a régua que a IRIS lê é a régua que a confere.
 *
 * Regras (D-50, calibradas em teste com séries inventadas; recalibrar na F4.0/F4.2 com dado real):
 *   · só entram meses COMPLETOS (o período cobre o mês inteiro e o mês já acabou); o mês em andamento fica FORA;
 *   · a série só traz meses COM venda; mês completo sem venda dentro do intervalo vira `meses_sem_venda`;
 *   · «estável» = os últimos meses completos (até 4, em sequência de calendário) ficam todos dentro de ±10% da média deles;
 *   · «alta»/«queda» = 3 variações seguidas (4 meses completos em sequência) na mesma direção, com mudança de pelo menos 5%.
 */
export const MESES_DO_ANO = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

/** «Estável»: todos os meses da janela a no máximo 10% da média deles (D-50). */
export const LIMITE_DE_ESTABILIDADE_PCT = 10;
/** Alta/queda: 3 variações seguidas (D-50). */
export const VARIACOES_DA_TENDENCIA = 3;
/** Mudança mínima, primeiro ao último mês da sequência, para chamar de alta/queda (e para a frase oposta reprovar). */
export const DIFERENCA_MINIMA_PCT = 5;
/** Ordem aproximada: um mês dentro de 5% do extremo conta como «o extremo» (imprecisão, não falsa). */
export const TOLERANCIA_DE_ORDEM_PCT = 5;

export interface MesMarcado {
  /** `YYYY-MM`. */
  rotulo: string;
  valor: number;
  /** O período cobre o mês inteiro e o mês já acabou. */
  completo: boolean;
}

export type LeituraDaTendencia =
  "alta" | "queda" | "estavel" | "sem_direcao" | "sem_leitura";

const centavos = (n: number) => Math.round(n * 100) / 100;
const umaCasa = (n: number) => Math.round(n * 10) / 10;
const ROTULO = /^(\d{4})-(\d{2})$/;

export const hojeDoRep = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );

/** `2026-09` → `2026-10`; `2026-12` → `2027-01`. */
export function proximoMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

/** `2026-09` → `setembro de 2026`. */
export function nomeDoMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return `${MESES_DO_ANO[m - 1]} de ${a}`;
}

/** Ordena, descarta rótulo que não é `YYYY-MM` e marca quais meses estão completos. */
export function marcarMeses(
  grupos: Array<{ rotulo: string; valor: number }>,
  periodo: { de: string; ate: string },
  hoje: string = hojeDoRep(),
): MesMarcado[] {
  const completo = (mes: string) => {
    const [a, m] = mes.split("-").map(Number);
    const ultimoDia = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return (
      periodo.de <= `${mes}-01` &&
      periodo.ate >= `${mes}-${String(ultimoDia).padStart(2, "0")}` &&
      mes < hoje.slice(0, 7)
    );
  };
  return grupos
    .filter((g) => ROTULO.test(g.rotulo) && Number.isFinite(g.valor))
    .map((g) => ({
      rotulo: g.rotulo,
      valor: g.valor,
      completo: completo(g.rotulo),
    }))
    .sort((a, b) => (a.rotulo < b.rotulo ? -1 : a.rotulo > b.rotulo ? 1 : 0));
}

/** Só os completos, em ordem. */
export const completosDe = (meses: MesMarcado[]) =>
  meses.filter((m) => m.completo);

/** O trecho FINAL dos completos em sequência de calendário (um mês sem venda no meio quebra a sequência). */
export function sequenciaFinal(completos: MesMarcado[]): MesMarcado[] {
  const r: MesMarcado[] = [];
  for (let i = completos.length - 1; i >= 0; i--) {
    if (r.length > 0 && proximoMes(completos[i].rotulo) !== r[0].rotulo) break;
    r.unshift(completos[i]);
  }
  return r;
}

/** Variação percentual de `de` para `para` (null se a base não é positiva). */
export const variacaoPct = (de: number, para: number): number | null =>
  de > 0 ? ((para - de) / de) * 100 : null;

/** Todos os valores a no máximo `limitePct` da média deles (mínimo de 2 valores). */
export function dentroDaFaixa(
  valores: number[],
  limitePct: number = LIMITE_DE_ESTABILIDADE_PCT,
): boolean {
  if (valores.length < 2) return false;
  const media = valores.reduce((s, v) => s + v, 0) / valores.length;
  if (!(media > 0)) return false;
  return valores.every((v) => Math.abs(v - media) / media <= limitePct / 100);
}

/** A direção dos últimos meses completos, pela régua D-50. */
export function tendenciaDaSerie(completos: MesMarcado[]): LeituraDaTendencia {
  const seq = sequenciaFinal(completos);
  if (seq.length < 3) return "sem_leitura";
  const quatro = seq.slice(-(VARIACOES_DA_TENDENCIA + 1));
  const v = quatro.map((m) => m.valor);
  if (quatro.length === VARIACOES_DA_TENDENCIA + 1) {
    const sobe = v.every((x, i) => i === 0 || x > v[i - 1]);
    const desce = v.every((x, i) => i === 0 || x < v[i - 1]);
    const mudanca = variacaoPct(v[0], v[v.length - 1]);
    if (mudanca !== null && Math.abs(mudanca) >= DIFERENCA_MINIMA_PCT) {
      if (sobe) return "alta";
      if (desce) return "queda";
    }
  }
  if (dentroDaFaixa(v)) return "estavel";
  return "sem_direcao";
}

/** Meses completos SEM venda entre o primeiro e o último mês completo com venda da série. */
export function mesesSemVenda(completos: MesMarcado[]): string[] {
  const r: string[] = [];
  for (let i = 1; i < completos.length; i++) {
    let m = proximoMes(completos[i - 1].rotulo);
    while (m < completos[i].rotulo) {
      r.push(m);
      m = proximoMes(m);
    }
  }
  return r;
}

export interface DestaquesDaSerie {
  regra: string;
  meses_completos: number;
  melhor_mes?: { rotulo: string; valor: number };
  pior_mes?: { rotulo: string; valor: number };
  ultimo_mes_completo?: {
    rotulo: string;
    valor: number;
    variacao_sobre_mes_anterior_pct?: number;
  };
  mes_em_andamento?: { rotulo: string; valor_ate_agora: number };
  meses_sem_venda?: string[];
  tendencia: { leitura: LeituraDaTendencia; regua: string };
}

const REGRA =
  "Melhor mês, pior mês, último mês completo e tendência vêm PRONTOS aqui, só entre meses completos (o mês em " +
  "andamento fica fora). Use estes valores como estão: não procure o extremo de cabeça nem chame de pico, vale, " +
  "alta, queda ou estável o que não bate com eles.";
/**
 * O que a ferramenta entrega ao modelo sobre a tendência (F4.1b): só a LEITURA e o que se pode dizer dela. A régua
 * numérica («a no máximo 10% da média») NÃO vai: o modelo a recitava como conclusão e dizia «estável» com `sem_direcao`.
 */
const REGUA: Record<LeituraDaTendencia, string> = {
  alta: "Alta: 3 variações seguidas para cima nos últimos meses completos. Pode dizer alta; não diga estável.",
  queda:
    "Queda: 3 variações seguidas para baixo nos últimos meses completos. Pode dizer queda; não diga estável.",
  estavel:
    "Estável: os últimos meses completos ficaram próximos uns dos outros. Pode dizer estável, sem citar faixa nem percentual.",
  sem_direcao:
    "Sem direção definida nos últimos meses completos: NÃO diga estável nem estabilidade, e não fale de faixa, margem ou limite de variação. Diga só que não há direção clara.",
  sem_leitura:
    "Poucos meses completos para uma leitura de tendência: não diga alta, queda nem estável.",
};

export function destaquesDaSerieMensal(
  grupos: Array<{ rotulo: string; valor: number }>,
  periodo: { de: string; ate: string },
  hoje: string = hojeDoRep(),
): DestaquesDaSerie {
  const meses = marcarMeses(grupos, periodo, hoje);
  const completos = completosDe(meses);
  const leitura = tendenciaDaSerie(completos);
  const andamento = meses.find(
    (m) => !m.completo && m.rotulo >= hoje.slice(0, 7),
  );
  const base = (m: MesMarcado) => ({
    rotulo: m.rotulo,
    valor: centavos(m.valor),
  });
  const ultimo = completos[completos.length - 1];
  const anterior = ultimo
    ? completos.find((m) => proximoMes(m.rotulo) === ultimo.rotulo)
    : undefined;
  const variacao = anterior ? variacaoPct(anterior.valor, ultimo.valor) : null;
  const semVenda = mesesSemVenda(completos);
  const melhor = completos.reduce<MesMarcado | undefined>(
    (a, m) => (!a || m.valor > a.valor ? m : a),
    undefined,
  );
  const pior = completos.reduce<MesMarcado | undefined>(
    (a, m) => (!a || m.valor < a.valor ? m : a),
    undefined,
  );
  return {
    regra: REGRA,
    meses_completos: completos.length,
    ...(melhor ? { melhor_mes: base(melhor) } : {}),
    ...(pior ? { pior_mes: base(pior) } : {}),
    ...(ultimo
      ? {
          ultimo_mes_completo: {
            ...base(ultimo),
            ...(variacao !== null
              ? { variacao_sobre_mes_anterior_pct: umaCasa(variacao) }
              : {}),
          },
        }
      : {}),
    ...(andamento
      ? {
          mes_em_andamento: {
            rotulo: andamento.rotulo,
            valor_ate_agora: centavos(andamento.valor),
          },
        }
      : {}),
    ...(semVenda.length > 0 ? { meses_sem_venda: semVenda } : {}),
    tendencia: { leitura, regua: REGUA[leitura] },
  };
}
