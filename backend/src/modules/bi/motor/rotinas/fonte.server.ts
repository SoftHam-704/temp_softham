/**
 * Fonte de dados das rotinas sobre o banco do RepOne. SÓ no servidor. Cada leitura é uma consulta agregada de leitura (pelo
 * `consultar`, que impõe READ ONLY, timeout e o papel do tenant); os gráficos passam pelo MESMO `executarSql` do gráfico livre.
 */
import { consultar, consultarComFonte, type Linha } from "../../painel/acesso";
import { executarSql } from "../chart/executar-sql.server";
import { lerFuturos } from "../chart/run";
import { consultaFuturos, type Consulta } from "../chart/sql";
import type { Descoberta } from "../engine/types";
import { consultaUltimoDia } from "../descobertas/consultas";
import { criarFonteSql } from "../descobertas/fonte.server";
import { LENTES, coletarCandidatas } from "../descobertas/motor";
import { curar } from "../descobertas/curadoria";
import { lerDia } from "../descobertas/tempo";
import {
  consultaCategorias,
  consultaMetricas,
  consultaMetricasSku,
  consultaMetas,
  consultaNomesDeIndustrias,
  consultaRealizadoDoAno,
  consultaResumo,
  consultaResumoSku,
  consultaSerieMensal,
  consultaTabela,
  consultaTemMetas,
  consultaTotalDePedidos,
} from "./consultas";
import { leiturasDeEquipe } from "./equipe.server";
import { serieDeFaixa } from "./faixas.server";
import { leiturasDeIndustrias } from "./industrias.server";
import { leiturasDeNarrativas } from "./narrativas.server";
import { leiturasDeHoje } from "./hoje.server";
import { consultaSerieDiariaDaProjecao } from "./projecao.serie";
import type { ContextoDasRotinas, FonteDeRotinas, LinhaDeTabela, Metrica } from "./tipos";

const n = (v: unknown) => Number(v ?? 0);
const arred = (v: number, metrica?: Metrica) =>
  metrica === "pecas" ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100;

/** O "dados até" muda devagar: 60 s por schema (as abas e o resumo dividem a mesma leitura). */
const CACHE_MS = 60_000;
/**
 * Orçamento das lentes nas rotinas: maior que o do chat (4 s), porque aqui elas disputam o banco com os outros cartões da
 * mesma aba (medido: com 4 s as lentes chegavam a estourar o tempo e a aba ficava sem "o que você não está vendo").
 */
const ORCAMENTO_DAS_ROTINAS_MS = 12_000;
const contextoEmCache = new Map<string, { ate: number; v: ContextoDasRotinas }>();
/** Última fonte do "dados até" por schema: o log só registra quando ela muda (ou na 1ª leitura). */
const ultimaFonte = new Map<string, "resumo" | "view">();

