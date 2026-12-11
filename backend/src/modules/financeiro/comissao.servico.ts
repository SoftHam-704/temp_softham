/**
 * CONTA-CORRENTE DAS REPRESENTADAS (P4) — o serviço: leitura (K1, prévia), fila «nota sem %» (T2), FECHAR e REABRIR a
 * competência (K2, % congelado). Só MASTER (a rota confere; este módulo confere de novo). Nada aqui chega ao REP.
 *
 * Escrita (fechar/reabrir) atrás de DOIS portões, falha FECHADA:
 *   · interruptor próprio `COMISSAO_FECHAMENTO_ENABLED` (só "true" liga; desligado por padrão — o padrão dos pedidos);
 *   · a tabela `fin_comissao_nota` instalada (`dados/COMISSAO-APLICAR.sql`; hoje só no ensaio, no dia D no softhamdev).
 * Fechar confere a apuração contra a PRÉVIA que o master viu (`esperado`: nº de notas + valor): mudou = 409, nada gravado.
 * O INSERT é um `INSERT … SELECT` da MESMA SQL da leitura: o valor congelado é o que a tela mostrou, calculado no banco.
 */
import type { Request } from "express";
import type { PoolClient } from "pg";
import { db } from "../../shared/db";
import { podeVerComissao } from "../../shared/sigiloComissao";
import {
  CLASSES_DA_FILA,
  ErroDaApuracao,
  ROTULO_DA_CLASSE,
  codigoDe,
  competenciaDe,
  competenciaTexto,
  dinheiro,
  motivoDaReabertura,
  percentualTexto,
  periodoDe,
  situacaoDaLinha,
} from "./comissao.regras";
import {
  instalacao,
  lerFila,
  lerNotas,
  lerResumo,
  sqlDasLinhas,
  type Instalacao,
  type Leitor,
} from "./comissao.consultas";

export const fechamentoLigado = (): boolean =>
  process.env["COMISSAO_FECHAMENTO_ENABLED"] === "true";

/** K7: só o MASTER. Gerência e REP recebem 403 sem número nenhum. */
export function exigirMaster(req: Request): number {
  if (!req.user?.userId || !podeVerComissao(req)) {
    throw new ErroDaApuracao(
      "SO_ADMINISTRADOR",
      "Esta tela é do administrador do escritório.",
      403,
    );
  }
  return req.user.userId;
}

async function emLeitura<T>(
  req: Request,
  fn: (cx: Leitor) => Promise<T>,
): Promise<T> {
  return db(req).transaction(async (cx: PoolClient) => {
    await cx.query("SET TRANSACTION READ ONLY");
    await cx.query("SET LOCAL statement_timeout = '20s'");
    return fn(cx);
  });
}

const hojeISO = async (cx: Leitor): Promise<string> =>
  (
    (
      await cx.query(
        `SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date::text AS d`,
      )
    ).rows[0] as { d: string }
  ).d;

/** Por que fechar/reabrir não está disponível (`null` = está). A mesma frase na tela e no 403. */
const motivoSemEscrita = (i: Instalacao): string | null =>
  !i.fechamento
    ? "O fechamento ainda não está instalado neste banco: a conta-corrente mostra a prévia."
    : !fechamentoLigado()
      ? "O fechamento está desligado neste ambiente: a conta-corrente mostra a prévia e os fechamentos já feitos."
      : null;

/* ================================== leitura ================================== */

export interface LinhaDaConta {
  chave: string;
  industria: number;
  industria_nome: string;
  competencia: string;
  competencia_txt: string;
  fechada: boolean;
  notas: number;
  na_fila: number;
  pendentes: number;
  a_fechar: number;
  base: string;
  base_txt: string;
  apurado: string;
  apurado_txt: string;
  faturado: string;
  faturado_txt: string;
  recebido: string;
  recebido_txt: string;
  a_faturar: string;
  a_faturar_txt: string;
  a_receber: string;
  a_receber_txt: string;
  pendente_valor_txt: string;
  situacao: string;
  pode_fechar: boolean;
  pode_reabrir: boolean;
}

