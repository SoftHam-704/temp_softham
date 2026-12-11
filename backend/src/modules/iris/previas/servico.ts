/**
 * Prévias persistidas: criar, encerrar o turno, confirmar, consultar e refazer.
 *
 * Regras que vieram do ensaio no cluster (05/12/2026): na transação, a trava (`FOR NO KEY UPDATE`) é a PRIMEIRA
 * leitura (antes dela o pgpool manda à réplica); leitura fora de transação que precisa do estado atual vai ao primário.
 * Toda recusa (4xx) significa «nada foi gravado»; erro inesperado (5xx) significa resultado DESCONHECIDO.
 */
import { createHash } from "node:crypto";
import { levelOf, LEVEL } from "../../../shared/roles";
import {
  lerPermissoesAgora,
  modoPermissoes,
  podeAcessar,
} from "../../../shared/permissoes";
import { resolveRole } from "../../auth/auth.controller";
import { nivelDoAto, type TipoDeAto } from "../tools/leiDaEscrita";
import { executorRemoverItens } from "./removerItens";
import {
  Banco,
  CartaoV1,
  Consultavel,
  Cx,
  Diferenca,
  EstadoDaPrevia,
  ExecutorDePrevia,
  FerramentaComCartao,
  ITENS_NA_AMOSTRA,
  Preparada,
  VALIDADE_PREVIA_MS,
} from "./tipos";

const PRIMARIO = "/*NO LOAD BALANCE*/ ";

export const EXECUTORES: Record<FerramentaComCartao, ExecutorDePrevia> = {
  remover_itens: executorRemoverItens,
};

export interface Pessoa {
  usuarioId: number;
  role: string | undefined;
  schema: string | undefined;
}

/** JSON com chaves em ordem: o mesmo conteúdo dá sempre o mesmo hash (o jsonb não preserva a ordem). */
export function jsonCanonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map(
        (k) =>
          `${JSON.stringify(k)}:${jsonCanonico((v as Record<string, unknown>)[k])}`,
      )
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}
export const hashDoConteudo = (conteudo: unknown) =>
  createHash("sha256").update(jsonCanonico(conteudo)).digest("hex");

const NOME_DO_NIVEL = {
  [LEVEL.OPERADOR]: "operador",
  [LEVEL.GERENCIA]: "gerencia",
  [LEVEL.MASTER]: "master",
} as Record<number, CartaoV1["nivelExigido"]>;

interface Linha {
  id: string;
  usuario_id: number;
  conversa_id: string | null;
  turno_id: string;
  ferramenta: FerramentaComCartao;
  ato: TipoDeAto;
  entrada: Record<string, unknown>;
  conteudo: Record<string, unknown>;
  exibicao: Preparada["exibicao"];
  hash: string;
  estado: EstadoDaPrevia;
  expira_em: Date;
  client_request_id: string | null;
  resultado: Record<string, unknown> | null;
  refeita_de: string | null;
  expirada: boolean;
}

const COLUNAS = "p.*, p.expira_em <= now() AS expirada";

export function cartaoDe(l: Linha, role: string | undefined): CartaoV1 {
  const exigido = nivelDoAto(l.ato);
  const impedimento = l.exibicao.impedimento ?? null;
  const temNivel = levelOf(role) >= exigido;
  return {
    v: 1,
    previaId: l.id,
    conversaId: l.conversa_id,
    turnoId: l.turno_id,
    ferramenta: l.ferramenta,
    ato: l.ato,
    titulo: l.exibicao.titulo,
    resumo: l.exibicao.resumo,
    irreversivel: l.exibicao.irreversivel,
    avisos: l.exibicao.avisos,
    impedimento,
    colunas: l.exibicao.colunas,
    itens: {
      amostra: l.exibicao.linhas.slice(0, ITENS_NA_AMOSTRA),
      total: l.exibicao.linhas.length,
    },
    nivelExigido: NOME_DO_NIVEL[exigido]!,
    podeConfirmar: temNivel && !impedimento,
    motivoSemPermissao: temNivel
      ? null
      : `Precisa de perfil ${exigido === LEVEL.MASTER ? "representante master" : "de gerência"}.`,
    expiraEm: l.expira_em.toISOString(),
    hash: l.hash,
    estado: l.estado,
  };
}

