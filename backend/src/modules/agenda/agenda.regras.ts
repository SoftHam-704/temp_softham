/**
 * REGRAS PURAS DA AGENDA (sem banco): validação e normalização do que o REP manda.
 *
 * Rito do Módulo — estranhezas do V1 (`RepOne/backend/src/modules/agenda`) ajustadas na ENTRADA:
 *  1. «Adiar» no V1 punha `status='adiada'`, e `adiada` NÃO entra em «hoje», «atrasadas» nem no aviso: a tarefa adiada
 *     sumia dos contadores. No V2 adiar só MOVE a data/hora (e conta `vezes_adiada`); o status continua `pendente`.
 *  2. O aviso do V1 disparava também para tarefa SEM hora (às 00:00 do dia). No V2 só compromisso COM hora gera aviso.
 *  3. O V1 gravava `criado_por` (a coluna NÃO existe no `softhamdev`): o INSERT falharia. O V2 não grava o que não há.
 *  4. «EM BRANCO PRESERVA» (Hamilton, 2026-07-05): no PUT, campo em branco/ausente NÃO é tocado. Apagar de verdade é
 *     ação EXPLÍCITA: `limpar: ["hora_inicio", ...]` (só os campos opcionais da lista `LIMPAVEIS`).
 */

export const TIPOS = [
  "tarefa",
  "lembrete",
  "visita",
  "reuniao",
  "followup",
  "cobranca",
] as const;
/** `adiada` é legado do V1 (lido, nunca mais gravado pelo V2). */
export const STATUS = [
  "pendente",
  "em_andamento",
  "concluida",
  "cancelada",
] as const;
export const PRIORIDADES = ["A", "M", "B"] as const;
/** Campos opcionais que o REP pode APAGAR de propósito (via `limpar`). */
export const LIMPAVEIS = [
  "descricao",
  "hora_inicio",
  "hora_fim",
  "cliente_id",
] as const;

export type CamposAgenda = {
  titulo?: string;
  descricao?: string | null;
  tipo?: string;
  data_inicio?: string;
  hora_inicio?: string | null;
  hora_fim?: string | null;
  status?: string;
  prioridade?: string;
  cliente_id?: number | null;
  lembrete_ativo?: boolean;
  lembrete_antes?: number;
};

export type ErroCampo = { campo: string; mensagem: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export const vazio = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === "string" && v.trim() === "");

