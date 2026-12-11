/**
 * ADAPTADOR dos construtores `ambiente*` para `Bloco[]` do contrato blocos_v1 (rev. 3.4, §2.3.1) — F2.4.
 *
 * Os construtores ficam INTOCADOS: este módulo CHAMA o construtor (para herdar a decisão de «há o que desenhar?», o
 * `status` pronto e o tom) e lê os NÚMEROS do resultado da tool (`dados`), porque o objeto do construtor guarda dinheiro
 * já formatado em texto («R$ 1.234,56»), e o contrato proíbe número em texto (D-18). Sem efeito em runtime até a F2.5:
 * nada aqui é chamado pelo chat ainda.
 *
 * Regras que este arquivo faz valer (e os testes provam):
 *  - LISTA PERMITIDA de construtores (`CONSTRUTORES_PROJETAVEIS`): só os que são puros sobre o payload de tool. Fora
 *    dela (`ambienteDeTexto`, `ambienteCarteira`, `ambienteRota`, `ambienteRiscoDaIndustria`, antecipação) nada sai.
 *  - NENHUM NÚMERO FORA DO LUGAR DE NÚMERO: `titulo`, `subtitulo`, `ressalva`, `situacao.label`, `nota`, rótulos de
 *    coluna/série/medida são frases fixas do servidor. Só entram no texto NOMES PRÓPRIOS do payload (cliente, indústria),
 *    declarados por bloco, e o ANO como rótulo de série/coluna. Texto de tool nunca é repassado (ele interpola número).
 *  - `null` no lugar de «—» e de texto vazio; linha de `relacao` com exatamente as chaves das colunas.
 *  - `natureza` DECLARADA por construtor (D-30); o mapa por id (`natureza.ts`) é só a rede.
 *  - Cada bloco aponta UMA fonte da MESMA chamada, escolhida pela `parte` (D-38 (a)): totais/séries → `totais`, linhas
 *    por cliente → `linhas`; com fonte única (`tudo`), todos apontam para ela. Sem fonte, o bloco não sai (§2.5).
 */
import type {
  Bloco,
  FormatoValor,
  Importancia,
  Natureza,
  Ressalva,
  Situacao,
  Valor,
} from "../vendor/sdk/iris-contracts/src/index";
import { fichaDeVendas, serieComparativa, mesCurto } from "../ambienteVendas";
import {
  comparativoAnual,
  curvaSobreposta,
  gapDeCruzada,
  gapsDeLote,
  itensIneditosComRessalva,
  velocimetroDaMeta,
  type ObjetoVivo,
} from "../ambienteGap";
import { tabelaGenerica } from "../ambienteGenerico";
import { ambientePanorama, type Panorama } from "../ambientePanorama";
import { naturezaDoBloco } from "../natureza";
import type { Fonte, FonteDaChamada } from "../fontes/montar";

/* ------------------------------------------------------------------ a lista permitida */

/**
 * Os únicos construtores que se projetam (auditoria da F2, item 2). Cada um foi conferido no código: não toca request,
 * banco nem texto do modelo. `ambientePanorama` só entra SEM a manchete (`focusStatement`, que é texto do modelo).
 */
export const CONSTRUTORES_PROJETAVEIS = [
  "fichaDeVendas",
  "serieComparativa",
  "gapDeCruzada",
  "gapsDeLote",
  "comparativoAnual",
  "velocimetroDaMeta",
  "itensIneditosComRessalva",
  "curvaSobreposta",
  "tabelaGenerica",
  "ambientePanorama",
  "vendasAgrupadas",
  "curvaAbc",
] as const;
export type ConstrutorProjetavel = (typeof CONSTRUTORES_PROJETAVEIS)[number];

export const ehProjetavel = (id: string): id is ConstrutorProjetavel =>
  (CONSTRUTORES_PROJETAVEIS as readonly string[]).includes(id);

/* ------------------------------------------------------------------ tipos da entrada e da saída */

export interface EntradaDaProjecao {
  /** O id do construtor (um de `CONSTRUTORES_PROJETAVEIS`). Outro id: nenhum bloco. */
  construtor: string;
  /** O resultado da tool — o MESMO objeto que o construtor recebe. */
  dados: unknown;
  /** Identifica a chamada; o id do bloco vira `<base>:<callId>` (auditoria, item 8). */
  callId: string;
  /** As fontes da MESMA chamada (`montarFontes`, F2.3). Vazia = nenhum bloco numérico sai. */
  fontes: FonteDaChamada[];
  /** `tabelaGenerica`: a tool de origem (só escolhe o título fixo). */
  ferramenta?: string;
  /** `ambientePanorama`: o tipo que o REP PEDIU por nome; `null`/ausente = a casca escolhe. */
  graficoPedido?: "line" | "bar" | null;
}

export type MotivoDeRecusa =
  | "fora_da_lista"
  | "call_id_invalido"
  | "sem_objeto"
  | "payload_inesperado"
  | "sem_fonte"
  | "texto_com_numero"
  | "sem_projecao";

export interface RecusaDeProjecao {
  construtor: string;
  motivo: MotivoDeRecusa;
  /** Só forma, nunca valor (mesma regra de `ambienteRecusas`). */
  detalhe?: string;
}

export interface Projecao {
  blocos: Bloco[];
  /** Só as fontes que algum bloco usa. */
  fontes: Fonte[];
  recusas: RecusaDeProjecao[];
  /** De onde veio a natureza de cada bloco: declarada pelo construtor, ou (rede) pelo mapa por id. */
  naturezaDe: Record<string, "construtor" | "mapa">;
  /** Os nomes próprios do payload que cada bloco carrega em texto (o teste os descarta antes de procurar dígito). */
  nomesPorBloco: Record<string, string[]>;
}

type Parte = "totais" | "linhas";

/** Um bloco ainda sem id final, fonte e natureza resolvidos. */
interface Rascunho {
  base: string;
  parte: Parte;
  /** Declarada pelo construtor (D-30). Ausente = cai na rede (`naturezaDoBloco`). */
  natureza?: Natureza;
  tipo: Bloco["tipo"];
  titulo: string;
  subtitulo?: string;
  importancia: Importancia;
  ressalva?: Ressalva;
  situacao?: Situacao;
  dados: Bloco["dados"];
  /** Nomes próprios do payload presentes nos textos deste bloco. */
  nomes?: string[];
}

type Resultado =
  | { rascunhos: Rascunho[]; parciais?: RecusaDeProjecao[] }
  | { recusa: MotivoDeRecusa; detalhe?: string };

/* ------------------------------------------------------------------ pequenas ferramentas */

const finito = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
const inteiroSeguro = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n);
const val = (numero: number, formato: FormatoValor): Valor => ({
  numero,
  formato,
});
const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

/** Texto de dado (nome, código): aparado, sem vazio, com teto. `null` = ausente. */
function texto(v: unknown, teto = 200): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, teto) : null;
}

/** Número que a tool entrega como número ou como string numérica do Postgres; `null` se não for. */
function numero(v: unknown): number | null {
  if (finito(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()))
    return Number(v);
  return null;
}

const comRessalva = (
  scope?: string,
  caveat?: string,
): { ressalva: Ressalva } | Record<string, never> =>
  scope || caveat
    ? {
        ressalva: {
          ...(scope ? { scope } : {}),
          ...(caveat ? { caveat } : {}),
        },
      }
    : {};

const aoMes = (iso: unknown): string | null => {
  const t = texto(iso);
  return t ? mesCurto(t) : null;
};

/** Sentido da variação (D-19): direção do número; o juízo é `situacao.tone`. */
const sentidoDe = (pct: number): "alta" | "baixa" =>
  pct >= 0 ? "alta" : "baixa";

/** O `status` pronto do construtor vira `situacao` (labels do servidor, sem número). */
const situacaoDe = (
  o: ObjetoVivo | null | undefined,
): { situacao: Situacao } | Record<string, never> =>
  o?.status
    ? {
        situacao: {
          code: o.status.code,
          label: o.status.label,
          tone: o.status.tone,
        },
      }
    : {};

/* ------------------------------------------------------------------ 1. fichaDeVendas */

interface FichaDados {
  filtros?: { cliente?: string | null; industria?: string | null };
  total?: { valor?: unknown; pedidos?: unknown };
}

