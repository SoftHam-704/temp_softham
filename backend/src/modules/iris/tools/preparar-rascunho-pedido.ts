/**
 * preparar_rascunho_pedido — GATED (F11, S-23): a IRIS PREPARA um pedido; quem GRAVA é o REP.
 *
 * ── O que o V1 descartava (`corpus/referencia/prep-pedido-v1-layout.md` §0.6 e §6.2) ─────────────────────────────
 * O botão «Criar Pedido com N produtos» do painel da IRIS no V1 abria o pedido SÓ com a indústria: cliente, itens e
 * quantidades marcados eram jogados fora. Aqui a IRIS leva cliente, indústria, itens COM CÓDIGO e quantidades.
 *
 * ── As duas fases (lei da escrita, `leiDaEscrita.ts`) ─────────────────────────────────────────────────────────────
 *   1. sem `confirmar: true` → PRÉVIA: cliente, indústria, tabela, itens com código e quantidade, o preço que o MOTOR
 *      dá hoje (com o motivo), o que fica DE FORA e por quê, e um `previa_id` (o resumo do que foi mostrado);
 *   2. `confirmar: true` + o MESMO `previa_id` → cria um RASCUNHO pelo serviço de rascunhos (D-22, `salvarRascunho`):
 *      sem número, fora de `pedidos`, sem evento, sem situação. **Nunca cria pedido, nunca muda situação.** Ato = CRIAR
 *      (operador). Se o que a prévia mostrou mudou (preço, item, tabela), a confirmação NÃO grava: devolve a prévia nova.
 *
 * O REP abre o rascunho na janela de Pedidos («Novo pedido» → «Há um rascunho de … Recuperar ou descartar?»), revisa e
 * GRAVA ele mesmo; a janela recalcula pelo servidor na hora.
 *
 * ── Origem dos itens ──────────────────────────────────────────────────────────────────────────────────────────────
 *   - «Recomprar»: os itens e quantidades do ÚLTIMO pedido de venda (`P`/`F`) do cliente que o usuário enxerga.
 *   - «Expandir Mix» (Onda 2, 2.4): produtos da indústria que o cliente ainda não compra e que a CARTEIRA compra
 *     (`pedido.expandirMix.ts`, a regra do V1 corrigida), cada um com o motivo medido e a quantidade sugerida. Exige a
 *     indústria (a sugestão é por indústria). Mesma fronteira: prévia → confirmação em turno posterior → só RASCUNHO.
 *
 * Só no tenant de ESCRITA (`exigirTenantDeEscrita`: schema de ensaio) — nas duas fases: prévia de algo que não pode ser
 * confirmado seria promessa vazia. Escrita nunca pelo pool `iris_ro`: o serviço usa `db(req)` com o escopo do JWT.
 */
import { createHash } from "node:crypto";
import type { Request } from "express";
import { pedidoAutoriaClause } from "../../../shared/carteira";
import { pedidoTemItensSQL } from "../../../shared/pedidoComItens";
import type { LeitorSql } from "../../../shared/scope";
import { COLUNAS_DESCONTO_CABECALHO } from "../../orders/pedido.regras";
import {
  calcularPrevia,
  defaultsDoCliente,
  type PreviaPedido,
} from "../../orders/pedido.leitura";
import {
  emTransacao,
  exigirTenantDeEscrita,
  salvarRascunho,
} from "../../orders/pedido.service";
import { ErroPedido } from "../../orders/pedido.tipos";
import { expandirMix } from "../../orders/pedido.expandirMix";
import { mascararCnpj } from "./cadastrar-cadastro";
import {
  abrirPedidoV2,
  codigoOpcional,
  escopoNaConexao,
  quantidadeLegivel,
  quandoBR,
  RESPOSTA_INDISPONIVEL,
  reais,
  respostaDoErroDePedido,
  telaDePedidosPermite,
} from "./_pedido-v2";
import { marcarPrevia, podeConfirmar } from "./leiDaEscrita";
import { ToolContext } from "./ctx";
import {
  previaVistaEmTurnoAnterior,
  registrarPreviaEmitida,
} from "./previaDeTurnoAnterior";