async function inserir(
  cx: Cx,
  p: {
    usuarioId: number;
    turnoId: string;
    conversaId: string | null;
    ferramenta: FerramentaComCartao;
    preparada: Preparada;
    refeitaDe: string | null;
  },
): Promise<Linha> {
  const r = await cx.query(
    `INSERT INTO iris_previa AS p (usuario_id, turno_id, conversa_id, ferramenta, ato, entrada, conteudo, exibicao,
                                   hash, estado, refeita_de, expira_em)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now() + make_interval(secs => $12))
     RETURNING ${COLUNAS}`,
    [
      p.usuarioId,
      p.turnoId,
      p.conversaId,
      p.ferramenta,
      p.preparada.ato,
      JSON.stringify(p.preparada.entrada),
      JSON.stringify(p.preparada.conteudo),
      JSON.stringify(p.preparada.exibicao),
      hashDoConteudo(p.preparada.conteudo),
      p.refeitaDe ? "confirmavel" : "pendente",
      p.refeitaDe,
      VALIDADE_PREVIA_MS / 1000,
    ],
  );
  return r.rows[0] as Linha;
}

/** Chamada pela ferramenta durante o turno: nasce `pendente`, ainda sem botão. */
export async function criarPrevia(
  banco: Consultavel,
  pessoa: Pessoa,
  p: {
    turnoId: string;
    conversaId?: string | null;
    ferramenta: FerramentaComCartao;
    preparada: Preparada;
  },
): Promise<CartaoV1> {
  const linha = await inserir(banco, {
    usuarioId: pessoa.usuarioId,
    turnoId: p.turnoId,
    conversaId: p.conversaId ?? null,
    ferramenta: p.ferramenta,
    preparada: p.preparada,
    refeitaDe: null,
  });
  return cartaoDe(linha, pessoa.role);
}

/** Fim do turno emissor: normal → `confirmavel`; cancelado, erro ou cliente fora → `descartada`. */
export async function encerrarTurno(
  banco: Consultavel,
  turnoId: string,
  estado: "confirmavel" | "descartada",
): Promise<string[]> {
  const r = await banco.query<{ id: string }>(
    `UPDATE iris_previa SET estado = $2 WHERE turno_id = $1 AND estado = 'pendente' RETURNING id`,
    [turnoId, estado],
  );
  return r.rows.map((x) => x.id);
}

export type Resposta = { status: number; corpo: Record<string, unknown> };

const NAO_ENCONTRADA: Resposta = {
  status: 404,
  corpo: { codigo: "nao_encontrada" },
};

const evento = (
  cx: Cx,
  previaId: string,
  nome: "recusada" | "refeita",
  usuarioId: number,
  motivo: string | null,
) =>
  cx.query(
    `INSERT INTO iris_previa_evento (previa_id, evento, usuario_id, motivo) VALUES ($1, $2, $3, $4)`,
    [previaId, nome, usuarioId, motivo],
  );

async function travar(
  cx: Cx,
  previaId: string,
  usuarioId: number,
): Promise<Linha | null> {
  await cx.query(`SET LOCAL lock_timeout = '4s'`);
  await cx.query(`SET LOCAL statement_timeout = '20s'`);
  /* Primeira leitura da transação: prende tudo no primário e serializa cliques. */
  const r = await cx.query(
    `SELECT ${COLUNAS} FROM iris_previa p WHERE p.id = $1 FOR NO KEY UPDATE`,
    [previaId],
  );
  const l = r.rows[0] as Linha | undefined;
  /* Prévia de outra pessoa é igual a inexistente. */
  return l && l.usuario_id === usuarioId ? l : null;
}