export async function contaCorrente(
  req: Request,
  query: Record<string, unknown>,
) {
  exigirMaster(req);
  const industria =
    query["industria"] === undefined || query["industria"] === ""
      ? null
      : codigoDe(query["industria"], "Indústria");
  return emLeitura(req, async (cx) => {
    const p = periodoDe(query, await hojeISO(cx));
    const i = await instalacao(cx);
    const { linhas, total } = await lerResumo(cx, i, p, industria);
    const semEscrita = motivoSemEscrita(i);
    return {
      de: p.de,
      ate: p.ate,
      periodo_txt: `${competenciaTexto(p.de)} a ${competenciaTexto(p.ate)}`,
      linhas: linhas.map((l): LinhaDaConta => {
        const fechada = l.fechada === "true";
        const n = (k: string) => Number.parseInt(l[k] ?? "0", 10);
        return {
          chave: `${l.ind}:${l.comp}`,
          industria: n("ind"),
          industria_nome: l.industria_nome ?? "",
          competencia: l.comp!,
          competencia_txt: competenciaTexto(l.comp!),
          fechada,
          notas: n("notas"),
          na_fila: n("na_fila"),
          pendentes: n("pendentes"),
          a_fechar: n("a_fechar"),
          base: l.base!,
          base_txt: dinheiro(l.base),
          apurado: l.apurado!,
          apurado_txt: dinheiro(l.apurado),
          faturado: l.faturado!,
          faturado_txt: dinheiro(l.faturado),
          recebido: l.recebido!,
          recebido_txt: dinheiro(l.recebido),
          a_faturar: l.a_faturar!,
          a_faturar_txt: dinheiro(l.a_faturar),
          a_receber: l.a_receber!,
          a_receber_txt: dinheiro(l.a_receber),
          pendente_valor_txt: dinheiro(l.pendente_valor),
          situacao: situacaoDaLinha({
            fechada,
            fechado_em: l.fechado_em,
            fechado_por: l.fechado_por,
            pendentes: n("pendentes"),
            na_fila: n("na_fila"),
            orfas: n("orfas"),
          }),
          pode_fechar: semEscrita === null && !fechada && n("a_fechar") > 0,
          pode_reabrir: semEscrita === null && fechada,
        };
      }),
      total: {
        base_txt: dinheiro(total.base),
        apurado_txt: dinheiro(total.apurado),
        faturado_txt: dinheiro(total.faturado),
        recebido_txt: dinheiro(total.recebido),
        a_faturar_txt: dinheiro(total.a_faturar),
        a_receber_txt: dinheiro(total.a_receber),
        na_fila: Number.parseInt(total.na_fila ?? "0", 10),
        notas: Number.parseInt(total.notas ?? "0", 10),
      },
      escrita: { disponivel: semEscrita === null, motivo: semEscrita },
      vazio:
        "Nenhuma nota fiscal lançada no período: sem nota, não há apuração (o sistema nunca estima a partir do pedido).",
      aviso:
        "Apurado = valor de cada nota fiscal × % da indústria, arredondado por nota. Competência aberta = prévia com o % de hoje; fechada = o valor congelado no fechamento.",
    };
  });
}