export const PREPARAR_RASCUNHO_PEDIDO_TOOL = {
  name: "preparar_rascunho_pedido",
  description:
    "Prepara um RASCUNHO de pedido para o REP revisar e gravar na janela de Pedidos — nunca grava pedido. " +
    "Origem 'recomprar': os itens e quantidades do último pedido de venda do cliente, com o preço de hoje. " +
    "Origem 'expandir_mix' (exige industria_id): produtos que o cliente ainda não compra e que a carteira compra, com o motivo medido. " +
    "SEMPRE mostre a prévia antes: sem confirmar=true nada é criado. Para confirmar, repita a chamada com " +
    "confirmar=true e o MESMO previa_id da prévia, e só depois que o REP disse que pode.",
  input_schema: {
    type: "object",
    properties: {
      cliente_id: {
        type: "integer",
        description: "Código do cliente da carteira.",
      },
      industria_id: {
        type: "integer",
        description:
          "Código da indústria. Sem ele, vale a indústria do último pedido do cliente.",
      },
      origem: {
        type: "string",
        enum: ["recomprar", "expandir_mix"],
        description: "De onde vêm os itens. Padrão: recomprar.",
      },
      previa_id: {
        type: "string",
        description:
          "O previa_id devolvido pela prévia (obrigatório para confirmar).",
      },
      confirmar: {
        type: "boolean",
        description:
          "Padrão FALSE. Só true depois que o REP viu a prévia e disse que pode.",
      },
    },
    required: ["cliente_id"],
  },
} as const;

const DICA =
  "Informe o cliente (código da carteira) e, se quiser, a indústria. A origem padrão é recomprar.";

/** Quantos pedidos de venda recentes do cliente a tool olha para achar o último visível (indústria fora do escopo pula). */
const PEDIDOS_OLHADOS = 20;

interface UltimoPedido {
  pedido: string;
  industria: number;
  data: string | null;
  tabela: string | null;
}

interface Cliente {
  nome: string;
  cnpj: string | null;
  cidade: string;
  ativo: boolean;
}

