import { schemaAtual } from "../../config/tenant";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { colunaExiste } from "../../shared/catalogo";
import {
  carteiraClienteClause,
  clienteNaCarteira,
} from "../../shared/carteira";
import {
  ErroDeEntrada,
  inteiroPositivo,
  responderErroDeEntrada,
} from "../../shared/entrada";
import { criarInterruptorDeEscrita } from "../../shared/interruptorDeEscrita";
import {
  avaliarRitmo,
  baseDeApuracao,
  conferirDatas,
  dataSa,
  diasUteisEntre,
  janelaPadrao,
  JANELAS_HISTORICO,
  lerDinheiro,
  lerInteiro,
  lerPercentual,
  metaDoTipo,
  projetar,
  STATUS_CAMPANHA,
  TIPOS_CAMPANHA,
  type Projecao,
  type TipoCampanha,
} from "./campanhas.regras";
import {
  clientesDoEscopo,
  coberturaSellOut,
  realizadoDoTipo,
  sellIn,
  sellOut,
  type Consulta,
} from "./campanhas.apuracao";

/**
 * CAMPANHAS (Movimentações) — porte do V1 (`RepOne/backend/src/modules/campaigns`), tabela `campanhas_promocionais` do
 * tenant (2 linhas no clone em 30/11/2026). Rito (ver `corpus/referencia/modulo-campanhas.md`):
 *  R-1 ESCOPO: o V1 listava e editava TODAS as campanhas para qualquer usuário. Aqui a campanha segue a CARTEIRA do
 *      cliente (`cli_vendedor`): o REP vê e mexe só nas dos seus clientes; fora da carteira = 404.
 *  R-2 A META É DO SERVIDOR: simular e gravar recalculam a base e a meta no banco; o corpo nunca traz a meta em R$.
 *      (O V1 gravava o `simulation_data` do navegador; a campanha #2 do clone tem meta R$ 0,00 e 110.000 "unidades" num
 *      tipo CRESCIMENTO.) Nos tipos de quantidade a meta é digitada (inteira).
 *  R-3 PARÂMETROS CONGELADOS fora da SIMULAÇÃO: cliente, indústria, datas, crescimento e escopo só mudam em SIMULACAO
 *      (no V1 mudar o % depois de ativa deixava a meta velha). Para refazer: volte a situação para Simulação.
 *  R-4 ATIVAR exige meta > 0 (no V1 ativava com meta zero e a barra mostrava 0% para sempre).
 *  R-5 o realizado vem SÓ da apuração (pedidos/sell-out). O lançamento manual (`campanhas_tracking`, 0 linhas) não foi
 *      portado: eram duas verdades para o mesmo número.
 *  R-6 escrita atrás de `CAMPANHAS_ENABLED` + `CAMPANHAS_TENANTS_ESCRITA` (o espelho do V1 faz upsert por `cmp_codigo`).
 *  R-7 ESCOPO GRUPO (rede de lojas) depende de `cmp_escopo`/`cmp_rede`, que o `softhamdev` ainda NÃO tem (DDL pendente,
 *      `dados/ONDA3-CAMPANHAS-ESCOPO-APLICAR.sql`). Sem as colunas, toda campanha é FILIAL e pedir GRUPO = 409 honesto.
 */

export const campanhasEscrita = criarInterruptorDeEscrita("CAMPANHAS", {
  codigo: "CAMPANHAS_ESCRITA_DESLIGADA",
  mensagem:
    "Criar e alterar campanhas ainda não está liberado para a sua empresa. Você continua vendo as campanhas; nada foi gravado.",
});

const consulta = (req: Request): Consulta =>
  db(req).query as unknown as Consulta;

function falha(res: Response, rotulo: string, error: unknown): void {
  if (responderErroDeEntrada(res, error)) return;
  const m = error instanceof Error ? error.message : String(error);
  console.error(`❌ [CAMPANHAS] ${rotulo}:`, m);
  res
    .status(500)
    .json({ success: false, message: "Não foi possível concluir agora." });
}

const hojeISO = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** As colunas do escopo GRUPO existem nesta conexão? (sonda sem cache, como a do cofre SMTP) */
const temEscopo = async (req: Request): Promise<boolean> =>
  colunaExiste(db(req).query, "campanhas_promocionais", "cmp_escopo");

