/**
 * Curva ABC de PRODUTOS (SKU = indústria + código) com a medida à escolha — PURO, roda no servidor (conferência) e no
 * navegador (a chave Valor/Quantidade recalcula tudo sem nova consulta: o servidor manda as DUAS medidas de cada SKU).
 *
 * REGRA DE PARETO (a mesma de `calculos.ts`, que é a única fonte das constantes): ordena pela medida, do maior para o
 * menor; um SKU é A se o acumulado ANTES dele ainda é menor que 80% do total, B se menor que 95%, senão C. Não há classe D.
 * CONVENÇÃO DO SKU QUE CRUZA O LIMITE: ele fica na classe de CIMA (quem decide é o acumulado anterior). Quem fecha o 80%
 * exato (acumulado antes = 80,0%) já é B, porque o limite é aberto ("menor que").
 *
 * Empate: desempate pela chave do SKU em ordem de bytes (`collate "C"` no banco), igual ao Pareto desenhado.
 * Devolução/valor negativo: entra na ordenação como qualquer valor, cai no fim da fila (classe C) e REDUZ o total;
 * o acumulado pode passar de 100% antes das devoluções e volta a 100% no último item. Total ≤ 0: não há o que separar,
 * então o acumulado antes é 0 para todos (todos A, como na penetração) e `semSeparacao` avisa a tela.
 */
import { brl, int, pct as pctFmt } from "../engine/format";
import type { Widget } from "../engine/types";
import { CLIENTES_MINIMOS } from "../descobertas/pisos";
import { REGRA_QUANTIDADE, REGRA_VALOR } from "../glossario/regras";
import { classeDoAcumulado, CORTE_ABC, type ClasseAbc, type ResumoDaClasse } from "./calculos";
import type { AplicacaoDoCartao, ConferenciaDoCartao } from "./tipos";

export type MedidaDaCurva = "valor" | "quantidade";
export const MEDIDAS_DA_CURVA: readonly MedidaDaCurva[] = ["valor", "quantidade"];
export const ROTULO_DA_MEDIDA: Record<MedidaDaCurva, string> = {
  valor: "Valor",
  quantidade: "Quantidade",
};
/** "do faturamento" / "da quantidade": o complemento do título que conclui. */
export const COMPLEMENTO_DA_MEDIDA: Record<MedidaDaCurva, string> = {
  valor: "do faturamento",
  quantidade: "da quantidade",
};

/** Um SKU do recorte, com as duas medidas (soma dos itens vendidos P e F no recorte). */
export interface SkuBruto {
  /** A chave natural: `<industria_id>|<código>` (nunca o código normalizado). */
  chave: string;
  codigo: string;
  produto: string;
  industria: string;
  valor: number;
  quantidade: number;
}

export interface SkuNaCurva extends SkuBruto {
  /** 1 = o que mais pesa na medida escolhida. */
  posicao: number;
  /** A medida escolhida deste SKU. */
  medida: number;
  /** % do total da medida (0..100; negativo em devolução). */
  pct: number;
  /** % acumulado até o SKU, inclusive. */
  acumulado: number;
  classe: ClasseAbc;
}

export interface CurvaDeSkus {
  medida: MedidaDaCurva;
  linhas: SkuNaCurva[];
  /** Σ da medida de todos os SKUs. */
  total: number;
  n: number;
  /** A, B, C: SKUs, soma da medida e as duas participações (mesmo formato do resumo ABC dos demais itens). */
  classes: ResumoDaClasse[];
  /** Total ≤ 0: não há o que separar em classes (todos ficam A e a tela avisa). */
  semSeparacao: boolean;
}

const ordemDeBytes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const medidaDoSku = (s: SkuBruto, medida: MedidaDaCurva) =>
  medida === "valor" ? s.valor : s.quantidade;

/** Ordena, acumula e classifica. Entrada em qualquer ordem; saída da maior para a menor medida. */
export function classificarSkus(brutos: readonly SkuBruto[], medida: MedidaDaCurva): CurvaDeSkus {
  const ordenados = [...brutos].sort(
    (x, y) => medidaDoSku(y, medida) - medidaDoSku(x, medida) || ordemDeBytes(x.chave, y.chave),
  );
  const total = ordenados.reduce((s, x) => s + medidaDoSku(x, medida), 0);
  const semSeparacao = !(total > 0);
  const soma: Record<ClasseAbc, { itens: number; valor: number }> = {
    A: { itens: 0, valor: 0 },
    B: { itens: 0, valor: 0 },
    C: { itens: 0, valor: 0 },
  };
  let acumulado = 0;
  const linhas = ordenados.map((s, i): SkuNaCurva => {
    const m = medidaDoSku(s, medida);
    const antes = semSeparacao ? 0 : (acumulado * 100) / total;
    const classe = classeDoAcumulado(antes);
    acumulado += m;
    soma[classe].itens++;
    soma[classe].valor += m;
    return {
      ...s,
      posicao: i + 1,
      medida: m,
      pct: semSeparacao ? 0 : (m * 100) / total,
      acumulado: semSeparacao ? 0 : (acumulado * 100) / total,
      classe,
    };
  });
  const n = linhas.length;
  const classes = (["A", "B", "C"] as const).map((cls): ResumoDaClasse => ({
    cls,
    itens: soma[cls].itens,
    valor: soma[cls].valor,
    pctItens: n ? (soma[cls].itens / n) * 100 : 0,
    pctValor: semSeparacao ? 0 : (soma[cls].valor / total) * 100,
  }));
  return { medida, linhas, total, n, classes, semSeparacao };
}

/* ── Texto: título que conclui e ⓘ (derivados das constantes, nunca digitados) ──────────────────────────────────────── */