function projetarFicha(e: EntradaDaProjecao): Resultado {
  /* `agrupado_por: null` é só da `consultar_vendas_periodo` sem quebra: leva também peças, pedidos e clientes. */
  const bruto = objeto(e.dados);
  if (bruto && bruto["agrupado_por"] === null && bruto["grupos"] === null) {
    const total = projetarTotalDoPeriodo(bruto);
    if (!("recusa" in total)) return total;
  }
  const objs = fichaDeVendas(e.dados);
  if (objs.length === 0) return { recusa: "sem_objeto" };
  const d = (objeto(e.dados) ?? {}) as FichaDados;
  const totalValor = numero(d.total?.valor);
  if (totalValor === null)
    return { recusa: "payload_inesperado", detalhe: "total.valor" };
  const totalPedidos = numero(d.total?.pedidos) ?? 0;
  const alvo = texto(d.filtros?.cliente) ?? texto(d.filtros?.industria);
  const nomes = alvo ? [alvo] : [];
  const out: Rascunho[] = [];

  for (const o of objs) {
    if (o.id === "vendas-total") {
      out.push({
        base: o.id,
        parte: "totais",
        natureza: "dado",
        tipo: "metrica",
        importancia: "principal",
        titulo: "Vendas do período",
        ...(alvo ? { subtitulo: alvo } : {}),
        nomes,
        dados: { valor: val(totalValor, "moeda_brl") },
      });
    } else if (o.id === "vendas-tabela") {
      const rows = (o.payload["rows"] as Array<Record<string, unknown>>) ?? [];
      out.push({
        base: o.id,
        parte: "totais",
        /* Bloco misto declara a parte mais fraca: a coluna «Ticket médio» é divisão feita pelo construtor. */
        natureza: "calculo",
        tipo: "relacao",
        importancia: "apoio",
        titulo: "Vendas mês a mês",
        ...(alvo ? { subtitulo: alvo } : {}),
        nomes,
        dados: {
          colunas: [
            { chave: "mes", rotulo: "Mês", formato: "texto", papel: "dado" },
            {
              chave: "pedidos",
              rotulo: "Pedidos",
              formato: "inteiro",
              papel: "dado",
            },
            {
              chave: "faturamento",
              rotulo: "Vendas",
              formato: "moeda_brl",
              papel: "dado",
            },
            {
              chave: "ticket",
              rotulo: "Ticket médio",
              formato: "moeda_brl",
              papel: "dado",
            },
          ],
          linhas: rows.map((r) => {
            const pedidos = numero(r["pedidos"]);
            return {
              mes: texto(r["mes"]),
              pedidos: inteiroSeguro(pedidos) ? pedidos : null,
              faturamento: numero(r["faturamento"]),
              /* Sem pedido não há ticket: o construtor escreve 0, aqui é «sem valor». */
              ticket:
                pedidos !== null && pedidos > 0 ? numero(r["ticket"]) : null,
            };
          }),
          total: rows.length,
        },
      });
    } else if (o.id === "vendas-grafico") {
      const x = (o.payload["x"] as string[]) ?? [];
      const serie = ((o.payload["series"] as Array<{ values: number[] }>) ??
        [])[0];
      out.push({
        base: o.id,
        parte: "totais",
        natureza: "dado",
        tipo: "grafico",
        importancia: "apoio",
        titulo: "Evolução das vendas",
        dados: {
          eixo: "tempo",
          categorias: x,
          series: [
            {
              rotulo: "Vendas",
              valores: serie?.values ?? [],
              formato: "moeda_brl",
            },
          ],
        },
      });
    } else if (o.id === "vendas-ticket") {
      const rows =
        (objs.find((x) => x.id === "vendas-tabela")?.payload["rows"] as Array<
          Record<string, number>
        >) ?? [];
      const ticket = totalPedidos > 0 ? totalValor / totalPedidos : null;
      if (ticket === null) continue;
      /* Mesma conta do construtor (2ª metade contra a 1ª, ticket ponderado); o teste cruza com o `delta` dele. */
      let variacao:
        | { numero: number; formato: FormatoValor; sentido: "alta" | "baixa" }
        | undefined;
      const meio = Math.floor(rows.length / 2);
      if (rows.length >= 4 && meio > 0) {
        const razao = (parte: typeof rows) => {
          const v = parte.reduce((s, r) => s + r["faturamento"], 0);
          const p = parte.reduce((s, r) => s + r["pedidos"], 0);
          return p > 0 ? v / p : 0;
        };
        const antes = razao(rows.slice(0, meio));
        const depois = razao(rows.slice(meio));
        if (antes > 0) {
          const pct = ((depois - antes) / antes) * 100;
          variacao = {
            numero: Number(pct.toFixed(1)),
            formato: "percentual",
            sentido: sentidoDe(pct),
          };
        }
      }
      out.push({
        base: o.id,
        parte: "totais",
        natureza: "calculo",
        tipo: "metrica",
        importancia: "detalhe",
        titulo: "Ticket médio",
        subtitulo: variacao
          ? "Variação da segunda metade do período contra a primeira"
          : "Média por pedido no período",
        dados: {
          valor: val(ticket, "moeda_brl"),
          ...(variacao ? { variacao } : {}),
          /* a linha é do TICKET, o mesmo assunto do cartão; mês sem pedido não tem ticket. */
          serie: rows.filter((r) => r["pedidos"] > 0).map((r) => r["ticket"]),
        },
      });
    }
  }
  return { rascunhos: out };
}

/* ------------------------------------------------------------------ 2. serieComparativa */

interface ComparativoDados {
  ano_a?: unknown;
  ano_b?: unknown;
  linhas?: Array<{
    rotulo?: unknown;
    valor_a?: unknown;
    valor_b?: unknown;
    variacao_pct?: unknown;
    nota?: unknown;
  }> | null;
}

const ehAno = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) >= 1900 && (n as number) <= 2100;

function projetarSerieComparativa(e: EntradaDaProjecao): Resultado {
  const objs = serieComparativa(e.dados);
  if (objs.length === 0) return { recusa: "sem_objeto" };
  const d = (objeto(e.dados) ?? {}) as ComparativoDados;
  const linhas = d.linhas ?? [];
  /* O ano é RÓTULO de série/coluna (identidade), o único dígito permitido fora de dado: só se for ano mesmo. */
  if (!ehAno(d.ano_a) || !ehAno(d.ano_b))
    return { recusa: "payload_inesperado", detalhe: "ano_a/ano_b" };
  const rotA = String(d.ano_a);
  const rotB = String(d.ano_b);
  const out: Rascunho[] = [];
  for (const o of objs) {
    if (o.id === "comparativo-tabela") {
      out.push({
        base: o.id,
        parte: "totais",
        /* A variação percentual vem pronta da tool, mas o bloco mistura dado e cálculo: declara o mais fraco. */
        natureza: "calculo",
        tipo: "relacao",
        importancia: "apoio",
        titulo: `${rotA} × ${rotB}, mês a mês`,
        nomes: [rotA, rotB],
        dados: {
          colunas: [
            { chave: "mes", rotulo: "Mês", formato: "texto", papel: "dado" },
            {
              chave: "anterior",
              rotulo: rotA,
              formato: "moeda_brl",
              papel: "dado",
            },
            {
              chave: "atual",
              rotulo: rotB,
              formato: "moeda_brl",
              papel: "dado",
            },
            {
              chave: "variacao",
              rotulo: "Variação",
              formato: "percentual",
              papel: "dado",
            },
            {
              chave: "observacao",
              rotulo: "Observação",
              formato: "texto",
              papel: "dado",
            },
          ],
          linhas: linhas.map((l) => ({
            mes: texto(l.rotulo),
            anterior: numero(l.valor_a),
            atual: numero(l.valor_b),
            variacao: finito(l.variacao_pct) ? l.variacao_pct : null,
            observacao: texto(l.nota),
          })),
          total: linhas.length,
        },
      });
    } else if (o.id === "comparativo-grafico") {
      out.push({
        base: o.id,
        parte: "totais",
        natureza: "dado",
        tipo: "grafico",
        importancia: "apoio",
        titulo: `${rotA} × ${rotB}, as curvas`,
        nomes: [rotA, rotB],
        dados: {
          eixo: "tempo",
          categorias: linhas.map((l) => texto(l.rotulo) ?? ""),
          series: [
            {
              rotulo: rotA,
              valores: linhas.map((l) => numero(l.valor_a) ?? 0),
              formato: "moeda_brl",
            },
            {
              rotulo: rotB,
              valores: linhas.map((l) => numero(l.valor_b) ?? 0),
              formato: "moeda_brl",
            },
          ],
        },
      });
    }
  }
  return { rascunhos: out };
}

/* ------------------------------------------------------------------ 3. gapDeCruzada e 4. gapsDeLote */

