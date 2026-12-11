/**
 * L5 `largou_marcas`: a unidade (rede ou cliente) que CONTINUA comprando — última compra em qualquer marca ativa há no
 * máximo 45 dias — mas parou de comprar 2 ou mais indústrias ATIVAS que comprava com regularidade (≥ 3 dias de compra
 * nos 12 meses até a última compra da marca; sem comprar há max(90 dias, 3 ciclos da própria marca na unidade, o ciclo
 * sendo a mediana dos intervalos). Destaque quando as paradas caem na mesma janela de 14 dias: "largou 4 de 5 marcas na
 * mesma semana" — só o corte (unidade × indústria) mostra o desmonte, porque no relatório comum ele ainda é cliente ativo.
 *
 * Foco: com indústria X no pedido, a lente lista as unidades que largaram X (e quantas outras marcas largaram junto);
 * com cliente, as marcas que ele largou. Nos dois casos basta 1 marca (o pedido já escolheu o assunto). "R$ 12m" = vendas
 * da marca nos 12 meses até a última compra dela (o que deixou de entrar).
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
  AINDA_COMPRA_DIAS,
  COMPRAS_MINIMAS_DA_MARCA,
  JANELA_DA_MESMA_SEMANA_DIAS,
  LINHAS_LARGOU,
  MARCAS_LARGADAS_MINIMAS,
  SILENCIO_EM_CICLOS,
  SILENCIO_MINIMO_DIAS,
} from "./pisos";
import { dinheiroDeAgirAgora, surpresaDeMarcasLargadas } from "./pontuacao";
import { lerDia, ymDe } from "./tempo";
import { textoLargou, type DadosLargou, type UnidadeLargouTxt } from "./textos";
import type {
  Candidata,
  ContextoDeLente,
  Foco,
  LenteDef,
  LinhaLargou,
  MarcaLargada,
} from "./tipos";

export type ModoLargou = "carteira" | "industria" | "cliente";
export const modoDe = (foco: Foco): ModoLargou =>
  foco.industria.length ? "industria" : foco.cliente.length ? "cliente" : "carteira";

/** A marca é "largada": regular e parada há max(90 dias, 3 ciclos). */
export const marcaLargada = (m: MarcaLargada): boolean =>
  m.compras12 >= COMPRAS_MINIMAS_DA_MARCA &&
  m.ciclo != null &&
  m.diasSem >= Math.max(SILENCIO_MINIMO_DIAS, SILENCIO_EM_CICLOS * m.ciclo);

const dia = (s: string) => {
  const d = lerDia(s);
  return d ? Date.UTC(d.y, d.m - 1, d.d) / 86_400_000 : 0;
};

/**
 * A maior reunião de paradas dentro de 14 dias entre si (última compra da marca): quantas e quais. Empate: a mais antiga.
 * PURA.
 */
export function maiorJanela(
  marcas: MarcaLargada[],
  janela = JANELA_DA_MESMA_SEMANA_DIAS,
): { juntas: number; naJanela: Set<MarcaLargada> } {
  const ord = [...marcas].sort((a, b) => dia(a.ultima) - dia(b.ultima));
  let melhor: MarcaLargada[] = [];
  for (const inicio of ord) {
    const grupo = ord.filter(
      (m) => dia(m.ultima) >= dia(inicio.ultima) && dia(m.ultima) - dia(inicio.ultima) <= janela,
    );
    if (grupo.length > melhor.length) melhor = grupo;
  }
  return { juntas: melhor.length, naJanela: new Set(melhor) };
}

export interface UnidadeLargou {
  linha: LinhaLargou;
  /** As marcas largadas (já validadas), da maior para a menor. */
  marcas: MarcaLargada[];
  /** As que contam para o valor: no modo indústria, só a(s) do pedido. */
  relevantes: MarcaLargada[];
  v12: number;
  juntas: number;
  naJanela: Set<MarcaLargada>;
}
export interface ApuroLargou {
  dados: DadosLargou;
  unidades: UnidadeLargou[];
  total12: number;
}

