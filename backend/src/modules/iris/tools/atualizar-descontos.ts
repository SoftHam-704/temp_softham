/**
 * atualizar_descontos — a cascata de desconto de vários clientes numa indústria.
 *
 * ── Portada do V1 sob a lei da escrita (2026-08-28) ───────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/atualizar-descontos.ts`.
 * É a tool que mexe em PREÇO — e por isso a que mais precisa da prévia.
 *
 * ── 🔴 A lição que o V1 pagou, e que esta tool carrega ────────────────────
 * A primeira versão do V1 gravava só o `cli_desc1`. Luciano (AlcaRep, 25/08)
 * precisou atualizar 6 lojas do Grupo Bianchi na RIOSULENSE com CINCO
 * descontos, e a IRIS respondeu — com razão — que só sabia mexer no primeiro.
 *
 * O perigo não era a recusa, era o contrário: **se ela tivesse gravado, o D1
 * mudaria e D2..D5 ficariam com o valor velho.** Cascata nova misturada com
 * antiga, sem erro nenhum aparecendo, e o preço saindo errado em 6 lojas sem
 * ninguém saber por quê.
 *
 * ── A REGRA DO OMITIDO (Hamilton, 2026-08-25) ─────────────────────────────
 * Desconto não informado é **ZERADO**, não preservado:
 *
 *   *"A IRIS é funcionária bem-mandada: se mandar certo, ela faz certo."*
 *
 * Preservar o que não foi dito seria ela adivinhar — e adivinhação em desconto
 * é preço errado. ⚠️ Por isso a prévia **destaca o zeramento em bloco próprio**:
 * é a parte que morde, e é a única chance de o REP perceber que esqueceu um
 * campo antes de o pedido sair com o preço errado.
 *
 * ⚠️ Note que isto é o OPOSTO do "EM BRANCO PRESERVA" dos CRUDs (CLAUDE.md).
 * E é deliberado: na ficha, campo vazio é campo não tocado; aqui, a cascata é
 * um CONJUNTO — mandar meia cascata e preservar o resto produz um híbrido que
 * ninguém escolheu. Ou manda inteira, ou não manda.
 */
import { db } from "../../../shared/db";
import { exigirPreviaVista } from "./confirmacaoComPrevia";
import { podeConfirmar } from "./leiDaEscrita";
import { checkContext, ToolContext } from "./ctx";
import { idsDaCarteira, recorteDeCarteira } from "./_carteira-propria";

/** `cli_ind` tem 11 campos de desconto (medido no lab: D1..D11, 670 vínculos). */
const N_DESC = 11;
const CAMPOS = Array.from({ length: N_DESC }, (_, i) => `cli_desc${i + 1}`);

export const ATUALIZAR_DESCONTOS_TOOL = {
  name: "atualizar_descontos",
  description:
    "Atualiza a CASCATA de descontos de vários clientes numa indústria, a partir de uma " +
    "lista de CNPJ. Use para 'muda o desconto dessas lojas para 38+4+3', 'atualiza a " +
    "política do grupo X na indústria Y'. ⚠️ Mande SEMPRE a cascata COMPLETA: o que você " +
    "não informar é ZERADO, não preservado. Sem confirmar=true nada é gravado, e a prévia " +
    "mostra quem perde desconto.",
  input_schema: {
    type: "object",
    properties: {
      cnpj_industria: {
        type: "string",
        description: "CNPJ da indústria dona da política.",
      },
      clientes: {
        type: "array",
        description: "Os clientes e a cascata de cada um.",
        items: {
          type: "object",
          properties: {
            cnpj: { type: "string", description: "CNPJ do cliente." },
            descontos: {
              type: "array",
              items: { type: "number" },
              description:
                "A cascata COMPLETA, em ordem (ex.: [38, 4, 3, 3]). O que faltar vira ZERO.",
            },
          },
          required: ["cnpj", "descontos"],
        },
      },
      confirmar: {
        type: "boolean",
        description:
          "Padrão FALSE. Só true depois que o REP viu a prévia e aprovou.",
      },
    },
    required: ["cnpj_industria", "clientes"],
  },
} as const;

const DICA =
  "Informe o CNPJ da indústria e a lista de clientes com a cascata COMPLETA de cada um.";

const normCnpj = (raw: unknown) =>
  String(raw ?? "")
    .replace(/\D/g, "")
    .padStart(14, "0");

