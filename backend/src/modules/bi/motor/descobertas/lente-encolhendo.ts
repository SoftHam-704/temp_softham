/**
 * L4 `encolhendo_em_silencio`: o cliente (ou a rede) que AINDA compra — última compra há no máximo 45 dias —, mas cujo
 * ritmo mensal dos últimos 90 dias está 25% ou mais abaixo da base (da 1ª compra da série de 18 meses até 90 dias atrás,
 * em meses de 30 dias). Recência engana: ele nunca "some", só míngua, e nenhum alerta de inatividade dispara.
 * Cortes: base com 6 meses ativos e 5 dias de compra. R$ em risco = queda mensal × 12, SEMPRE marcado "piso" (estimativa).
 * Só cliente e indústria ATIVOS; a unidade é a rede (ou o cliente, quando o pedido fixa cliente). Sem passar nos cortes,
 * a lente se cala — não diz "ele não está encolhendo".
 */
import { brl, int, pct } from "../engine/format";
import {
  acaoMensalDaUnidade,
  diaMesDe,
  evidenciaAgirAgora,
  referenciaDeAgirAgora,
  tabela,
} from "./apoio";
import { idDe } from "./curadoria";
import {
  AINDA_COMPRA_DIAS,
  DIAS_DE_COMPRA_NA_BASE,
  JANELA_RECENTE_DIAS,
  LINHAS_ENCOLHENDO,
  MESES_ATIVOS_NA_BASE,
  QUEDA_MINIMA_DO_RITMO,
} from "./pisos";
import { dinheiroDeAgirAgora, surpresaDoEncolhimento } from "./pontuacao";
import { ymDe } from "./tempo";
import { textoEncolhendo, type DadosEncolhendo } from "./textos";
import type { Candidata, ContextoDeLente, Foco, LenteDef, LinhaEncolhendo } from "./tipos";

export interface UnidadeEncolhendo {
  linha: LinhaEncolhendo;
  /** Fração (0,4 = 40%). */
  queda: number;
  /** Queda mensal × 12 (piso do R$ por ano em risco). */
  risco: number;
}
export interface ApuroEncolhendo {
  dados: DadosEncolhendo;
  /** As maiores, na ordem do cartão. */
  unidades: UnidadeEncolhendo[];
  total12: number;
}

const MESES_DO_ANO = 12;

/** Os cortes da lente, na unidade: o SQL já os aplica; aqui valem de novo (a regra mora num lugar legível e testável). */
export function passaNosCortes(l: LinhaEncolhendo): boolean {
  return (
    l.base > 0 &&
    l.mesesBase >= MESES_ATIVOS_NA_BASE &&
    l.diasCompraBase >= DIAS_DE_COMPRA_NA_BASE &&
    l.diasSem <= AINDA_COMPRA_DIAS &&
    l.recente <= l.base * (1 - QUEDA_MINIMA_DO_RITMO) + 1e-9
  );
}

/** PURA. Null quando nenhuma unidade passa nos cortes. */
export function apurarEncolhendo(p: {
  linhas: LinhaEncolhendo[];
  foco: Foco;
}): ApuroEncolhendo | null {
  const todas = p.linhas.filter(passaNosCortes).map((linha): UnidadeEncolhendo => {
    const risco = (linha.base - linha.recente) * MESES_DO_ANO;
    return { linha, queda: 1 - linha.recente / linha.base, risco };
  });
  if (!todas.length) return null;
  todas.sort((a, b) => b.risco - a.risco || a.linha.k.localeCompare(b.linha.k));
  const unidades = todas.slice(0, LINHAS_ENCOLHENDO);
  const dados: DadosEncolhendo = {
    escopo: p.foco.rotulo,
    n: todas.length,
    demais: todas.length - 1,
    corte: QUEDA_MINIMA_DO_RITMO,
    riscoAnual: todas.reduce((s, u) => s + u.risco, 0),
    linhas: unidades.map((u) => ({
      nome: u.linha.l,
      base: u.linha.base,
      recente: u.linha.recente,
      queda: u.queda,
      ultima: diaMesDe(u.linha.ultima),
      diasSem: u.linha.diasSem,
      risco: u.risco,
    })),
  };
  return { dados, unidades, total12: unidades[0]!.linha.total12 };
}

async function executar(ctx: ContextoDeLente): Promise<Candidata | null> {
  const ref = referenciaDeAgirAgora(ctx.cal);
  if (!ref) return null;
  const a = apurarEncolhendo({ linhas: await ctx.encolhendo(), foco: ctx.foco });
  if (!a) return null;
  const mes = ymDe(ref);
  const id = idDe("encolhendo_em_silencio", ctx.foco.chave, mes, mes);
  const t = textoEncolhendo(a.dados, id);
  if (!t) return null;
  const d = a.dados;
  const principal = a.unidades[0]!;
  const acao = acaoMensalDaUnidade(
    ctx.spec,
    principal.linha.ids,
    ref,
    `Ver o faturamento mensal de ${principal.linha.l}`,
    true,
  );
  return {
    id,
    lente: "encolhendo_em_silencio",
    tom: "alerta",
    titulo: t.titulo,
    leitura: t.leitura,
    widgets: [
      tabela(
        "Ainda compram, com o ritmo em queda",
        [
          "Cliente",
          "Base (R$/mês)",
          `Últimos ${int(JANELA_RECENTE_DIAS)} dias (R$/mês)`,
          "Queda",
          "Última compra",
          "Em risco (R$/ano, piso)",
        ],
        d.linhas.map((x) => [
          x.nome,
          brl(x.base),
          brl(x.recente),
          pct(-x.queda * 100),
          `${x.ultima} (${int(x.diasSem)} dias)`,
          brl(x.risco),
        ]),
        `Ritmo mensal em meses de 30 dias; piso = queda mensal × 12 (estimativa, não previsão). ${
          d.n > d.linhas.length ? `As ${int(d.linhas.length)} maiores de ${int(d.n)}. ` : ""
        }Só clientes e indústrias ativos.`,
      ),
    ],
    evidencia: evidenciaAgirAgora(
      ctx.foco,
      ref,
      `ritmo dos últimos ${int(JANELA_RECENTE_DIAS)} dias contra a base • unidade: ${ctx.spec.filtros.cliente?.length ? "cliente" : "rede"}`,
    ),
    ...(acao ? { acao } : {}),
    surpresa: surpresaDoEncolhimento(principal.queda, principal.linha.diasSem, AINDA_COMPRA_DIAS),
    dinheiro: dinheiroDeAgirAgora(d.riscoAnual, a.total12),
    comFoco: ctx.foco.industria.length > 0 || ctx.foco.cliente.length > 0,
  };
}

export const encolhendoEmSilencio: LenteDef = {
  id: "encolhendo_em_silencio",
  aplicaQuando: (spec) => spec.filtros.de != null && spec.filtros.ate != null,
  executar,
};