/** D4: papel e permissões relidos do banco, na transação da gravação. `null` = pode. */
async function recusaDePermissao(
  cx: Cx,
  pessoa: Pessoa,
  l: Linha,
): Promise<"usuario_inativo" | "nivel" | "tela" | null> {
  const r = await cx.query(
    `SELECT codigo AS id, usuario, master, gerencia, ativo FROM user_nomes WHERE codigo = $1`,
    [pessoa.usuarioId],
  );
  const u = r.rows[0] as
    | {
        id: number;
        usuario: string;
        master: boolean;
        gerencia: boolean;
        ativo: boolean | null;
      }
    | undefined;
  if (!u || u.ativo === false) return "usuario_inativo";
  const nivel = levelOf(resolveRole(u as never, pessoa.schema ?? ""));
  if (nivel < nivelDoAto(l.ato)) return "nivel";
  if (nivel >= LEVEL.MASTER || modoPermissoes(pessoa.schema) !== "on")
    return null;
  const { mapa } = await lerPermissoesAgora(pessoa.usuarioId, (sql, params) =>
    cx.query(sql as string, params as unknown[]),
  );
  const { chave, flag } = EXECUTORES[l.ferramenta].tela(l.ato);
  return podeAcessar(mapa, chave, flag) ? null : "tela";
}

export async function confirmarPrevia(
  banco: Banco,
  pessoa: Pessoa,
  p: { previaId: string; hash: string; clientRequestId: string },
): Promise<Resposta> {
  try {
    return await banco.transaction(async (cx): Promise<Resposta> => {
      const l = await travar(cx, p.previaId, pessoa.usuarioId);
      if (!l) return NAO_ENCONTRADA;
      if (l.estado === "consumida")
        return {
          status: 200,
          corpo: {
            estado: "consumida",
            resultado: l.resultado,
            repetida: true,
          },
        };
      if (l.estado !== "confirmavel")
        return {
          status: 409,
          corpo: {
            codigo: "nao_confirmavel",
            estado: l.estado,
            podeRefazer: l.estado === "superada",
          },
        };
      const recusar = async (
        status: number,
        codigo: string,
        extra: Record<string, unknown> = {},
        motivo: string = codigo,
      ): Promise<Resposta> => {
        await evento(cx, l.id, "recusada", pessoa.usuarioId, motivo);
        return { status, corpo: { codigo, ...extra } };
      };
      if (l.expirada) return recusar(410, "expirada", { podeRefazer: true });
      if (p.hash !== l.hash) return recusar(409, "hash_divergente");
      const sem = await recusaDePermissao(cx, pessoa, l);
      if (sem)
        return recusar(
          403,
          "sem_permissao",
          { nivelExigido: NOME_DO_NIVEL[nivelDoAto(l.ato)], motivo: sem },
          "sem_permissao",
        );

      if (l.exibicao.impedimento)
        return recusar(409, "item_em_uso", {
          mensagem: l.exibicao.impedimento,
        });

      const executor = EXECUTORES[l.ferramenta];
      const diferencas: Diferenca[] = await executor.conferir(cx, l.conteudo);
      if (diferencas.length) {
        await cx.query(
          `UPDATE iris_previa SET estado = 'superada', resultado = $2 WHERE id = $1`,
          [l.id, JSON.stringify({ motivo: "dados_mudaram", diferencas })],
        );
        return {
          status: 409,
          corpo: { codigo: "dados_mudaram", diferencas, podeRefazer: true },
        };
      }
      const resultado = await executor.aplicar(cx, l.conteudo);
      await cx.query(
        `UPDATE iris_previa SET estado = 'consumida', confirmada_por = $2, client_request_id = $3, resultado = $4
          WHERE id = $1`,
        [l.id, pessoa.usuarioId, p.clientRequestId, JSON.stringify(resultado)],
      );
      return {
        status: 200,
        corpo: { estado: "consumida", resultado, repetida: false },
      };
    });
  } catch (e) {
    const x = e as { code?: string; constraint?: string };
    /* Os três abortam a transação: nada gravado, e o banco garante. */
    if (x.code === "55P03")
      return { status: 409, corpo: { codigo: "ocupada" } };
    if (x.code === "23505" && x.constraint === "ux_iris_previa_client_request")
      return { status: 409, corpo: { codigo: "clique_ja_usado" } };
    if (x.code === "23503")
      return { status: 409, corpo: { codigo: "item_em_uso" } };
    throw e;
  }
}