const inteiroOuFino = (v: number) => (v < 1 ? pctFmt(v, false) : `${int(Math.round(v))}%`);

/** "919 SKUs: 80% do faturamento" — a conclusão da Curva ABC (os outros itens dizem "fazem"), com a medida escolhida. */
export function tituloDaCurvaSku(c: CurvaDeSkus): string {
  const a = c.classes[0]!;
  const comp = COMPLEMENTO_DA_MEDIDA[c.medida];
  if (c.n === 0) return `Curva ABC de produtos: nenhum SKU no recorte`;
  if (c.n < CLIENTES_MINIMOS) return `só ${int(c.n)} SKUs no recorte: a curva não separa classes`;
  if (c.semSeparacao)
    return `recorte sem ${c.medida === "valor" ? "faturamento" : "quantidade"} positivo: a curva não separa classes`;
  // Só a conclusão: o peso da classe A em itens (ex.: 44%) é detalhe e já está no ⓘ ("Neste recorte: classe A ... SKUs (44%) somam ...").
  // O cartão do Pareto de SKUs é o mais estreito do painel (~163px de título = ~17 caracteres por linha, medido): "N SKUs:
  // X% do faturamento" quebra em "N SKUs: X% do" + "faturamento"; com "fazem" a 1ª linha estoura e o título corta.
  return `${int(a.itens)} SKUs: ${inteiroOuFino(a.pctValor)} ${comp}`;
}

/** A medida formatada: R$ no Valor, número inteiro (unidades) na Quantidade. */
export const formatarMedida = (v: number, medida: MedidaDaCurva) =>
  medida === "valor" ? brl(v) : int(Math.round(v));

/** As frases do ⓘ do grid. Tudo que é número sai de `CORTE_ABC` e do recorte; nada digitado. */
export function textoDoInfoDaCurva(c: CurvaDeSkus, recorte: string): string[] {
  const { a, b } = CORTE_ABC;
  const m = ROTULO_DA_MEDIDA[c.medida].toLowerCase();
  const [ca, cb, cc] = c.classes;
  const resumo = (x: ResumoDaClasse | undefined) =>
    x
      ? `${int(x.itens)} SKUs (${pctFmt(x.pctItens, false)}) somam ${pctFmt(x.pctValor, false)} d${c.medida === "valor" ? "o faturamento" : "a quantidade"}`
      : "";
  return [
    `O que é: a curva ABC (regra de Pareto) ordena os produtos do que mais pesa para o que menos pesa e separa em três classes. Cada produto é um SKU: indústria + código.`,
    `A regra: ordenado pela medida escolhida, o SKU é classe A enquanto o acumulado antes dele ainda está abaixo de ${a}%, classe B até ${b}% e classe C no restante. O SKU que cruza o limite fica na classe de cima. Não há classe D.`,
    `Medida escolhida: ${m}. ${c.medida === "valor" ? `Valor soma o faturamento dos itens vendidos (pedidos P e F), em R$. ${REGRA_VALOR}` : `Quantidade soma as unidades dos itens vendidos (pedidos P e F). ${REGRA_QUANTIDADE}`} Trocar a chave refaz a ordem, o acumulado e as classes.`,
    `Colunas: Posição = lugar na ordem; Código e Produto identificam o SKU; Indústria é de quem vende; ${ROTULO_DA_MEDIDA[c.medida]} = a medida do SKU no recorte; % do total = a parte dele; % acumulado = quanto já foi somado até ele; Classe = A, B ou C.`,
    `Neste recorte (${recorte}): classe A ${resumo(ca)}; classe B ${resumo(cb)}; classe C ${resumo(cc)}.`,
    `Período e filtros: os do topo da tela. Fonte: vendas (itens de pedidos P e F) do RepOne, somadas por SKU.`,
  ];
}

/** O rótulo do SKU para o gráfico: `<código> · <nome>` + ` · <indústria>`, como o resto do BI (código sempre presente). */
export function rotuloDoSku(s: Pick<SkuBruto, "codigo" | "produto" | "industria">): string {
  const cod = s.codigo.trim() || "(sem código)";
  const nome = s.produto.trim();
  const base = !nome || nome === s.codigo.trim() ? cod : `${cod} · ${nome}`;
  return s.industria && s.industria !== "—" ? `${base} · ${s.industria}` : base;
}

/** O widget de Pareto das 30 primeiras colunas, na medida escolhida.*/
export function paretoDaCurva(c: CurvaDeSkus): Extract<Widget, { kind: "pareto" }> {
  return {
    kind: "pareto",
    title: tituloDaCurvaSku(c),
    data: c.linhas.slice(0, 30).map((l) => ({
      name: rotuloDoSku(l),
      value: l.medida,
      cum: Math.round(l.acumulado * 10) / 10,
      cls: l.classe,
    })),
    fmt: c.medida === "valor" ? "brl" : "num",
    total: c.total,
  };
}

/* ── O que a server function entrega ──────────────────────────────────────────────────────────────────────────────── */

/** Todos os SKUs do recorte (as duas medidas) e o que a tela precisa para explicar e conferir. */
export interface CurvaSkuCarregada {
  skus: SkuBruto[];
  /** O recorte por extenso ("Nov/2025 a Out/2026"); vazio quando o recorte não existe. */
  rotuloPeriodo: string;
  avisos: string[];
  aplicacao: AplicacaoDoCartao;
  /** Conferência das DUAS medidas (soma das classes = total, acumulado final = 100%, nº de SKUs). */
  conferencia: ConferenciaDoCartao;
}

export type RespostaCurvaSku =
  | { dadosReais: false }
  | { dadosReais: true; ok: false; erro: string }
  | { dadosReais: true; ok: true; curva: CurvaSkuCarregada };
