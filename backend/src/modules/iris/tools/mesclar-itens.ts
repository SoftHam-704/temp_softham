/**
 * mesclar_itens — junta um código duplicado no original, levando o histórico.
 *
 * ── Portada do V1 sob a lei da escrita (2026-08-28) ───────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/mesclar-itens.ts`. É a
 * ÚLTIMA da série, e a de maior risco: **mexe no histórico de pedidos.**
 *
 * ── O problema que ela resolve ────────────────────────────────────────────
 * Catálogo de indústria acumula o mesmo produto com códigos ligeiramente
 * diferentes — `MB4106` e `MB4106000`, o mesmo item com sufixo de importação.
 * O faturamento dele fica dividido entre dois códigos: a curva ABC mostra dois
 * itens médios onde há um grande, e o REP não vê que aquele produto é o
 * carro-chefe.
 *
 * ── Por que é MASTER e por que não tem desfazer ───────────────────────────
 * Mesclar faz duas coisas irreversíveis:
 *   1. **re-aponta as linhas de pedido** do duplicado para o original —
 *      histórico reescrito, e não há registro do que era antes;
 *   2. **apaga o cadastro duplicado** (e a tabela de preços dele).
 *
 * Se o par estiver errado, o faturamento de um produto vai parar em outro e
 * ninguém percebe — porque nada quebra. É o pior tipo de estrago: silencioso.
 * Por isso `excluir` na régua da `leiDaEscrita.ts`, e prévia com a contagem de
 * pedidos que serão movidos.
 *
 * ── A frase do V1, preservada ─────────────────────────────────────────────
 *   *"Não pareio no chute."*
 * Sem pares explícitos ou uma regra clara (ex.: remover o sufixo "000"), a
 * tool não adivinha o que é duplicata de quê. Duplicata parecida não é
 * duplicata.
 *
 * ── A recusa que protege ──────────────────────────────────────────────────
 * Se o código DESTINO não existe, a tool recusa em vez de criar: isso não é
 * mesclagem, é RENOMEAR — outra operação, com outro risco.
 */
import { db } from "../../../shared/db";
import { exigirPreviaVista } from "./confirmacaoComPrevia";
import { podeConfirmar } from "./leiDaEscrita";
import { normCod, resolverIndustria } from "./catalogoEscrita";
import { checkContext, ToolContext } from "./ctx";
import { tenantPodeEscrever } from "../../orders/pedido.interruptores";

/**
 * VR-4 (decisão do Hamilton, 24/11/2026): no hipercuidado da virada a `mesclar_itens` fica DESLIGADA para o tenant que tem
 * pedidos V2 vivos (o que está na lista de escrita): ela re-aponta linhas de pedido, e pedido V2 tem versão, evento e
 * documento já enviado à indústria. Religa com `IRIS_MESCLAR_ITENS_COM_PEDIDO_V2=true` (só texto exato).
 */
export const RECUSA_PEDIDO_V2 = {
  erro: "desligada_com_pedido_v2",
  mensagem:
    "Por enquanto eu não junto códigos duplicados nesta empresa: isso reescreveria linhas de pedidos que já foram " +
    "enviados às indústrias. Nada foi alterado.",
  dica: "Diga ao REP que isso fica para depois da fase de cuidado; o cadastro duplicado pode ser tratado pela tela de Produtos.",
};

export const MESCLAR_ITENS_TOOL = {
  name: "mesclar_itens",
  description:
    "Junta códigos duplicados do catálogo no código original, levando junto o histórico de " +
    "pedidos. Use para 'esses dois códigos são o mesmo item', 'limpa as duplicatas com " +
    "sufixo 000'. ⚠️ IRREVERSÍVEL: reescreve histórico e apaga o cadastro duplicado — só " +
    "perfil master confirma. Exige os pares exatos ou uma regra clara; não pareia no chute.",
  input_schema: {
    type: "object",
    properties: {
      industria: {
        type: "string",
        description: "Nome da indústria (parcial).",
      },
      pares: {
        type: "array",
        description: "Os pares duplicado → original.",
        items: {
          type: "object",
          properties: {
            de_codigo: {
              type: "string",
              description: "O duplicado, que será apagado.",
            },
            para_codigo: {
              type: "string",
              description: "O original, que fica.",
            },
          },
          required: ["de_codigo", "para_codigo"],
        },
      },
      regra: {
        type: "object",
        properties: {
          remover_sufixo: {
            type: "string",
            description: "Ex.: '000' — pareia AB1234000 com AB1234.",
          },
        },
        description:
          "Alternativa aos pares, quando a duplicação segue um padrão.",
      },
      confirmar: {
        type: "boolean",
        description:
          "Padrão FALSE. Só true depois que o REP viu os pares e aprovou.",
      },
    },
    required: ["industria"],
  },
} as const;