/** As notas de UMA indústria × competência (gaveta de detalhe). */
export async function notasDaCompetencia(
  req: Request,
  query: Record<string, unknown>,
) {
  exigirMaster(req);
  const industria = codigoDe(query["industria"], "Indústria");
  const competencia = competenciaDe(query["competencia"], "Competência");
  return emLeitura(req, async (cx) => {
    const p = periodoDe(
      { de: competencia, ate: competencia },
      competencia + "-01",
    );
    const i = await instalacao(cx);
    const notas = await lerNotas(cx, i, p, industria);
    return {
      industria,
      competencia,
      competencia_txt: competenciaTexto(competencia),
      notas: notas.map((n) => ({
        chave: `${n.fat_pedido}:${n.fat_lancto}`,
        pedido: n.fat_pedido ?? "",
        lancto: Number.parseInt(n.fat_lancto ?? "0", 10),
        nf: n.nf ?? "",
        data: n.datafat ?? "—",
        cliente: n.cliente_nome ?? (n.cliente ? `Cliente ${n.cliente}` : "—"),
        base_txt: dinheiro(n.base),
        percentual_txt: percentualTexto(n.percentual),
        valor_txt: n.valor === null ? "—" : dinheiro(n.valor),
        classe: n.classe ?? "",
        classe_txt: ROTULO_DA_CLASSE[n.classe ?? ""] ?? n.classe ?? "",
        na_fila: (CLASSES_DA_FILA as readonly string[]).includes(
          n.classe ?? "",
        ),
      })),
      vazio: "Nenhuma nota nesta competência.",
    };
  });
}

/** T2 — a fila «nota sem %» do período. */
export async function filaSemPercentual(
  req: Request,
  query: Record<string, unknown>,
) {
  exigirMaster(req);
  return emLeitura(req, async (cx) => {
    const p = periodoDe(query, await hojeISO(cx));
    const i = await instalacao(cx);
    const linhas = await lerFila(cx, i, p);
    return {
      de: p.de,
      ate: p.ate,
      truncado: linhas.length > 1000,
      notas: linhas.slice(0, 1000).map((n) => ({
        chave: `${n.fat_pedido}:${n.ind}:${n.fat_lancto}`,
        industria_nome: n.industria_nome ?? "",
        competencia_txt: competenciaTexto(n.comp!),
        pedido: n.fat_pedido ?? "",
        nf: n.nf ?? "",
        data: n.datafat ?? "—",
        cliente: n.cliente_nome ?? "—",
        base_txt: n.base === null ? "—" : dinheiro(n.base),
        motivo: ROTULO_DA_CLASSE[n.classe ?? ""] ?? n.classe ?? "",
      })),
      vazio: "Nenhuma nota fora da apuração no período.",
      aviso:
        "Estas notas NÃO entram no apurado: o sistema não inventa % nem recalcula nota antiga. Corrija o % da indústria (ficha da Indústria) ou trate a diferença com a indústria.",
    };
  });
}

/* ============================== fechar / reabrir ============================== */

/** A prévia do que «Fechar» congela (o master confirma em cima dela; `esperado` volta no POST). */
async function apuracaoAFechar(
  cx: Leitor,
  i: Instalacao,
  industria: number,
  competencia: string,
): Promise<{ notas: number; valor: string; ja_fechada: boolean }> {
  const p = periodoDe(
    { de: competencia, ate: competencia },
    competencia + "-01",
  );
  const r = (
    await cx.query(
      `SELECT count(*) FILTER (WHERE classe IN ('apurado', 'legado_v1'))::text AS n,
              COALESCE(sum(valor) FILTER (WHERE classe IN ('apurado', 'legado_v1')), 0)::numeric(15,2)::text AS v,
              (count(*) FILTER (WHERE classe IN ('fechada', 'orfa')) > 0)::text AS f
         FROM (${sqlDasLinhas(i)}) x`,
      [p.inicio, p.fimExclusivo, p.de, p.ate, industria],
    )
  ).rows[0] as { n: string; v: string; f: string };
  return {
    notas: Number.parseInt(r.n, 10),
    valor: r.v,
    ja_fechada: r.f === "true",
  };
}

