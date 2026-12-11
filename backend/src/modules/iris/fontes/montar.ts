/**
 * Montagem da `Fonte` (contrato blocos_v1 §2.4, rev. 3.4; D-38 (a)) a partir do RESULTADO de UMA chamada de tool.
 *
 * Função pura: tudo sai do resultado e dos argumentos já validados pela tool; `medido_em`, `dados_ate` e o segredo da
 * `ref` chegam por parâmetro (o chamador da F2.5 passa a hora do `onToolResult` ou o `geradoEm` do cache). NADA vem do
 * texto do modelo, do cliente ou de quem pergunta. Sem efeito em runtime até a F2.5.
 *
 * Quando a tool não permite montar uma fonte honesta (erro, sem período resolvível, alcance desconhecido), a resposta é
 * LISTA VAZIA: sem fonte, a F2.4/F2.5 não emitem bloco numérico.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { Request } from "express";
import { db } from "../../../shared/db";
import { ultimaDataDeVendaSQL } from "../../../shared/pedidoComItens";
import type { ModoDaFonte } from "../ambienteGap";
import {
  REGISTRO_DE_FONTES,
  type EntradaComFonte,
  type EscopoDaFonte,
  type Periodo,
} from "./registro";

/** A `Fonte` do contrato (§2.4). */
export interface Fonte {
  id: string;
  modo: ModoDaFonte;
  origem: string;
  ferramentas: string[];
  medido_em: string;
  dados_ate?: string;
  periodo: (Periodo & { fuso: "America/Sao_Paulo" }) | { em: string };
  escopo: { carteira: EscopoDaFonte; ref: string };
  linhagem: string;
  limitacao?: string;
}

/** Que parte do resultado a fonte cobre: os totais, as linhas por cliente, ou tudo (fonte única). */
export type ParteDoResultado = "tudo" | "totais" | "linhas";
export interface FonteDaChamada {
  parte: ParteDoResultado;
  fonte: Fonte;
}

export interface ContextoDaFonte {
  tenantSchema: string;
  vendedorId: number;
}

export interface EntradaDaMontagem {
  ferramenta: string;
  /** Argumentos JÁ validados pela tool (nunca o texto cru do modelo). */
  args: unknown;
  resultado: unknown;
  ctx: ContextoDaFonte;
  /** Hora da consulta (`onToolResult`); o fechamento a troca pelo `geradoEm` que o resultado traz. */
  medidoEm: Date;
  /** Último dia com venda na base, lido UMA vez por turno (`dadosAteDoTurno`). */
  dadosAte: string | null;
  /** Segredo do servidor para a `ref` (a F2.5 passa `env.JWT_SECRET`). */
  segredo: string;
  /** Prefixo dos ids (`<callId>`); com duas fontes vira `<id>:empresa` e `<id>:propria`. */
  id: string;
}

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const FUSO = "America/Sao_Paulo" as const;

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