async function lerNoPrimario(
  banco: Consultavel,
  previaId: string,
  usuarioId: number,
): Promise<Linha | null> {
  const r = await banco.query(
    `${PRIMARIO}SELECT ${COLUNAS} FROM iris_previa p WHERE p.id = $1 AND p.usuario_id = $2`,
    [previaId, usuarioId],
  );
  return (r.rows[0] as Linha | undefined) ?? null;
}

/** Estado para redesenhar o cartão. Não decide gravação: quem decide é o confirmar. */
export async function consultarPrevia(
  banco: Consultavel,
  pessoa: Pessoa,
  previaId: string,
): Promise<Resposta> {
  const l = await lerNoPrimario(banco, previaId, pessoa.usuarioId);
  if (!l) return NAO_ENCONTRADA;
  return {
    status: 200,
    corpo: {
      cartao: cartaoDe(l, pessoa.role),
      expirada: l.estado === "confirmavel" && l.expirada,
      resultado: l.resultado,
    },
  };
}

export async function itensDaPrevia(
  banco: Consultavel,
  pessoa: Pessoa,
  previaId: string,
  inicio: number,
  quantos: number,
): Promise<Resposta> {
  const l = await lerNoPrimario(banco, previaId, pessoa.usuarioId);
  if (!l) return NAO_ENCONTRADA;
  return {
    status: 200,
    corpo: {
      colunas: l.exibicao.colunas,
      linhas: l.exibicao.linhas.slice(inicio, inicio + quantos),
      inicio,
      total: l.exibicao.linhas.length,
    },
  };
}

/** Nova prévia (já confirmável, veio de um clique) no lugar de uma superada ou expirada. */
export async function refazerPrevia(
  banco: Banco,
  pessoa: Pessoa,
  previaId: string,
): Promise<Resposta> {
  try {
    return await banco.transaction(async (cx): Promise<Resposta> => {
      const l = await travar(cx, previaId, pessoa.usuarioId);
      if (!l) return NAO_ENCONTRADA;
      const vencida = l.estado === "confirmavel" && l.expirada;
      if (l.estado !== "superada" && !vencida)
        return {
          status: 409,
          corpo: { codigo: "nao_refazivel", estado: l.estado },
        };
      if (vencida)
        await cx.query(
          `UPDATE iris_previa SET estado = 'superada', resultado = '{"motivo":"expirada"}' WHERE id = $1`,
          [l.id],
        );
      /* Clique repetido em «refazer»: devolve a mesma nova. */
      const ja = await cx.query(
        `SELECT ${COLUNAS} FROM iris_previa p WHERE p.refeita_de = $1`,
        [l.id],
      );
      if (ja.rows[0])
        return {
          status: 200,
          corpo: { cartao: cartaoDe(ja.rows[0] as Linha, pessoa.role) },
        };
      const preparada = await EXECUTORES[l.ferramenta].preparar(cx, l.entrada);
      if (!preparada) return { status: 409, corpo: { codigo: "nada_a_fazer" } };
      const nova = await inserir(cx, {
        usuarioId: pessoa.usuarioId,
        turnoId: l.turno_id,
        conversaId: l.conversa_id,
        ferramenta: l.ferramenta,
        preparada,
        refeitaDe: l.id,
      });
      await evento(cx, l.id, "refeita", pessoa.usuarioId, null);
      return { status: 200, corpo: { cartao: cartaoDe(nova, pessoa.role) } };
    });
  } catch (e) {
    if ((e as { code?: string }).code === "55P03")
      return { status: 409, corpo: { codigo: "ocupada" } };
    throw e;
  }
}
