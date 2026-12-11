/**
 * A ANÁLISE do Mapa de Vendas, montada no servidor para a PERGUNTA enviada (E3b, 21/11/2026): as colunas derivadas (Curva
 * ABC, Δ entre períodos) e as frases ("Leitura do quadro") que a tela só exibe. O corpo do pedido leva um bloco opcional
 * `analise` (ADITIVO: sem ele a rota responde como sempre) com a medida principal, a ordenação das linhas e as opções; a
 * resposta ganha `analise: { medida, colunas, leitura }`.
 *
 * Como a conta é a MESMA nos dois lados: o servidor roda o `pivotize` espelhado do frontend (`pivot/pivotize.ts`,
 * `tipos.ts`, `medidas.ts` são cópia byte a byte, com manifesto e teste de contrato) sobre o cubo que acabou de ler, então
 * os ids de linha (caminho dos membros) que ele devolve são exatamente os que a tela monta — a tela casa texto e linha por id.
 * Nenhuma consulta a mais ao banco: parte do cubo que a rota já leu.
 */
import { ErroDeEspec } from "../cuboVendas.espec";
import { MEDIDAS_VENDAS } from "./medidas";
import {
  MEDIDAS_PRINCIPAIS,
  extrasAbc,
  extrasDelta,
  leituraCobertura,
  leituraCompraUnica,
  leituraTotal,
  mancheteAbc,
  mancheteDelta,
  pluralDaDimensao,
  type MedidaPrincipal,
} from "./derivadas";
import { pivotize } from "./pivotize";
import type { ColunaExtra, LinhaCubo, Ordenacao } from "./tipos";

/** O pedido da análise (corpo do POST, campo `analise`). */
export interface PedidoDeAnalise {
  /** A medida principal: o seletor Métricas do sistema. Precisa estar entre as medidas pedidas. */
  medida: MedidaPrincipal;
  /** Ordenação das linhas pela tela (a que o REP escolheu); vale só se a medida estiver entre as pedidas. */
  ordenar?: { medida: string; direcao: "asc" | "desc" };
  abc?: boolean;
  comparar?: boolean;
  /** Modo simples: quando nenhuma leitura se aplica, a frase de abertura diz o total do período. */
  leituraSimples?: boolean;
}

/** Uma coluna derivada em JSON: o texto por id de linha (a mesma identidade que a tela monta). */
export interface ColunaDaAnalise {
  id: string;
  rotulo: string;
  largura: number;
  valores: Record<string, string>;
  tom?: Record<string, "bom" | "ruim" | "forte" | "fraco">;
}

export interface AnaliseDoMapa {
  medida: MedidaPrincipal;
  colunas: ColunaDaAnalise[];
  leitura: string[];
}

/** Lê e valida o bloco `analise` do corpo. Ausente → `null` (o cliente antigo não pede análise). */
export function lerPedidoDeAnalise(corpo: unknown): PedidoDeAnalise | null {
  const bruto = (corpo as Record<string, unknown> | null)?.["analise"];
  if (bruto === undefined || bruto === null) return null;
  if (typeof bruto !== "object" || Array.isArray(bruto))
    throw new ErroDeEspec('"analise" deve ser um objeto.');
  const a = bruto as Record<string, unknown>;
  if (!(MEDIDAS_PRINCIPAIS as readonly unknown[]).includes(a.medida))
    throw new ErroDeEspec('"analise.medida" deve ser valor, qtd ou pedidos.');
  const out: PedidoDeAnalise = { medida: a.medida as MedidaPrincipal };
  for (const k of ["abc", "comparar", "leituraSimples"] as const) {
    if (a[k] === undefined) continue;
    if (typeof a[k] !== "boolean")
      throw new ErroDeEspec(`"analise.${k}" deve ser verdadeiro ou falso.`);
    out[k] = a[k] as boolean;
  }
  if (a.ordenar !== undefined && a.ordenar !== null) {
    const o = a.ordenar as Record<string, unknown>;
    if (
      typeof o !== "object" ||
      typeof o.medida !== "string" ||
      (o.direcao !== "asc" && o.direcao !== "desc")
    )
      throw new ErroDeEspec(
        '"analise.ordenar" deve ter medida e direcao (asc ou desc).',
      );
    out.ordenar = { medida: o.medida, direcao: o.direcao };
  }
  return out;
}