const colunasDeLeitura = (escopo: boolean): string => `
  c.cmp_codigo, c.cmp_descricao, c.cmp_tipo, c.cmp_status, c.cmp_base_apuracao,
  c.cmp_cliente_id, c.cmp_industria_id, c.cmp_promotor_id,
  c.cmp_periodo_base_ini::text AS cmp_periodo_base_ini, c.cmp_periodo_base_fim::text AS cmp_periodo_base_fim,
  c.cmp_campanha_ini::text AS cmp_campanha_ini, c.cmp_campanha_fim::text AS cmp_campanha_fim,
  c.cmp_base_dias_kpi, c.cmp_base_valor_total::text AS cmp_base_valor_total,
  c.cmp_base_qtd_total::text AS cmp_base_qtd_total,
  c.cmp_base_media_diaria_val::text AS cmp_base_media_diaria_val,
  c.cmp_perc_crescimento::text AS cmp_perc_crescimento,
  c.cmp_meta_valor_total::text AS cmp_meta_valor_total, c.cmp_meta_qtd_total::text AS cmp_meta_qtd_total,
  c.cmp_meta_diaria_val::text AS cmp_meta_diaria_val,
  c.cmp_verba_solicitada::text AS cmp_verba_solicitada,
  c.cmp_tipo_periodo, c.cmp_tema, c.cmp_setor, c.cmp_regiao, c.cmp_equipe_vendas,
  c.cmp_observacao, c.cmp_justificativa, c.cmp_premiacoes,
  c.cmp_data_criacao, c.cmp_data_atualizacao,
  ${escopo ? "c.cmp_escopo, c.cmp_rede" : "'FILIAL'::varchar AS cmp_escopo, NULL::varchar AS cmp_rede"},
  cli.cli_nomred AS cliente_nomred, cli.cli_nome AS cliente_nome, cli.cli_redeloja AS cliente_rede,
  f.for_nomered AS industria_nomered, f.for_nome AS industria_nome,
  v.ven_nome AS promotor_nome`;

/* O Pgpool balanceia SELECT para a réplica: a lista e a ficha relidas logo depois de gravar vão ao primário (senão a
   campanha recém-salva podia voltar velha — o mesmo achado das Despesas). */
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

const JUNCOES = `FROM campanhas_promocionais c
  LEFT JOIN clientes cli ON cli.cli_codigo = c.cmp_cliente_id
  LEFT JOIN fornecedores f ON f.for_codigo = c.cmp_industria_id
  LEFT JOIN vendedores v ON v.ven_codigo = c.cmp_promotor_id`;

/** Pedido de escopo GRUPO num banco sem `cmp_escopo`/`cmp_rede` (R-7): 409 honesto, nunca 500 nem gravação calada. */
class EscopoIndisponivel extends Error {
  constructor() {
    super(
      "Campanha por rede de lojas ainda não está disponível neste banco (falta a atualização do dia da virada). Use Filial.",
    );
  }
}
function ESCOPO_INDISPONIVEL(res: Response, e: unknown): boolean {
  if (!(e instanceof EscopoIndisponivel)) return false;
  res.status(409).json({
    success: false,
    code: "ESCOPO_GRUPO_INDISPONIVEL",
    message: e.message,
  });
  return true;
}

/** GET /campanhas/escrita */
export function escritaHandler(_req: Request, res: Response): void {
  res.json({
    success: true,
    data: { liberada: campanhasEscrita.podeEscrever(schemaAtual()) },
  });
}

/** GET /campanhas/opcoes — tipos, situações, janelas e se o escopo GRUPO existe neste banco. */
export async function opcoesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    res.json({
      success: true,
      data: {
        tipos: TIPOS_CAMPANHA,
        status: STATUS_CAMPANHA,
        janelas: Object.keys(JANELAS_HISTORICO),
        escopoGrupo: await temEscopo(req),
      },
    });
  } catch (e) {
    falha(res, "opcoes", e);
  }
}