/** `"10.5"` → `"10,50"` (o formato que a janela guarda no D1..D9 do rascunho, `fmtDecimalTexto`). */
export function percentualDoRascunho(t: string | null | undefined): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t ?? "0").trim());
  if (!m) return "0,00";
  const milhar = m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${m[1]}${milhar},${(m[3] ?? "").padEnd(2, "0")}`;
}

/** Id do rascunho DERIVADO da prévia confirmada: confirmar duas vezes a mesma prévia devolve o MESMO rascunho (C-13). */
export function idDoRascunhoDaPrevia(userId: number, previaId: string): string {
  const h = createHash("sha256")
    .update(`iris-f11|${userId}|${previaId}`)
    .digest("hex");
  const variante = ((Number.parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** O último pedido de VENDA (P/F) do cliente que o usuário enxerga, os itens dele e o cadastro do cliente. */
async function lerUltimoPedido(
  req: Request,
  cliente: number,
  industria: number | null,
): Promise<{
  cliente: Cliente | null;
  ultimo: UltimoPedido | null;
  itens: { produto: string; quantidade: string }[];
  industriaNome: string | null;
  industriaAtiva: boolean;
}> {
  return emTransacao(req, async (cx) => {
    await cx.query("SET TRANSACTION READ ONLY");
    const leitor = cx as unknown as LeitorSql;
    const { escopo, industriaVisivel } = await escopoNaConexao(req, leitor);
    const cli = (
      await cx.query(
        `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), cli_nome) AS nome, cli_cnpj AS cnpj,
                concat_ws(' / ', NULLIF(btrim(cli_cidade), ''), NULLIF(btrim(cli_uf), '')) AS cidade,
                (COALESCE(cli_tipopes, 'A') = 'A') AS ativo
           FROM clientes WHERE cli_codigo = $1`,
        [cliente],
      )
    ).rows[0] as Cliente | undefined;
    const params: unknown[] = [cliente, industria, PEDIDOS_OLHADOS];
    const autoria = await pedidoAutoriaClause(req, params, "p", {
      escopo,
      leitor,
    });
    const r = await cx.query(
      `SELECT p.ped_pedido AS pedido, p.ped_industria::int AS industria, p.ped_data::text AS data,
              NULLIF(btrim(p.ped_tabela), '') AS tabela
         FROM pedidos p
        WHERE p.ped_cliente = $1 AND ($2::int IS NULL OR p.ped_industria = $2)
          AND p.ped_situacao IN ('P', 'F')
          AND ${pedidoTemItensSQL("p")}
          ${autoria}
        ORDER BY p.ped_data DESC NULLS LAST, p.ped_pedido DESC
        LIMIT $3`,
      params,
    );
    let ultimo: UltimoPedido | null = null;
    for (const l of r.rows as unknown as UltimoPedido[]) {
      if (await industriaVisivel(l.industria)) {
        ultimo = l;
        break;
      }
    }
    if (!ultimo)
      return {
        cliente: cli ?? null,
        ultimo: null,
        itens: [],
        industriaNome: null,
        industriaAtiva: true,
      };
    const itens = (
      await cx.query(
        `SELECT btrim(ite_produto) AS produto, ite_quant::numeric::text AS quantidade
           FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2
          ORDER BY ite_seq NULLS LAST, ite_lancto`,
        [ultimo.pedido, ultimo.industria],
      )
    ).rows as { produto: string; quantidade: string }[];
    const ind = (
      await cx.query(
        `SELECT COALESCE(NULLIF(btrim(for_nomered), ''), for_nome) AS nome, (COALESCE(for_tipo2, 'A') <> 'I') AS ativa
           FROM fornecedores WHERE for_codigo = $1`,
        [ultimo.industria],
      )
    ).rows[0] as { nome: string | null; ativa: boolean } | undefined;
    return {
      cliente: cli ?? null,
      ultimo,
      itens,
      industriaNome: ind?.nome ?? null,
      industriaAtiva: ind?.ativa !== false,
    };
  });
}

/** Mix: só o cadastro do cliente e da indústria (não há «último pedido»); `ultimo` leva só a indústria. */
async function lerBaseDoMix(
  req: Request,
  cliente: number,
  industria: number,
): Promise<{
  cliente: Cliente | null;
  ultimo: UltimoPedido | null;
  itens: { produto: string; quantidade: string }[];
  industriaNome: string | null;
  industriaAtiva: boolean;
}> {
  return emTransacao(req, async (cx) => {
    await cx.query("SET TRANSACTION READ ONLY");
    const cli = (
      await cx.query(
        `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), cli_nome) AS nome, cli_cnpj AS cnpj,
                concat_ws(' / ', NULLIF(btrim(cli_cidade), ''), NULLIF(btrim(cli_uf), '')) AS cidade,
                (COALESCE(cli_tipopes, 'A') = 'A') AS ativo
           FROM clientes WHERE cli_codigo = $1`,
        [cliente],
      )
    ).rows[0] as Cliente | undefined;
    const ind = (
      await cx.query(
        `SELECT COALESCE(NULLIF(btrim(for_nomered), ''), for_nome) AS nome, (COALESCE(for_tipo2, 'A') <> 'I') AS ativa
           FROM fornecedores WHERE for_codigo = $1`,
        [industria],
      )
    ).rows[0] as { nome: string | null; ativa: boolean } | undefined;
    return {
      cliente: cli ?? null,
      ultimo:
        cli && ind ? { pedido: "", industria, data: null, tabela: null } : null,
      itens: [],
      industriaNome: ind?.nome ?? null,
      industriaAtiva: ind?.ativa !== false,
    };
  });
}

/** O que fica DE FORA: item que o motor recusa (código + mensagem dele) ou quantidade que não serve para pedido. */
interface ForaDaProposta {
  codigo: string;
  motivo: string;
}

/**
 * Calcula a proposta pelo MOTOR (`calcularPrevia`, só leitura, mesmas checagens K1/K2 da gravação). Item que o motor
 * recusa sai com a mensagem DELE e a conta é refeita sem ele (no máximo 2 passadas: a 1ª já junta todos os recusados).
 */
async function calcularProposta(
  req: Request,
  corpo: Record<string, unknown>,
  itens: { produto: string; quantidade: string }[],
): Promise<{ previa: PreviaPedido | null; fora: ForaDaProposta[] }> {
  const fora: ForaDaProposta[] = [];
  let restantes = itens;
  for (let passada = 0; passada < 2; passada++) {
    if (restantes.length === 0) return { previa: null, fora };
    try {
      const previa = await calcularPrevia(req, {
        ...corpo,
        itens: restantes.map((i) => ({
          produto: i.produto,
          quantidade: i.quantidade,
        })),
      } as never);
      return { previa, fora };
    } catch (e) {
      const ruins = e instanceof ErroPedido ? (e.extra.itens ?? []) : [];
      if (ruins.length === 0) throw e;
      const recusados = new Set<number>();
      for (const r of ruins) {
        if (r.indice === undefined) continue;
        recusados.add(r.indice);
        fora.push({
          codigo: restantes[r.indice]?.produto ?? r.produto ?? "",
          motivo: r.mensagem,
        });
      }
      if (recusados.size === 0) throw e;
      restantes = restantes.filter((_, n) => !recusados.has(n));
    }
  }
  throw new ErroPedido(
    "PROPOSTA_INSTAVEL",
    "Não consegui fechar a proposta: os itens mudaram durante o cálculo. Tente de novo.",
    409,
  );
}

export async function prepararRascunhoPedido(
  input: {
    cliente_id?: unknown;
    industria_id?: unknown;
    origem?: unknown;
    previa_id?: unknown;
    confirmar?: unknown;
  },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const aberto = await abrirPedidoV2(
    ctx,
    {
      tabelas: ["pedido_rascunho", "pedido_evento", "pedido_transmissao"],
      colunas: [
        ["pedido_rascunho", "rsc_origem"],
        ["itens_ped", "ite_motivo_preco"],
      ],
    },
    "ver",
    DICA,
  );
  if (!aberto.ok) return { ...aberto.resposta };
  const req = aberto.req;
  /* Tenant de escrita nas DUAS fases (a prévia promete uma confirmação que só existe aqui). */
  let userId: number;
  try {
    userId = exigirTenantDeEscrita(req).userId;
  } catch {
    return { ...RESPOSTA_INDISPONIVEL };
  }

  const cliente = codigoOpcional(input?.cliente_id);
  const industriaPedida = codigoOpcional(input?.industria_id);
  if (
    cliente === null ||
    cliente === "invalido" ||
    industriaPedida === "invalido"
  ) {
    return {
      erro: "parametro_invalido",
      mensagem: "Preciso do código do cliente (e, se quiser, o da indústria).",
      dica: DICA,
    };
  }
  const origem = input?.origem === undefined ? "recomprar" : input.origem;
  const ehMix = origem === "expandir_mix";
  if (ehMix && industriaPedida === null) {
    return {
      erro: "parametro_invalido",
      mensagem:
        "Para «Expandir Mix» preciso também do código da indústria (a sugestão é por indústria).",
      dica: DICA,
    };
  }
  if (origem !== "recomprar" && !ehMix) {
    return {
      erro: "parametro_invalido",
      mensagem: 'A origem deve ser "recomprar" ou "expandir_mix".',
      dica: DICA,
    };
  }

  /* A lei: só `true` literal confirma. Qualquer outra coisa é prévia. */
  const confirmar = input?.confirmar === true;
  if (confirmar) {
    const recusa = podeConfirmar("criar", ctx, "Criar rascunho de pedido");
    if (recusa) return { ...recusa };
    const tela = await telaDePedidosPermite(req, "incluir");
    if (tela !== "ok") {
      return {
        erro: tela === "negado" ? "sem_permissao" : "permissoes_indisponiveis",
        mensagem:
          tela === "negado"
            ? "Seu grupo de usuário não pode incluir pedidos, então eu não crio o rascunho."
            : "Não consegui conferir suas permissões agora. Tente de novo em instantes.",
        dica: "A prévia continua valendo: quem pode incluir pedidos cria o rascunho.",
      };
    }
  }

  try {
    /* Mix: o escopo (cliente na carteira, indústria permitida) é conferido ANTES de qualquer nome sair daqui. */
    if (ehMix) await defaultsDoCliente(req, cliente, industriaPedida);
    const base = ehMix
      ? await lerBaseDoMix(req, cliente, industriaPedida as number)
      : await lerUltimoPedido(req, cliente, industriaPedida);
    if (!base.cliente || !base.ultimo) {
      /* Cliente fora da carteira, inexistente ou sem venda visível: MESMA resposta (não denuncia quem existe). */
      return ehMix
        ? {
            erro: "cliente_ou_industria_nao_encontrados",
            mensagem:
              "Não achei este cliente (ou esta indústria) na sua carteira.",
            dica: "Confira o código do cliente e da indústria.",
          }
        : {
            erro: "sem_pedido_para_recomprar",
            mensagem:
              "Não achei um pedido de venda deste cliente na sua carteira para recomprar.",
            dica: "Confira o código do cliente (e a indústria). Cliente que nunca comprou não tem o que recomprar.",
          };
    }
    const u = base.ultimo;
    const padrao = await defaultsDoCliente(req, cliente, u.industria);
    const tabela = padrao.ped_tabela ?? u.tabela;
    if (!tabela) {
      return {
        precisa: "tabela",
        mensagem: ehMix
          ? "O cliente não tem tabela de preços cadastrada nesta indústria. Sem tabela não há preço."
          : "O cliente não tem tabela de preços cadastrada nesta indústria e o último pedido também não diz qual era. Sem tabela não há preço.",
        dica: "Peça ao REP para conferir a tabela do cliente na ficha (cliente × indústria).",
      };
    }
    const fora: ForaDaProposta[] = [];
    const candidatos: { produto: string; quantidade: string }[] = [];
    let mix: Awaited<ReturnType<typeof expandirMix>> | null = null;
    if (ehMix) {
      mix = await expandirMix(req, cliente, u.industria, tabela);
      for (const i of mix.itens)
        base.itens.push({
          produto: i.codigo,
          quantidade: i.quantidade.replace(",", "."),
        });
    }
    for (const i of base.itens) {
      const q = Number(i.quantidade);
      if (!i.produto || i.produto.length > 25) {
        fora.push({
          codigo: i.produto || "(sem código)",
          motivo: ehMix
            ? "item sem código válido"
            : "item sem código válido no pedido anterior",
        });
      } else if (!Number.isFinite(q) || q <= 0) {
        fora.push({
          codigo: i.produto,
          motivo: ehMix
            ? "quantidade zerada"
            : "quantidade zerada no pedido anterior",
        });
      } else {
        candidatos.push(i);
      }
    }
    const descontos: Record<string, string> = {};
    for (const col of COLUNAS_DESCONTO_CABECALHO)
      descontos[col] = padrao.descontos[col] ?? "0";
    const corpo = {
      ped_cliente: cliente,
      ped_industria: u.industria,
      ped_tabela: tabela,
      ...descontos,
    };
    const calc = await calcularProposta(req, corpo, candidatos);
    fora.push(...calc.fora);
    const previa = calc.previa;
    const itens = (previa?.itens ?? []).map((i) => ({
      codigo: i.produto,
      produto: i.nome,
      quantidade: quantidadeLegivel(i.quantidade),
      preco_liquido_unitario: reais(i.puniliq),
      total_liquido: reais(i.totliquido),
      motivo_do_preco: i.motivo,
      ...(mix
        ? {
            motivo_da_sugestao: mix.itens.find(
              (m) => m.codigo.toUpperCase() === i.produto.trim().toUpperCase(),
            )?.motivo,
          }
        : {}),
    }));
    /* O que o REP VIU: é isto que a confirmação tem de reencontrar igual (preço incluso). */
    const previaId = createHash("sha256")
      .update(
        JSON.stringify({
          origem: ehMix ? "expandir_mix" : "recomprar",
          cliente,
          industria: u.industria,
          tabela,
          descontos,
          itens: (previa?.itens ?? []).map((i) => [
            i.produto,
            i.quantidade,
            i.puniliq,
            i.totliquido,
          ]),
          fora: fora.map((f) => f.codigo),
        }),
      )
      .digest("hex")
      .slice(0, 16);

    const dados = {
      origem: ehMix ? "expandir_mix" : "recomprar",
      cliente: {
        codigo: cliente,
        nome: base.cliente.nome,
        cnpj:
          mascararCnpj(String(base.cliente.cnpj ?? "").replace(/\D/g, "")) ||
          null,
      },
      industria: { codigo: u.industria, nome: base.industriaNome },
      ...(mix
        ? {
            a_partir_da_carteira: {
              clientes_ativos_que_compram_desta_industria: mix.base,
              regra:
                "Produtos da tabela que o cliente nunca comprou e que clientes ativos da carteira compram (mais clientes primeiro).",
              truncado: mix.truncado,
            },
          }
        : { a_partir_do_pedido: { numero: u.pedido, data: quandoBR(u.data) } }),
      tabela,
      itens,
      fica_de_fora: fora,
      totais: previa
        ? {
            liquido: reais(previa.totais.liquido),
            com_ipi: reais(previa.totais.com_ipi),
          }
        : null,
      avisos: [
        ...(previa?.avisos ?? []).map((a) =>
          a.produto ? `${a.produto}: ${a.mensagem}` : a.mensagem,
        ),
        ...(base.cliente.ativo ? [] : ["O cliente está INATIVO no cadastro."]),
        ...(base.industriaAtiva
          ? []
          : ["A indústria está INATIVA no cadastro."]),
      ],
      previa_id: previaId,
      /* A PRÉVIA DESTACA O QUE MORDE: aqui nada é apagado; o que importa é o REP saber o que NÃO acontece. */
      o_que_acontece_ao_confirmar:
        "Cria um RASCUNHO de pedido (sem número; não é pedido; não vai à indústria). O REP abre em Pedidos → «Novo pedido» → «Recuperar», revisa e grava. O preço é recalculado na janela.",
    };

    if (itens.length === 0) {
      return {
        ...dados,
        previa: true,
        confirmado: false,
        mensagem: mix
          ? `Nenhum produto a sugerir: ${mix.vazio}`
          : "Nenhum item do último pedido pode ser recomprado hoje (veja fica_de_fora). Não há rascunho a criar.",
      };
    }

    if (!confirmar) {
      registrarPreviaEmitida(ctx.tenantSchema, userId, previaId, ctx.turnoId);
      return marcarPrevia(
        dados,
        `Rascunho de pedido para ${base.cliente.nome} na ${base.industriaNome ?? "indústria"}: ${itens.length} item(ns)` +
          (fora.length > 0 ? `, ${fora.length} de fora` : "") +
          ".",
      );
    }
    if (input?.previa_id !== previaId) {
      /* Confirmação de outra prévia (ou sem prévia): NADA é criado — o REP precisa ver o que mudou. */
      registrarPreviaEmitida(ctx.tenantSchema, userId, previaId, ctx.turnoId);
      return marcarPrevia(
        {
          ...dados,
          mudou_desde_a_previa: true,
        },
        "A proposta mudou desde a prévia que o REP viu (ou a confirmação veio sem o previa_id). Mostre esta prévia nova.",
      );
    }

    /* R-1: a prévia tem de ter sido mostrada num turno ANTERIOR — prévia e confirmação no mesmo turno = o modelo
       confirmou sozinho, sem o REP ver nem dizer «pode». Nada é criado; a prévia segue valendo para o próximo turno. */
    if (
      !previaVistaEmTurnoAnterior(
        ctx.tenantSchema,
        userId,
        previaId,
        ctx.turnoId,
      )
    ) {
      registrarPreviaEmitida(ctx.tenantSchema, userId, previaId, ctx.turnoId);
      return marcarPrevia(
        { ...dados, confirmacao_no_mesmo_turno: true },
        "A prévia ainda não foi mostrada ao REP em uma mensagem anterior. Mostre a prévia, espere o REP responder «pode» e só então confirme.",
      );
    }

    const n = (i: number) => `iris${i + 1}`;
    const conteudo = {
      v: 1,
      modo: "novo",
      reg: {
        id: "",
        situacao: "",
        industria: String(u.industria),
        industriaNome: base.industriaNome ?? String(u.industria),
        cliente: String(cliente),
        clienteNome: base.cliente.nome,
        clienteCnpj: dados.cliente.cnpj ?? "",
        clienteCidade: base.cliente.cidade ?? "",
        tabela,
        condpag: padrao.ped_condpag ?? "",
        tipofrete: padrao.ped_tipofrete,
        oc: "",
        comprador: padrao.ped_comprador ?? "",
        obs: "",
        data: "",
        pedindustria: "",
        transp: padrao.ped_transp ? String(padrao.ped_transp) : "",
        ...Object.fromEntries(
          COLUNAS_DESCONTO_CABECALHO.map((col, i) => [
            `d${i + 1}`,
            percentualDoRascunho(descontos[col]),
          ]),
        ),
        add: "",
        especial: "",
      },
      itens: (previa?.itens ?? []).map((i, k) => ({
        chave: n(k),
        produto: i.produto,
        nome: i.nome ?? undefined,
        quantidade: quantidadeLegivel(i.quantidade),
      })),
      removidos: [],
    };
    let rascunho;
    try {
      rascunho = await salvarRascunho(req, {
        tipo: "novo",
        conteudo,
        idNovo: idDoRascunhoDaPrevia(userId, previaId),
        origem: "iris",
      });
    } catch (e) {
      if (
        e instanceof ErroPedido &&
        (e.codigo === "RASCUNHO_ENCERRADO" || e.codigo === "RASCUNHO_ID_EM_USO")
      ) {
        return {
          previa: false,
          confirmado: false,
          rascunho_criado: false,
          mensagem:
            "O rascunho desta mesma prévia já foi gravado ou descartado na janela de Pedidos. Não criei outro.",
          dica: "Se o REP quiser um novo, ele abre «Novo pedido» e digita; ou peça uma prévia nova depois que algo mudar.",
        };
      }
      throw e;
    }
    return {
      previa: false,
      confirmado: true,
      rascunho_criado: true,
      rascunho_id: rascunho.id,
      cliente: dados.cliente,
      industria: dados.industria,
      itens: itens.length,
      mensagem:
        `Pronto — deixei um RASCUNHO de pedido para ${base.cliente.nome} na ${base.industriaNome ?? "indústria"} ` +
        `com ${itens.length} item(ns). Ainda NÃO é pedido: não tem número e não foi à indústria.`,
      como_abrir:
        "Na janela Pedidos, clique em «Novo pedido». Aparece «Há um rascunho de … Recuperar ou descartar?»: clique em Recuperar, revise e grave.",
    };
  } catch (e) {
    return { ...respostaDoErroDePedido(e) };
  }
}