export function dataValida(v: unknown): v is string {
  if (typeof v !== "string" || !ISO.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Valida o corpo. `criar=true`: título e data obrigatórios e os defaults entram (tipo tarefa, prioridade M, aviso 15 min).
 * `criar=false` (PUT): só entra o que veio PREENCHIDO; `limpar` apaga o que foi pedido explicitamente.
 */
export function validarEntrada(
  corpo: Record<string, unknown>,
  criar: boolean,
): { campos: CamposAgenda; limpar: string[]; erros: ErroCampo[] } {
  const erros: ErroCampo[] = [];
  const campos: CamposAgenda = {};
  const b = corpo ?? {};

  const limpar: string[] = [];
  if (b["limpar"] !== undefined) {
    const lista = Array.isArray(b["limpar"]) ? b["limpar"] : [];
    for (const c of lista) {
      if (!(LIMPAVEIS as readonly string[]).includes(String(c)))
        erros.push({ campo: "limpar", mensagem: `Não dá para apagar «${c}».` });
      else if (!limpar.includes(String(c))) limpar.push(String(c));
    }
  }

  // título
  if (!vazio(b["titulo"])) {
    const t = String(b["titulo"]).trim();
    if (t.length > 200)
      erros.push({
        campo: "titulo",
        mensagem: "Título com no máximo 200 letras.",
      });
    else campos.titulo = t;
  } else if (criar)
    erros.push({ campo: "titulo", mensagem: "Informe o título." });

  // data
  if (!vazio(b["data_inicio"])) {
    if (!dataValida(b["data_inicio"]))
      erros.push({
        campo: "data_inicio",
        mensagem: "Data inválida (use AAAA-MM-DD).",
      });
    else campos.data_inicio = b["data_inicio"];
  } else if (criar)
    erros.push({ campo: "data_inicio", mensagem: "Informe a data." });

  // horas
  for (const k of ["hora_inicio", "hora_fim"] as const) {
    if (!vazio(b[k])) {
      const h = String(b[k]).trim();
      if (!HORA.test(h))
        erros.push({ campo: k, mensagem: "Hora inválida (use HH:MM)." });
      else campos[k] = h.length === 5 ? `${h}:00` : h;
    }
  }

  // descrição
  if (!vazio(b["descricao"])) {
    const d = String(b["descricao"]).trim();
    if (d.length > 2000)
      erros.push({
        campo: "descricao",
        mensagem: "Descrição com no máximo 2000 letras.",
      });
    else campos.descricao = d;
  }

  // listas fechadas
  if (!vazio(b["tipo"])) {
    if (!(TIPOS as readonly string[]).includes(String(b["tipo"])))
      erros.push({ campo: "tipo", mensagem: "Tipo inválido." });
    else campos.tipo = String(b["tipo"]);
  } else if (criar) campos.tipo = "tarefa";

  if (!vazio(b["status"])) {
    if (!(STATUS as readonly string[]).includes(String(b["status"])))
      erros.push({ campo: "status", mensagem: "Situação inválida." });
    else campos.status = String(b["status"]);
  } else if (criar) campos.status = "pendente";

  if (!vazio(b["prioridade"])) {
    if (!(PRIORIDADES as readonly string[]).includes(String(b["prioridade"])))
      erros.push({ campo: "prioridade", mensagem: "Prioridade inválida." });
    else campos.prioridade = String(b["prioridade"]);
  } else if (criar) campos.prioridade = "M";

  // cliente
  if (!vazio(b["cliente_id"])) {
    const n = Number(b["cliente_id"]);
    if (!Number.isInteger(n) || n <= 0)
      erros.push({ campo: "cliente_id", mensagem: "Cliente inválido." });
    else campos.cliente_id = n;
  }

  // aviso
  if (typeof b["lembrete_ativo"] === "boolean")
    campos.lembrete_ativo = b["lembrete_ativo"];
  else if (b["lembrete_ativo"] === "true" || b["lembrete_ativo"] === "false")
    campos.lembrete_ativo = b["lembrete_ativo"] === "true";
  else if (criar) campos.lembrete_ativo = true;

  if (!vazio(b["lembrete_antes"])) {
    const n = Number(b["lembrete_antes"]);
    if (!Number.isInteger(n) || n < 0 || n > 1440)
      erros.push({
        campo: "lembrete_antes",
        mensagem: "Avisar entre 0 e 1440 minutos antes.",
      });
    else campos.lembrete_antes = n;
  } else if (criar) campos.lembrete_antes = 15;

  // coerência (só quando as duas horas estão no corpo)
  if (
    campos.hora_inicio &&
    campos.hora_fim &&
    campos.hora_fim < campos.hora_inicio
  )
    erros.push({
      campo: "hora_fim",
      mensagem: "A hora final é antes da inicial.",
    });

  // não se preenche e apaga o mesmo campo
  for (const c of limpar)
    if ((campos as Record<string, unknown>)[c] !== undefined)
      erros.push({
        campo: c,
        mensagem: "Campo preenchido e marcado para apagar ao mesmo tempo.",
      });

  return { campos, limpar, erros };
}

/** Intervalo `de`/`ate` da lista (AAAA-MM-DD); ausente = sem limite naquele lado. */
export function validarIntervalo(
  de: unknown,
  ate: unknown,
): { de: string | null; ate: string | null; erro?: string } {
  const d = vazio(de) ? null : String(de);
  const a = vazio(ate) ? null : String(ate);
  if ((d && !dataValida(d)) || (a && !dataValida(a)))
    return {
      de: null,
      ate: null,
      erro: "Informe de/ate no formato AAAA-MM-DD.",
    };
  if (d && a && a < d)
    return { de: null, ate: null, erro: "O fim do período é antes do início." };
  return { de: d, ate: a };
}