/** GET /campanhas?busca=&status=&tipo= — só campanhas de clientes da carteira de quem pede. */
export async function listarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const params: unknown[] = [];
    let where = await carteiraClienteClause(req, params, "cli.cli_vendedor");
    const busca = String(req.query["busca"] ?? "").trim();
    if (busca !== "") {
      params.push(`%${busca}%`);
      const n = params.length;
      where += ` AND (c.cmp_descricao ILIKE $${n} OR cli.cli_nomred ILIKE $${n} OR cli.cli_nome ILIKE $${n}
                     OR f.for_nomered ILIKE $${n} OR f.for_nome ILIKE $${n})`;
    }
    for (const [k, lista] of [
      ["status", STATUS_CAMPANHA],
      ["tipo", TIPOS_CAMPANHA],
    ] as const) {
      const v = String(req.query[k] ?? "").trim();
      if (v === "" || v === "todos") continue;
      if (!(lista as readonly string[]).includes(v))
        throw new ErroDeEntrada(`Filtro "${k}" inválido.`);
      params.push(v);
      where += ` AND c.cmp_${k} = $${params.length}`;
    }
    const r = await db(req).query(
      `${PRIMARIO}SELECT ${colunasDeLeitura(await temEscopo(req))} ${JUNCOES}
        WHERE TRUE ${where}
        ORDER BY c.cmp_codigo DESC LIMIT 2000`,
      params,
    );
    res.json({ success: true, data: r.rows, total: r.rows.length });
  } catch (e) {
    falha(res, "lista", e);
  }
}

async function campanhaNoEscopo(
  req: Request,
  id: number,
): Promise<Record<string, unknown> | null> {
  const params: unknown[] = [id];
  const where = await carteiraClienteClause(req, params, "cli.cli_vendedor");
  const r = await db(req).query(
    `${PRIMARIO}SELECT ${colunasDeLeitura(await temEscopo(req))} ${JUNCOES}
      WHERE c.cmp_codigo = $1 ${where}`,
    params,
  );
  return r.rows[0] ?? null;
}

const naoEncontrada = (res: Response): void => {
  res.status(404).json({ success: false, message: "Campanha não encontrada." });
};

/** GET /campanhas/:id */
export async function porIdHandler(req: Request, res: Response): Promise<void> {
  try {
    const c = await campanhaNoEscopo(
      req,
      inteiroPositivo(req.params["id"], "campanha"),
    );
    if (!c) return naoEncontrada(res);
    res.json({ success: true, data: c });
  } catch (e) {
    falha(res, "por id", e);
  }
}

/** GET /campanhas/cobertura-sellout?cliente=&industria= */
export async function coberturaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cli = inteiroPositivo(req.query["cliente"], "cliente");
    const ind = inteiroPositivo(req.query["industria"], "industria");
    if (!(await clienteNaCarteira(req, cli))) {
      res
        .status(404)
        .json({ success: false, message: "Cliente não encontrado." });
      return;
    }
    res.json({
      success: true,
      data: await coberturaSellOut(consulta(req), cli, ind),
    });
  } catch (e) {
    falha(res, "cobertura", e);
  }
}

/* ============================== parâmetros e simulação ============================== */

interface Parametros {
  cliente: number;
  industria: number;
  tipo: TipoCampanha;
  baseIni: string;
  baseFim: string;
  campIni: string;
  campFim: string;
  crescimento: number;
  tipoPeriodo: string;
  escopo: "FILIAL" | "GRUPO";
  rede: string | null;
}

