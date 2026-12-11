/**
 * `GET /bi/painel/capacidades` — o que o painel pode oferecer NESTA empresa agora. Sonda a existência dos objetos de dados
 * (`to_regclass`, cache de 5 min) e devolve só linguagem de produto: quais análises estão disponíveis e avisos em frases
 * (nada de nome de tabela, papel ou ferramenta interna). A tela esconde ou trava o que não existe.
 */
import type { Request, Response } from "express";

import { ErroDeConsulta, consultar, fonteConfigurada } from "./acesso";
import { schemaDaRequisicao } from "./comum";

const CACHE_MS = 5 * 60_000;

/** Uma entrada por empresa: a resposta de uma nunca é servida a outra. */
const cache = new Map<string, { ate: number; valor: Capacidades }>();

export interface Capacidades {
  ligado: true;
  /** Falso quando o BI não consegue consultar os dados desta empresa (sem fonte, sem acesso ou sem a base de vendas). */
  disponivel: boolean;
  /** O que a tela pode mostrar. */
  recursos: {
    vendas: boolean;
    resumos: boolean;
    metas: boolean;
    contato: boolean;
    configuracao: boolean;
  };
  /** Frases para o usuário, em linguagem de produto. */
  avisos: string[];
}

const SONDA = `select
  to_regclass(quote_ident($1::text) || '.vw_vendas') is not null as vendas,
  to_regclass(quote_ident($1::text) || '.mv_vendas_pedido') is not null as resumo_pedido,
  to_regclass(quote_ident($1::text) || '.mv_vendas_pedido_grupo') is not null as resumo_grupo,
  to_regclass(quote_ident($1::text) || '.vw_metas') is not null as metas,
  to_regclass(quote_ident($1::text) || '.vw_clientes_contato') is not null as contato,
  to_regclass(quote_ident($1::text) || '.vw_config_bi') is not null as configuracao`;

/** Interpreta a linha da sonda (puro, testável). */
export function interpretarSonda(
  l: Record<string, unknown> | undefined,
): Capacidades {
  const s = (k: string) => l?.[k] === true;
  const vendas = s("vendas");
  const resumos = s("resumo_pedido") && s("resumo_grupo");
  const recursos = {
    vendas,
    resumos,
    metas: s("metas"),
    contato: s("contato"),
    configuracao: s("configuracao"),
  };
  const avisos: string[] = [];
  if (!vendas)
    avisos.push("O BI ainda não está disponível para a sua empresa.");
  else {
    if (!resumos)
      avisos.push(
        "Os números podem demorar um pouco mais para carregar nesta empresa.",
      );
    if (!recursos.metas)
      avisos.push(
        "A análise de metas ainda não está disponível para a sua empresa.",
      );
    if (!recursos.contato)
      avisos.push(
        "Os botões de ligar e de WhatsApp ainda não estão disponíveis para a sua empresa.",
      );
  }
  return { ligado: true, disponivel: vendas, recursos, avisos };
}

const INDISPONIVEL: Capacidades = {
  ligado: true,
  disponivel: false,
  recursos: {
    vendas: false,
    resumos: false,
    metas: false,
    contato: false,
    configuracao: false,
  },
  avisos: ["O BI ainda não está disponível para a sua empresa."],
};

const OCUPADO: Capacidades = {
  ...INDISPONIVEL,
  avisos: ["O BI está ocupado, tente de novo."],
};

export async function capacidadesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  const schema = schemaDaRequisicao(req);
  if (!schema)
    return void res.status(403).json({
      code: "TENANT_NAO_AUTORIZADO",
      message:
        "Este servidor atende uma única empresa; o seu acesso é de outra.",
    });
  if (!fonteConfigurada()) return void res.json(INDISPONIVEL);
  const hit = cache.get(schema);
  if (hit && hit.ate > Date.now()) return void res.json(hit.valor);
  try {
    const l = (await consultar(schema, SONDA, [schema]))[0];
    const valor = interpretarSonda(l);
    cache.set(schema, { ate: Date.now() + CACHE_MS, valor });
    res.json(valor);
  } catch (e) {
    // Fila cheia, prazo ou falha passageira do banco: diz "ocupado" (não "indisponível para a sua empresa") e não vai ao cache.
    if (!(e instanceof ErroDeConsulta) || e.motivo !== "config") {
      console.warn(
        `[bi] capacidades falhou: ${e instanceof Error ? e.name : "erro"}`,
      );
      return void res.json(OCUPADO);
    }
    // Sem acesso (login recusado, banco fora): o painel diz que não está disponível; o detalhe já foi ao log do servidor.
    res.json(INDISPONIVEL);
  }
}

/** Só para teste. */
export const zerarCacheDeCapacidades = (): void => {
  cache.clear();
};