export async function previaDoFechamento(
  req: Request,
  query: Record<string, unknown>,
) {
  exigirMaster(req);
  const industria = codigoDe(query["industria"], "Indústria");
  const competencia = competenciaDe(query["competencia"], "Competência");
  return emLeitura(req, async (cx) => {
    const i = await instalacao(cx);
    const semEscrita = motivoSemEscrita(i);
    const a = await apuracaoAFechar(cx, i, industria, competencia);
    return {
      industria,
      competencia,
      notas: a.notas,
      valor: a.valor,
      valor_txt: dinheiro(a.valor),
      esperado: { notas: a.notas, valor: a.valor },
      pode_fechar: semEscrita === null && !a.ja_fechada && a.notas > 0,
      motivo:
        semEscrita ??
        (a.ja_fechada
          ? "Esta competência já está fechada. Para mudar, reabra com o motivo."
          : a.notas === 0
            ? "Nada a fechar: nenhuma nota apurável nesta competência (veja a fila sem %)."
            : null),
      texto: `Fechar ${competenciaTexto(competencia)} congela ${a.notas} ${a.notas === 1 ? "nota" : "notas"} no total de ${dinheiro(a.valor)}, com o % de hoje. Notas lançadas depois ficam pendentes e não mudam este valor.`,
    };
  });
}

async function emEscrita<T>(
  req: Request,
  industria: number,
  competencia: string,
  fn: (cx: Leitor, i: Instalacao) => Promise<T>,
): Promise<T> {
  return db(req).transaction(async (cx: PoolClient) => {
    await cx.query("SET LOCAL lock_timeout = '5s'");
    await cx.query("SET LOCAL statement_timeout = '30s'");
    const i = await instalacao(cx);
    const semEscrita = motivoSemEscrita(i);
    if (semEscrita !== null) {
      throw new ErroDaApuracao("FECHAMENTO_INDISPONIVEL", semEscrita, 403);
    }
    // dois masters na mesma indústria × competência se serializam (a UNIQUE parcial é a segunda trava)
    await cx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `fin_comissao_nota:${industria}:${competencia}`,
    ]);
    return fn(cx, i);
  });
}

export async function fechar(req: Request, corpo: Record<string, unknown>) {
  const userId = exigirMaster(req);
  const industria = codigoDe(corpo["industria"], "Indústria");
  const competencia = competenciaDe(corpo["competencia"], "Competência");
  const esp = (corpo["esperado"] ?? {}) as Record<string, unknown>;
  const espNotas = codigoDe(esp["notas"], "Notas esperadas");
  const espValor = typeof esp["valor"] === "string" ? esp["valor"] : "";
  if (!/^\d{1,13}\.\d{2}$/.test(espValor)) {
    throw new ErroDaApuracao(
      "ENTRADA_INVALIDA",
      "Faltou o valor da prévia (abra a prévia do fechamento de novo).",
      400,
    );
  }
  if (!fechamentoLigado()) {
    throw new ErroDaApuracao(
      "FECHAMENTO_INDISPONIVEL",
      "O fechamento está desligado neste ambiente. Nada foi gravado.",
      403,
    );
  }
  return emEscrita(req, industria, competencia, async (cx, i) => {
    const a = await apuracaoAFechar(cx, i, industria, competencia);
    if (a.ja_fechada) {
      throw new ErroDaApuracao(
        "JA_FECHADA",
        `${competenciaTexto(competencia)} já está fechada. Para mudar, reabra com o motivo.`,
        409,
      );
    }
    if (a.notas === 0) {
      throw new ErroDaApuracao(
        "NADA_A_FECHAR",
        "Nada a fechar: nenhuma nota apurável nesta competência.",
        422,
      );
    }
    if (a.notas !== espNotas || a.valor !== espValor) {
      throw new ErroDaApuracao(
        "APURACAO_MUDOU",
        `A apuração mudou desde a prévia (agora ${a.notas} ${a.notas === 1 ? "nota" : "notas"}, ${dinheiro(a.valor)}). Nada foi fechado: confira de novo.`,
        409,
      );
    }
    const nome = (
      (
        await cx.query(
          `SELECT substring(nome FROM 1 FOR 100) AS n FROM user_nomes WHERE codigo = $1`,
          [userId],
        )
      ).rows[0] as { n: string } | undefined
    )?.n;
    const p = periodoDe(
      { de: competencia, ate: competencia },
      competencia + "-01",
    );
    const r = (
      await cx.query(
        `WITH x AS (${sqlDasLinhas(i)}),
         ins AS (
           INSERT INTO fin_comissao_nota (fat_pedido, fat_industria, fat_lancto, competencia, base, percentual, valor, origem,
                                          fechado_por, fechado_por_nome)
           SELECT fat_pedido, ind, fat_lancto, comp, base, percentual, valor, classe, $6, $7
             FROM x WHERE classe IN ('apurado', 'legado_v1')
           RETURNING valor)
         SELECT count(*)::text AS n, COALESCE(sum(valor), 0)::numeric(15,2)::text AS v FROM ins`,
        [
          p.inicio,
          p.fimExclusivo,
          p.de,
          p.ate,
          industria,
          userId,
          nome ?? null,
        ],
      )
    ).rows[0] as { n: string; v: string };
    // conferência pós-gravação: o que entrou é exatamente o que a prévia mostrou (senão a transação inteira volta)
    if (Number.parseInt(r.n, 10) !== espNotas || r.v !== espValor) {
      throw new ErroDaApuracao(
        "APURACAO_MUDOU",
        "A apuração mudou durante o fechamento. Nada foi fechado: confira de novo.",
        409,
      );
    }
    return {
      industria,
      competencia,
      notas: espNotas,
      valor_txt: dinheiro(r.v),
      mensagem: `${competenciaTexto(competencia)} fechada: ${espNotas} ${espNotas === 1 ? "nota" : "notas"}, ${dinheiro(r.v)}.`,
    };
  });
}