const ROT_COMPRADOS = "Produtos comprados do catálogo de referência";
const ROT_CURVA_A = "Itens de curva A que ele nunca levou";
const ROT_NUNCA = "Produtos nunca comprados";
const ROT_PARADO = "Valor parado nesses itens";

function dadosDoGap(c: {
  comprados: unknown;
  de: unknown;
  gapA: unknown;
  nunca: unknown;
  valorA: unknown;
}): Bloco["dados"] | null {
  const comprados = numero(c.comprados) ?? 0;
  const de = numero(c.de) ?? 0;
  const gapA = numero(c.gapA) ?? 0;
  const nunca = numero(c.nunca) ?? 0;
  const valorA = numero(c.valorA) ?? 0;
  if (![comprados, de, gapA, nunca].every(inteiroSeguro)) return null;
  return {
    observado: {
      valor: val(comprados, "inteiro"),
      de: val(de, "inteiro"),
      rotulo: ROT_COMPRADOS,
    },
    esperado:
      gapA > 0
        ? { valor: val(gapA, "inteiro"), rotulo: ROT_CURVA_A }
        : { valor: val(nunca, "inteiro"), rotulo: ROT_NUNCA },
    ...(valorA > 0
      ? { impacto: { valor: val(valorA, "moeda_brl"), rotulo: ROT_PARADO } }
      : {}),
  };
}

function projetarGapDeCruzada(e: EntradaDaProjecao): Resultado {
  const o = gapDeCruzada(e.dados);
  if (!o) return { recusa: "sem_objeto" };
  const d = objeto(e.dados) ?? {};
  const cob = (objeto(d["cobertura"]) ?? {}) as Record<string, unknown>;
  const cliente = texto(objeto(d["cliente"])?.["nome"]);
  const referencia =
    texto(objeto(d["escopo"])?.["descricao"]) ?? "a referência";
  if (!cliente)
    return { recusa: "payload_inesperado", detalhe: "cliente.nome" };
  const dados = dadosDoGap({
    comprados: cob["comprados"],
    de: cob["produtos_da_referencia"],
    gapA: cob["gap_curva_A"],
    nunca: cob["nunca_comprados"],
    valorA: cob["valor_do_gap_A"],
  });
  if (!dados) return { recusa: "payload_inesperado", detalhe: "cobertura" };
  return {
    rascunhos: [
      {
        base: o.id,
        parte: "linhas",
        natureza: "referencia",
        tipo: "gap",
        importancia: "principal",
        titulo: "Cobertura de catálogo",
        subtitulo: `${cliente} × ${referencia}`,
        nomes: [cliente, referencia],
        ...situacaoDe(o),
        dados,
      },
    ],
  };
}

function projetarGapsDeLote(e: EntradaDaProjecao): Resultado {
  const objs = gapsDeLote(e.dados);
  if (objs.length === 0) return { recusa: "sem_objeto" };
  const d = objeto(e.dados) ?? {};
  const lista = (d["clientes"] as Array<Record<string, unknown>>) ?? [];
  const referencia =
    texto(objeto(d["escopo"])?.["descricao"]) ?? "a referência";
  const total = objeto(d["referencia"])?.["produtos"];
  const out: Rascunho[] = [];
  const parciais: RecusaDeProjecao[] = [];
  objs.forEach((o, i) => {
    const c = lista[i] ?? {};
    const cliente = texto(c["cliente"]) ?? "(sem nome)";
    const dados = dadosDoGap({
      comprados: c["comprou_do_catalogo"],
      de: total,
      gapA: c["gap_curva_A"],
      nunca: c["nunca_comprou"],
      valorA: c["valor_do_gap_A"],
    });
    if (!dados) {
      parciais.push({
        construtor: "gapsDeLote",
        motivo: "payload_inesperado",
        detalhe: `clientes[${i}]`,
      });
      return;
    }
    out.push({
      base: o.id,
      parte: "linhas",
      natureza: "referencia",
      tipo: "gap",
      importancia: i === 0 ? "principal" : "apoio",
      titulo: "Cobertura de catálogo",
      subtitulo: `${cliente} × ${referencia}`,
      nomes: [cliente, referencia],
      ...situacaoDe(o),
      dados,
    });
  });
  return { rascunhos: out, parciais };
}

/* ------------------------------------------------------------------ 5. comparativoAnual */

const CAV_CORTE =
  "Sem esse corte, o ano anterior apareceria inteiro contra um ano atual ainda em curso.";
const CAV_BASE_PARCIAL =
  "Parte das indústrias só começou a vender depois do início do ano anterior: o percentual literal mede o início da base, não crescimento comparável.";

function projetarComparativoAnual(e: EntradaDaProjecao): Resultado {
  const o = comparativoAnual(e.dados);
  if (!o) return { recusa: "sem_objeto" };
  const d = objeto(e.dados) ?? {};
  const t = objeto(d["total"]) ?? {};
  const valorA = numero(t["valor_a"]);
  const valorB = numero(t["valor_b"]);
  if (valorA === null || valorB === null)
    return { recusa: "payload_inesperado", detalhe: "total" };
  const pct = finito(t["variacao_pct"]) ? (t["variacao_pct"] as number) : null;
  const recorte = objeto(d["recorte"]);
  const truncado = recorte?.["truncado"] === true;
  const base = d["base"] !== undefined && d["base"] !== null;
  /* Textos FIXOS: o `scope` e o `caveat` da tool interpolam datas e contagens, e aqui não há onde pô-las. A data do
     corte está na fonte (`periodo.ate`). */
  const scope = `${truncado ? "mesmo dia nos dois anos" : "anos inteiros, sem corte"}${base ? " · base parcial" : ""}`;
  const caveat =
    [truncado ? CAV_CORTE : null, base ? CAV_BASE_PARCIAL : null]
      .filter(Boolean)
      .join(" ") || undefined;
  return {
    rascunhos: [
      {
        base: o.id,
        parte: "totais",
        natureza: "calculo",
        tipo: "metrica",
        importancia: "principal",
        /* A rev. 3.4 manda o valor anterior no `subtitulo`, mas o subtítulo não pode ter número: ele vai na `serie`
         (anterior, atual — nessa ordem). */
        ...(ehAno(d["ano_a"]) && ehAno(d["ano_b"])
          ? {
              titulo: `${d["ano_b"]} contra ${d["ano_a"]}`,
              nomes: [String(d["ano_a"]), String(d["ano_b"])],
            }
          : { titulo: "Ano atual contra o anterior" }),
        ...comRessalva(scope, caveat),
        ...situacaoDe(o),
        dados: {
          valor: val(valorB, "moeda_brl"),
          ...(pct !== null
            ? {
                variacao: {
                  numero: pct,
                  formato: "percentual" as const,
                  sentido: sentidoDe(pct),
                },
              }
            : {}),
          serie: [valorA, valorB],
        },
      },
    ],
  };
}

/* ------------------------------------------------------------------ 6. velocimetroDaMeta */

const CAV_META =
  "A meta é da indústria e o realizado é o da equipe inteira, não o do representante sozinho.";

function projetarVelocimetro(e: EntradaDaProjecao): Resultado {
  const o = velocimetroDaMeta(e.dados);
  if (!o) return { recusa: "sem_objeto" };
  const d = objeto(e.dados) ?? {};
  const t = objeto(d["total"]) ?? {};
  const pct = t["pct_atingido"];
  const meta = numero(t["meta"]);
  if (!finito(pct) || meta === null)
    return { recusa: "payload_inesperado", detalhe: "total" };
  const marca = texto(d["filtro_industria"]);
  const faturado = numero(t["faturado"]) ?? 0;
  const falta = numero(t["falta"]);
  const ress = comRessalva(
    undefined,
    d["aviso_de_leitura"] ? CAV_META : undefined,
  );
  const out: Rascunho[] = [
    {
      base: o.id,
      parte: "totais",
      natureza: "calculo",
      tipo: "grafico",
      importancia: "principal",
      titulo: "Atingimento da meta",
      ...(marca ? { subtitulo: marca } : {}),
      nomes: marca ? [marca] : [],
      ...ress,
      ...situacaoDe(o),
      /* Teto visual em 100, como no construtor: a casca preserva o valor exato acima dele. */
      dados: {
        medidor: {
          min: 0,
          max: 100,
          valor: pct,
          alvo: 100,
          formato: "percentual",
        },
      },
    },
    {
      /* O dinheiro que o construtor escrevia no subtítulo vira número: realizado, meta e o que falta. */
      base: "meta-realizado",
      parte: "totais",
      natureza: "dado",
      tipo: "gap",
      importancia: "apoio",
      titulo: "Realizado contra a meta",
      ...(marca ? { subtitulo: marca } : {}),
      nomes: marca ? [marca] : [],
      ...situacaoDe(o),
      dados: {
        observado: {
          valor: val(faturado, "moeda_brl"),
          rotulo: "Realizado no período",
        },
        esperado: { valor: val(meta, "moeda_brl"), rotulo: "Meta" },
        ...(falta !== null && falta > 0
          ? {
              impacto: {
                valor: val(falta, "moeda_brl"),
                rotulo: "Falta para a meta",
              },
            }
          : {}),
      },
    },
  ];
  return { rascunhos: out };
}