/** Lê os parâmetros que DETERMINAM a meta (corpo por cima do registro atual, quando há). Valida datas e o escopo. */
async function lerParametros(
  req: Request,
  corpo: Record<string, unknown>,
  atual: Record<string, unknown> | null,
): Promise<Parametros> {
  const v = (k: string): unknown =>
    corpo[k] !== undefined && corpo[k] !== "" ? corpo[k] : atual?.[k];
  const cliente = inteiroPositivo(v("cmp_cliente_id"), "cliente");
  const industria = inteiroPositivo(v("cmp_industria_id"), "indústria");
  const tipo = String(v("cmp_tipo") ?? "CRESCIMENTO");
  if (!(TIPOS_CAMPANHA as readonly string[]).includes(tipo))
    throw new ErroDeEntrada("Tipo de campanha inválido.");
  const tipoPeriodo = String(v("cmp_tipo_periodo") ?? "TRIMESTRAL");
  if (!(tipoPeriodo in JANELAS_HISTORICO))
    throw new ErroDeEntrada("Janela de histórico inválida.");
  let baseIni = v("cmp_periodo_base_ini") as string | undefined;
  let baseFim = v("cmp_periodo_base_fim") as string | undefined;
  const campIni = v("cmp_campanha_ini");
  const campFim = v("cmp_campanha_fim");
  if (!baseIni && !baseFim) {
    const j = janelaPadrao(tipoPeriodo, hojeISO());
    baseIni = j.ini;
    baseFim = j.fim;
  }
  const prob = conferirDatas([
    { rotulo: "do histórico", ini: baseIni, fim: baseFim },
    { rotulo: "da campanha", ini: campIni, fim: campFim },
  ]);
  if (prob) throw new ErroDeEntrada(prob);
  if (!campIni || !campFim)
    throw new ErroDeEntrada("Informe o início e o término da campanha.");
  const crescimento = lerPercentual(
    v("cmp_perc_crescimento") ?? 0,
    "Crescimento",
  );

  if (!(await clienteNaCarteira(req, cliente)))
    throw new ErroDeEntrada("Cliente não encontrado na sua carteira.");
  const ind = await db(req).query(
    "SELECT 1 FROM fornecedores WHERE for_codigo = $1",
    [industria],
  );
  if (!ind.rowCount) throw new ErroDeEntrada("Indústria não encontrada.");

  const escopoPedido = String(v("cmp_escopo") ?? "FILIAL");
  let escopo: "FILIAL" | "GRUPO" =
    escopoPedido === "GRUPO" ? "GRUPO" : "FILIAL";
  let rede: string | null = null;
  if (escopo === "GRUPO") {
    if (!(await temEscopo(req))) {
      throw new EscopoIndisponivel();
    }
    // GRUPO CONGELA a rede do cliente na criação (renomear a rede depois não muda a apuração) — regra do V1
    const r = await db(req).query<{ cli_redeloja: string | null }>(
      "SELECT cli_redeloja FROM clientes WHERE cli_codigo = $1",
      [cliente],
    );
    rede =
      (atual?.["cmp_rede"] as string | null) ??
      (r.rows[0]?.cli_redeloja ?? "").trim() ??
      null;
    if (!rede) escopo = "FILIAL";
  }
  return {
    cliente,
    industria,
    tipo: tipo as TipoCampanha,
    baseIni: dataSa(baseIni)!,
    baseFim: dataSa(baseFim)!,
    campIni: dataSa(campIni)!,
    campFim: dataSa(campFim)!,
    crescimento,
    tipoPeriodo,
    escopo,
    rede: escopo === "GRUPO" ? rede : null,
  };
}

async function simular(req: Request, p: Parametros): Promise<Projecao> {
  const q = consulta(req);
  const clis = await clientesDoEscopo(q, p.escopo, p.cliente, p.rede);
  const b = await sellIn(q, clis, p.industria, p.baseIni, p.baseFim);
  return projetar(
    { dias: diasUteisEntre(p.baseIni, p.baseFim), valor: b.valor, qtd: b.qtd },
    diasUteisEntre(p.campIni, p.campFim),
    p.crescimento,
  );
}

/** POST /campanhas/simular — só LÊ (por isso `ver` na permissão): a base e a meta, calculadas no banco. */
export async function simularHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const p = await lerParametros(req, req.body ?? {}, null);
    const sim = await simular(req, p);
    res.json({
      success: true,
      alertas: sim.alertas,
      data: {
        ...sim,
        periodoBase: { ini: p.baseIni, fim: p.baseFim },
        escopo: p.escopo,
        rede: p.rede,
      },
    });
  } catch (e) {
    if (ESCOPO_INDISPONIVEL(res, e)) return;
    falha(res, "simular", e);
  }
}

/* ================================ escrita ================================ */

function escritaLiberada(res: Response): boolean {
  if (campanhasEscrita.podeEscrever(schemaAtual())) return true;
  res.status(403).json({
    success: false,
    code: campanhasEscrita.desligada.codigo,
    message: campanhasEscrita.desligada.mensagem,
  });
  return false;
}

const TEXTOS: [string, number | null][] = [
  ["cmp_descricao", 150],
  ["cmp_tema", 200],
  ["cmp_setor", 100],
  ["cmp_regiao", 100],
  ["cmp_observacao", null],
  ["cmp_justificativa", null],
  ["cmp_premiacoes", null],
];