export async function reabrir(req: Request, corpo: Record<string, unknown>) {
  const userId = exigirMaster(req);
  const industria = codigoDe(corpo["industria"], "Indústria");
  const competencia = competenciaDe(corpo["competencia"], "Competência");
  const motivo = motivoDaReabertura(corpo["motivo"]);
  if (!fechamentoLigado()) {
    throw new ErroDaApuracao(
      "FECHAMENTO_INDISPONIVEL",
      "O fechamento está desligado neste ambiente. Nada foi gravado.",
      403,
    );
  }
  return emEscrita(req, industria, competencia, async (cx) => {
    const ligadas = (
      await cx.query(
        `SELECT count(*)::text AS n FROM fin_comissao_nota
          WHERE fat_industria = $1 AND competencia = $2 AND estornado_em IS NULL AND nfse_id IS NOT NULL`,
        [industria, competencia],
      )
    ).rows[0] as { n: string };
    if (ligadas.n !== "0") {
      throw new ErroDaApuracao(
        "TEM_NFSE",
        "Esta competência já tem NFS-e ligada à apuração; reabrir exige cancelar a NFS-e antes.",
        422,
      );
    }
    const r = (
      await cx.query(
        `UPDATE fin_comissao_nota SET estornado_em = now(), estornado_por = $3, estornado_motivo = $4
          WHERE fat_industria = $1 AND competencia = $2 AND estornado_em IS NULL
          RETURNING valor`,
        [industria, competencia, userId, motivo],
      )
    ).rows;
    if (r.length === 0) {
      throw new ErroDaApuracao(
        "NAO_ESTA_FECHADA",
        `${competenciaTexto(competencia)} não está fechada.`,
        409,
      );
    }
    return {
      industria,
      competencia,
      notas: r.length,
      mensagem: `${competenciaTexto(competencia)} reaberta (${r.length} ${r.length === 1 ? "nota volta" : "notas voltam"} à prévia). O fechamento anterior fica no histórico.`,
    };
  });
}
