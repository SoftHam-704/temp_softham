import { CalendarRange, ListChecks } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { CadastroForm, type FieldDef, type Option, type SectionDef } from "@/lib/forms/BaseForm";
import { opcoesDeClientes, opcoesDeIndustrias } from "@/lib/forms/opcoesCadastro";

/* ============================================================
   PromoClienteForm — PROMOÇÃO DO CLIENTE (raspa R3b; V1 `FichaClientePage.tsx:2070-2145` + migration 091).
   Regra fechada do V1 (Hamilton, 21/07/2026): UMA promoção ATIVA por cliente × indústria; importar = SUBSTITUIR (a anterior é
   desativada, nunca apagada); o valor amarra no PRODUTO: desconto % (modo D) OU preço líquido (modo L).
   O REP cola a planilha (código e valor por linha); quem lê, valida, casa o código e calcula é o SERVIDOR. A tela só leva o
   texto e mostra o que voltou (códigos não encontrados, linhas ignoradas). O motor do pedido aplica a promo vigente na data
   do pedido. Excluir = DESATIVAR (deixa de valer nos próximos pedidos; os já gravados não mudam).
   ============================================================ */

export type PromoClienteRow = {
  id: string;
  cliente: string;
  clienteNome: string;
  industria: string;
  industriaNome: string;
  modo: string;
  modoRotulo: string;
  dataInicio: string;
  dataFim: string;
  vigencia: string;
  situacao: string;
  descricao: string;
  itens: string;
  itensTexto: string;
};

const MODOS: Option[] = [
  { value: "D", label: "Desconto % sobre o preço" },
  { value: "L", label: "Preço líquido fixo" },
];

const s = (r: Record<string, unknown>, k: string): string => (r[k] == null ? "" : String(r[k]));

export class PromoClienteForm extends CadastroForm<PromoClienteRow> {
  readonly entityName = "Promoção do cliente";
  readonly entityNamePlural = "Promoções do cliente";
  readonly endpoint = "/promo-cliente";

  readonly sections: SectionDef[] = [
    { id: "promo", title: "Cliente, indústria e vigência", icon: CalendarRange },
    {
      id: "itens",
      title: "Itens da promoção",
      icon: ListChecks,
      hint: "Cole do Excel: um produto por linha, código e valor",
    },
  ];

  readonly fields: FieldDef<PromoClienteRow>[] = [
    {
      key: "cliente",
      label: "Cliente",
      section: "promo",
      type: "select",
      loadOptions: opcoesDeClientes,
      required: true,
      lockOnEdit: true,
      autoFocus: true,
      size: "md",
    },
    {
      key: "industria",
      label: "Indústria",
      section: "promo",
      type: "select",
      loadOptions: opcoesDeIndustrias,
      required: true,
      lockOnEdit: true,
      size: "md",
    },
    {
      key: "modo",
      label: "Tipo",
      section: "promo",
      type: "select",
      options: MODOS,
      required: true,
      size: "third",
      newRow: true,
    },
    {
      key: "dataInicio",
      label: "Vale de",
      section: "promo",
      type: "date",
      required: true,
      size: "third",
    },
    {
      key: "dataFim",
      label: "Até",
      section: "promo",
      type: "date",
      required: true,
      size: "third",
      validate: (v, d) =>
        v && d.dataInicio && v < d.dataInicio ? "O fim não pode ser antes do início." : undefined,
    },
    {
      key: "descricao",
      label: "Descrição",
      section: "promo",
      size: "full",
      placeholder: "ex.: Campanha de Natal",
    },
    {
      key: "itensTexto",
      label: "Itens (código e valor por linha)",
      section: "itens",
      type: "textarea",
      rows: 9,
      required: true,
      size: "full",
      placeholder: "AL-2527;12,50\nAL-253;8",
      hint: "Separe por TAB (colado do Excel) ou ponto e vírgula. Desconto: 0 a 100. Preço líquido: maior que zero. Ao gravar, a promoção ativa anterior deste cliente nesta indústria é desativada.",
    },
  ];

  emptyRecord(): PromoClienteRow {
    return {
      id: "",
      cliente: "",
      clienteNome: "",
      industria: "",
      industriaNome: "",
      modo: "D",
      modoRotulo: "",
      dataInicio: "",
      dataFim: "",
      vigencia: "",
      situacao: "",
      descricao: "",
      itens: "",
      itensTexto: "",
    };
  }

  override tituloNovo(): string {
    return "Nova promoção do cliente";
  }

  override displayName(r: PromoClienteRow): string {
    return [r.clienteNome, r.industriaNome].filter(Boolean).join(" · ") || "Promoção";
  }

  fromApi(raw: unknown): PromoClienteRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "promo_id"),
      cliente: s(r, "cli_codigo"),
      clienteNome: s(r, "cliente"),
      industria: s(r, "for_codigo"),
      industriaNome: s(r, "industria"),
      modo: s(r, "modo") || "D",
      modoRotulo: s(r, "modo_rotulo"),
      dataInicio: s(r, "data_inicio"),
      dataFim: s(r, "data_fim"),
      vigencia: s(r, "vigencia_txt"),
      situacao: s(r, "situacao"),
      descricao: s(r, "descricao"),
      itens: s(r, "itens"),
      itensTexto: s(r, "itens_texto"),
    };
  }

  toApi(d: PromoClienteRow): unknown {
    return {
      cli_codigo: d.cliente,
      for_codigo: d.industria,
      modo: d.modo,
      data_inicio: d.dataInicio,
      data_fim: d.dataFim,
      descricao: d.descricao,
      itens_texto: d.itensTexto,
    };
  }

  /** A ficha completa: a lista não traz os itens; ao abrir, vêm do servidor no formato «código;valor» para reimportar. */
  override async carregar(linha: PromoClienteRow): Promise<PromoClienteRow> {
    const { data } = await api.get(`${this.endpoint}/${linha.id}`);
    return this.afterLoad(this.fromApi(data?.data ?? data));
  }

  /** Importar/reimportar: o servidor devolve também o que não casou — vira aviso (nunca some em silêncio). */
  override async save(draft: PromoClienteRow): Promise<PromoClienteRow> {
    const body = this.toApi(this.beforeSave(draft));
    const { data } = draft.id
      ? await api.put(`${this.endpoint}/${draft.id}`, body)
      : await api.post(this.endpoint, body);
    const avisos: string[] = Array.isArray(data?.avisos) ? data.avisos : [];
    const nao: string[] = Array.isArray(data?.codigos_nao_encontrados)
      ? data.codigos_nao_encontrados
      : [];
    if (avisos.length) {
      toast.warning(
        avisos.join(" ") +
          (nao.length
            ? ` Não encontrados: ${nao.slice(0, 10).join(", ")}${nao.length > 10 ? "…" : ""}.`
            : ""),
        { duration: 9000 },
      );
    }
    const salvo = this.afterLoad(this.fromApi(data?.data ?? data));
    return { ...salvo, itensTexto: draft.itensTexto };
  }

  override deleteConfirm(r: PromoClienteRow): { title: string; desc: string; action: string } {
    return {
      title: `Desativar a promoção de ${this.displayName(r)}?`,
      desc: "Ela deixa de valer nos próximos pedidos; os pedidos já gravados não mudam. A promoção fica no histórico (não é apagada).",
      action: "Desativar",
    };
  }

  override savedToast(isNew: boolean): string {
    return isNew ? "Promoção importada." : "Promoção reimportada: a anterior foi desativada.";
  }

  override removedToast(): string {
    return "Promoção desativada.";
  }
}

export const promoClienteForm = new PromoClienteForm();
