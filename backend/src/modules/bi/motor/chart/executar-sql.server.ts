/**
 * `executarSql`: a MESMA `ChartResult` do motor em memória, mas lendo do banco do RepOne (`vw_vendas`). SÓ no servidor.
 * O banco devolve agregados (ranking de cada categoria, grupos já cortados, total, ano anterior) e o pós-processamento
 * é o de `run.ts` — a mesma função que atende a planilha. Nenhum número é somado aqui: tudo vem do banco.
 */
import type { Ym } from "../data/load";
import { ErroDeConsulta, consultar, type Linha as LinhaDoBanco } from "../../painel/acesso";
import type { RotulosDoFiltro } from "../filtros/consultas";
import { DIMENSOES, filtraPorClique, type MeasureId } from "./catalog";
import {
  avisoDeFuturos,
  avisoDeMetas,
  aplicaRegraDeMetas,
  lerFuturos,
  cortesDe,
  fonteDe,
  idDaChave,
  montarResultado,
  ordenarCategorias,
  OUTROS,
  periodoDe,
  politicaDeCorte,
  resultadoVazio,
  textoFiltrosCom,
  type Agregado,
  type ChartResult,
  type Chave,
  type IdDeFiltro,
  type Montagem,
  type Ranking,
} from "./run";
import { compilar, TETO_DE_LINHAS, type Consulta } from "./sql";
import { TOP_PADRAO, validar, type ChartSpec } from "./spec";

export const ORIGEM_DO_BANCO = "banco do RepOne";

export interface ContextoSql {
  /** Schema do tenant, vindo da SESSÃO (nunca do navegador). */
  schema: string;
  /**
   * Quem executa cada consulta (padrão: `consultar`, com READ ONLY, timeout e papel do tenant). As rotinas injetam uma
   * versão que divide o resultado de consultas IDÊNTICAS entre os cartões da mesma aba.
   */
  consultar?: typeof consultar;
  /** Nomes dos ids do filtro global (a pergunta livre): entram no texto da fonte, nunca ids crus. */
  rotulosDoFiltro?: RotulosDoFiltro;
}

const num = (v: unknown): number | null => (v == null ? null : Number(v));

export async function executarSql(entrada: ChartSpec, ctx: ContextoSql): Promise<ChartResult> {
  const v = validar(entrada);
  if (!v.ok) throw new Error(v.erros.join(" "));
  const spec: ChartSpec = {
    ...v.spec,
    top: v.spec.top ?? TOP_PADRAO[v.spec.kind],
  };
  const { dims, measures } = spec;
  const c = compilar(spec, { schema: ctx.schema, comIds: true });
  const rodar = (q: Consulta) =>
    (ctx.consultar ?? consultar)(ctx.schema, q.sql, q.params, q.fallback);

  const [totalRows, foraRows, clientesRows, futurosRows] = await Promise.all([
    rodar(c.total),
    c.foraDeMetas ? rodar(c.foraDeMetas) : Promise.resolve([] as LinhaDoBanco[]),
    c.clientes ? rodar(c.clientes) : Promise.resolve([] as LinhaDoBanco[]),
    c.futuros ? rodar(c.futuros) : Promise.resolve([] as LinhaDoBanco[]),
  ]);
  const t = totalRows[0] ?? {};
  const total: Record<string, number | null> = {};
  for (const m of measures) total[m] = num(t[`m_${m}`]);
  const nomes = new Map(clientesRows.map((r) => [Number(r["cod"]), String(r["nome"])]));

  const avisos: string[] = [];
  // Cartão em peças ou pedidos: os avisos não citam R$ (o número do cartão não é dinheiro).
  const emValor = measures.includes("faturamento");
  if (aplicaRegraDeMetas(spec) && foraRows[0] && Number(foraRows[0]["n"]) > 0)
    avisos.push(avisoDeMetas(Number(foraRows[0]["v"] ?? 0), emValor));
  const futuros = lerFuturos(futurosRows[0]);
  if (futuros) avisos.push(avisoDeFuturos(futuros, emValor));

  const periodo = periodoDe(spec, num(t["mn"]), num(t["mx"]));
  const fonte = fonteDe(
    ORIGEM_DO_BANCO,
    periodo,
    textoFiltrosCom(spec.filtros, (cod) => nomes.get(cod) ?? String(cod), ctx.rotulosDoFiltro),
  );
  if (!Number(t["n"])) return resultadoVazio({ spec, total, avisos, periodo, fonte });

  // 1ª fase: o ranking de cada categoria decide o que fica e o que vira "Outros".
  const pol = politicaDeCorte(spec);
  const rankings: Array<Ranking | null> = await Promise.all(
    c.rankings.map(async (q, i) => {
      if (!q) return null;
      const rows = await rodar(q);
      return {
        cats: ordenarCategorias(
          rows.map((r) => ({
            chave: String(r["k"]),
            rotulo: String(r["l"]),
            valor: num(r["v"]),
          })),
          pol[i]!.n,
        ),
        total: Number(rows[0]?.["n"] ?? 0),
      };
    }),
  );
  const cortes = cortesDe(spec, rankings, avisos);

  // 2ª fase: os grupos já reduzidos pelos cortes, e o ano anterior.
  const [gruposRows, antMes, antTotal] = await Promise.all([
    rodar(c.agrupar(cortes)),
    c.anterior ? rodar(c.anterior.porMes) : Promise.resolve(null),
    c.anterior ? rodar(c.anterior.total) : Promise.resolve(null),
  ]);
  if (gruposRows.length > TETO_DE_LINHAS)
    throw new ErroDeConsulta(
      "Esse gráfico teria linhas demais. Refine o filtro ou mostre menos itens.",
      "limite",
    );

  const grupos: Agregado[] = gruposRows.map((r) => {
    const chaves: Chave[] = dims.map((dm, i) => {
      const k = r[`k${i}`];
      if (DIMENSOES[dm].tempo) return Number(k);
      return k == null ? OUTROS : String(k);
    });
    // ID para o clique-para-filtrar: cliente/UF já são o ID; indústria/vendedor só se o rótulo agrega UM cadastro.
    const ids = dims.map((dm, i): IdDeFiltro => {
      if (!filtraPorClique(dm)) return undefined;
      if (dm === "cliente" || dm === "uf") return idDaChave(dm, chaves[i]!);
      const id = r[`i${i}`];
      return chaves[i] !== OUTROS && Number(r[`c${i}`]) === 1 && id != null ? Number(id) : null;
    });
    return {
      chaves,
      ids,
      rotulos: dims.map((_, i) => (r[`l${i}`] == null ? OUTROS : String(r[`l${i}`]))),
      v: Object.fromEntries(measures.map((m: MeasureId) => [m, num(r[`m_${m}`])])),
    };
  });

  const montagem: Montagem = {
    spec,
    cortes,
    grupos,
    total,
    avisos,
    periodo,
    fonte,
  };
  if (antMes && antTotal)
    montagem.anterior = {
      porMes: new Map(antMes.map((r) => [Number(r["k"]) as Ym, num(r["v"])])),
      total: num(antTotal[0]?.["v"]),
    };
  return montarResultado(montagem);
}