const DICA =
  "Informe a indústria e os pares (duplicado → original), ou uma regra de sufixo.";

interface Par {
  de: string;
  para: string;
  de_id: number;
  para_id: number;
  pedidos: number;
}

export async function mesclarItens(
  input: {
    industria?: unknown;
    pares?: unknown;
    regra?: unknown;
    confirmar?: unknown;
  },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;
  if (
    tenantPodeEscrever(ctx.tenantSchema) &&
    process.env["IRIS_MESCLAR_ITENS_COM_PEDIDO_V2"] !== "true"
  )
    return { ...RECUSA_PEDIDO_V2 };

  const confirmar = input?.confirmar === true;
  if (confirmar) {
    const recusa = podeConfirmar(
      "excluir",
      ctx,
      "Mesclar itens (reescreve histórico de pedidos)",
    );
    if (recusa) return { ...recusa };
  }

  const ind = await resolverIndustria(input?.industria, ctx);
  if (!ind.ok) return { ...ind.resposta, dica: DICA };
  const forId = ind.industria.for_codigo;
  const conexao = db(ctx.request as never);

  /* Monta a lista de pares: explícitos, ou derivados de uma regra de sufixo. */
  let entrada: Array<{ de: string; para: string }> = [];
  if (Array.isArray(input?.pares) && input.pares.length) {
    entrada = (input.pares as Array<Record<string, unknown>>)
      .map((p) => ({
        de: String(p.de_codigo ?? p.de ?? "").trim(),
        para: String(p.para_codigo ?? p.para ?? "").trim(),
      }))
      .filter((p) => p.de && p.para);
  } else {
    const sufixo = normCod(
      (input?.regra as { remover_sufixo?: unknown } | undefined)
        ?.remover_sufixo,
    );
    if (sufixo) {
      const dups = await conexao.query<{ pro_codprod: string }>(
        `SELECT pro_codprod FROM cad_prod
          WHERE pro_industria = $1
            AND regexp_replace(upper(trim(pro_codprod)), '[^A-Z0-9]', '', 'g') LIKE '%' || $2`,
        [forId, sufixo] as never[],
      );
      entrada = dups.rows
        .map((d) => {
          const canon = normCod(d.pro_codprod);
          return {
            de: d.pro_codprod,
            para: canon.slice(0, canon.length - sufixo.length),
          };
        })
        .filter((p) => p.para);
    }
  }

  if (entrada.length === 0) {
    /* "Não pareio no chute" — a frase do V1. Duplicata parecida não é
       duplicata, e errar o par manda faturamento para o produto errado. */
    return {
      precisa: "pares",
      mensagem:
        "Me diga EXATAMENTE o que mesclar: os pares (duplicado → original) ou uma regra " +
        '(ex.: remover o sufixo "000"). Não pareio no chute — errar o par manda o ' +
        "faturamento de um produto para outro, e nada quebra para avisar.",
      dica: DICA,
    };
  }

  /* Resolve todos os códigos em UMA consulta — o V1 fazia 2 por par. */
  const todos = [
    ...new Set(entrada.flatMap((p) => [normCod(p.de), normCod(p.para)])),
  ];
  const achados = await conexao.query<{
    pro_id: number;
    pro_codprod: string;
    canon: string;
  }>(
    `SELECT pro_id, pro_codprod,
            regexp_replace(upper(trim(pro_codprod)), '[^A-Z0-9]', '', 'g') AS canon
       FROM cad_prod
      WHERE pro_industria = $1
        AND regexp_replace(upper(trim(pro_codprod)), '[^A-Z0-9]', '', 'g') = ANY($2::text[])`,
    [forId, todos] as never[],
  );
  const porCodigo = new Map(achados.rows.map((x) => [x.canon, x]));

  const pares: Par[] = [];
  const recusados: string[] = [];
  for (const p of entrada) {
    const de = porCodigo.get(normCod(p.de));
    if (!de) {
      recusados.push(`${p.de} — duplicado não encontrado no catálogo`);
      continue;
    }
    const para = porCodigo.get(normCod(p.para));
    if (!para) {
      /* Destino inexistente = RENOMEAR, não mesclar. Criar o código aqui seria
         a tool fazendo outra coisa do que foi pedida. */
      recusados.push(
        `${p.de} → ${p.para} — o código destino não existe; isso é renomear, não mesclar`,
      );
      continue;
    }
    if (Number(de.pro_id) === Number(para.pro_id)) {
      recusados.push(`${p.de} — origem e destino são o mesmo item`);
      continue;
    }
    pares.push({
      de: de.pro_codprod,
      para: para.pro_codprod,
      de_id: Number(de.pro_id),
      para_id: Number(para.pro_id),
      pedidos: 0,
    });
  }

  if (pares.length === 0) {
    return {
      erro: "sem_pares_validos",
      industria: ind.industria.nome,
      recusados,
      mensagem: `Nenhum par válido para mesclar. ${recusados.slice(0, 6).join("; ")}.`,
    };
  }

  /* Quantas linhas de pedido cada duplicado carrega — é o tamanho do estrago
     se o par estiver errado, e por isso vem na prévia. */
  const cont = await conexao.query<{ ite_idproduto: number; n: number }>(
    `SELECT ite_idproduto, COUNT(*)::int AS n
       FROM itens_ped
      WHERE ite_idproduto = ANY($1::int[])
      GROUP BY ite_idproduto`,
    [pares.map((p) => p.de_id)] as never[],
  );
  const linhasPorId = new Map(
    cont.rows.map((x) => [Number(x.ite_idproduto), Number(x.n)]),
  );
  for (const p of pares) p.pedidos = linhasPorId.get(p.de_id) ?? 0;

  const totalLinhas = pares.reduce((s, p) => s + p.pedidos, 0);

  const corpo = {
    industria: ind.industria.nome,
    pares_validos: pares.length,
    linhas_de_pedido_movidas: totalLinhas,
    /* 🔴 O que morde: histórico reescrito e cadastro apagado, sem volta. */
    atencao_irreversivel: {
      aviso:
        `Mesclar re-aponta ${totalLinhas} linha(s) de pedido e APAGA ${pares.length} ` +
        `cadastro(s) duplicado(s). Não há desfazer: se o par estiver errado, o ` +
        `faturamento de um produto vai para outro e nada quebra para avisar. ` +
        `Confira par a par antes de confirmar.`,
    },
    pares: pares.map((p) => ({
      duplicado_apagado: p.de,
      original_mantido: p.para,
      linhas_movidas: p.pedidos,
    })),
    ...(recusados.length ? { recusados } : {}),
  };

  const retida = exigirPreviaVista({
    ferramenta: "mesclar_itens",
    ctx,
    confirmar,
    efeito: {
      forId,
      pares: pares
        .map((p) => [p.de_id, p.para_id, p.de, p.para, p.pedidos] as const)
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    },
    corpo,
    resumo:
      `${pares.length} duplicado(s) da ${ind.industria.nome} seriam mesclados, movendo ` +
      `${totalLinhas} linha(s) de pedido — e isso NÃO tem desfazer.`,
  });
  if (retida) return retida;

  const resultado = await conexao.transaction(async (cx) => {
    let movidas = 0;
    for (const p of pares) {
      /* Grava o código NOVO junto com o id — `ite_produto` é texto e fica
         órfão se só o id mudar. Foi assim no V1, e é o certo. */
      const up = await cx.query(
        `UPDATE itens_ped SET ite_idproduto = $1, ite_produto = $2 WHERE ite_idproduto = $3`,
        [p.para_id, p.para, p.de_id],
      );
      movidas += up.rowCount ?? 0;
      await cx.query(`DELETE FROM cad_tabelaspre WHERE itab_idprod = $1`, [
        p.de_id,
      ]);
      await cx.query(`DELETE FROM cad_prod WHERE pro_id = $1`, [p.de_id]);
    }
    return movidas;
  });

  return {
    ...corpo,
    previa: false,
    confirmado: true,
    mesclados: pares.length,
    linhas_reapontadas: resultado,
    mensagem:
      `Pronto — ${pares.length} duplicado(s) mesclado(s) na ${ind.industria.nome}, ` +
      `${resultado} linha(s) de pedido re-apontadas. O faturamento desses itens agora ` +
      `aparece junto, num código só.`,
  };
}