/* ------------------------------------------------------------------ 7. itensIneditosComRessalva */

const CAV_BASE_CURTA =
  "A base de histórico é curta: um item aparecer como inédito pode ser só falta de histórico, não novidade.";

function projetarIneditos(e: EntradaDaProjecao): Resultado {
  const o = itensIneditosComRessalva(e.dados);
  if (!o) return { recusa: "sem_objeto" };
  const d = objeto(e.dados) ?? {};
  const itens = ((d["itens"] as Array<Record<string, unknown>>) ?? []).slice(
    0,
    8,
  );
  const industria = texto(d["industria"]);
  /* F-3 (F2.2b): o valor de cada item é da EMPRESA (a tool lê a view coletiva); «na carteira» só quando a fonte do
     bloco diz que o escopo é a carteira. */
  const noEscopo =
    fonteDoBloco(e.fontes, "totais")?.escopo.carteira === "propria"
      ? "na carteira"
      : "na empresa";
  const totalItens = numero(d["total_itens"]) ?? itens.length;
  /* O construtor emite `lista`, mas o item da `lista` (rotulo, detalhe) não carrega número, e cada item tem valor:
     vira `relacao` (decisão registrada no relatório). */
  return {
    rascunhos: [
      {
        base: o.id,
        parte: "totais",
        natureza: "dado",
        tipo: "relacao",
        importancia: "principal",
        titulo: "Itens que estrearam",
        subtitulo: industria ? `na ${industria}` : noEscopo,
        nomes: industria ? [industria] : [],
        ...comRessalva(
          undefined,
          d["alerta_historico_curto"] ? CAV_BASE_CURTA : undefined,
        ),
        ...situacaoDe(o),
        dados: {
          colunas: [
            {
              chave: "codigo",
              rotulo: "Código",
              formato: "texto",
              papel: "dado",
            },
            {
              chave: "produto",
              rotulo: "Produto",
              formato: "texto",
              papel: "dado",
            },
            {
              chave: "valor",
              rotulo: "Valor",
              formato: "moeda_brl",
              papel: "dado",
            },
          ],
          linhas: itens.map((x) => ({
            codigo: texto(x["produto_codigo"]),
            produto: texto(x["produto"], 40),
            valor: numero(x["valor"]),
          })),
          total: Math.max(
            inteiroSeguro(totalItens) ? totalItens : 0,
            itens.length,
          ),
        },
      },
    ],
  };
}

/* ------------------------------------------------------------------ 8. curvaSobreposta */

function projetarCurva(e: EntradaDaProjecao): Resultado {
  const o = curvaSobreposta(e.dados);
  if (!o) return { recusa: "sem_objeto" };
  const d = objeto(e.dados) ?? {};
  const meses = (d["meses"] as Array<Record<string, unknown>>) ?? [];
  const ind = texto(objeto(d["industria"])?.["nome"]) ?? "a indústria";
  const cli = texto(objeto(d["cliente"])?.["nome"]) ?? "o cliente";
  const pct = objeto(d["totais"])?.["participacao_pct"];
  const nomes = [ind, cli];
  const out: Rascunho[] = [];
  if (finito(pct)) {
    /* O construtor escrevia a participação NO TÍTULO («X responde por 12,3%…»): número em texto. Vira métrica. */
    out.push({
      base: "curva-sobreposta-participacao",
      parte: "linhas",
      natureza: "calculo",
      tipo: "metrica",
      importancia: "principal",
      titulo: "Participação do cliente nas vendas da indústria",
      subtitulo: `${cli} em ${ind}`,
      nomes,
      dados: { valor: val(pct, "percentual") },
    });
  }
  out.push({
    /* Mistura o total da indústria (empresa) e o cliente (da carteira): com o recorte, a fonte é a das `linhas`
       (`propria`), a parte mais restrita (I4, F2.2b: a curva do cliente não pode sair rotulada `empresa`). Sem o
       recorte a fonte é única e serve a todos. */
    base: o.id,
    parte: "linhas",
    natureza: "dado",
    tipo: "grafico",
    importancia: finito(pct) ? "apoio" : "principal",
    titulo: "Curva do cliente sobre as vendas da indústria",
    nomes,
    ...comRessalva(
      "curva de um único cadastro, nunca de um grupo somado em silêncio",
    ),
    dados: {
      eixo: "tempo",
      categorias: meses.map((m) => aoMes(m["mes"]) ?? ""),
      series: [
        {
          rotulo: `Vendas gerais ${ind}`,
          valores: meses.map((m) => Number(m["industria_total"])),
          formato: "moeda_brl",
        },
        {
          rotulo: `Compras ${cli}`,
          valores: meses.map((m) => Number(m["cliente_valor"])),
          formato: "moeda_brl",
        },
      ],
    },
  });
  return { rascunhos: out };
}

/* ------------------------------------------------------------------ 9. tabelaGenerica */

/** Os títulos fixos por tool (`tituloDaTool` de `ambienteGap.ts` não é exportado e o construtor fica intocado). */
const TITULOS_DA_TOOL: Record<string, string> = {
  consultar_itens_periodo: "Itens do período",
  consultar_pedidos: "Pedidos",
  consultar_pedidos_por_item: "Pedidos com esse item",
  ranking_clientes: "Ranking de clientes",
  curva_abc: "Curva ABC",
  curva_abc_cruzada: "Cruzamento de catálogo",
  clientes_em_risco: "Clientes em risco",
  agrupar_clientes_rede: "Clientes por rede",
  consultar_vendas_cruzado: "Vendas cruzadas",
  clientes_ocultos_estatisticas: "Clientes fora das estatísticas",
  clientes_que_sumiram: "Clientes que sumiram",
};

/** Coluna interna (id, chave técnica): NÃO viaja ao navegador. Mais estrito que o contrato (que a marcaria `interno`). */
const COLUNA_INTERNA =
  /(^|_)id$|Id$|^codigo_interno$|^total_real$|^cli_codigo$|^for_codigo$/;

/** Colunas que não vão à tela da tabela genérica: o emoji do status (a casca desenha o sinal) e o `status` cru quando há `status_rotulo`. */
const COLUNA_TECNICA = /_emoji$/;

/** Rótulos que o `ambienteGenerico` gera sem acento ou com o nome do campo; só vale quando o rótulo veio do automático. */
const ROTULO_DO_CAMPO: Record<string, string> = {
  posicao: "Posição",
  ultima_compra: "Última compra",
  primeira_compra: "Primeira compra",
  status_rotulo: "Situação",
  dias_sem_compra: "Dias sem compra",
  descricao: "Descrição",
  numero: "Número",
  referencia: "Referência",
  periodo: "Período",
  ultimo_preco: "Último preço",
  ticket_medio: "Ticket médio",
};

/** Tools em que a coluna `valor` é dinheiro de VENDAS (a curva ABC tem construtor próprio). */
const VALOR_E_VENDAS = new Set(["ranking_clientes", "clientes_que_sumiram"]);

/** Colunas que o banco entrega como texto de dígitos («180»): viram inteiro quando TODAS as linhas são dígitos. */
const CAMPO_INTEIRO_EM_TEXTO = new Set(["dias_sem_compra"]);
const SO_DIGITOS = /^\d{1,15}$/;

const FORMATO_DA_COLUNA: Record<string, FormatoValor> = {
  text: "texto",
  integer: "inteiro",
  currency_brl: "moeda_brl",
  date: "data",
};

const DATA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const calendario = (s: string): boolean => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
/** `"12,3%"` (como a tabela genérica escreve `pct`) de volta para 12.3. Não casa = `null`. */
const PCT_BR = /^(-?\d{1,3}(?:\.\d{3})*|-?\d+)(?:,(\d+))?%$/;
function lerPct(s: string): number | null {
  const m = PCT_BR.exec(s.trim());
  return m
    ? Number(`${m[1].replace(/\./g, "")}${m[2] ? `.${m[2]}` : ""}`)
    : null;
}

