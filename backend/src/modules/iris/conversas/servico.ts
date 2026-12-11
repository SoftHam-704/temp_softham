/**
 * A porta de acesso às conversas guardadas da IRIS — F6a do war game harness-iris.
 *
 * É o ÚNICO código que lê e grava `iris_conversa` / `iris_turno`. Nenhuma rota, nenhuma mudança no chat: isso é a
 * F6b. O pior erro possível aqui é um representante ler a conversa de outro, e o banco não impede isso (a
 * aplicação conecta como superusuário, achado A-03): quem impede é o `WHERE` deste arquivo. Por isso toda função
 * de usuário exige um `Quem` e nenhuma tem parâmetro opcional de usuário.
 *
 * Regras que vieram do ensaio no cluster e NÃO podem ser esquecidas (relatório da F5, §5):
 * - todo SQL com `/*NO LOAD BALANCE*\/`, ou dentro da transação da reserva (item 1: sem isso, 17/30 leituras
 *   balanceadas vieram atrasadas e não viram a reserva recém-gravada);
 * - reserva por `INSERT … ON CONFLICT (usuario_id, client_request_id) DO NOTHING`; vazio = ler pela chave na
 *   mesma transação e desfazer (item 2). Nunca `INSERT` puro;
 * - erro no `COMMIT` é RESULTADO DESCONHECIDO: descarta a conexão e relê pela chave em conexão nova (item 4);
 * - conclusão só com `WHERE estado = 'em_andamento'` (item 5).
 *
 * O pool chega por parâmetro e este módulo não importa `config/db` nem `config/env`: os testes rodam sem `.env`.
 */
import type { PoolClient } from "pg";
import { erroDeConexao } from "../../../config/erroDeConexao";
import { codigoDoErro } from "./erros";
import type {
  CodigoDeErro,
  ConclusaoDoTurno,
  ConversaDaLista,
  ConversaLida,
  Desfecho,
  PedidoDeReserva,
  PoolDeConversas,
  PreviaDoTurno,
  Quem,
  Resposta,
  ResultadoDaReserva,
  TurnoDoHistorico,
  TurnoGuardado,
} from "./tipos";
import {
  tituloVisivel,
  turnoVisivel,
  type TurnoParaVisibilidade,
} from "./visibilidade";

/** Prefixo que prende a leitura no primário (o pgpool manda SELECT para réplica; a réplica chega atrasada). */
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

const POR_PAGINA = 20;
const LIMITE_PERGUNTA = 4000;
const LIMITE_TITULO = 200;
const LIMITE_TEXTO = 100_000;
/** `jsonb::text` do Postgres é maior que o JSON compacto (espaço após «,» e «:»); 480 KiB cabem nos 512 KB do CHECK. */
const LIMITE_BLOCOS_COMPACTO = 480 * 1024;
const LIMITE_FERRAMENTAS = 64;
const LIMITE_PREVIAS = 32;
const LIMITE_RESUMO = 160;
const LIMITE_HISTORICO = 20;
/** Turno em andamento mais velho que isto é dado como interrompido (spec §3.7). */
const IDADE_INTERROMPIDO_MIN = 10;