/** Campos que NÃO mexem na meta (descrição, textos, verba, promotor, equipe, situação). Em branco preserva. */
async function lerComplementos(
  req: Request,
  corpo: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const veio = (k: string): boolean =>
    corpo[k] !== undefined && corpo[k] !== null && corpo[k] !== "";
  for (const [k, max] of TEXTOS) {
    if (corpo[k] === null && k !== "cmp_descricao") out[k] = null;
    else if (veio(k)) {
      const t = String(corpo[k]).trim();
      if (max !== null && t.length > max)
        throw new ErroDeEntrada(`Texto longo demais (máx. ${max} caracteres).`);
      out[k] = t;
    }
  }
  if (veio("cmp_verba_solicitada"))
    out["cmp_verba_solicitada"] = lerDinheiro(
      corpo["cmp_verba_solicitada"],
      "Verba",
    );
  if (veio("cmp_equipe_vendas"))
    out["cmp_equipe_vendas"] = lerInteiro(
      corpo["cmp_equipe_vendas"],
      "Equipe de vendas",
    );
  if (corpo["cmp_promotor_id"] === null) out["cmp_promotor_id"] = null;
  else if (veio("cmp_promotor_id")) {
    const ven = inteiroPositivo(corpo["cmp_promotor_id"], "promotor");
    const r = await db(req).query(
      "SELECT 1 FROM vendedores WHERE ven_codigo = $1",
      [ven],
    );
    if (!r.rowCount) throw new ErroDeEntrada("Promotor não encontrado.");
    out["cmp_promotor_id"] = ven;
  }
  if (veio("cmp_status")) {
    const s = String(corpo["cmp_status"]);
    if (!(STATUS_CAMPANHA as readonly string[]).includes(s))
      throw new ErroDeEntrada("Situação inválida.");
    out["cmp_status"] = s;
  }
  return out;
}

/** Colunas da meta (sempre recalculadas juntas) a partir da simulação + a meta digitada dos tipos de quantidade. */
function colunasDaMeta(
  p: Parametros,
  sim: Projecao,
  metaQtdDigitada: number | null,
  baseApuracao: "SELL_IN" | "SELL_OUT",
): Record<string, unknown> {
  const quantidade = p.tipo !== "CRESCIMENTO";
  return {
    cmp_cliente_id: p.cliente,
    cmp_industria_id: p.industria,
    cmp_tipo: p.tipo,
    cmp_tipo_periodo: p.tipoPeriodo,
    cmp_periodo_base_ini: p.baseIni,
    cmp_periodo_base_fim: p.baseFim,
    cmp_campanha_ini: p.campIni,
    cmp_campanha_fim: p.campFim,
    cmp_perc_crescimento: p.crescimento,
    cmp_base_apuracao: baseApuracao,
    cmp_base_dias_kpi: sim.base.dias,
    cmp_base_valor_total: sim.base.valor,
    cmp_base_qtd_total: sim.base.qtd,
    cmp_base_media_diaria_val: sim.base.mediaDiariaValor,
    cmp_base_media_diaria_qtd: sim.base.mediaDiariaQtd,
    cmp_meta_valor_total: quantidade ? 0 : sim.campanha.metaValor,
    cmp_meta_qtd_total: quantidade
      ? (metaQtdDigitada ?? 0)
      : sim.campanha.metaQtd,
    cmp_meta_diaria_val: quantidade ? 0 : sim.campanha.metaDiariaValor,
    cmp_meta_diaria_qtd: quantidade ? 0 : sim.campanha.metaDiariaQtd,
  };
}

const CAMPOS_DA_META = [
  "cmp_cliente_id",
  "cmp_industria_id",
  "cmp_tipo",
  "cmp_tipo_periodo",
  "cmp_periodo_base_ini",
  "cmp_periodo_base_fim",
  "cmp_campanha_ini",
  "cmp_campanha_fim",
  "cmp_perc_crescimento",
  "cmp_base_apuracao",
  "cmp_meta_qtd_total",
  "cmp_escopo",
];

/**
 * O campo da meta MUDOU de verdade? A ficha manda TODOS os campos a cada salvar, no formato da tela ("15,00", "1500"),
 * e o banco devolve "15.00"/"1500.0000": comparar texto acusaria mudança onde não há e travaria a edição de uma campanha
 * ativa. Vazio/ausente = não mexeu (EM BRANCO PRESERVA).
 */
function mudou(k: string, v: unknown, atual: unknown): boolean {
  if (v === undefined || v === null || v === "") return false;
  if (k === "cmp_perc_crescimento")
    return lerPercentual(v, "Crescimento") !== Number(atual ?? 0);
  if (k === "cmp_meta_qtd_total")
    return lerInteiro(v, "Meta") !== Math.round(Number(atual ?? 0));
  if (k === "cmp_cliente_id" || k === "cmp_industria_id")
    return Number(v) !== Number(atual);
  return String(v) !== String(atual ?? "");
}