function celula(v: unknown, formato: FormatoValor): string | number | null {
  /* «—» é o que o construtor escreve para «sem valor»; no contrato é `null` (§2.3.2 item 5). */
  if (v === null || v === undefined || v === "—" || v === "") return null;
  switch (formato) {
    case "moeda_brl":
    case "decimal":
    case "percentual":
      return finito(v) ? v : null;
    case "inteiro":
      return inteiroSeguro(v) ? v : null;
    case "data": {
      if (typeof v !== "string") return null;
      const br = DATA_BR.exec(v);
      const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : v;
      return DATA_ISO.test(iso) && calendario(iso) ? iso : null;
    }
    case "texto":
      return typeof v === "number" ? String(v) : texto(v, 4000);
  }
}

/* ------------------------------------------------------------------ montagem «gráfico + tabela» (rodada 2, S1 e S2) */

/** O gráfico que acompanha a tabela de vendas: mesma ordem, mesmos números, até 10; com menos de 2, não há. */
function graficoDeVendas(
  base: string,
  eixo: string,
  parte: Parte,
  itens: Array<{ nome: unknown; valor: unknown }>,
  titulo = `Vendas por ${eixo}`,
): Rascunho | null {
  const topo = itens.slice(0, 10);
  if (topo.length < 2 || !topo.every((x) => finito(x.valor))) return null;
  return {
    base: `vendas-por-${base}`,
    parte,
    natureza: "dado",
    tipo: "grafico",
    importancia: "apoio",
    titulo,
    dados: {
      eixo: "categoria",
      formaPedida: "barra-horizontal",
      categorias: topo.map((x) => texto(x.nome) ?? "(sem nome)"),
      series: [
        {
          rotulo: "Vendas",
          valores: topo.map((x) => x.valor as number),
          formato: "moeda_brl",
        },
      ],
    },
  };
}

const PLURAL_DO_EIXO: Record<string, string> = {
  cliente: "clientes",
  produto: "produtos",
  indústria: "indústrias",
  UF: "estados",
};

/** Título do cartão de soma: o representante precisa saber O QUE foi somado («listados» falava da tabela, não do
 * número). «Maiores» só quando a lista é um ranking; senão diz que é o que está na tabela. */
function tituloDaSoma(
  quantos: number,
  eixo: string | null,
  maiores: boolean,
): string {
  const nome = (eixo && PLURAL_DO_EIXO[eixo]) || "itens";
  return maiores
    ? `Vendas aos ${quantos} maiores ${nome}`
    : `Total dos ${quantos} ${nome} da tabela`;
}

/** O destaque de soma dos listados: só quando a TOOL trouxe o número medido (nunca soma de linhas aqui). */
function somaDosListados(
  d: unknown,
  quantos: number,
  importancia: Importancia,
  eixo: string | null,
  maiores: boolean,
): Rascunho | null {
  const soma = numero(objeto(d)?.["total_dos_listados"]);
  if (soma === null || quantos < 1) return null;
  return {
    base: "soma-dos-listados",
    parte: "linhas",
    natureza: "dado",
    tipo: "metrica",
    importancia,
    titulo: tituloDaSoma(quantos, eixo, maiores),
    /* A contagem de linhas é o único número no texto (pedido da spec). */
    nomes: [String(quantos)],
    dados: { valor: val(soma, "moeda_brl") },
  };
}

/**
 * Quanto os clientes listados representam do total (`cobertura_pct`, calculado pela TOOL). Só com a lista CORTADA: completa,
 * é 100% e não informa. Acompanha a soma, para o percentual que o texto cita também estar na tela.
 */
function participacaoDosListados(d: unknown, quantos: number): Rascunho | null {
  const o = objeto(d);
  const pct = numero(o?.["cobertura_pct"]);
  if (pct === null || o?.["truncado"] !== true || quantos < 1) return null;
  const industria = texto(o?.["industria"]);
  return {
    base: "participacao-dos-listados",
    parte: "linhas",
    natureza: "calculo",
    tipo: "metrica",
    importancia: "apoio",
    titulo: `Participação dos ${quantos} maiores clientes`,
    subtitulo: industria ? `Do total de ${industria}` : "Do total do período",
    nomes: [String(quantos), ...(industria ? [industria] : [])],
    dados: { valor: val(pct, "percentual") },
  };
}

/**
 * `consultar_vendas_periodo` com UM total só: sem quebra, ou com a quebra caindo num único grupo (filtro por uma indústria).
 * O total medido vira cartões. Com a marca do recorte não sai daqui; sem pedido no período não há o que desenhar.
 */
function projetarTotalDoPeriodo(d: Record<string, unknown>): Resultado {
  const total = objeto(d["total"]);
  const valor = numero(total?.["valor"]);
  const pedidos = numero(total?.["pedidos"]);
  if (d["recorte"] === "carteira_propria" || valor === null || !pedidos)
    return { recusa: "sem_objeto" };
  const filtros = objeto(d["filtros"]);
  const unico = objeto(Array.isArray(d["grupos"]) ? d["grupos"][0] : null);
  const alvo =
    texto(filtros?.["cliente"]) ??
    texto(filtros?.["industria"]) ??
    texto(unico?.["rotulo"]);
  const cartao = (
    base: string,
    titulo: string,
    n: number | null,
    formato: FormatoValor,
    importancia: Importancia,
  ): Rascunho | null =>
    n === null
      ? null
      : {
          base,
          parte: "totais",
          natureza: "dado",
          tipo: "metrica",
          importancia,
          titulo,
          ...(alvo ? { subtitulo: alvo, nomes: [alvo] } : {}),
          dados: { valor: val(n, formato) },
        };
  const pecas = numero(total?.["pecas"]);
  return {
    rascunhos: [
      cartao(
        "vendas-total",
        "Vendas no período",
        valor,
        "moeda_brl",
        "principal",
      ),
      cartao(
        "vendas-total-pecas",
        "Peças no período",
        pecas,
        inteiroSeguro(pecas) ? "inteiro" : "decimal",
        "detalhe",
      ),
      cartao(
        "vendas-total-pedidos",
        "Pedidos no período",
        pedidos,
        "inteiro",
        "detalhe",
      ),
      cartao(
        "vendas-total-clientes",
        "Clientes atendidos no período",
        numero(total?.["clientes"]),
        "inteiro",
        "detalhe",
      ),
    ].filter((x): x is Rascunho => !!x),
  };
}

