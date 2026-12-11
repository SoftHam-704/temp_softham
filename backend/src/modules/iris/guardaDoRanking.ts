import { brl } from "../../shared/formatoBR";

/* ============================================================================
   AS LISTAS DO TURNO (F4.3, 09/12/2026) — atrás de `IRIS_GUARDA_TEXTO`, como o resto do conferidor.

   O que é: o payload de `ranking_clientes`, de `curva_abc` (clientes, produtos ou indústrias) e de
   `consultar_itens_periodo` (sem quebra por mês) JÁ traz as linhas, o total do período e as contas por classe que a frase
   pode citar. Este arquivo só LÊ esse payload e MONTA a leitura de ranking/ABC que troca o texto reprovado. Quem confere a
   frase é `guardaDoTexto.ts` (famílias N: `N-percentual-da-classe`, `N-percentual-da-linha`, `N-soma-dos-listados`,
   `N-contagem-de-itens`). Nenhum campo novo vai para a ferramenta: o payload é o mesmo com a flag ligada e desligada.
   ============================================================================ */

export type TipoDeLista = "ranking" | "curva" | "itens";
export type Classe = "A" | "B" | "C";

export interface LinhaDaLista {
  rotulo: string;
  valor?: number;
  pecas?: number;
  /** Percentual que o próprio payload entrega (valor ÷ total), quando entrega. */
  pct?: number;
}

export interface ListaDoTurno {
  tipo: TipoDeLista;
  /** «clientes», «produtos», «indústrias» (curva ABC pela dimensão) ou «itens». */
  substantivo: string;
  linhas: LinhaDaLista[];
  /** O universo do período/da empresa (não o dos listados). */
  total: { valor?: number; pecas?: number };
  /** Curva ABC: qtd e valor por classe; `valor` é `null` quando a carteira esconde (não há o que conferir). */
  classes?: Record<Classe, { qtd: number; valor: number | null }>;
}

const ehObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

const SUBSTANTIVO_DA_DIMENSAO: Record<string, string> = {
  cliente: "clientes",
  produto: "produtos",
  industria: "indústrias",
};

/**
 * As listas de um payload de ferramenta (ou [] se o payload não é uma delas). Forma reconhecida pelo contrato da
 * ferramenta; a de série mensal (`consultar_itens_periodo` por mês, `agrupado_por` mês) fica de fora: é do conferidor de série.
 */
export function listasDoPayload(dados: unknown): ListaDoTurno[] {
  if (!ehObjeto(dados) || "erro" in dados) return [];
  /* ranking_clientes: `clientes` + `por` + `total` (objeto) */
  if (
    Array.isArray(dados.clientes) &&
    (dados.por === "valor" || dados.por === "quantidade") &&
    ehObjeto(dados.total)
  ) {
    const t = dados.total;
    return [
      {
        tipo: "ranking",
        substantivo: "clientes",
        linhas: dados.clientes.filter(ehObjeto).map((c) => ({
          rotulo: String(c.cliente ?? ""),
          valor: numero(c.valor),
          pecas: numero(c.quantidade),
          pct: numero(c.pct),
        })),
        total: { valor: numero(t.valor), pecas: numero(t.pecas) },
      },
    ];
  }
  /* curva_abc: `itens` + `resumo` por classe + `total` (número) */
  if (
    Array.isArray(dados.itens) &&
    ehObjeto(dados.resumo) &&
    "A" in dados.resumo &&
    typeof dados.total === "number"
  ) {
    const r = dados.resumo;
    const classe = (k: Classe) => {
      const c = ehObjeto(r[k]) ? r[k] : {};
      return { qtd: numero(c.qtd) ?? 0, valor: numero(c.valor) ?? null };
    };
    return [
      {
        tipo: "curva",
        substantivo: SUBSTANTIVO_DA_DIMENSAO[String(dados.dimensao)] ?? "itens",
        linhas: dados.itens.filter(ehObjeto).map((i) => ({
          rotulo: String(i.rotulo ?? i.nome ?? ""),
          valor: numero(i.valor),
          pecas: numero(i.pecas),
          pct: numero(i.pct),
        })),
        total: { valor: dados.total },
        classes: { A: classe("A"), B: classe("B"), C: classe("C") },
      },
    ];
  }
  /* consultar_itens_periodo sem quebra por mês: `grupos` + `total` com `produtos` (o total do período) */
  if (
    Array.isArray(dados.grupos) &&
    ehObjeto(dados.total) &&
    "produtos" in dados.total &&
    typeof dados.agrupado_por === "string" &&
    !/^m[eê]s$/i.test(dados.agrupado_por)
  ) {
    const t = dados.total;
    return [
      {
        tipo: "itens",
        substantivo: "produtos",
        linhas: dados.grupos.filter(ehObjeto).map((g) => ({
          rotulo: String(g.rotulo ?? ""),
          valor: numero(g.valor),
          pecas: numero(g.pecas),
        })),
        total: { valor: numero(t.valor), pecas: numero(t.pecas) },
      },
    ];
  }
  return [];
}

