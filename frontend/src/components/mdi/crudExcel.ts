import type { FieldDef } from "@/lib/forms/BaseForm";

/* ============================================================
   crudExcel — o conteúdo do «Exportar Excel» da `CrudWindow` (cadastro COMPLETO: os campos da ficha que o usuário vê).
   Separado da janela para ser provado sem navegador (Raspa R1, 30/11/2026).

   Regras:
   - Campo de IMAGEM não vai à planilha (o logotipo é um data URL de milhares de caracteres: virava uma célula ilegível).
   - TOGGLE sai com o RÓTULO da opção que o campo declara («Ativa», «Público», «Sim»). Correção: antes só `true`, "S",
     "A" e "1" viravam «Sim» — e os toggles dos cadastros guardam "true"/"false" como TEXTO, então o Plano de Contas e o
     Centro de Custo saíam com «Não» em toda linha ativa. Valor sem opção correspondente segue a regra antiga.
   - Quem chama passa os campos JÁ filtrados pelo sigilo (`visiveis`): o % de comissão não chega aqui para quem não é
     master.
   ============================================================ */

type Campo = Pick<
  FieldDef<Record<string, unknown> & { id: string }>,
  "key" | "label" | "type" | "options"
>;

export function camposDoExcel<C extends Campo>(campos: C[]): C[] {
  return campos.filter((f) => f.type !== "image");
}

export function celulaDoCampo(f: Campo, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (f.type === "toggle") {
    const op = f.options?.find((o) => o.value === String(v));
    if (op) return op.label;
    return v === true || v === "S" || v === "A" || v === "1" ? "Sim" : "Não";
  }
  return String(v);
}

export function linhasDoExcel(campos: Campo[], linhas: Array<Record<string, unknown>>): string[][] {
  const cs = camposDoExcel(campos);
  return linhas.map((r) => cs.map((f) => celulaDoCampo(f, r[f.key])));
}
