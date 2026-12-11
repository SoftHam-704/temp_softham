/**
 * L6 `relogio_de_recompra`: pares (unidade × indústria ativa) com ciclo de recompra MEDIDO — pelo menos 5 recompras e
 * desvio padrão dos intervalos até o ciclo (mediana), ou seja, um relógio regular — cuja compra está VENCIDA: dias sem
 * comprar de 1,5× o ciclo até onde a L5 começa, exclusive: max(90 dias, 3 ciclos). É a fila do dia: o REP sente o ritmo dos 3
 * grandes, não calcula o intervalo de dezenas de redes × indústrias. Ordem: razão (dias sem ÷ ciclo) × R$ dos últimos
 * 12 meses; 8 linhas. A unidade é a rede (o relógio bate por rede, não por CNPJ) ou o cliente, quando o pedido o fixa.
 */
import { brl, int } from "../engine/format";
import {
  acaoMensalDaUnidade,
  diaMesDe,
  evidenciaAgirAgora,
  referenciaDeAgirAgora,
  tabelaDe,
} from "./apoio";
import { idDe } from "./curadoria";
import {
  LINHAS_RELOGIO,
  SILENCIO_EM_CICLOS,
  SILENCIO_MINIMO_DIAS,
  RAZAO_MINIMA_DO_RELOGIO,
  RECOMPRAS_MINIMAS,
} from "./pisos";
import { dinheiroDeAgirAgora, surpresaDoRelogio } from "./pontuacao";
import { ymDe } from "./tempo";
import { textoRelogio, type DadosRelogio } from "./textos";
import type { Candidata, ContextoDeLente, Foco, LenteDef, LinhaRelogio } from "./tipos";

export interface ParRelogio {
  linha: LinhaRelogio;
  /** dias sem ÷ ciclo. */
  razao: number;
}
export interface ApuroRelogio {
  dados: DadosRelogio;
  pares: ParRelogio[];
  total12: number;
}

/** Os cortes da lente, no par (o SQL já os aplica; valem de novo aqui). */
export const passaNosCortes = (l: LinhaRelogio): boolean =>
  l.recompras >= RECOMPRAS_MINIMAS &&
  l.ciclo > 0 &&
  l.desvio <= l.ciclo &&
  l.diasSem >= RAZAO_MINIMA_DO_RELOGIO * l.ciclo &&
  l.diasSem < Math.max(SILENCIO_MINIMO_DIAS, SILENCIO_EM_CICLOS * l.ciclo);

const dec = (v: number) => (Number.isInteger(v) ? int(v) : v.toFixed(1).replace(".", ","));

/** PURA. Null quando nenhum par está com a compra vencida. */
export function apurarRelogio(p: { linhas: LinhaRelogio[]; foco: Foco }): ApuroRelogio | null {
  const ok = p.linhas
    .filter(passaNosCortes)
    .map((linha): ParRelogio => ({ linha, razao: linha.diasSem / linha.ciclo }));
  if (!ok.length) return null;
  ok.sort(
    (a, b) =>
      b.razao * b.linha.v12 - a.razao * a.linha.v12 ||
      a.linha.k.localeCompare(b.linha.k) ||
      a.linha.industria.localeCompare(b.linha.industria),
  );
  const pares = ok.slice(0, LINHAS_RELOGIO);
  const n = Math.max(ok.length, ...ok.map((x) => x.linha.nTotal));
  const dados: DadosRelogio = {
    escopo: p.foco.rotulo,
    n,
    demais: n - 1,
    v12Mostrado: pares.reduce((s, x) => s + x.linha.v12, 0),
    linhas: pares.map((x) => ({
      unidade: x.linha.l,
      industria: x.linha.industria,
      ciclo: x.linha.ciclo,
      recompras: x.linha.recompras,
      diasSem: x.linha.diasSem,
      razao: x.razao,
      v12: x.linha.v12,
      ultima: diaMesDe(x.linha.ultima),
    })),
  };
  return { dados, pares, total12: pares[0]!.linha.total12 };
}

async function executar(ctx: ContextoDeLente): Promise<Candidata | null> {
  const ref = referenciaDeAgirAgora(ctx.cal);
  if (!ref) return null;
  const a = apurarRelogio({ linhas: await ctx.relogio(), foco: ctx.foco });
  if (!a) return null;
  const mes = ymDe(ref);
  const id = idDe("relogio_de_recompra", ctx.foco.chave, mes, mes);
  const t = textoRelogio(a.dados, id);
  if (!t) return null;
  const d = a.dados;
  const principal = a.pares[0]!;
  const acao = acaoMensalDaUnidade(
    ctx.spec,
    principal.linha.ids,
    ref,
    `Ver o faturamento mensal de ${principal.linha.l}`,
    true,
  );
  return {
    id,
    lente: "relogio_de_recompra",
    tom: "alerta",
    titulo: t.titulo,
    leitura: t.leitura,
    widgets: [
      tabelaDe(
        "Compras vencidas",
        [
          { label: "Cliente" },
          { label: "Indústria" },
          { label: "Ciclo (dias)", num: true },
          { label: "Dias sem", num: true },
          { label: "Razão", num: true },
          { label: "R$ em 12 meses", num: true },
        ],
        d.linhas.map((x) => [
          x.unidade,
          x.industria,
          dec(x.ciclo),
          int(x.diasSem),
          `${dec(x.razao)}×`,
          brl(x.v12),
        ]),
        `Ciclo = mediana dos intervalos entre dias de compra; razão = dias sem ÷ ciclo; ordem: razão × R$ em 12 meses. ${
          d.n > d.linhas.length ? `Os ${int(d.linhas.length)} primeiros de ${int(d.n)}. ` : ""
        }Só clientes e indústrias ativos.`,
      ),
    ],
    evidencia: evidenciaAgirAgora(
      ctx.foco,
      ref,
      `pares com ${int(RECOMPRAS_MINIMAS)}+ recompras e intervalos regulares • unidade: ${ctx.spec.filtros.cliente?.length ? "cliente" : "rede"}`,
    ),
    ...(acao ? { acao } : {}),
    surpresa: surpresaDoRelogio(principal.razao),
    dinheiro: dinheiroDeAgirAgora(d.v12Mostrado, a.total12),
    comFoco: ctx.foco.industria.length > 0 || ctx.foco.cliente.length > 0,
  };
}

export const relogioDeRecompra: LenteDef = {
  id: "relogio_de_recompra",
  aplicaQuando: (spec) => spec.filtros.de != null && spec.filtros.ate != null,
  executar,
};