const ESTADOS_DA_PREVIA: ReadonlySet<string> = new Set([
  "pendente",
  "confirmavel",
  "descartada",
  "superada",
  "consumida",
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/* ── Linhas do banco ─────────────────────────────────────────────────────────────────────────────────────── */

type LinhaDaChave = {
  id: string;
  conversa_id: string;
  estado: string;
  pergunta: string | null;
  texto: string | null;
  escopo: "empresa" | "propria";
  vendedor_id: number | null;
  escondida_em: Date | null;
};

type LinhaDaConversa = {
  id: string;
  titulo: string | null;
  criada_em: Date;
};

/** `atualizada_cursor` leva os microssegundos: o `Date` do JavaScript corta em milissegundos. */
type LinhaDaLista = LinhaDaConversa & {
  atualizada_em: Date;
  atualizada_cursor: string;
};

type LinhaDoTurno = {
  id: string;
  conversa_id: string;
  pergunta: string | null;
  texto: string | null;
  estado: string;
  blocos: Record<string, unknown> | null;
  previas: PreviaDoTurno[] | null;
  criado_em: Date;
  concluido_em: Date | null;
  escopo: "empresa" | "propria";
  vendedor_id: number | null;
};

const COLUNAS_DO_TURNO = `t.id, t.conversa_id, t.pergunta, t.texto, t.estado, t.blocos, t.previas,
  t.criado_em, t.concluido_em, t.escopo, t.vendedor_id`;

/* ── Quem ────────────────────────────────────────────────────────────────────────────────────────────────── */

/** `Quem` é obrigatório e coerente: escopo `propria` sem vendedor é bug de quem chamou, não erro de negócio. */
function conferirQuem(quem: Quem): void {
  if (!Number.isInteger(quem.usuarioId) || quem.usuarioId <= 0) {
    throw new Error("conversas: usuarioId inválido");
  }
  if (quem.escopo !== "empresa" && quem.escopo !== "propria") {
    throw new Error("conversas: escopo inválido");
  }
  if (
    quem.escopo === "propria" &&
    (!Number.isInteger(quem.vendedorId) || (quem.vendedorId ?? 0) <= 0)
  ) {
    throw new Error("conversas: escopo própria exige vendedorId");
  }
}

/* ── Preparo do que vai para o banco (a F6 corta/descarta antes de gravar) ──────────────────────────────── */

function cortar(texto: string, limite: number): string {
  return texto.length <= limite ? texto : texto.slice(0, limite);
}

/** A pergunta é `~\S` no banco: vazia não entra. Acima de 4000 é cortada (o chat já limita antes). */
function prepararPergunta(texto: string): string | null {
  if (typeof texto !== "string") return null;
  const t = texto.trim();
  if (t === "") return null;
  return cortar(t, LIMITE_PERGUNTA);
}

/** O título é a primeira pergunta cortada: uma linha só, no máximo 200 caracteres. */
function cortarTitulo(pergunta: string): string {
  const linha = pergunta.replace(/\s+/g, " ").trim();
  return cortar(linha, LIMITE_TITULO).trim();
}

function prepararBlocos(
  blocos: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!blocos || typeof blocos !== "object" || Array.isArray(blocos))
    return null;
  const compacto = JSON.stringify(blocos);
  if (compacto === undefined) return null;
  if (Buffer.byteLength(compacto, "utf8") > LIMITE_BLOCOS_COMPACTO) return null;
  return blocos;
}

/** `ck_iris_turno_ferramentas` só aceita `^[a-z0-9_]{1,64}$`: o que não couber é descartado, não é erro. */
function prepararFerramentas(nomes: string[] | undefined): string[] {
  const saida: string[] = [];
  for (const nome of nomes ?? []) {
    if (saida.length >= LIMITE_FERRAMENTAS) break;
    if (typeof nome !== "string" || !/^[a-z0-9_]{1,64}$/.test(nome)) continue;
    if (!saida.includes(nome)) saida.push(nome);
  }
  return saida;
}

/** `iris_turno_previas_ok`: id uuid minúsculo, estado do vocabulário da `iris_previa`, resumo de 1 a 160. */
function prepararPrevias(
  previas: PreviaDoTurno[] | undefined,
): PreviaDoTurno[] {
  const saida: PreviaDoTurno[] = [];
  for (const p of previas ?? []) {
    if (saida.length >= LIMITE_PREVIAS) break;
    if (!p || typeof p.id !== "string" || !UUID.test(p.id)) continue;
    if (typeof p.estado !== "string" || !ESTADOS_DA_PREVIA.has(p.estado))
      continue;
    const item: PreviaDoTurno = { id: p.id.toLowerCase(), estado: p.estado };
    if (typeof p.resumo === "string") {
      const resumo = cortar(p.resumo.trim(), LIMITE_RESUMO);
      if (resumo !== "") item.resumo = resumo;
    }
    saida.push(item);
  }
  return saida;
}

/* ── Cursor da lista (opaco para a casca) ───────────────────────────────────────────────────────────────── */

function escreverCursor(atualizadaEm: string, id: string): string {
  return Buffer.from(`${atualizadaEm}|${id}`, "utf8").toString("base64url");
}

function lerCursor(cursor: string): { em: string; id: string } | null {
  const texto = Buffer.from(cursor, "base64url").toString("utf8");
  const [em, id] = texto.split("|");
  if (!em || !id) return null;
  /* `Date.parse` aceita «1», que o Postgres recusa (22007 → 503). Só o formato que `escreverCursor` recebe. */
  if (!INSTANTE.test(em) || Number.isNaN(Date.parse(em))) return null;
  if (!UUID.test(id)) return null;
  return { em, id };
}

/* ── Reserva ────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Reserva o turno ANTES do modelo (estado `em_andamento`) e diz o que fazer: `novo` (executa), `reproducao`
 * (devolve o turno guardado, sem chamar o modelo) ou o código de erro da §3.3.
 */
export async function reservarTurno(
  pool: PoolDeConversas,
  quem: Quem,
  pedido: PedidoDeReserva,
): Promise<ResultadoDaReserva> {
  conferirQuem(quem);
  const pergunta = prepararPergunta(pedido.pergunta);
  if (pergunta === null) return { tipo: "erro", codigo: "pergunta_invalida" };

  const cliente = await pool.connect();
  let liberado = false;
  const soltar = (destruir: boolean) => {
    if (liberado) return;
    liberado = true;
    cliente.release(destruir);
  };

  try {
    await cliente.query("BEGIN");
  } catch (e) {
    soltar(erroDeConexao(e));
    throw e;
  }

  let resultado: ResultadoDaReserva;
  try {
    resultado = await reservarNaTransacao(cliente, quem, pedido, pergunta);
  } catch (e) {
    await desfazer(cliente);
    const codigo = codigoDoErro(e);
    if (codigo) {
      soltar(false);
      return { tipo: "erro", codigo };
    }
    soltar(erroDeConexao(e));
    throw e;
  }

  if (resultado.tipo !== "novo") {
    /* Reprodução também desfaz: quem perdeu a corrida da chave pode ter aberto uma conversa sem turno. */
    await desfazer(cliente);
    soltar(false);
    return resultado;
  }

  try {
    await cliente.query("COMMIT");
  } catch {
    /* Resultado DESCONHECIDO (F5 §5 item 4): o pgpool mata a sessão quando o COMMIT é recusado por gatilho
       adiado, então esta conexão NUNCA volta ao pool. A resposta vem de uma releitura em conexão nova. */
    soltar(true);
    return relerPelaChave(
      pool,
      quem,
      pedido.clientRequestId,
      resultado.turnoId,
    );
  }
  soltar(false);
  return resultado;
}

async function desfazer(cliente: PoolClient): Promise<void> {
  try {
    await cliente.query("ROLLBACK");
  } catch {
    /* Sessão morta: quem decide o descarte é o `release` de quem chamou. */
  }
}

async function reservarNaTransacao(
  cx: PoolClient,
  quem: Quem,
  pedido: PedidoDeReserva,
  pergunta: string,
): Promise<ResultadoDaReserva> {
  const existente = await lerPelaChave(
    cx,
    quem.usuarioId,
    pedido.clientRequestId,
  );
  if (existente) {
    return resolverChaveExistente(existente, quem, pedido, pergunta);
  }

  let conversaId = pedido.conversaId ?? null;
  if (conversaId) {
    const c = await cx.query<{ id: string }>(
      `${PRIMARIO}SELECT c.id FROM iris_conversa c
        WHERE c.id = $1 AND c.usuario_id = $2 AND c.escondida_em IS NULL`,
      [conversaId, quem.usuarioId],
    );
    if (!c.rows[0]) return { tipo: "erro", codigo: "nao_encontrada" };
  } else {
    /* 1ª mensagem: conversa e turno na MESMA transação (o gatilho adiado `ck_iris_conversa_tem_turno` exige). */
    const nova = await cx.query<{ id: string }>(
      `${PRIMARIO}INSERT INTO iris_conversa (usuario_id, titulo) VALUES ($1, $2) RETURNING id`,
      [quem.usuarioId, cortarTitulo(pergunta)],
    );
    conversaId = nova.rows[0]!.id;
  }

  const inserido = await cx.query<{ id: string }>(
    `${PRIMARIO}INSERT INTO iris_turno
       (conversa_id, usuario_id, client_request_id, escopo, vendedor_id, pergunta)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (usuario_id, client_request_id) DO NOTHING
     RETURNING id`,
    [
      conversaId,
      quem.usuarioId,
      pedido.clientRequestId,
      quem.escopo,
      quem.vendedorId ?? null,
      pergunta,
    ],
  );
  const linha = inserido.rows[0];
  if (linha) return { tipo: "novo", conversaId, turnoId: linha.id };

  /* Perdeu a corrida da chave: relê na mesma transação (snapshot novo) e desfaz — quem decide é o vencedor. */
  const depois = await lerPelaChave(cx, quem.usuarioId, pedido.clientRequestId);
  if (!depois) {
    throw new Error("conversas: reserva sumiu depois do ON CONFLICT");
  }
  return resolverChaveExistente(depois, quem, pedido, pergunta);
}

async function lerPelaChave(
  cx: PoolClient,
  usuarioId: number,
  chave: string,
): Promise<LinhaDaChave | null> {
  const r = await cx.query<LinhaDaChave>(
    `${PRIMARIO}SELECT t.id, t.conversa_id, t.estado, t.pergunta, t.texto,
            t.escopo, t.vendedor_id, c.escondida_em
       FROM iris_turno t
       JOIN iris_conversa c ON c.id = t.conversa_id
      WHERE t.usuario_id = $1 AND t.client_request_id = $2`,
    [usuarioId, chave],
  );
  return r.rows[0] ?? null;
}

/** Mesma chave, mesmo destino: reprodução; chave com outro texto/conversa: `chave_reutilizada`. */
function resolverChaveExistente(
  t: LinhaDaChave,
  quem: Quem,
  pedido: PedidoDeReserva,
  pergunta: string,
): ResultadoDaReserva {
  /* Spec §3.3 e §3.5: acesso e escopo são revalidados ANTES de qualquer reprodução. Escondida, fora do escopo
     ou purgado (F5 §5 item 6) respondem igual a inexistente, sem devolver o id do turno. */
  if (
    t.escondida_em !== null ||
    !turnoVisivel(paraVisibilidade(t), quem, "reenvio")
  ) {
    return { tipo: "erro", codigo: "nao_encontrada" };
  }
  const mesmaConversa =
    !pedido.conversaId || pedido.conversaId.toLowerCase() === t.conversa_id;
  if (!mesmaConversa || t.pergunta !== pergunta) {
    return { tipo: "erro", codigo: "chave_reutilizada" };
  }
  if (t.estado === "em_andamento") {
    return { tipo: "erro", codigo: "turno_em_andamento", turnoId: t.id };
  }
  return {
    tipo: "reproducao",
    conversaId: t.conversa_id,
    turnoId: t.id,
    desfecho: t.estado as Desfecho,
  };
}

/** Depois de um COMMIT de resultado desconhecido: a reserva valeu? Conexão nova, primário. */
async function relerPelaChave(
  pool: PoolDeConversas,
  quem: Quem,
  chave: string,
  turnoId: string,
): Promise<ResultadoDaReserva> {
  try {
    const r = await pool.query<{ id: string; conversa_id: string }>(
      `${PRIMARIO}SELECT t.id, t.conversa_id
         FROM iris_turno t
        WHERE t.usuario_id = $1 AND t.client_request_id = $2`,
      [quem.usuarioId, chave],
    );
    const t = r.rows[0];
    if (!t || t.id !== turnoId) return { tipo: "erro", codigo: "indisponivel" };
    return { tipo: "novo", conversaId: t.conversa_id, turnoId: t.id };
  } catch {
    return { tipo: "erro", codigo: "indisponivel" };
  }
}

/* ── Conclusão ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Fecha o turno — só se ainda estiver `em_andamento` (F5 §5 item 5). `gravou: false` significa que outra coisa
 * já o fechou (recuperação, conclusão anterior): a chamada não é erro, é tarde.
 */
export async function concluirTurno(
  pool: PoolDeConversas,
  quem: Quem,
  p: ConclusaoDoTurno,
): Promise<{ gravou: boolean }> {
  conferirQuem(quem);
  const texto = p.texto == null ? null : cortar(p.texto, LIMITE_TEXTO);
  const blocos = prepararBlocos(p.blocos);
  const ferramentas = prepararFerramentas(p.ferramentas);
  const previas = prepararPrevias(p.previas);

  try {
    const r = await pool.query(
      `${PRIMARIO}UPDATE iris_turno
          SET estado = $3, texto = $4, blocos = $5, ferramentas = $6, previas = $7
        WHERE id = $1 AND usuario_id = $2 AND estado = 'em_andamento'`,
      [
        p.turnoId,
        quem.usuarioId,
        p.desfecho,
        texto,
        blocos === null ? null : JSON.stringify(blocos),
        ferramentas,
        JSON.stringify(previas),
      ],
    );
    return { gravou: r.rowCount === 1 };
  } catch (e) {
    if (!erroDeConexao(e)) throw e;
    /* Resultado desconhecido: a conexão morreu no meio. Relê o estado em conexão nova. */
    return { gravou: await jaConcluido(pool, quem, p.turnoId, p.desfecho) };
  }
}

async function jaConcluido(
  pool: PoolDeConversas,
  quem: Quem,
  turnoId: string,
  desfecho: Desfecho,
): Promise<boolean> {
  try {
    const r = await pool.query<{ estado: string }>(
      `${PRIMARIO}SELECT t.estado FROM iris_turno t WHERE t.id = $1 AND t.usuario_id = $2`,
      [turnoId, quem.usuarioId],
    );
    return r.rows[0]?.estado === desfecho;
  } catch {
    return false;
  }
}

/* ── Lista ──────────────────────────────────────────────────────────────────────────────────────────────── */

/** 20 por página, por `atualizada_em` (início da última pergunta), sem as escondidas. */
export async function listarConversas(
  pool: PoolDeConversas,
  quem: Quem,
  opcoes: { antes?: string } = {},
): Promise<Resposta<{ conversas: ConversaDaLista[]; proximo?: string }>> {
  conferirQuem(quem);
  const cursor = opcoes.antes ? lerCursor(opcoes.antes) : null;
  if (opcoes.antes && !cursor) return { ok: false, codigo: "cursor_invalido" };

  const r = await pool.query<LinhaDaLista>(
    `${PRIMARIO}SELECT c.id, c.titulo, c.criada_em, c.atualizada_em,
            to_char(c.atualizada_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS atualizada_cursor
       FROM iris_conversa c
      WHERE c.usuario_id = $1
        AND c.escondida_em IS NULL
        AND ($2::timestamptz IS NULL
             OR (c.atualizada_em, c.id) < ($2::timestamptz, $3::uuid))
      ORDER BY c.atualizada_em DESC, c.id DESC
      LIMIT ${POR_PAGINA + 1}`,
    [quem.usuarioId, cursor?.em ?? null, cursor?.id ?? null],
  );

  const temMais = r.rows.length > POR_PAGINA;
  const pagina = temMais ? r.rows.slice(0, POR_PAGINA) : r.rows;
  const porConversa = await turnosDasConversas(
    pool,
    pagina.map((l) => l.id),
  );

  const conversas = pagina.map((l) => {
    const turnos = porConversa.get(l.id) ?? [];
    const visiveis = turnos.filter((t) =>
      turnoVisivel(paraVisibilidade(t), quem, "tela"),
    );
    const ultimo = visiveis[visiveis.length - 1];
    return {
      id: l.id,
      titulo: tituloVisivel(
        l.titulo,
        turnos[0] && paraVisibilidade(turnos[0]),
        quem,
      ),
      criada_em: l.criada_em.toISOString(),
      atualizada_em: l.atualizada_em.toISOString(),
      turnos: visiveis.length,
      ultimo_desfecho: desfechoDe(ultimo?.estado),
    };
  });

  const ultima = pagina[pagina.length - 1];
  return {
    ok: true,
    dados: {
      conversas,
      ...(temMais && ultima
        ? { proximo: escreverCursor(ultima.atualizada_cursor, ultima.id) }
        : {}),
    },
  };
}

/* ── Leitura de uma conversa ────────────────────────────────────────────────────────────────────────────── */

/** `TurnoGuardado[]` visíveis + quantos ficaram escondidos por escopo (spec §3.5, §3.6). */
export async function lerConversa(
  pool: PoolDeConversas,
  quem: Quem,
  conversaId: string,
): Promise<Resposta<ConversaLida>> {
  conferirQuem(quem);
  const conversa = await acharConversa(pool, quem, conversaId);
  if (!conversa) return { ok: false, codigo: "nao_encontrada" };

  const turnos = await turnosDaConversa(pool, conversaId);
  const visiveis = turnos.filter((t) =>
    turnoVisivel(paraVisibilidade(t), quem, "tela"),
  );

  return {
    ok: true,
    dados: {
      id: conversa.id,
      titulo: tituloVisivel(
        conversa.titulo,
        turnos[0] && paraVisibilidade(turnos[0]),
        quem,
      ),
      criada_em: conversa.criada_em.toISOString(),
      turnos: visiveis.map(guardarTurno),
      escondidos: turnos.length - visiveis.length,
    },
  };
}

/* ── Esconder ──────────────────────────────────────────────────────────────────────────────────────────── */

/** Só o dono esconde (D-06/D-11). Esconder de novo não muda a data (gatilho); o banco aceita reexibir. */
export async function esconderConversa(
  pool: PoolDeConversas,
  quem: Quem,
  conversaId: string,
): Promise<Resposta<{ id: string }>> {
  conferirQuem(quem);
  try {
    const r = await pool.query<{ id: string }>(
      `${PRIMARIO}UPDATE iris_conversa SET escondida_em = now()
        WHERE id = $1 AND usuario_id = $2
        RETURNING id`,
      [conversaId, quem.usuarioId],
    );
    const linha = r.rows[0];
    if (!linha) return { ok: false, codigo: "nao_encontrada" };
    return { ok: true, dados: { id: linha.id } };
  } catch (e) {
    return devolverOuRelancar(e);
  }
}

/* ── Histórico do modelo ───────────────────────────────────────────────────────────────────────────────── */

/**
 * D-10: o histórico vem do banco, nunca do corpo do chat. Só turnos que passam na §3.5 — outro escopo,
 * interrompido, falho, sem texto final ou purgado ficam de fora. Conteúdo parcial nunca entra.
 */
export async function historicoParaModelo(
  pool: PoolDeConversas,
  quem: Quem,
  conversaId: string,
  limite: number = LIMITE_HISTORICO,
): Promise<Resposta<TurnoDoHistorico[]>> {
  conferirQuem(quem);
  const conversa = await acharConversa(pool, quem, conversaId);
  if (!conversa) return { ok: false, codigo: "nao_encontrada" };

  const turnos = await turnosDaConversa(pool, conversaId);
  const visiveis = turnos.filter((t) =>
    turnoVisivel(paraVisibilidade(t), quem, "historico"),
  );
  const ultimos = visiveis.slice(Math.max(0, visiveis.length - limite));

  return {
    ok: true,
    dados: ultimos.map((t) => ({
      turnoId: t.id,
      pergunta: t.pergunta ?? "",
      texto: t.texto ?? "",
    })),
  };
}

/* ── Recuperação ───────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Turno `em_andamento` mais velho que a idade vira `interrompido` (spec §3.7). Sem isso, ele trava a conversa
 * (`ux_iris_turno_em_andamento`) e impede a remoção de 1 ano.
 *
 * É a ÚNICA função deste módulo sem `Quem`: ela não é de usuário, é do processo — roda no boot e no agendador e
 * precisa varrer todas as conversas. Não a chame de uma rota.
 */
export async function recuperarInterrompidos(
  pool: PoolDeConversas,
  opcoes: { idadeMinutos?: number; idadeSegundos?: number } = {},
): Promise<{ interrompidos: number }> {
  const idade =
    opcoes.idadeSegundos ??
    (opcoes.idadeMinutos ?? IDADE_INTERROMPIDO_MIN) * 60;
  const r = await pool.query<{ id: string }>(
    `${PRIMARIO}UPDATE iris_turno SET estado = 'interrompido'
      WHERE estado = 'em_andamento'
        AND criado_em < now() - make_interval(secs => $1)
      RETURNING id`,
    [idade],
  );
  return { interrompidos: r.rowCount ?? 0 };
}

/* ── Apoio ─────────────────────────────────────────────────────────────────────────────────────────────── */

async function acharConversa(
  pool: PoolDeConversas,
  quem: Quem,
  conversaId: string,
): Promise<LinhaDaConversa | null> {
  try {
    const r = await pool.query<LinhaDaConversa>(
      `${PRIMARIO}SELECT c.id, c.titulo, c.criada_em
         FROM iris_conversa c
        WHERE c.id = $1 AND c.usuario_id = $2 AND c.escondida_em IS NULL`,
      [conversaId, quem.usuarioId],
    );
    return r.rows[0] ?? null;
  } catch (e) {
    if (codigoDoErro(e) === "nao_encontrada") return null;
    throw e;
  }
}

async function turnosDaConversa(
  pool: PoolDeConversas,
  conversaId: string,
): Promise<LinhaDoTurno[]> {
  const r = await pool.query<LinhaDoTurno>(
    `${PRIMARIO}SELECT ${COLUNAS_DO_TURNO}
       FROM iris_turno t
      WHERE t.conversa_id = $1
      ORDER BY t.criado_em, t.id`,
    [conversaId],
  );
  return r.rows;
}

async function turnosDasConversas(
  pool: PoolDeConversas,
  ids: string[],
): Promise<Map<string, LinhaDoTurno[]>> {
  const mapa = new Map<string, LinhaDoTurno[]>();
  if (ids.length === 0) return mapa;
  const r = await pool.query<LinhaDoTurno>(
    `${PRIMARIO}SELECT ${COLUNAS_DO_TURNO}
       FROM iris_turno t
      WHERE t.conversa_id = ANY($1::uuid[])
      ORDER BY t.conversa_id, t.criado_em, t.id`,
    [ids],
  );
  for (const linha of r.rows) {
    const lista = mapa.get(linha.conversa_id);
    if (lista) lista.push(linha);
    else mapa.set(linha.conversa_id, [linha]);
  }
  return mapa;
}

/** A regra de visibilidade fala `vendedorId`; a coluna é `vendedor_id`. Uma ponte, um lugar. */
function paraVisibilidade(
  t: Pick<
    LinhaDoTurno,
    "escopo" | "vendedor_id" | "estado" | "pergunta" | "texto"
  >,
): TurnoParaVisibilidade {
  return {
    escopo: t.escopo,
    vendedorId: t.vendedor_id,
    estado: t.estado,
    pergunta: t.pergunta,
    texto: t.texto,
  };
}

function guardarTurno(t: LinhaDoTurno): TurnoGuardado {
  return {
    turnoId: t.id,
    pergunta: t.pergunta,
    texto: t.texto,
    desfecho: desfechoDe(t.estado),
    blocos: t.blocos,
    previas: t.previas ?? [],
    criado_em: t.criado_em.toISOString(),
    concluido_em: t.concluido_em ? t.concluido_em.toISOString() : null,
  };
}

/** `em_andamento` não é desfecho: a spec §3.6 não previu, e inventar um valor seria mentira no contrato. */
function desfechoDe(estado: string | undefined): Desfecho | null {
  if (!estado || estado === "em_andamento") return null;
  return estado as Desfecho;
}

/** `22P02` (uuid inválido) e as restrições de dono/escondida viram `nao_encontrada`; o resto sobe. */
function devolverOuRelancar(e: unknown): { ok: false; codigo: CodigoDeErro } {
  const codigo = codigoDoErro(e);
  if (codigo) return { ok: false, codigo };
  throw e;
}