/** «os 10 primeiros», «os três principais», «top 5»: quantas linhas a frase diz que são (ou undefined). */
const NUMERO_POR_EXTENSO: Record<string, number> = {
  dois: 2,
  tres: 3,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
};
const PRIMEIROS =
  /(?<![\p{L}\d])(?:os|as)?\s*(\d{1,3}|dois|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:primeir[oa]s?|principais|maiores|melhores|mais\s+vendid[oa]s?)(?![\p{L}\d])|top\s*(\d{1,3})(?![\p{L}\d])/iu;
export function quantosPrimeiros(frase: string): number | undefined {
  const m = PRIMEIROS.exec(frase);
  if (!m) return undefined;
  const bruto = (m[1] ?? m[2]).toLowerCase();
  return /^\d+$/.test(bruto) ? Number(bruto) : NUMERO_POR_EXTENSO[bruto];
}

const pctBR = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;
const nomeDaLinha = (l: LinhaDaLista) => l.rotulo || "(sem nome)";

/**
 * A leitura de uma CURVA ABC: uma linha por classe, com a quantidade, o valor e o percentual do valor total calculados
 * aqui (os mesmos do payload). `derivados` recebe os percentuais para o conferidor não os tomar por número fora do payload.
 */
export function leituraDaCurva(
  lista: ListaDoTurno,
  derivados: number[],
): string {
  const total = lista.total.valor ?? 0;
  const partes = [`No período, o total das vendas é ${brl(total)}.`];
  for (const k of ["A", "B", "C"] as const) {
    const c = lista.classes?.[k];
    if (!c) continue;
    if (c.valor === null) {
      partes.push(
        `Curva ${k}: ${c.qtd} ${lista.substantivo} (o valor não é exibido nesta carteira).`,
      );
      continue;
    }
    const pct = total > 0 ? Math.round((c.valor / total) * 1000) / 10 : 0;
    derivados.push(pct);
    partes.push(
      `Curva ${k}: ${c.qtd} ${lista.substantivo}, ${brl(c.valor)} (${pctBR(pct)} do valor total).`,
    );
  }
  return partes.join("\n");
}

/**
 * A leitura de um RANKING ou de itens do período: o total do período (valor e, quando houver, peças) e os 3 primeiros
 * do bloco, sem percentual (o percentual de linha é atribuído a um nome; a leitura não precisa dele).
 */
export function leituraDoRanking(lista: ListaDoTurno): string {
  const t = lista.total;
  const partes: string[] = [];
  if (t.valor && t.valor > 0) {
    partes.push(
      `No período, as vendas totalizaram ${brl(t.valor)}` +
        (t.pecas && t.pecas > 0
          ? ` e ${t.pecas.toLocaleString("pt-BR")} peças.`
          : "."),
    );
  } else partes.push("No período não houve vendas registradas.");
  const primeiros = lista.linhas
    .filter((l) => l.valor !== undefined)
    .slice(0, 3);
  if (primeiros.length > 0)
    partes.push(
      `Os primeiros são: ${primeiros.map((l) => `${nomeDaLinha(l)} (${brl(l.valor ?? 0)})`).join(", ")}.`,
    );
  return partes.join(" ");
}