/** PURA. Null quando nenhuma unidade passa nos cortes do modo. */
export function apurarLargou(p: { linhas: LinhaLargou[]; foco: Foco }): ApuroLargou | null {
  const modo = modoDe(p.foco);
  const minimas = modo === "carteira" ? MARCAS_LARGADAS_MINIMAS : 1;
  const todas: UnidadeLargou[] = [];
  for (const linha of p.linhas) {
    if (linha.diasSemUnidade > AINDA_COMPRA_DIAS) continue;
    const marcas = linha.marcas
      .filter(marcaLargada)
      .sort((a, b) => b.v12 - a.v12 || a.industria.localeCompare(b.industria));
    const relevantes =
      modo === "industria" ? marcas.filter((m) => p.foco.industria.includes(m.industria)) : marcas;
    if (relevantes.length < minimas || marcas.length < minimas) continue;
    const { juntas, naJanela } = maiorJanela(marcas);
    todas.push({
      linha,
      marcas,
      relevantes,
      v12: relevantes.reduce((s, m) => s + m.v12, 0),
      juntas,
      naJanela,
    });
  }
  if (!todas.length) return null;
  todas.sort((a, b) => b.v12 - a.v12 || a.linha.k.localeCompare(b.linha.k));
  const unidades = todas.slice(0, LINHAS_LARGOU);
  const linhas = unidades.map((u): UnidadeLargouTxt => ({
    nome: u.linha.l,
    largadas: u.marcas.length,
    regulares: Math.max(u.linha.regulares, u.marcas.length),
    juntas: u.juntas,
    outrasJunto: u.marcas.length - u.relevantes.length,
    v12: u.v12,
    marcas: u.marcas.map((m) => ({
      industria: m.industria,
      ultima: diaMesDe(m.ultima),
      diasSem: m.diasSem,
      v12: m.v12,
      naJanela: u.naJanela.has(m),
    })),
  }));
  const dados: DadosLargou = {
    escopo: p.foco.rotulo,
    modo,
    foco: modo === "industria" ? p.foco.industria.join(", ") : null,
    n: todas.length,
    v12Total: todas.reduce((s, u) => s + u.v12, 0),
    janela: JANELA_DA_MESMA_SEMANA_DIAS,
    linhas,
  };
  return { dados, unidades, total12: unidades[0]!.linha.total12 };
}

async function executar(ctx: ContextoDeLente): Promise<Candidata | null> {
  const ref = referenciaDeAgirAgora(ctx.cal);
  if (!ref) return null;
  const a = apurarLargou({ linhas: await ctx.largou(), foco: ctx.foco });
  if (!a) return null;
  const mes = ymDe(ref);
  const id = idDe("largou_marcas", ctx.foco.chave, mes, mes);
  const t = textoLargou(a.dados, id);
  if (!t) return null;
  const d = a.dados;
  const principal = a.unidades[0]!;
  const rows: string[][] = [];
  for (const u of d.linhas)
    u.marcas.forEach((m, i) =>
      rows.push([
        i === 0 ? `${u.nome} — ${int(u.largadas)} de ${int(u.regulares)}` : "",
        m.industria,
        m.ultima,
        int(m.diasSem),
        brl(m.v12),
      ]),
    );
  const acao = acaoMensalDaUnidade(
    ctx.spec,
    principal.linha.ids,
    ref,
    `Ver o faturamento mensal de ${principal.linha.l}`,
    false,
  );
  return {
    id,
    lente: "largou_marcas",
    tom: "alerta",
    titulo: t.titulo,
    leitura: t.leitura,
    widgets: [
      tabelaDe(
        d.modo === "industria"
          ? `Clientes ativos que largaram ${d.foco ?? ""}`
          : "Clientes ativos que largaram marcas",
        [
          { label: "Cliente — marcas largadas de regulares" },
          { label: "Marca" },
          { label: "Última compra", num: true },
          { label: "Dias sem", num: true },
          { label: "R$ em 12 meses", num: true },
        ],
        rows,
        `"12 meses" = vendas da marca nos 12 meses até a última compra dela. ${
          d.n > d.linhas.length ? `Os ${int(d.linhas.length)} maiores de ${int(d.n)}. ` : ""
        }Só clientes e indústrias ativos.`,
      ),
    ],
    evidencia: evidenciaAgirAgora(
      ctx.foco,
      ref,
      `marcas com ${int(COMPRAS_MINIMAS_DA_MARCA)}+ dias de compra em 12 meses, sem comprar há ${int(SILENCIO_MINIMO_DIAS)} dias ou ${int(SILENCIO_EM_CICLOS)} ciclos • unidade: ${ctx.spec.filtros.cliente?.length ? "cliente" : "rede"}`,
    ),
    ...(acao ? { acao } : {}),
    surpresa: surpresaDeMarcasLargadas(
      principal.marcas.length,
      Math.max(principal.linha.regulares, principal.marcas.length),
      principal.juntas,
    ),
    dinheiro: dinheiroDeAgirAgora(d.v12Total, a.total12),
    comFoco: ctx.foco.industria.length > 0 || ctx.foco.cliente.length > 0,
  };
}

export const largouMarcas: LenteDef = {
  id: "largou_marcas",
  aplicaQuando: (spec) => spec.filtros.de != null && spec.filtros.ate != null,
  executar,
};