function dataValida(s: unknown): s is string {
  if (typeof s !== "string" || !DATA_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** `{de, ate}` inclusivo e coerente, ou `null`. */
function janela(de: unknown, ate: unknown): Periodo | null {
  return dataValida(de) && dataValida(ate) && de <= ate ? { de, ate } : null;
}

const doObjeto = (p: unknown) => {
  const o = obj(p);
  return o ? janela(o.de, o.ate) : null;
};

function ultimoDiaDoMes(ano: number, mes: number): string {
  return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
}
const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** O período da chamada, tirado do resultado (ou dos argumentos validados). `null` = não resolvível. */
export function periodoDaChamada(
  ferramenta: string,
  args: unknown,
  resultado: unknown,
): Periodo | null {
  const r = obj(resultado) ?? {};
  const a = obj(args) ?? {};
  switch (ferramenta) {
    case "minhas_vendas":
      return doObjeto(r.periodo) ?? janela(a.data_inicio, a.data_fim);
    case "clientes_que_sumiram": {
      const b = doObjeto(r.periodo_base);
      const au = doObjeto(r.periodo_ausencia);
      return b && au ? janela(b.de, au.ate) : null;
    }
    case "consultar_pedidos_por_item":
    case "consultar_pedidos":
      return doObjeto(obj(r.filtros)?.periodo);
    case "comparar_anos": {
      const x = Number(r.ano_a);
      const y = Number(r.ano_b);
      if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
      const cortado = obj(r.recorte)?.truncado === true;
      const mmdd = String(obj(r.recorte)?.ate_o_dia ?? "");
      const [primeiro, ultimo] = x <= y ? [x, y] : [y, x];
      const fim = cortado && /^\d{2}-\d{2}$/.test(mmdd) ? mmdd : "12-31";
      return janela(`${primeiro}-01-01`, `${ultimo}-${fim}`);
    }
    case "meta_da_industria": {
      const ref = obj(r.referencia);
      const ano = Number(ref?.ano);
      if (!Number.isInteger(ano)) return null;
      const mes = Number(ref?.mes);
      return Number.isInteger(mes) && mes >= 1 && mes <= 12
        ? janela(`${ano}-${doisDigitos(mes)}-01`, ultimoDiaDoMes(ano, mes))
        : janela(`${ano}-01-01`, `${ano}-12-31`);
    }
    case "fechamento_do_mes": {
      const ref = obj(r.referencia);
      const m = /^(\d{4})-(\d{2})$/.exec(String(ref?.mes ?? ""));
      if (!m) return null;
      const de = `${m[1]}-${m[2]}-01`;
      const fimDoMes = ultimoDiaDoMes(Number(m[1]), Number(m[2]));
      const ate = ref?.dadosAte;
      /* O vendido do mês vai até o último dia com dado; base atrasada (antes do mês) = o mês inteiro, e a regra do
         `dados_ate` acusa. */
      return janela(de, dataValida(ate) && ate >= de && ate <= fimDoMes ? ate : fimDoMes);
    }
    default:
      return doObjeto(r.periodo);
  }
}

type Parte = { parte: ParteDoResultado; escopo: EscopoDaFonte };

/**
 * ÚNICO lugar onde o escopo de uma chamada é decidido (se a D-38 mudar, a troca é aqui). `null` = alcance desconhecido:
 * sem fonte.
 */
export function escoposDaChamada(
  ferramenta: string,
  entrada: EntradaComFonte,
  resultado: unknown,
): Parte[] | null {
  const r = obj(resultado) ?? {};
  switch (entrada.leitura) {
    case "global":
      return [{ parte: "tudo", escopo: "empresa" }];
    case "filtrada":
      return [{ parte: "tudo", escopo: "propria" }];
    case "coletiva":
      /* Totais: a view não filtra vendedor, são da EMPRESA. Com o recorte da F2.2 o resultado diz que as linhas por
         cliente são só da carteira: segunda fonte. Sem a marca no resultado, tudo é empresa (é a verdade do dado). */
      if (r.recorte === "carteira_propria" && r.escopo_do_total === "carteira")
        return [{ parte: "tudo", escopo: "propria" }]; // I4: o filtro por cliente deixou o próprio total só da carteira
      return r.recorte === "carteira_propria"
        ? [
            { parte: "totais", escopo: "empresa" },
            { parte: "linhas", escopo: "propria" },
          ]
        : [{ parte: "tudo", escopo: "empresa" }];
    case "declarada": {
      if (ferramenta === "clientes_em_risco") {
        const empresa =
          r.alcance === "empresa toda" ||
          obj(r.recorte)?.alcance === "empresa toda";
        return [{ parte: "tudo", escopo: empresa ? "empresa" : "propria" }];
      }
      if (ferramenta === "fechamento_do_mes") {
        if (r.escopo === "gestor") return [{ parte: "tudo", escopo: "empresa" }];
        if (r.escopo === "rep") return [{ parte: "tudo", escopo: "propria" }];
        return null;
      }
      if (ferramenta === "prontidao_dos_cadastros") {
        if (r.escopo === "empresa") return [{ parte: "tudo", escopo: "empresa" }];
        if (r.escopo === "carteira") return [{ parte: "tudo", escopo: "propria" }];
        return null;
      }
      return null;
    }
  }
}

/** HMAC-SHA256 de tenant + alcance (+ vendedor, só no `propria`): opaco, estável, sem id nem schema legíveis. */
export function refDoEscopo(
  escopo: EscopoDaFonte,
  ctx: ContextoDaFonte,
  segredo: string,
): string {
  const msg = `iris-fonte-escopo-v1|${ctx.tenantSchema}|${escopo}|${escopo === "propria" ? ctx.vendedorId : ""}`;
  return createHmac("sha256", segredo).update(msg).digest("hex").slice(0, 32);
}

const brData = (iso: string) => iso.split("-").reverse().join("/");

/** Regra do `dados_ate` (auditoria item 6): período que passa do último dia da base ⇒ ressalva escrita pelo servidor. */
export function limitacaoDeDadosAte(
  periodo: Periodo | null,
  dadosAte: string | null,
): string | null {
  if (!periodo || !dadosAte || !dataValida(dadosAte)) return null;
  if (periodo.ate <= dadosAte) return null;
  return (
    `A base tem dados até ${brData(dadosAte)}; o período pedido vai até ${brData(periodo.ate)}. ` +
    `O que vem depois de ${brData(dadosAte)} ainda não está na base: não é venda zero.`
  );
}

/** F-1 (F2.2b): a remissão só vale se a fonte `totais` for de fato emitida no turno; `montarEnvelopeDoTurno` a tira se não for. */
export const REMISSAO_AOS_TOTAIS =
  "Os totais da empresa estão em outra fonte desta consulta.";
const LIMITACAO_LINHAS_DA_CARTEIRA = `As linhas por cliente são só da carteira de quem perguntou. ${REMISSAO_AOS_TOTAIS}`;

const isoValido = (s: unknown): string | null => {
  if (typeof s !== "string") return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** As `Fonte`s de UMA chamada de tool. Lista vazia = esta chamada não gera fonte. */
export function montarFontes(e: EntradaDaMontagem): FonteDaChamada[] {
  const entrada = REGISTRO_DE_FONTES[e.ferramenta];
  if (!entrada || !entrada.gera) return [];
  const r = obj(e.resultado);
  if (!r || "erro" in r || "precisa" in r) return [];

  const partes = escoposDaChamada(e.ferramenta, entrada, e.resultado);
  if (!partes) return [];

  /* `medido_em`: o fechamento traz o `geradoEm` do cache (auditoria item 7); as demais, a hora da consulta. */
  const geradoEm =
    e.ferramenta === "fechamento_do_mes"
      ? isoValido(obj(r.referencia)?.geradoEm)
      : null;
  const medidoEm = geradoEm ?? e.medidoEm.toISOString();

  let periodo: Fonte["periodo"];
  let janelaPedida: Periodo | null = null;
  if (entrada.periodo === "estado") {
    periodo = { em: medidoEm };
  } else {
    janelaPedida = periodoDaChamada(e.ferramenta, e.args, e.resultado);
    if (!janelaPedida) return []; // sem período resolvível: sem fonte numérica
    periodo = { ...janelaPedida, fuso: FUSO };
  }

  /* `dados_ate`: o do resultado quando a tool o traz (fechamento), senão o do turno; só para tool que lê vendas. */
  let dadosAte: string | null = null;
  if (entrada.usaVendas) {
    const doResultado = obj(r.referencia)?.dadosAte;
    dadosAte = dataValida(doResultado)
      ? doResultado
      : dataValida(e.dadosAte)
        ? e.dadosAte
        : null;
  }
  const limDados = limitacaoDeDadosAte(janelaPedida, dadosAte);

  return partes.map(({ parte, escopo }) => {
    const limitacoes = [
      parte === "linhas" ? LIMITACAO_LINHAS_DA_CARTEIRA : null,
      limDados,
    ].filter((x): x is string => !!x);
    const fonte: Fonte = {
      id: partes.length > 1 ? `${e.id}:${escopo}` : e.id,
      modo: entrada.modo,
      origem: entrada.origem,
      ferramentas: [e.ferramenta],
      medido_em: medidoEm,
      ...(dadosAte ? { dados_ate: dadosAte } : {}),
      periodo,
      escopo: { carteira: escopo, ref: refDoEscopo(escopo, e.ctx, e.segredo) },
      linhagem: randomUUID(),
      ...(limitacoes.length ? { limitacao: limitacoes.join(" ") } : {}),
    };
    return { parte, fonte };
  });
}

/**
 * O último dia com venda da base, lido UMA vez por turno pelo leitor do APP (`db(req)`): o `iris_ro` não lê `pedidos`
 * (F2.1 passo 0). Mesmo critério do BI (`bi.controller.ts` `tenantMaxPedData`). `null` = base sem venda ou leitura
 * falhou (então não há `dados_ate`; nunca inventar).
 */
export async function dadosAteDoTurno(req: Request): Promise<string | null> {
  try {
    const r = await db(req).query(
      `SELECT (${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE")})::text AS d`,
    );
    const d = (r.rows[0] as { d?: unknown } | undefined)?.d;
    return dataValida(d) ? d : null;
  } catch {
    return null;
  }
}
