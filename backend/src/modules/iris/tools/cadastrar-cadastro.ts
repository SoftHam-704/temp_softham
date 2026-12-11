/**
 * cadastrar_cadastro — a IRIS cadastra cliente ou indústria a partir do CNPJ.
 *
 * ── Portada do V1 sob a lei da escrita (2026-08-28) ───────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/cadastrar-cadastro.ts`.
 * É a de menor risco das que gravam — CRIAR não destrói nada, e por isso é
 * nível OPERADOR na régua da `leiDaEscrita.ts`. Errar aqui se desfaz apagando.
 *
 * ── O fluxo, e por que ele PERGUNTA em vez de errar ───────────────────────
 * Cada etapa que falta vira uma pergunta, não um chute:
 *   1. tipo (cliente | indústria) — sem isso não há tabela de destino;
 *   2. CNPJ — sem isso não há o que buscar;
 *   3. consulta na Receita (BrasilAPI → ReceitaWS, `shared/cnpj.ts`);
 *   4. **dedup por CNPJ** — não duplica quem já está lá;
 *   5. nome reduzido — a IRIS mostra o que achou e PEDE, porque é o nome que
 *      circula em pedido e grade, e a Receita não sabe qual o REP usa;
 *   6. prévia → confirmação.
 *
 * A regra da casa (CLAUDE.md, "CNPJ é o PRIMEIRO campo, com pesquisa na
 * Receita") vale aqui do mesmo jeito que na ficha: o CNPJ puxa o resto.
 *
 * ── O que o V2 NÃO tem, e é dito em vez de inventado ──────────────────────
 * O `CnpjInfo` do V2 (`shared/cnpj.ts:43`) traz razão, fantasia, endereço,
 * município, UF, CEP e e-mail — mas **não traz telefone nem situação
 * cadastral**, que o V1 tinha. Então o cadastro nasce sem telefone e a prévia
 * diz isso: é o campo que o REP precisa completar para poder ligar. Fingir que
 * veio, ou deixar em branco calado, seria pior.
 */
import { db } from "../../../shared/db";
import { consultarCnpj } from "../../../shared/cnpj";
import { exigirPreviaVista } from "./confirmacaoComPrevia";
import { podeConfirmar } from "./leiDaEscrita";
import { checkContext, ToolContext } from "./ctx";
import { recorteDeCarteira } from "./_carteira-propria";

export const CADASTRAR_CADASTRO_TOOL = {
  name: "cadastrar_cadastro",
  description:
    "Cadastra um CLIENTE ou uma INDÚSTRIA a partir do CNPJ — busca os dados na Receita e " +
    "preenche razão social, endereço e cidade. Use para 'cadastra esse cliente', 'inclui a " +
    "indústria X'. Precisa do tipo, do CNPJ e do nome reduzido; peça ao REP o que faltar. " +
    "SEMPRE mostre a prévia antes: sem confirmar=true nada é gravado.",
  input_schema: {
    type: "object",
    properties: {
      tipo: {
        type: "string",
        enum: ["cliente", "industria"],
        description: "Onde cadastrar. Sem isso não há tabela de destino.",
      },
      cnpj: {
        type: "string",
        description: "CNPJ (14 dígitos, com ou sem máscara).",
      },
      nome_reduzido: {
        type: "string",
        description:
          "O nome curto que circula em pedidos e grades (máx. 15 no caso de indústria). " +
          "A Receita não sabe qual o REP usa — pergunte a ele.",
      },
      confirmar: {
        type: "boolean",
        description:
          "Padrão FALSE. Só true depois que o REP viu a prévia e disse que pode.",
      },
    },
    required: ["tipo"],
  },
} as const;

const DICA = "Preciso do tipo (cliente/industria), do CNPJ e do nome reduzido.";
const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** O REP fala de vários jeitos; a tool entende todos e grava num só lugar. */
function normalizarTipo(raw: unknown): "cliente" | "industria" | "" {
  const t = String(raw ?? "")
    .toLowerCase()
    .trim();
  if (["cliente", "clientes", "loja", "lojista", "comprador"].includes(t))
    return "cliente";
  if (
    [
      "industria",
      "indústria",
      "industrias",
      "indústrias",
      "fornecedor",
      "fornecedora",
      "representada",
      "fabrica",
      "fábrica",
      "marca",
    ].includes(t)
  )
    return "industria";
  return "";
}

/** `12345678000199` → `12.345.678/0001-99`. A ficha e a grade mostram assim. */
export function mascararCnpj(d: string): string {
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : d;
}