function exigirAtivavel(
  status: unknown,
  tipo: string,
  metaValor: unknown,
  metaQtd: unknown,
): void {
  if (status !== "ATIVA") return;
  if (metaDoTipo(tipo, Number(metaValor), Number(metaQtd)) <= 0)
    throw new ErroDeEntrada(
      "Não dá para ativar uma campanha com meta zero. Simule de novo com outra janela de histórico ou informe a meta.",
    );
}

function metaQtdDoCorpo(
  corpo: Record<string, unknown>,
  tipo: string,
): number | null {
  if (tipo === "CRESCIMENTO") return null;
  const v = corpo["cmp_meta_qtd_total"];
  if (v === undefined || v === null || v === "") return null;
  return lerInteiro(v, "Meta");
}

/** POST /campanhas */
export async function criarHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!escritaLiberada(res)) return;
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    if (String(corpo["cmp_descricao"] ?? "").trim() === "")
      throw new ErroDeEntrada("Dê um nome à campanha.");
    const p = await lerParametros(req, corpo, null);
    const sim = await simular(req, p);
    const metaQtd = metaQtdDoCorpo(corpo, p.tipo);
    if (p.tipo !== "CRESCIMENTO" && metaQtd === null)
      throw new ErroDeEntrada("Informe a meta da campanha.");
    const linha: Record<string, unknown> = {
      ...colunasDaMeta(
        p,
        sim,
        metaQtd,
        baseDeApuracao(p.tipo, corpo["cmp_base_apuracao"]),
      ),
      ...(await lerComplementos(req, corpo)),
    };
    linha["cmp_status"] ??= "SIMULACAO";
    exigirAtivavel(
      linha["cmp_status"],
      p.tipo,
      linha["cmp_meta_valor_total"],
      linha["cmp_meta_qtd_total"],
    );
    if (await temEscopo(req)) {
      linha["cmp_escopo"] = p.escopo;
      linha["cmp_rede"] = p.rede;
    }
    const cols = Object.keys(linha);
    const r = await db(req).query<{ cmp_codigo: number }>(
      `INSERT INTO campanhas_promocionais (${cols.join(", ")})
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING cmp_codigo`,
      cols.map((c) => linha[c]),
    );
    const id = r.rows[0]!.cmp_codigo;
    res.status(201).json({
      success: true,
      message: "Campanha criada.",
      alertas: sim.alertas,
      aviso: await avisoDeSobreposicao(req, id, p),
      data: await campanhaNoEscopo(req, id),
    });
  } catch (e) {
    if (ESCOPO_INDISPONIVEL(res, e)) return;
    falha(res, "criar", e);
  }
}

