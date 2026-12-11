/**
 * As contas comuns de uma série MENSAL, feitas no servidor (07/12/2026).
 *
 * Sem isto o modelo calcula média, participação e variação de cabeça, e o conferidor de números não tem como
 * distinguir conta certa de número inventado. Aqui o resultado vem pronto da ferramenta.
 *
 * Só sai a conta que é honesta:
 *   · a série só traz meses COM venda, por isso a média se chama "por mês completo com venda";
 *   · mês incompleto (período cortado no meio, ou o mês corrente) fica fora da média e da variação;
 *   · variação só contra o mês de calendário imediatamente anterior, presente e completo.
 */
export interface CalculosDaSerie {
  media_por_mes_completo_com_venda?: number;
  meses_na_media: number;
  meses: Array<{
    rotulo: string;
    participacao_pct?: number;
    parcial: boolean;
    diferenca_sobre_mes_anterior?: number;
    variacao_sobre_mes_anterior_pct?: number;
  }>;
}

export const AVISO_DOS_CALCULOS =
  "Média, participação e variação por mês vêm prontas em `calculos`: use esses valores como estão, não calcule. " +
  "Mês com `parcial: true` está incompleto; diga isso se falar dele.";

const centavos = (n: number) => Math.round(n * 100) / 100;
const umaCasa = (n: number) => Math.round(n * 10) / 10;

/** `2026-09` → `2026-08`. */
function mesAnterior(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

const hojeDoRep = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );

export function calculosDaSerieMensal(
  grupos: Array<{ rotulo: string; valor: number }>,
  totalDoPeriodo: number,
  periodo: { de: string; ate: string },
  hoje: string = hojeDoRep(),
): CalculosDaSerie {
  const completo = (mes: string) => {
    const [a, m] = mes.split("-").map(Number);
    const ultimoDia = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return (
      periodo.de <= `${mes}-01` &&
      periodo.ate >= `${mes}-${ultimoDia}` &&
      mes < hoje.slice(0, 7)
    );
  };
  const porMes = new Map(grupos.map((g) => [g.rotulo, g.valor]));
  const completos = grupos.filter((g) => completo(g.rotulo));

  return {
    ...(completos.length > 1
      ? {
          media_por_mes_completo_com_venda: centavos(
            completos.reduce((s, g) => s + g.valor, 0) / completos.length,
          ),
        }
      : {}),
    meses_na_media: completos.length > 1 ? completos.length : 0,
    meses: grupos.map((g) => {
      const anterior = mesAnterior(g.rotulo);
      const base = porMes.get(anterior);
      const compara =
        base !== undefined && completo(g.rotulo) && completo(anterior);
      return {
        rotulo: g.rotulo,
        ...(totalDoPeriodo > 0
          ? { participacao_pct: umaCasa((g.valor / totalDoPeriodo) * 100) }
          : {}),
        parcial: !completo(g.rotulo),
        ...(compara
          ? { diferenca_sobre_mes_anterior: centavos(g.valor - base) }
          : {}),
        ...(compara && base > 0
          ? {
              variacao_sobre_mes_anterior_pct: umaCasa(
                ((g.valor - base) / base) * 100,
              ),
            }
          : {}),
      };
    }),
  };
}