export async function cadastrarCadastro(
  input: {
    tipo?: unknown;
    cnpj?: unknown;
    nome_reduzido?: unknown;
    confirmar?: unknown;
  },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const tipo = normalizarTipo(input?.tipo);
  if (!tipo) {
    return {
      precisa: "tipo",
      mensagem: "Vou cadastrar um CLIENTE ou uma INDÚSTRIA?",
      dica: DICA,
    };
  }
  const ehCliente = tipo === "cliente";
  const rotulo = ehCliente ? "cliente" : "indústria";
  /* O artigo acompanha o gênero — "esse cliente" / "essa indústria". Texto
     que a IRIS lê em voz alta ao REP não pode escorregar no português. */
  const esse = ehCliente ? "esse" : "essa";

  const cnpj = soDigitos(input?.cnpj);
  if (cnpj.length !== 14) {
    return {
      precisa: "cnpj",
      tipo,
      mensagem: `Me passa o CNPJ ${ehCliente ? "do cliente" : "da indústria"} (14 dígitos) que eu busco os dados na Receita.`,
    };
  }

  const confirmar = input?.confirmar === true;
  if (confirmar) {
    const recusa = podeConfirmar("criar", ctx, `Cadastrar ${rotulo}`);
    if (recusa) return { ...recusa };
  }

  const conexao = db(ctx.request as never);

  /* DEDUP antes da Receita: se já existe, nem gasta a consulta externa. */
  /* D-40 (a) (F2.2b): com o recorte, o CNPJ de cliente já cadastrado em OUTRA carteira não devolve código nem nome
     (a tool não é oráculo de CNPJ). Só nesse caso a consulta traz o vendedor do cadastro. C1: com o CNPJ em duas carteiras,
     o da própria vem primeiro (ORDER BY); `cli_vendedor` NULL segue «outra carteira» (falha fechada). */
  const recortaCliente = ehCliente && recorteDeCarteira(ctx);
  const dup = await conexao.query<{
    cod: number;
    nomered: string | null;
    vendedor?: number | null;
  }>(
    ehCliente
      ? `SELECT cli_codigo AS cod, cli_nomred AS nomered${recortaCliente ? ", cli_vendedor AS vendedor" : ""}
           FROM clientes
          WHERE regexp_replace(COALESCE(cli_cnpj, ''), '[^0-9]', '', 'g') = $1${
            recortaCliente
              ? " ORDER BY COALESCE(cli_vendedor = $2, false) DESC, cli_codigo"
              : ""
          }
          LIMIT 1`
      : `SELECT for_codigo AS cod, for_nomered AS nomered
           FROM fornecedores
          WHERE regexp_replace(COALESCE(for_cgc, ''), '[^0-9]', '', 'g') = $1
          LIMIT 1`,
    (recortaCliente ? [cnpj, ctx.vendedorId] : [cnpj]) as never[],
  );
  if (
    dup.rows.length > 0 &&
    recortaCliente &&
    /* `cli_vendedor` nulo é «outra carteira» (Number(null) seria 0 e casaria com um vendedor de código 0). */
    (dup.rows[0].vendedor == null ||
      Number(dup.rows[0].vendedor) !== ctx.vendedorId)
  ) {
    return {
      ja_existe: true,
      tipo,
      mensagem: "Esse CNPJ já existe, em outra carteira. Não vou duplicar.",
    };
  }
  if (dup.rows.length > 0) {
    /* Duplicar cadastro é pior que não cadastrar: quebra histórico, divide
       faturamento entre dois códigos e some das estatísticas do jeito certo. */
    return {
      ja_existe: true,
      tipo,
      codigo: dup.rows[0].cod,
      nome: dup.rows[0].nomered,
      mensagem:
        `Esse CNPJ já está cadastrado como ${rotulo} — código ${dup.rows[0].cod} ` +
        `(${dup.rows[0].nomered ?? "sem nome reduzido"}). Não vou duplicar.`,
    };
  }

  const d = await consultarCnpj(cnpj);
  if (!d) {
    return {
      erro: "cnpj_nao_consultado",
      cnpj: mascararCnpj(cnpj),
      mensagem:
        "Não consegui consultar esse CNPJ na Receita agora (pode ser instabilidade do " +
        "serviço ou CNPJ inexistente). Confira o número, ou cadastre pela ficha se for urgente.",
    };
  }

  const nomeReduzido = String(input?.nome_reduzido ?? "").trim();
  if (!nomeReduzido) {
    /* Não inventa o nome curto. É ele que aparece em pedido, grade e na boca
       do REP — e a Receita não sabe qual ele usa. Mostra o que achou e pede. */
    const fantasia =
      d.nome_fantasia && d.nome_fantasia !== d.razao_social
        ? ` (${d.nome_fantasia})`
        : "";
    return {
      precisa: "nome_reduzido",
      tipo,
      cnpj: mascararCnpj(cnpj),
      dados: {
        razao_social: d.razao_social,
        fantasia: d.nome_fantasia,
        municipio: d.municipio,
        uf: d.uf,
      },
      mensagem:
        `Achei na Receita: ${d.razao_social}${fantasia} — ${d.municipio}/${d.uf}. ` +
        `Qual o nome reduzido que você quer usar para ${esse} ${rotulo}?` +
        (ehCliente ? "" : " (máximo 15 caracteres para indústria)"),
    };
  }

  const resumo = {
    nome_reduzido: nomeReduzido,
    razao_social: d.razao_social,
    fantasia: d.nome_fantasia,
    cnpj: mascararCnpj(cnpj),
    endereco: [d.logradouro, d.numero].filter(Boolean).join(", ") || null,
    bairro: d.bairro,
    cep: d.cep,
    municipio: d.municipio,
    uf: d.uf,
    email: d.email,
  };

  /* ⚠️ O que NÃO vem, dito em voz alta. A consulta do V2 não traz telefone —
     e telefone é o que o REP usa para ligar. Melhor ele saber que precisa
     completar do que descobrir na hora da visita. */
  const faltando = [
    "telefone (a consulta de CNPJ do V2 não traz)",
    ...(d.email ? [] : ["e-mail"]),
    ...(d.cep ? [] : ["CEP"]),
  ];

  const retida = exigirPreviaVista({
    ferramenta: "cadastrar_cadastro",
    ctx,
    confirmar,
    efeito: { tipo, cnpj, resumo },
    corpo: {
      tipo,
      resumo,
      completar_depois: faltando,
      aviso:
        `Vou cadastrar sem ${faltando.join(", ")} — dá para completar na ficha ` +
        `depois, e o telefone vale a pena preencher logo.`,
    },
    resumo: `${rotulo === "cliente" ? "Cliente" : "Indústria"} "${nomeReduzido}" (${d.razao_social}, ${d.municipio}/${d.uf}) seria cadastrada.`,
  });
  if (retida) return retida;

  /* ── GRAVA ─────────────────────────────────────────────────────────────
     A cidade é resolvida best-effort pelo nome + UF na tabela global. Se não
     achar, grava o nome em texto: cadastro com cidade em texto é melhor que
     cadastro que falhou por causa de um join. */
  let idCidade: number | null = null;
  if (d.municipio && d.uf) {
    try {
      const c = await conexao.query<{ cid_codigo: number }>(
        `SELECT cid_codigo FROM public.cidades
          WHERE upper(cid_nome) = upper($1) AND upper(cid_uf) = upper($2) LIMIT 1`,
        [d.municipio, d.uf] as never[],
      );
      idCidade = c.rows[0]?.cid_codigo ?? null;
    } catch {
      /* cidade não resolvida — segue com nome/UF em texto */
    }
  }

  const cnpjFmt = mascararCnpj(cnpj);

  if (ehCliente) {
    const r = await conexao.query<{ cli_codigo: number }>(
      `INSERT INTO clientes (
         cli_nome, cli_fantasia, cli_nomred, cli_cnpj,
         cli_endereco, cli_endnum, cli_bairro, cli_cep,
         cli_idcidade, cli_cidade, cli_uf, cli_email,
         cli_tipopes, cli_datacad
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'A',NOW())
       RETURNING cli_codigo`,
      [
        d.razao_social,
        d.nome_fantasia,
        nomeReduzido,
        cnpjFmt,
        d.logradouro,
        d.numero,
        d.bairro,
        d.cep,
        idCidade,
        d.municipio,
        d.uf,
        d.email,
      ] as never[],
    );
    const codigo = r.rows[0].cli_codigo;
    return {
      previa: false,
      confirmado: true,
      cadastrado: true,
      tipo,
      codigo,
      nome_reduzido: nomeReduzido,
      completar_depois: faltando,
      mensagem:
        `Pronto — cliente ${nomeReduzido} cadastrado, código ${codigo} ` +
        `(${d.razao_social}, ${d.municipio}/${d.uf}). Falta o telefone: vale abrir a ficha e completar.`,
    };
  }

  const r = await conexao.query<{ for_codigo: number }>(
    `INSERT INTO fornecedores (
       for_nome, for_nomered, for_cgc,
       for_email, for_endereco, for_bairro,
       for_cidade, for_uf, for_cep, for_tipo2
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'A')
     RETURNING for_codigo`,
    [
      d.razao_social,
      nomeReduzido.slice(0, 15),
      cnpjFmt,
      d.email,
      d.logradouro,
      d.bairro,
      d.municipio,
      d.uf,
      d.cep,
    ] as never[],
  );
  const codigo = r.rows[0].for_codigo;
  return {
    previa: false,
    confirmado: true,
    cadastrado: true,
    tipo,
    codigo,
    nome_reduzido: nomeReduzido.slice(0, 15),
    completar_depois: faltando,
    mensagem:
      `Pronto — indústria ${nomeReduzido.slice(0, 15)} cadastrada, código ${codigo} ` +
      `(${d.razao_social}, ${d.municipio}/${d.uf}). Falta o telefone e a política comercial ` +
      `(frete, pedido mínimo, cascata de descontos) — isso é na ficha.`,
  };
}