export function criarFonteDeRotinas(schema: string): FonteDeRotinas {
  // Consultas IDÊNTICAS (mesmo SQL e parâmetros) dos cartões da mesma aba rodam uma vez só (ex.: "pedidos futuros" e o total).
  const memo = new Map<string, Promise<Linha[]>>();
  const consultarUmaVez: typeof consultar = (s, sql, params = [], fallback) => {
    const chave = `${s}\u0000${sql}\u0000${JSON.stringify(params)}`;
    let p = memo.get(chave);
    if (!p) {
      p = consultar(s, sql, params, fallback);
      memo.set(chave, p);
    }
    return p;
  };
  const rodar = (q: Consulta) => consultarUmaVez(schema, q.sql, q.params, q.fallback);
  return {
    async contexto() {
      const hit = contextoEmCache.get(schema);
      if (hit && hit.ate > Date.now()) return hit.v;
      // O "dados até" vem da MESMA fonte que as abas leem (max(data) do resumo, se for ele): nunca promete venda que falta.
      const q = consultaUltimoDia(schema);
      const { linhas, fonte } = await consultarComFonte(schema, q.sql, q.params, q.fallback);
      const r = linhas[0];
      if (ultimaFonte.get(schema) !== fonte) {
        ultimaFonte.set(schema, fonte);
        console.info(`[rotinas] "dados até" do schema ${schema} lido de: ${fonte}`);
      }
      const v: ContextoDasRotinas = {
        ultimoDia: lerDia(r?.["ud"] == null ? null : String(r["ud"])),
        hoje: lerDia(r?.["hoje"] == null ? null : String(r["hoje"])),
        fonteDosDados: fonte,
        atualizadoEm: null,
      };
      contextoEmCache.set(schema, { ate: Date.now() + CACHE_MS, v });
      return v;
    },
    async futuros(de, ate, filtros) {
      // Os mesmos filtros (dimensões e meses) do resto: o aviso de pedido futuro nunca fala de um recorte maior.
      const q = consultaFuturos(schema, { ...filtros, de, ate }, { metas: false, exigirMes: true });
      return lerFuturos((await rodar(q))[0]);
    },
    grafico: (spec) => executarSql(spec, { schema, consultar: consultarUmaVez }),
    async resumo(j, esc, metrica) {
      // KPIs no resumo por pedido; SKUs distintos exigem o item (view), na MESMA janela e filtros.
      const [kpis, skus] = await Promise.all([
        rodar(consultaResumo(schema, j, esc, metrica)),
        rodar(consultaResumoSku(schema, j, esc)),
      ]);
      const r = kpis[0] ?? {};
      return {
        fatM: n(r["fat_m"]),
        cliM: n(r["cli_m"]),
        pedM: n(r["ped_m"]),
        skuM: n(skus[0]?.["sku_m"]),
        indAtivasM: n(r["ind_m"]),
        fatA: n(r["fat_a"]),
        cliA: n(r["cli_a"]),
        pedA: n(r["ped_a"]),
        fatP: n(r["fat_p"]),
        cliP: n(r["cli_p"]),
        pedP: n(r["ped_p"]),
        fat28: n(r["fat_28"]),
        fat28P: n(r["fat_28p"]),
        // Aditivos: só nas leituras pedidas em peças ou pedidos (nas de valores o JSON é o de sempre).
        ...(metrica === "pecas"
          ? {
              qtdM: n(r["qtd_m"]),
              qtdA: n(r["qtd_a"]),
              qtdP: n(r["qtd_p"]),
              qtd28: n(r["qtd_28"]),
              qtd28P: n(r["qtd_28p"]),
            }
          : {}),
        ...(metrica === "pedidos" ? { ped28: n(r["ped_28"]), ped28P: n(r["ped_28p"]) } : {}),
      };
    },
    async metricas(j, esc) {
      const [kpis, skus] = await Promise.all([
        rodar(consultaMetricas(schema, j, esc)),
        rodar(consultaMetricasSku(schema, j, esc)),
      ]);
      const r = kpis[0] ?? {};
      return {
        fatM: n(r["fat_m"]),
        cliM: n(r["cli_m"]),
        skuM: n(skus[0]?.["sku_m"]),
        indAtivasM: n(r["ind_m"]),
      };
    },
    async categorias(j, dim, esc, metrica) {
      const rows = await rodar(consultaCategorias(schema, j, dim, esc, metrica));
      return rows.map((r) => ({ k: String(r["k"]), l: String(r["l"]), v: n(r["v"]) }));
    },
    async tabela(j, dim, limite, esc, metrica) {
      // Pedidos por produto: o total é o de pedidos distintos (um pedido tem vários produtos), lido à parte e em paralelo.
      const distinto = metrica === "pedidos" && dim === "produto";
      const [rows, tot] = await Promise.all([
        rodar(consultaTabela(schema, j, dim, limite, esc, metrica)),
        distinto ? rodar(consultaTotalDePedidos(schema, j, esc)) : Promise.resolve(null),
      ]);
      return {
        linhas: rows.map((r): LinhaDeTabela => ({
          k: String(r["k"]),
          l: String(r["l"]),
          ...(dim === "produto"
            ? { industria: String(r["ind"] ?? ""), codigo: String(r["cod"] ?? "") }
            : {}),
          ...(dim === "industria"
            ? { industriaId: r["iid"] == null ? null : Number(r["iid"]) }
            : {}),
          ativa: r["ativa"] === true,
          // Peças têm até 3 casas (há quantidade fracionária); valor, 2; pedidos são inteiros.
          atual: arred(n(r["va"]), metrica),
          anterior: arred(n(r["vp"]), metrica),
        })),
        totalAtual: n(tot ? tot[0]?.["ta"] : rows[0]?.["ta"]),
        totalAnterior: n(tot ? tot[0]?.["tp"] : rows[0]?.["tp"]),
        n: n(rows[0]?.["n"]),
      };
    },
    async serieMensal(j, esc, metrica) {
      const rows = await rodar(consultaSerieMensal(schema, j, esc, metrica));
      return rows.map((r) => ({ ym: n(r["k"]), inteiro: n(r["v"]), cortado: n(r["c"]) }));
    },
    async metas(j, esc) {
      const tem = (await rodar(consultaTemMetas(schema)))[0]?.["existe"] === true;
      if (!tem) return { temMetas: false, metas: [], realizado: [] };
      const ano = esc?.anoDasMetas ?? j.ano;
      const [metas, real] = await Promise.all([
        rodar(consultaMetas(schema, ano, esc)),
        rodar(consultaRealizadoDoAno(schema, ano, esc)),
      ]);
      return {
        temMetas: metas.length > 0,
        metas: metas.map((r) => ({
          industriaId: n(r["id"]),
          industria: String(r["industria"]),
          ativa: r["ativa"] === true,
          mes: n(r["m"]),
          meta: n(r["meta"]),
        })),
        realizado: real.map((r) => ({
          industriaId: n(r["id"]),
          industria: String(r["industria"]),
          ativa: r["ativa"] === true,
          mes: n(r["m"]),
          valor: n(r["v"]),
        })),
      };
    },
    serieDeFaixa: (indicador, j, esc) => serieDeFaixa(schema, indicador, j, esc),
    ...leiturasDeIndustrias(schema, rodar),
    ...leiturasDeNarrativas(schema, rodar),
    ...leiturasDeHoje(schema, rodar),
    ...leiturasDeEquipe(schema, rodar),
    async serieDiariaDaProjecao(j, industriaIds) {
      if (!industriaIds.length) return [];
      const rows = await rodar(consultaSerieDiariaDaProjecao(schema, j, industriaIds));
      return rows.map((r) => ({ ym: n(r["k"]), dia: n(r["d"]), valor: n(r["v"]) }));
    },
    async descobertas(spec0, lentes): Promise<Descoberta[]> {
      const defs = lentes ? LENTES.filter((l) => (lentes as string[]).includes(l.id)) : undefined;
      // As lentes focam por NOME de indústria (largou_marcas escolhe o foco por ela): o id do filtro global vira nome aqui.
      let spec = spec0;
      const ids = spec0.filtros.industriaId;
      if (ids?.length) {
        const nomes = (await rodar(consultaNomesDeIndustrias(schema, ids))).map((r) =>
          String(r["nome"]),
        );
        const { industriaId: _id, ...resto } = spec0.filtros;
        void _id;
        spec = {
          ...spec0,
          // Id sem nenhuma venda: nome impossível (lista vazia significaria "sem filtro").
          filtros: { ...resto, industria: nomes.length ? [...new Set(nomes)] : ["\u0000"] },
        };
      }
      const candidatas = await coletarCandidatas(spec, criarFonteSql(schema), {
        orcamentoMs: ORCAMENTO_DAS_ROTINAS_MS,
        ...(defs ? { lentes: defs } : {}),
      });
      const { descobertas, explorar } = curar(candidatas, []);
      return [...descobertas, ...explorar];
    },
  };
}