const paraJson = (e: ColunaExtra): ColunaDaAnalise => ({
  id: e.id,
  rotulo: e.rotulo,
  largura: e.largura,
  valores: Object.fromEntries(e.valores),
  ...(e.tom ? { tom: Object.fromEntries(e.tom) } : {}),
});

export interface EspecDaAnalise {
  linhas: string[];
  colunas: string[];
  medidas: string[];
  filtros: { data_fim?: string; mesmo_periodo?: boolean };
}

/**
 * Monta a análise para a pergunta. `cubo` = as linhas planas do cubo (mesmo contrato `{d, g, m, r}`). A ordem das colunas
 * derivadas e das frases é a que a janela sempre mostrou: ABC, Δ, compra única, cobertura e, por último, o total do modo simples.
 */
export function montarAnalise(
  cubo: LinhaCubo[],
  spec: EspecDaAnalise,
  pedido: PedidoDeAnalise,
): AnaliseDoMapa {
  const { medida } = pedido;
  if (!spec.medidas.includes(medida))
    throw new ErroDeEspec(
      "A medida principal da análise precisa estar entre as medidas pedidas.",
    );
  const ord: Ordenacao | undefined =
    pedido.ordenar && spec.medidas.includes(pedido.ordenar.medida)
      ? { medida: pedido.ordenar.medida, direcao: pedido.ordenar.direcao }
      : undefined;
  const resultado = pivotize(
    cubo,
    {
      linhas: spec.linhas,
      colunas: spec.colunas,
      medidas: spec.medidas,
      ordenarLinhas: ord,
    },
    MEDIDAS_VENDAS,
  );

  const extras: ColunaExtra[] = [];
  const leitura: string[] = [];
  const ultimaLinha = spec.linhas[spec.linhas.length - 1];
  if (pedido.abc) {
    const a = extrasAbc(resultado, medida);
    extras.push(...a.extras);
    if (a.resumo)
      leitura.push(
        mancheteAbc(
          a.resumo,
          pluralDaDimensao(ultimaLinha),
          medida,
          ultimaLinha,
        ),
      );
  }
  if (pedido.comparar && spec.colunas.length === 1) {
    const d = extrasDelta(resultado, medida, spec.colunas[0], {
      fimPeriodo: spec.filtros.data_fim || undefined,
      alinhado: !!spec.filtros.mesmo_periodo,
    });
    extras.push(...d.extras);
    if (d.resumo) leitura.push(mancheteDelta(d.resumo, medida));
  }
  /* Leituras que não dependem de ligar nada: são fatos do próprio quadro. */
  if (ultimaLinha === "produto" && spec.medidas.includes("pedidos")) {
    const t = leituraCompraUnica(
      resultado,
      pluralDaDimensao(ultimaLinha),
      medida === "pedidos" ? undefined : medida,
    );
    if (t) leitura.push(t);
  }
  if (spec.linhas.length === 1 && spec.colunas[0] === "industria") {
    const t = leituraCobertura(
      resultado,
      medida,
      pluralDaDimensao(ultimaLinha),
      "indústrias",
    );
    if (t) leitura.push(t);
  }
  /* Modo simples: se nenhuma leitura especial se aplica, diz o total (o fato mais básico: quanto vendeu). */
  if (pedido.leituraSimples && leitura.length === 0) {
    const t = leituraTotal(resultado, medida);
    if (t) leitura.push(t);
  }
  return { medida, colunas: extras.map(paraJson), leitura };
}
