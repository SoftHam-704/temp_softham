import { Receipt, FileText } from "lucide-react";
import { CadastroForm, type FieldDef, type Option, type SectionDef } from "@/lib/forms/BaseForm";
import { fmtMoneyBR, maskMoneyBR } from "@/lib/br-format";
import { api } from "@/lib/api";

/* ============================================================
   DespesaForm — Despesas de Viagem (Movimentações) na HERANÇA DE FORMS.
   Anatomia: backend V2 `modules/despesas` (Onda 3) + V1 `modules/despesas` (web só listava; o lançamento era do celular).
   - /despesas (CRUD; DELETE definitivo, como no V1 — a tabela não tem situação)
   - Rito: a categoria vem do SERVIDOR (lista fixa do V1, 18 itens); o valor vai como o REP digitou ("1.234,56") e é lido
     no servidor — a tela não faz conta de dinheiro; o V1 não editava (errou = apagar e lançar de novo): aqui edita.
   - «EM BRANCO PRESERVA»: valor/km/descrição em branco no editar não apagam nada (o servidor ignora o vazio).
   - A despesa é de QUEM GASTOU: o servidor grava no vendedor ligado ao usuário (o REP não escolhe o dono).
   ============================================================ */

export type DespesaRow = {
  id: string;
  data: string;
  categoria: string;
  valor: string;
  km: string;
  descricao: string;
  vendedorNome: string;
};

const s = (r: Record<string, unknown>, k: string): string => (r[k] == null ? "" : String(r[k]));

/** As categorias são do servidor (fonte única); carregadas uma vez por ficha. */
async function loadCategorias(): Promise<Option[]> {
  const { data } = await api.get("/despesas/categorias");
  return ((data?.data ?? []) as string[]).map((c) => ({ value: c, label: c }));
}

/** Data ISO → dd/mm/aaaa (só exibição). */
export function dataBR(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const hoje = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export class DespesaForm extends CadastroForm<DespesaRow> {
  readonly entityName = "Despesa";
  readonly entityNamePlural = "Despesas de Viagem";
  readonly endpoint = "/despesas";

  readonly sections: SectionDef[] = [
    { id: "gasto", title: "O gasto", icon: Receipt },
    { id: "obs", title: "Detalhes", icon: FileText },
  ];

  readonly fields: FieldDef<DespesaRow>[] = [
    {
      key: "data",
      label: "Data",
      section: "gasto",
      type: "date",
      required: true,
      size: "third",
      autoFocus: true,
    },
    {
      key: "categoria",
      label: "Categoria",
      section: "gasto",
      type: "select",
      loadOptions: loadCategorias,
      required: true,
      size: "lg",
    },
    {
      key: "valor",
      label: "Valor",
      section: "gasto",
      mask: maskMoneyBR,
      prefix: "R$",
      inputMode: "numeric",
      placeholder: "0,00",
      size: "third",
      validate: (v, d) =>
        !d.id && (!v || v === "0,00") ? "Informe um valor maior que zero." : undefined,
    },
    {
      key: "km",
      label: "Km rodados",
      section: "gasto",
      mask: (v) => v.replace(/\D/g, "").slice(0, 6),
      inputMode: "numeric",
      size: "sm",
      hint: "Opcional.",
    },
    {
      key: "descricao",
      label: "Descrição",
      section: "obs",
      type: "textarea",
      span: 2,
      placeholder: "Ex.: pedágio da rota norte, almoço com o comprador…",
    },
  ];

  emptyRecord(): DespesaRow {
    return {
      id: "",
      data: hoje(),
      categoria: "",
      valor: "",
      km: "",
      descricao: "",
      vendedorNome: "",
    };
  }

  override tituloNovo(): string {
    return "Nova despesa";
  }

  override displayName(r: DespesaRow): string {
    return r.categoria ? `${r.categoria} · ${dataBR(r.data)}` : "Despesa";
  }

  fromApi(raw: unknown): DespesaRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "desp_id"),
      data: s(r, "desp_data").slice(0, 10),
      categoria: s(r, "desp_categoria"),
      valor: fmtMoneyBR(r["desp_valor"]),
      km: s(r, "desp_km"),
      descricao: s(r, "desp_descricao"),
      vendedorNome: s(r, "vendedor_nome"),
    };
  }

  toApi(d: DespesaRow): unknown {
    return {
      desp_data: d.data,
      desp_categoria: d.categoria,
      desp_valor: d.valor,
      desp_km: d.km,
      desp_descricao: d.descricao,
    };
  }

  override deleteConfirm(r: DespesaRow) {
    return {
      title: `Excluir a despesa "${this.displayName(r)}"?`,
      desc: "A despesa é apagada DEFINITIVAMENTE (como no V1: despesa não tem situação inativa).",
      action: "Sim, excluir",
    };
  }

  override savedToast(isNew: boolean): string {
    return isNew ? "Despesa lançada." : "Despesa atualizada.";
  }
  override removedToast(): string {
    return "Despesa excluída.";
  }
}

export const despesaForm = new DespesaForm();