/** Aviso do V1 (NÃO bloqueia — decisão do Hamilton no V1): outra campanha viva do mesmo cliente/rede com a mesma indústria. */
async function avisoDeSobreposicao(
  req: Request,
  id: number,
  p: Parametros,
): Promise<string | null> {
  const clis = await clientesDoEscopo(
    consulta(req),
    p.escopo,
    p.cliente,
    p.rede,
  );
  const r = await db(req).query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM campanhas_promocionais
      WHERE cmp_industria_id = $1 AND cmp_cliente_id = ANY($2::int[])
        AND cmp_status IN ('ATIVA','SIMULACAO') AND cmp_codigo <> $3`,
    [p.industria, clis, id],
  );
  return (r.rows[0]?.n ?? 0) > 0
    ? "Atenção: este cliente (ou uma filial da rede) já está em outra campanha viva da mesma indústria — a venda pode ser contada nas duas."
    : null;
}

/** PUT /campanhas/:id — EM BRANCO PRESERVA; parâmetros da meta só mudam em SIMULACAO (e então a meta é recalculada). */
export async function atualizarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!escritaLiberada(res)) return;
    const id = inteiroPositivo(req.params["id"], "campanha");
    const atual = await campanhaNoEscopo(req, id);
    if (!atual) return naoEncontrada(res);
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const mexeNaMeta = CAMPOS_DA_META.some((k) => mudou(k, corpo[k], atual[k]));
    const linha: Record<string, unknown> = await lerComplementos(req, corpo);
    if (
      corpo["cmp_descricao"] !== undefined &&
      linha["cmp_descricao"] === undefined
    )
      delete linha["cmp_descricao"]; // descrição em branco preserva (nunca fica sem nome)
    let alertas: string[] = [];
    if (mexeNaMeta) {
      if (atual["cmp_status"] !== "SIMULACAO")
        throw new ErroDeEntrada(
          "Esta campanha não está em simulação: cliente, indústria, datas, crescimento e meta estão congelados. Volte a situação para Simulação para refazer a meta.",
        );
      const p = await lerParametros(req, corpo, atual);
      const sim = await simular(req, p);
      alertas = sim.alertas;
      const tipoMudou = p.tipo !== atual["cmp_tipo"];
      const metaQtd =
        metaQtdDoCorpo(corpo, p.tipo) ??
        (p.tipo !== "CRESCIMENTO" && !tipoMudou
          ? Number(atual["cmp_meta_qtd_total"])
          : null);
      Object.assign(
        linha,
        colunasDaMeta(
          p,
          sim,
          metaQtd,
          baseDeApuracao(
            p.tipo,
            corpo["cmp_base_apuracao"] ?? atual["cmp_base_apuracao"],
          ),
        ),
      );
      if (await temEscopo(req)) {
        linha["cmp_escopo"] = p.escopo;
        linha["cmp_rede"] = p.rede;
      }
    }
    const fim = { ...atual, ...linha };
    exigirAtivavel(
      fim["cmp_status"],
      String(fim["cmp_tipo"]),
      fim["cmp_meta_valor_total"],
      fim["cmp_meta_qtd_total"],
    );
    const cols = Object.keys(linha);
    if (cols.length) {
      await db(req).query(
        `UPDATE campanhas_promocionais
            SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")}, cmp_data_atualizacao = NOW()
          WHERE cmp_codigo = $1`,
        [id, ...cols.map((c) => linha[c])],
      );
    }
    res.json({
      success: true,
      message: "Campanha atualizada.",
      alertas,
      data: await campanhaNoEscopo(req, id),
    });
  } catch (e) {
    if (ESCOPO_INDISPONIVEL(res, e)) return;
    falha(res, "atualizar", e);
  }
}

/* ================================ apuração ================================ */

/** GET /campanhas/:id/progresso — comprou (sell-in) · vendeu (sell-out) · giro, e o ritmo contra o prazo. */
export async function progressoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const c = await campanhaNoEscopo(
      req,
      inteiroPositivo(req.params["id"], "campanha"),
    );
    if (!c) return naoEncontrada(res);
    const tipo = String(c["cmp_tipo"] ?? "CRESCIMENTO") as TipoCampanha;
    const base = baseDeApuracao(tipo, c["cmp_base_apuracao"]);
    const ini = c["cmp_campanha_ini"] as string;
    const fim = c["cmp_campanha_fim"] as string;
    const q = consulta(req);
    const clis = await clientesDoEscopo(
      q,
      String(c["cmp_escopo"] ?? "FILIAL"),
      Number(c["cmp_cliente_id"]),
      (c["cmp_rede"] as string | null) ?? null,
    );
    const ind = Number(c["cmp_industria_id"]);
    const si = await sellIn(q, clis, ind, ini, fim);
    const so = await sellOut(q, clis, ind, ini, fim);
    const { realizado, rotulo } = await realizadoDoTipo(
      q,
      tipo,
      base,
      clis,
      ind,
      ini,
      fim,
      { sellIn: si, sellOut: so },
    );
    const meta = metaDoTipo(
      tipo,
      Number(c["cmp_meta_valor_total"]),
      Number(c["cmp_meta_qtd_total"]),
    );
    // campanha por sell-out sem nenhum reporte na janela = aguardando reporte, não 0% (decisão D6 do V1)
    const semReporte = base === "SELL_OUT" && so.meses === 0;
    const ritmo = avaliarRitmo({
      realizado,
      meta,
      ini,
      fim,
      hoje: hojeISO(),
      semReporte,
    });
    res.json({
      success: true,
      data: {
        tipo,
        baseApuracao: base,
        rotulo,
        realizado,
        meta,
        ...ritmo,
        semReporte,
        sellIn: si.valor,
        sellOut: so.valor,
        giroPct:
          si.valor > 0 ? Math.round((so.valor / si.valor) * 1000) / 10 : null,
        filiais: clis.length,
      },
    });
  } catch (e) {
    falha(res, "progresso", e);
  }
}