/** "38 + 4 + 3" — corta os zeros da cauda, que são ruído na leitura. */
function fmtCascata(c: number[]): string {
  const uteis = [...c];
  while (uteis.length && !uteis[uteis.length - 1]) uteis.pop();
  return uteis.length ? uteis.join(" + ") : "0";
}

interface EntradaCliente {
  cnpj?: unknown;
  descontos?: unknown;
  desc1?: unknown;
}

export async function atualizarDescontos(
  input: {
    cnpj_industria?: unknown;
    clientes?: unknown;
    confirmar?: unknown;
  },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const cnpjInd = normCnpj(input?.cnpj_industria);
  if (!cnpjInd.replace(/0/g, "")) {
    return {
      precisa: "cnpj_industria",
      mensagem: "De qual indústria é essa política? Preciso do CNPJ dela.",
      dica: DICA,
    };
  }

  const lista = Array.isArray(input?.clientes)
    ? (input.clientes as EntradaCliente[])
    : [];
  if (lista.length === 0) {
    return {
      precisa: "clientes",
      mensagem: "Quais clientes? A lista veio vazia.",
      dica: DICA,
    };
  }

  const confirmar = input?.confirmar === true;
  if (confirmar) {
    const recusa = podeConfirmar(
      "atualizar",
      ctx,
      "Atualizar desconto em massa",
    );
    if (recusa) return { ...recusa };
  }

  const conexao = db(ctx.request as never);

  const ind = await conexao.query<{ for_codigo: number; nome: string }>(
    `SELECT for_codigo, COALESCE(NULLIF(TRIM(for_nomered), ''), for_nome) AS nome
       FROM fornecedores
      WHERE regexp_replace(COALESCE(for_cgc, ''), '[^0-9]', '', 'g') = $1
        AND COALESCE(for_tipo2, 'A') <> 'I'
      LIMIT 1`,
    [cnpjInd] as never[],
  );
  if (ind.rows.length === 0) {
    return {
      erro: "industria_nao_encontrada",
      mensagem:
        `Não achei indústria ATIVA com o CNPJ ${input?.cnpj_industria}. ` +
        `Confira o número, ou cadastre a indústria antes.`,
    };
  }
  const { for_codigo: forCodigo, nome: indNome } = ind.rows[0];

  /* Duas consultas em LOTE (ANY), não um loop por cliente. A versão antiga do
     V1 fazia até 2 queries POR cliente — com 23 CNPJs eram ~46 round-trips, e
     qualquer queda de conexão derrubava tudo com "falha ao consultar os
     dados", engolindo o erro real. */
  const cnpjs = [...new Set(lista.map((c) => normCnpj(c.cnpj)))];
  /* A1 (F2.2b): com o recorte de carteira, a busca por CNPJ só considera os clientes da carteira (lista lida pelo
     leitor escopado, a mesma do B1). O CNPJ que existe FORA dela vira só «em outra carteira», com o número que o
     próprio REP mandou: sem nome, sem código, sem cascata. Falha ao ler a carteira = erro, nunca a busca na empresa. */
  const recorta = recorteDeCarteira(ctx);
  let idsCarteira: number[] = [];
  if (recorta) {
    const carteira = await idsDaCarteira(ctx);
    if (carteira.ok === false)
      return { erro: carteira.erro, mensagem: carteira.mensagem, dica: DICA };
    idsCarteira = [...carteira.ids];
  }
  const cli = await conexao.query<{
    cli_codigo: number;
    cnpjn: string;
    nome: string;
  }>(
    `SELECT c.cli_codigo,
            regexp_replace(COALESCE(c.cli_cnpj, ''), '[^0-9]', '', 'g') AS cnpjn,
            COALESCE(NULLIF(TRIM(c.cli_nomred), ''), c.cli_nome) AS nome
       FROM clientes c
      WHERE c.cli_tipopes = 'A'
        AND regexp_replace(COALESCE(c.cli_cnpj, ''), '[^0-9]', '', 'g') = ANY($1::text[])${
          recorta ? "\n        AND c.cli_codigo = ANY($2::int[])" : ""
        }`,
    (recorta ? [cnpjs, idsCarteira] : [cnpjs]) as never[],
  );

  const porCnpj = new Map<string, { cli_codigo: number; nome: string }>();
  for (const r of cli.rows) {
    if (!porCnpj.has(r.cnpjn))
      porCnpj.set(r.cnpjn, { cli_codigo: r.cli_codigo, nome: r.nome });
  }

  /* A1: dos CNPJ não achados na carteira, quais existem em OUTRA (só o número; nome e código nem são lidos). */
  const emOutraCarteira = new Set<string>();
  if (recorta) {
    const restantes = cnpjs.filter((n) => !porCnpj.has(n));
    if (restantes.length) {
      const fora = await conexao.query<{ cnpjn: string }>(
        `SELECT DISTINCT regexp_replace(COALESCE(c.cli_cnpj, ''), '[^0-9]', '', 'g') AS cnpjn
           FROM clientes c
          WHERE regexp_replace(COALESCE(c.cli_cnpj, ''), '[^0-9]', '', 'g') = ANY($1::text[])`,
        /* Sem filtro de situação: ativo ou inativo, a resposta é a mesma («em outra carteira»), senão ela revelaria a
           situação do cliente do colega (revisor Opus, C-1). */
        [restantes] as never[],
      );
      for (const r of fora.rows) emOutraCarteira.add(r.cnpjn);
    }
  }

  const codigos = [...porCnpj.values()].map((v) => v.cli_codigo);
  const atual = new Map<number, number[]>();
  if (codigos.length) {
    const vin = await conexao.query<Record<string, number>>(
      `SELECT cli_codigo, ${CAMPOS.join(", ")}
         FROM cli_ind
        WHERE cli_forcodigo = $1 AND cli_codigo = ANY($2::int[])`,
      [forCodigo, codigos] as never[],
    );
    for (const r of vin.rows) {
      /* A cascata ATUAL é o que permite mostrar `antes → depois` na prévia —
         e é aí que o REP percebe o que esqueceu. */
      atual.set(
        Number(r.cli_codigo),
        CAMPOS.map((f) => Number(r[f]) || 0),
      );
    }
  }

  const linhas = lista.map((c) => {
    const chave = normCnpj(c.cnpj);
    const achado = porCnpj.get(chave);
    /* A REGRA DO OMITIDO: o que não veio é 0. Não se preserva o antigo. */
    const bruta = Array.isArray(c.descontos)
      ? (c.descontos as unknown[])
      : c.desc1 !== undefined && c.desc1 !== null
        ? [c.desc1]
        : [];
    const cascata = Array.from(
      { length: N_DESC },
      (_, i) => Number(bruta[i]) || 0,
    );
    return {
      cnpj: String(c.cnpj ?? ""),
      cli_codigo: achado?.cli_codigo ?? null,
      nome: achado?.nome ?? null,
      cascata,
      encontrado: !!achado,
      foraDaCarteira: !achado && emOutraCarteira.has(chave),
      temVinculo: !!achado && atual.has(achado.cli_codigo),
    };
  });

  const paraAtualizar = linhas.filter((r) => r.encontrado && r.temVinculo);
  const naoEncontrados = linhas.filter(
    (r) => !r.encontrado && !r.foraDaCarteira,
  );
  const outraCarteira = linhas.filter((r) => r.foraDaCarteira);
  const semVinculo = linhas.filter((r) => r.encontrado && !r.temVinculo);

  /* 🔴 O BLOCO QUE MORDE: quem PERDE desconto. Zerar não tem desfazer, e é o
     efeito da regra do omitido — se o REP mandou meia cascata sem querer, é
     aqui que ele vê. */
  const zerando: Array<{ cliente: string; perde: string[] }> = [];
  const mudancas = paraAtualizar.map((r) => {
    const antes = atual.get(r.cli_codigo!) ?? [];
    const perde = CAMPOS.map((_, i) =>
      (Number(antes[i]) || 0) > 0 && !r.cascata[i]
        ? `D${i + 1} (${antes[i]}%)`
        : null,
    ).filter(Boolean) as string[];
    if (perde.length) zerando.push({ cliente: r.nome ?? r.cnpj, perde });
    return {
      cliente: r.nome ?? r.cnpj,
      cnpj: r.cnpj,
      de: fmtCascata(antes),
      para: fmtCascata(r.cascata),
      ...(perde.length ? { perde } : {}),
    };
  });

  const corpo = {
    industria: { codigo: forCodigo, nome: indNome },
    recebidos: lista.length,
    para_atualizar: paraAtualizar.length,
    ignorados: {
      nao_encontrados: naoEncontrados.length,
      sem_vinculo_com_a_industria: semVinculo.length,
      ...(naoEncontrados.length
        ? {
            cnpjs_nao_encontrados: naoEncontrados
              .slice(0, 10)
              .map((r) => r.cnpj),
          }
        : {}),
      ...(recorta
        ? {
            em_outra_carteira: outraCarteira.length,
            ...(outraCarteira.length
              ? {
                  cnpjs_em_outra_carteira: outraCarteira
                    .slice(0, 10)
                    .map((r) => r.cnpj),
                }
              : {}),
          }
        : {}),
    },
    ...(zerando.length
      ? {
          atencao_vai_zerar: {
            clientes: zerando.length,
            /* Primeiro na resposta, e com o texto explícito: é a informação
               que decide se o REP confirma ou refaz o comando. */
            aviso:
              `Desconto que você NÃO informou vai a ZERO — a cascata é um ` +
              `conjunto, não campos soltos. Se não era para zerar, mande a ` +
              `cascata COMPLETA de cada cliente.`,
            detalhe: zerando.slice(0, 12),
          },
        }
      : {}),
    mudancas: mudancas.slice(0, 30),
  };

  if (confirmar && paraAtualizar.length === 0) {
    return {
      ...corpo,
      previa: false,
      confirmado: true,
      atualizados: 0,
      mensagem:
        `Nenhum cliente elegível: ${naoEncontrados.length} CNPJ(s) não achado(s) na ` +
        `carteira${recorta ? `, ${outraCarteira.length} em outra carteira` : ""} e ` +
        `${semVinculo.length} sem vínculo com a ${indNome}. Nada foi alterado.`,
    };
  }

  const retida = exigirPreviaVista({
    ferramenta: "atualizar_descontos",
    ctx,
    confirmar,
    efeito: {
      forCodigo,
      /* Cascata de antes e de depois: se alguém mexeu no desconto entre a prévia e o «pode», mostra de novo. */
      clientes: paraAtualizar
        .map(
          (r) =>
            [r.cli_codigo!, atual.get(r.cli_codigo!) ?? [], r.cascata] as const,
        )
        .sort((a, b) => a[0] - b[0]),
    },
    corpo,
    resumo:
      `${paraAtualizar.length} cliente(s) da ${indNome} teriam a cascata alterada` +
      (zerando.length
        ? `, e ${zerando.length} PERDERIA(M) desconto que não foi informado.`
        : "."),
  });
  if (retida) return retida;

  /* Agrupa por cascata IDÊNTICA — o lote costuma ter uma só, mas não
     obrigatoriamente: as 6 lojas do Bianchi tinham duas cascatas diferentes
     entre si (as 5 primeiras 38+4+3+3, a PONTA GROSSA 38+4+3+3+5). Agrupar
     pela chave inteira mantém o UPDATE em lote sem assumir homogeneidade. */
  const porCascata = new Map<string, number[]>();
  const cascataDe = new Map<string, number[]>();
  for (const r of paraAtualizar) {
    const chave = r.cascata.join(",");
    if (!porCascata.has(chave)) {
      porCascata.set(chave, []);
      cascataDe.set(chave, r.cascata);
    }
    porCascata.get(chave)!.push(r.cli_codigo!);
  }

  const atualizados = await conexao.transaction(async (cx) => {
    let n = 0;
    for (const [chave, ids] of porCascata) {
      const c = cascataDe.get(chave)!;
      const sets = CAMPOS.map((f, i) => `${f} = $${i + 1}`).join(", ");
      const up = await cx.query(
        `UPDATE cli_ind SET ${sets}
          WHERE cli_forcodigo = $${N_DESC + 1} AND cli_codigo = ANY($${N_DESC + 2}::int[])`,
        [...c, forCodigo, ids],
      );
      n += up.rowCount ?? 0;
    }
    return n;
  });

  return {
    ...corpo,
    previa: false,
    confirmado: true,
    atualizados,
    mensagem:
      `${atualizados} cliente(s) da ${indNome} com a cascata atualizada` +
      (zerando.length
        ? `. ${zerando.length} perderam desconto não informado — se foi engano, mande a cascata completa e rode de novo.`
        : ".") +
      ` O preço dos próximos pedidos já sai por esta política.`,
  };
}