function projetarGenerica(
  e: EntradaDaProjecao,
  titulo = TITULOS_DA_TOOL[e.ferramenta ?? ""] ?? "O que eu encontrei",
  comManchete = true,
): Resultado {
  const objs = tabelaGenerica(e.dados, titulo);
  const tabela = objs.find((o) => o.id === "tabela-generica");
  if (!tabela) return { recusa: "sem_objeto" };
  const cols =
    (tabela.payload["columns"] as Array<{
      key: string;
      label: string;
      format: string;
    }>) ?? [];
  const rows = (tabela.payload["rows"] as Array<Record<string, unknown>>) ?? [];
  const totalRows = numero(tabela.payload["totalRows"]) ?? rows.length;

  const temRotuloDoStatus = cols.some((c) => c.key === "status_rotulo");
  const autoRotulo = (k: string): string => {
    const t = k.replace(/_/g, " ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  /* Texto de dígitos em TODAS as linhas da coluna: número inteiro (senão fica texto, como veio). */
  const inteiroEmTexto = (k: string): boolean =>
    CAMPO_INTEIRO_EM_TEXTO.has(k) &&
    rows.length > 0 &&
    rows.every(
      (r) => typeof r[k] === "string" && SO_DIGITOS.test(r[k] as string),
    );
  const colunas = cols
    .filter(
      (c) =>
        !COLUNA_INTERNA.test(c.key) &&
        !COLUNA_TECNICA.test(c.key) &&
        !(c.key === "status" && temRotuloDoStatus),
    )
    .map((c) => ({
      chave: c.key,
      /* «Faturamento» do construtor antigo sai «Vendas» (a home e a IRIS falam em vendas). */
      rotulo:
        c.label === "Faturamento" ||
        (c.key === "valor" && VALOR_E_VENDAS.has(e.ferramenta ?? ""))
          ? "Vendas"
          : c.label === autoRotulo(c.key) && ROTULO_DO_CAMPO[c.key]
            ? ROTULO_DO_CAMPO[c.key]
            : c.label,
      /* `pct` chega como texto «12,3%»: aqui volta a ser número com formato `percentual`. */
      formato:
        c.key === "pct"
          ? ("percentual" as FormatoValor)
          : inteiroEmTexto(c.key)
            ? ("inteiro" as FormatoValor)
            : (FORMATO_DA_COLUNA[c.format] ?? "texto"),
      papel: "dado" as const,
    }));
  if (colunas.length === 0)
    return { recusa: "payload_inesperado", detalhe: "so_colunas_internas" };
  const linhas = rows.map((r) => {
    const l: Record<string, string | number | null> = {};
    for (const c of colunas) {
      const bruto = r[c.chave];
      l[c.chave] =
        c.chave === "pct" && typeof bruto === "string"
          ? lerPct(bruto)
          : celula(
              c.formato === "inteiro" &&
                typeof bruto === "string" &&
                SO_DIGITOS.test(bruto)
                ? Number(bruto)
                : bruto,
              c.formato,
            );
    }
    return l;
  });

  /* O motivo por cliente em risco já vem da tool e a tabela antiga não o leva; as linhas dela seguem a ordem de `emRisco`. */
  const emRisco = objeto(e.dados)?.["emRisco"];
  if (e.ferramenta === "clientes_em_risco" && Array.isArray(emRisco)) {
    colunas.push({
      chave: "motivo",
      rotulo: "Motivo",
      formato: "texto",
      papel: "dado",
    });
    linhas.forEach(
      (l, i) => (l["motivo"] = texto(objeto(emRisco[i])?.["motivo"], 4000)),
    );
  }

  const mancheteDoConstrutor = objs.find((o) => o.id === "total-da-lista");
  /* Contagem só quando informa: lista CORTADA (o total real passa das linhas mostradas) e unidade que diz algo.
     Lista completa, ou a unidade genérica «registros», é número sem uso para o REP: fica só a tabela. */
  const unidade = texto((mancheteDoConstrutor?.subtitle ?? "").split(" — ")[0]);
  const cortada = totalRows > linhas.length;
  const manchete =
    comManchete &&
    mancheteDoConstrutor &&
    cortada &&
    unidade &&
    unidade !== "registros"
      ? mancheteDoConstrutor
      : undefined;
  const out: Rascunho[] = [];
  if (manchete) {
    out.push({
      base: manchete.id,
      parte: "linhas",
      natureza: "dado",
      tipo: "metrica",
      importancia: "principal",
      titulo,
      subtitulo: unidade as string,
      dados: { valor: val(Math.max(totalRows, linhas.length), "inteiro") },
    });
  }
  out.push({
    base: tabela.id,
    parte: "linhas",
    natureza: "dado",
    tipo: "relacao",
    importancia: manchete ? "apoio" : "principal",
    titulo,
    dados: { colunas, linhas, total: Math.max(totalRows, linhas.length) },
  });
  if (e.ferramenta === "ranking_clientes") {
    const soma = somaDosListados(
      e.dados,
      linhas.length,
      "principal",
      "cliente",
      true,
    );
    const grafico = graficoDeVendas(
      "clientes",
      "cliente",
      "linhas",
      linhas.map((l) => ({ nome: l["cliente"], valor: l["valor"] })),
      "Maiores clientes",
    );
    const tabelaFinal = out[out.length - 1];
    if (soma) tabelaFinal.importancia = "apoio";
    const participacao = soma
      ? participacaoDosListados(e.dados, linhas.length)
      : null;
    out.unshift(
      ...[soma, participacao, grafico].filter((x): x is Rascunho => !!x),
    );
  }
  return { rascunhos: out };
}

/* ------------------------------------------------------------------ 9b. vendasAgrupadas */

/** O eixo da venda agrupada, para o título da tabela. `minhas_vendas` não o declara: lê-se da primeira coluna da linha. */
function eixoDasVendas(d: Record<string, unknown>): string | null {
  const rotulo = texto(d["agrupado_por"]);
  if (rotulo) return rotulo;
  const linha = objeto(Array.isArray(d["linhas"]) ? d["linhas"][0] : null);
  if (!linha) return null;
  if ("industria_id" in linha || "industria" in linha) return "indústria";
  if ("produto_codigo" in linha) return "produto";
  if ("cliente_id" in linha || "cliente" in linha) return "cliente";
  if ("uf" in linha) return "UF";
  return null;
}

/**
 * Vendas agrupadas por indústria, produto, UF ou cliente: a manchete é o TOTAL MEDIDO pela consulta (`total_do_periodo` na
 * `minhas_vendas`, `total` na `consultar_vendas_periodo`), nunca soma das linhas. Com a marca do recorte, só a tabela.
 */
function projetarVendasAgrupadas(e: EntradaDaProjecao): Resultado {
  const d = objeto(e.dados);
  if (!d) return { recusa: "payload_inesperado", detalhe: "vendas_agrupadas" };
  /* Um grupo só (e não por ter sido cortado): não há o que comparar, o total é a resposta. */
  if (d["grupos_no_total"] === 1 && d["agrupado_por"] !== "mês") {
    const total = projetarTotalDoPeriodo(d);
    if (!("recusa" in total)) return total;
  }
  const agrupado = texto(d["agrupado_por"]);
  const medido = agrupado
    ? numero(objeto(d["total"])?.["valor"])
    : numero(objeto(d["total_do_periodo"])?.["valor"]);
  const eixo = eixoDasVendas(d);
  /* A `minhas_vendas` por cliente não traz total do período, mas é agrupamento: tem tabela e gráfico. */
  if (
    agrupado
      ? agrupado === "mês"
      : d["total_do_periodo"] === undefined && eixo !== "cliente"
  )
    return { recusa: "sem_objeto" };
  const titulo = eixo ? `Vendas por ${eixo}` : "Vendas do período";
  const t = projetarGenerica(e, titulo, false);
  if ("recusa" in t) return t;
  const [tabela] = t.rascunhos;
  const { colunas, linhas } = tabela.dados as unknown as {
    colunas: Array<{ chave: string; rotulo: string }>;
    linhas: Array<Record<string, string | number | null>>;
  };
  /* S5: «Item» é o nome do eixo e «Valor» é «Vendas». */
  const nomeDoEixo = eixo
    ? eixo.charAt(0).toLocaleUpperCase("pt-BR") + eixo.slice(1)
    : null;
  for (const c of colunas) {
    if (c.chave === "rotulo" && nomeDoEixo) c.rotulo = nomeDoEixo;
    else if (c.chave === "valor") c.rotulo = "Vendas";
  }
  const grafico = eixo
    ? graficoDeVendas(
        eixo === "indústria" ? "industrias" : `${eixo.toLowerCase()}s`,
        eixo,
        tabela.parte,
        linhas.map((l) => {
          const nome =
            l["rotulo"] ?? l["industria"] ?? l["cliente"] ?? l["uf"] ?? null;
          /* Produto sempre com o código. */
          const codigo =
            eixo === "produto" ? (nome ?? l["produto_codigo"]) : null;
          const descricao = l["nome"] ?? l["produto_nome"];
          return {
            nome:
              eixo === "produto"
                ? [codigo, descricao].filter(Boolean).join(" · ")
                : nome,
            valor: l["valor"] ?? l["total_valor"],
          };
        }),
      )
    : null;
  const soma = somaDosListados(d, linhas.length, "apoio", eixo, false);
  const comRecorte = d["recorte"] === "carteira_propria";
  if (comRecorte || medido === null)
    return {
      ...t,
      rascunhos: [...(grafico ? [grafico] : []), tabela],
    };
  /* Filtro por indústria (o de cliente leva a marca do recorte ou é do gestor): o total é DELE, e o subtítulo diz. */
  const filtros = objeto(d["filtros"]);
  const alvo = texto(filtros?.["cliente"]) ?? texto(filtros?.["industria"]);
  return {
    rascunhos: [
      {
        base: "vendas-agrupadas-total",
        parte: "totais",
        natureza: "dado",
        tipo: "metrica",
        importancia: "principal",
        titulo: "Vendas no período",
        ...(alvo ? { subtitulo: alvo } : {}),
        dados: { valor: val(medido, "moeda_brl") },
      },
      ...[soma, grafico].filter((x): x is Rascunho => !!x),
      { ...tabela, importancia: "apoio" },
    ],
    ...(t.parciais ? { parciais: t.parciais } : {}),
  };
}

/* ------------------------------------------------------------------ 9c. curvaAbc */

const DIMENSAO_DA_CURVA = {
  cliente: { um: "Cliente", varios: "Clientes", dos: "dos clientes" },
  produto: { um: "Produto", varios: "Produtos", dos: "dos produtos" },
  industria: { um: "Indústria", varios: "Indústrias", dos: "das indústrias" },
} as const;

/** Ano fechado vira o ano; qualquer outro intervalo sai com as duas datas. */
function rotuloDoPeriodo(v: unknown): string | null {
  const p = objeto(v);
  const de = texto(p?.["de"]);
  const ate = texto(p?.["ate"]);
  if (!de || !ate || !DATA_ISO.test(de) || !DATA_ISO.test(ate)) return null;
  const ano = de.slice(0, 4);
  if (de === `${ano}-01-01` && ate === `${ano}-12-31`) return ano;
  const br = (iso: string) => iso.split("-").reverse().join("/");
  return `${br(de)} a ${br(ate)}`;
}

function projetarCurvaAbc(e: EntradaDaProjecao): Resultado {
  const d = objeto(e.dados);
  const resumo = objeto(d?.["resumo"]);
  if (!d || !resumo) return { recusa: "sem_objeto" };
  const dimensao = d["dimensao"];
  const classificados = numero(d["classificados"]);
  const itens = d["itens"];
  if (
    (dimensao !== "cliente" &&
      dimensao !== "produto" &&
      dimensao !== "industria") ||
    !inteiroSeguro(classificados) ||
    !Array.isArray(itens)
  )
    return { recusa: "payload_inesperado", detalhe: "curva_abc" };
  if (classificados === 0) return { recusa: "sem_objeto" };
  const rot = DIMENSAO_DA_CURVA[dimensao];
  const industria = texto(d["industria"])?.toLocaleUpperCase("pt-BR") ?? null;
  const periodo = rotuloDoPeriodo(d["periodo"]);
  const total = numero(d["total"]);
  const classes = (["A", "B", "C"] as const).map((classe) => {
    const c = objeto(resumo[classe]);
    const qtd = numero(c?.["qtd"]);
    const valor = numero(c?.["valor"]);
    return {
      classe,
      quantos: inteiroSeguro(qtd) ? qtd : null,
      vendas: valor,
      participacao:
        valor !== null && total !== null && total > 0
          ? Number(((100 * valor) / total).toFixed(1))
          : null,
    };
  });
  /* A leitura é a ÚNICA frase de tool repassada (pedido da rodada única): o número dela é o da própria tool. */
  const leitura = texto(objeto(d["linha_de_corte"])?.["leitura"])?.replace(
    "do faturamento",
    "das vendas",
  );
  const linhas = (itens as Array<Record<string, unknown>>).map((x) => {
    const rotulo = texto(x["rotulo"]);
    const nome = texto(x["nome"]);
    return {
      item: dimensao === "produto" && nome ? `${rotulo} · ${nome}` : rotulo,
      classe: texto(x["curva"]),
      vendas: numero(x["valor"]),
      acumulado: numero(x["pct_acumulado"]),
    };
  });
  /* Filtrada por classe, o total ao lado da lista é o da classe, não o da curva inteira. */
  const faixa = texto(d["filtro_curva"]);
  const totalDaLista =
    (faixa ? classes.find((c) => c.classe === faixa)?.quantos : null) ??
    classificados;
  const coluna = (chave: string, rotulo: string, formato: FormatoValor) => ({
    chave,
    rotulo,
    formato,
    papel: "dado" as const,
  });
  return {
    rascunhos: [
      {
        base: "curva-abc-classes",
        parte: "totais",
        natureza: "calculo",
        tipo: "relacao",
        importancia: "principal",
        titulo: "Classes",
        ...(leitura ? { subtitulo: leitura, nomes: [leitura] } : {}),
        dados: {
          colunas: [
            coluna("classe", "Classe", "texto"),
            coluna("quantos", rot.varios, "inteiro"),
            coluna("vendas", "Vendas", "moeda_brl"),
            coluna("participacao", "% das vendas", "percentual"),
          ],
          linhas: classes,
          total: classes.length,
        },
      },
      {
        base: "curva-abc-lista",
        parte: "linhas",
        natureza: "calculo",
        tipo: "relacao",
        importancia: "apoio",
        titulo: [`Curva ABC ${rot.dos}`, industria, periodo]
          .filter(Boolean)
          .join(" · "),
        nomes: [industria, periodo].filter((n): n is string => !!n),
        dados: {
          colunas: [
            coluna("item", rot.um, "texto"),
            coluna("classe", "Classe", "texto"),
            coluna("vendas", "Vendas", "moeda_brl"),
            coluna("acumulado", "% acumulado", "percentual"),
          ],
          linhas,
          total: Math.max(totalDaLista, linhas.length),
        },
      },
    ],
  };
}

/* ------------------------------------------------------------------ 10. ambientePanorama (sem a manchete do modelo) */

function ehPanorama(p: unknown): p is Panorama {
  const o = objeto(p);
  return (
    !!o &&
    finito(o["total"]) &&
    finito(o["pedidos"]) &&
    finito(o["clientes"]) &&
    finito(o["ticket_medio"]) &&
    Array.isArray(o["mes_a_mes"]) &&
    Array.isArray(o["por_industria"]) &&
    Array.isArray(o["top_clientes"])
  );
}

function projetarPanorama(e: EntradaDaProjecao): Resultado {
  if (!ehPanorama(e.dados))
    return { recusa: "payload_inesperado", detalhe: "panorama" };
  const p = e.dados;
  /* A manchete (`focusStatement`) é texto do MODELO: o adaptador passa vazio e nunca a lê. */
  const amb = ambientePanorama(p, "", e.graficoPedido ?? null);
  const objs = amb.objects as Array<{
    id: string;
    payload: Record<string, unknown>;
  }>;
  const out: Rascunho[] = [];
  const parciais: RecusaDeProjecao[] = [];
  const pctDe = (v: number) =>
    p.total > 0 ? Number(((100 * v) / p.total).toFixed(1)) : null;

  const tabelaDe = (
    base: string,
    rotulo: string,
    lista: Panorama["por_industria"],
    parte: Parte,
  ): Rascunho => ({
    base,
    parte,
    natureza: "calculo",
    tipo: "relacao",
    importancia: "apoio",
    titulo:
      base === "industrias"
        ? "Detalhe por indústria"
        : "Detalhe dos maiores clientes",
    dados: {
      colunas: [
        { chave: "nome", rotulo, formato: "texto", papel: "dado" },
        {
          chave: "valor",
          rotulo: "Vendas",
          formato: "moeda_brl",
          papel: "dado",
        },
        {
          chave: "pedidos",
          rotulo: "Pedidos",
          formato: "inteiro",
          papel: "dado",
        },
        {
          chave: "participacao",
          rotulo: "Participação",
          formato: "percentual",
          papel: "dado",
        },
      ],
      linhas: lista.map((x) => ({
        nome: texto(x.nome),
        valor: finito(x.valor) ? x.valor : null,
        pedidos: inteiroSeguro(x.pedidos) ? x.pedidos : null,
        participacao: finito(x.valor) ? pctDe(x.valor) : null,
      })),
      total: lista.length,
    },
  });

  for (const o of objs) {
    if (o.id === "total") {
      out.push({
        base: "total",
        parte: "totais",
        natureza: "dado",
        tipo: "metrica",
        importancia: "principal",
        titulo: "Vendas no período",
        dados: {
          valor: val(p.total, "moeda_brl"),
          serie: p.mes_a_mes.map((m) => m.valor),
        },
      });
      /* O subtítulo («N pedidos · M clientes») e o delta («ticket médio R$…») eram texto com número: viram métricas. */
      out.push({
        base: "total-pedidos",
        parte: "totais",
        natureza: "dado",
        tipo: "metrica",
        importancia: "detalhe",
        titulo: "Pedidos no período",
        dados: { valor: val(p.pedidos, "inteiro") },
      });
      out.push({
        base: "total-clientes",
        parte: "totais",
        natureza: "dado",
        tipo: "metrica",
        importancia: "detalhe",
        titulo: "Clientes atendidos no período",
        dados: { valor: val(p.clientes, "inteiro") },
      });
      out.push({
        base: "total-ticket",
        parte: "totais",
        natureza: "calculo",
        tipo: "metrica",
        importancia: "detalhe",
        titulo: "Ticket médio",
        dados: { valor: val(p.ticket_medio, "moeda_brl") },
      });
    } else if (o.id === "evolucao") {
      const x = (o.payload["x"] as string[]) ?? [];
      const forma =
        e.graficoPedido === "line"
          ? "linha"
          : e.graficoPedido === "bar"
            ? "barra"
            : undefined;
      out.push({
        base: "evolucao",
        parte: "totais",
        natureza: "dado",
        tipo: "grafico",
        importancia: "apoio",
        titulo: "Vendas mês a mês",
        dados: {
          eixo: "tempo",
          ...(forma ? { formaPedida: forma } : {}),
          categorias: x,
          series: [
            {
              rotulo: "Vendas",
              valores: p.mes_a_mes.map((m) => m.valor),
              formato: "moeda_brl",
            },
          ],
        },
      });
    } else if (o.id === "industrias") {
      const g = graficoDeVendas(
        "industrias",
        "indústria",
        "totais",
        p.por_industria,
      );
      if (g) out.push(g);
      out.push(tabelaDe("industrias", "Indústria", p.por_industria, "totais"));
    } else if (o.id === "clientes") {
      const soma = somaDosListados(
        p,
        p.top_clientes.length,
        "apoio",
        "cliente",
        true,
      );
      const g = graficoDeVendas(
        "clientes",
        "cliente",
        "linhas",
        p.top_clientes,
        "Maiores clientes",
      );
      out.push(...[soma, g].filter((x): x is Rascunho => !!x));
      out.push(tabelaDe("clientes", "Cliente", p.top_clientes, "linhas"));
    } else if (o.id === "achado") {
      /* O achado é uma frase com números dentro (`acharAnomalias` devolve só texto): sem estrutura, não se projeta. */
      parciais.push({
        construtor: "ambientePanorama",
        motivo: "sem_projecao",
        detalhe: "achado",
      });
    }
  }
  return { rascunhos: out, parciais };
}

/* ------------------------------------------------------------------ montagem final */

const PROJETORES: Record<
  ConstrutorProjetavel,
  (e: EntradaDaProjecao) => Resultado
> = {
  fichaDeVendas: projetarFicha,
  serieComparativa: projetarSerieComparativa,
  gapDeCruzada: projetarGapDeCruzada,
  gapsDeLote: projetarGapsDeLote,
  comparativoAnual: projetarComparativoAnual,
  velocimetroDaMeta: projetarVelocimetro,
  itensIneditosComRessalva: projetarIneditos,
  curvaSobreposta: projetarCurva,
  tabelaGenerica: projetarGenerica,
  ambientePanorama: projetarPanorama,
  vendasAgrupadas: projetarVendasAgrupadas,
  curvaAbc: projetarCurvaAbc,
};

/** R6: coluna em que TODAS as linhas são nulas ou vazias não vai à tela. Num ponto só, para toda `relacao`. */
function semColunaVazia(dados: Bloco["dados"]): Bloco["dados"] {
  const d = dados as unknown as {
    colunas: Array<{ chave: string }>;
    linhas: Array<Record<string, string | number | null>>;
  };
  if (d.linhas.length === 0) return dados;
  const colunas = d.colunas.filter((c) =>
    d.linhas.some((l) => l[c.chave] !== null && l[c.chave] !== ""),
  );
  if (colunas.length === 0 || colunas.length === d.colunas.length) return dados;
  const linhas = d.linhas.map((l) =>
    Object.fromEntries(colunas.map((c) => [c.chave, l[c.chave]])),
  );
  return { ...d, colunas, linhas } as unknown as Bloco["dados"];
}

/** A fonte do bloco, pela `parte`: fonte única (`tudo`) serve a todos; com duas, totais → `totais`, linhas → `linhas`. */
export function fonteDoBloco(
  fontes: readonly FonteDaChamada[],
  parte: Parte,
): Fonte | undefined {
  return (
    fontes.find((f) => f.parte === "tudo") ??
    fontes.find((f) => f.parte === parte)
  )?.fonte;
}

/** Natureza declarada pelo construtor; sem ela, a rede (mapa por id). Devolve também de onde veio. */
export function resolverNatureza(
  base: string,
  declarada?: Natureza,
): { natureza: Natureza; origem: "construtor" | "mapa" } {
  return declarada
    ? { natureza: declarada, origem: "construtor" }
    : { natureza: naturezaDoBloco(base), origem: "mapa" };
}

const TEM_DIGITO = /\d/;
const SO_ANO = /^(19|20|21)\d{2}$/;

/** Todo texto livre do bloco, que não pode ter dígito (fora dos nomes próprios declarados e do ano como rótulo). */
export function textosLivres(b: Bloco): string[] {
  const t: string[] = [b.titulo];
  if (b.subtitulo) t.push(b.subtitulo);
  if (b.ressalva?.scope) t.push(b.ressalva.scope);
  if (b.ressalva?.caveat) t.push(b.ressalva.caveat);
  if (b.situacao) t.push(b.situacao.label);
  switch (b.tipo) {
    case "nota":
      t.push(b.dados.texto);
      break;
    case "lista":
      for (const i of b.dados.itens) t.push(i.detalhe);
      break;
    case "gap":
      t.push(b.dados.observado.rotulo, b.dados.esperado.rotulo);
      if (b.dados.impacto?.rotulo) t.push(b.dados.impacto.rotulo);
      break;
    case "relacao":
      for (const c of b.dados.colunas) t.push(c.rotulo);
      break;
    case "grafico":
      if ("series" in b.dados) for (const s of b.dados.series) t.push(s.rotulo);
      break;
    case "metrica":
      break;
  }
  return t;
}

/** `true` se algum texto livre carrega dígito. O ano sozinho vale como rótulo; nomes próprios declarados são descartados. */
export function temNumeroNoTexto(b: Bloco, nomes: readonly string[]): boolean {
  return textosLivres(b).some((s) => {
    let limpo = s;
    for (const n of [...nomes].sort((a, c) => c.length - a.length))
      limpo = limpo.split(n).join("");
    return TEM_DIGITO.test(limpo) && !SO_ANO.test(limpo.trim());
  });
}

/** No máximo UM `principal` por turno (R14): o primeiro fica, os demais descem para `apoio`. */
export function limitarPrincipal(
  blocos: readonly Bloco[],
  jaTemPrincipal = false,
): Bloco[] {
  let visto = jaTemPrincipal;
  return blocos.map((b) => {
    if (b.importancia !== "principal") return b;
    if (!visto) {
      visto = true;
      return b;
    }
    return { ...b, importancia: "apoio" } as Bloco;
  });
}

const CALL_ID = /^[A-Za-z0-9_.-]{1,64}$/;

export function projetar(e: EntradaDaProjecao): Projecao {
  const saida: Projecao = {
    blocos: [],
    fontes: [],
    recusas: [],
    naturezaDe: {},
    nomesPorBloco: {},
  };
  const recusar = (motivo: MotivoDeRecusa, detalhe?: string) =>
    saida.recusas.push({
      construtor: e.construtor,
      motivo,
      ...(detalhe ? { detalhe } : {}),
    });

  if (!ehProjetavel(e.construtor)) {
    recusar("fora_da_lista");
    return saida;
  }
  if (!CALL_ID.test(e.callId)) {
    recusar("call_id_invalido");
    return saida;
  }
  const r = PROJETORES[e.construtor](e);
  if ("recusa" in r) {
    recusar(r.recusa, r.detalhe);
    return saida;
  }
  saida.recusas.push(...(r.parciais ?? []));

  const usadas = new Map<string, Fonte>();
  const blocos: Bloco[] = [];
  for (const rs of r.rascunhos) {
    const fonte = fonteDoBloco(e.fontes, rs.parte);
    /* Todo bloco aqui afirma número: sem fonte da mesma chamada, não sai (§2.5). */
    if (!fonte) {
      recusar("sem_fonte", rs.base);
      continue;
    }
    const id = `${rs.base}:${e.callId}`;
    const { natureza, origem } = resolverNatureza(rs.base, rs.natureza);
    const bloco = {
      id,
      tipo: rs.tipo,
      titulo: rs.titulo,
      ...(rs.subtitulo ? { subtitulo: rs.subtitulo } : {}),
      importancia: rs.importancia,
      fonte: fonte.id,
      natureza,
      pedido: "pedido",
      ...(rs.ressalva ? { ressalva: rs.ressalva } : {}),
      ...(rs.situacao ? { situacao: rs.situacao } : {}),
      dados: rs.tipo === "relacao" ? semColunaVazia(rs.dados) : rs.dados,
    } as Bloco;
    if (temNumeroNoTexto(bloco, rs.nomes ?? [])) {
      recusar("texto_com_numero", rs.base);
      continue;
    }
    blocos.push(bloco);
    usadas.set(fonte.id, fonte);
    saida.naturezaDe[id] = origem;
    saida.nomesPorBloco[id] = rs.nomes ?? [];
  }
  saida.blocos = limitarPrincipal(blocos);
  saida.fontes = [...usadas.values()];
  return saida;
}
