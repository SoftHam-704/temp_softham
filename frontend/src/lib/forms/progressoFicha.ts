/* ============================================================
   PROGRESSO DA FICHA — só uma DICA de preenchimento (F6 passo 5).
   Conta, por seção de campos, quantos já têm algo digitado. Não valida,
   não bloqueia, não muda regra: o ÚNICO obrigatório continua sendo o código
   e "em branco preserva" (regra nº 6) segue intacto — campo vazio não é erro.
   Seções de relacionamento (grades filhas) e `soon` ficam de fora: não têm
   campo no rascunho. Toggles ficam de fora: sempre têm valor.
   ============================================================ */

import type { BaseForm } from "@/lib/forms/BaseForm";

export type ProgressoSecao = { preenchidos: number; total: number };

const preenchido = (v: unknown) => String(v ?? "").trim() !== "";

export function progressoPorSecao<T extends { id: string }>(
  form: BaseForm<T>,
  draft: T,
): Record<string, ProgressoSecao> {
  const out: Record<string, ProgressoSecao> = {};
  for (const sec of form.sections) {
    if (sec.soon || form.relationOf(sec.id)) continue;
    const campos = form.fieldsOf(sec.id).filter((f) => f.type !== "toggle");
    if (campos.length === 0) continue;
    out[sec.id] = {
      total: campos.length,
      preenchidos: campos.filter((f) => preenchido(draft[f.key as keyof T])).length,
    };
  }
  return out;
}

/** Percentual geral (0–100) somando todas as seções contadas. */
export function percentualGeral(p: Record<string, ProgressoSecao>): number {
  let pre = 0;
  let tot = 0;
  for (const x of Object.values(p)) {
    pre += x.preenchidos;
    tot += x.total;
  }
  return tot === 0 ? 0 : Math.round((pre / tot) * 100);
}
