import { Megaphone, Handshake, CalendarRange, Target, FileText } from "lucide-react";
import { CadastroForm, type FieldDef, type Option, type SectionDef } from "@/lib/forms/BaseForm";
import { fmtMoneyBR, fmtPercentBR, maskMoneyBR, maskPercentBR } from "@/lib/br-format";
import { api } from "@/lib/api";
import {
  BASES_APURACAO,
  corpoDaCampanha,
  ehDeQuantidade,
  ESCOPOS,
  JANELAS_HISTORICO,
  STATUS_CAMPANHA,
  TIPOS_CAMPANHA,
  type CampanhaRow,
} from "@/lib/campanhas";
import { CampanhaMetaPainel } from "@/components/mdi/campanhas/CampanhaMetaPainel";

/* ============================================================
   CampanhaForm — Campanhas (Movimentações) na HERANÇA DE FORMS.
   Anatomia: backend V2 `modules/campanhas` (Onda 3) + V1 `modules/campanhas` (tela de 1.716 linhas com abas
   Planejamento/Monitoramento/Auditoria → aqui seções navegáveis; abas em ficha estão aposentadas).
   - /campanhas (lista na carteira, POST cria, PUT edita, sem DELETE: «excluir» = CANCELAR, como o V1 fazia pela situação)
   - Rito: a META é do servidor (o V1 gravava a simulação que o navegador mandava); parâmetros da meta congelam fora da
     Simulação; ativar exige meta > 0; dias úteis = régua da casa; o lançamento manual de progresso não foi portado.
   - «EM BRANCO PRESERVA»: campo vazio no editar não apaga (o servidor ignora o vazio).
   ============================================================ */

const s = (r: Record<string, unknown>, k: string): string => (r[k] == null ? "" : String(r[k]));
const rowsOf = (data: unknown): Record<string, unknown>[] =>
  ((data as { data?: unknown })?.data ?? data ?? []) as Record<string, unknown>[];

async function loadClientes(): Promise<Option[]> {
  const { data } = await api.get("/aux/clientes");
  return rowsOf(data).map((r) => ({
    value: String(r.value ?? r.cli_codigo ?? ""),
    label: String(r.label ?? r.cli_nome ?? ""),
  }));
}
async function loadIndustrias(): Promise<Option[]> {
  const { data } = await api.get("/aux/industrias");
  return rowsOf(data).map((r) => ({
    value: String(r.for_codigo ?? r.value ?? ""),
    label: String(r.for_nomered ?? r.for_nome ?? r.label ?? ""),
  }));
}
async function loadPromotores(): Promise<Option[]> {
  const { data } = await api.get("/aux/vendedores");
  return [
    { value: "", label: "— sem promotor —" },
    ...rowsOf(data).map((r) => ({
      value: String(r.ven_codigo ?? r.value ?? ""),
      label: String(r.ven_nome ?? r.label ?? ""),
    })),
  ];
}

const dataValida = (v: string) =>
  v && !/^\d{4}-\d{2}-\d{2}$/.test(v) ? "Data inválida." : undefined;

export class CampanhaForm extends CadastroForm<CampanhaRow> {
  readonly entityName = "Campanha";
  readonly entityNamePlural = "Campanhas";
  readonly endpoint = "/campanhas";

  readonly sections: SectionDef[] = [
    { id: "ident", title: "A campanha", icon: Megaphone },
    { id: "parceiros", title: "Cliente e indústria", icon: Handshake },
    { id: "periodos", title: "Períodos e meta", icon: CalendarRange },
    { id: "meta", title: "Simulação e andamento", icon: Target },
    { id: "detalhes", title: "Detalhes", icon: FileText },
  ];

  readonly fields: FieldDef<CampanhaRow>[] = [
    {
      key: "descricao",
      label: "Nome da campanha",
      section: "ident",
      required: true,
      size: "full",
      autoFocus: true,
    },
    {
      key: "tipo",
      label: "Tipo",
      section: "ident",
      type: "select",
      options: TIPOS_CAMPANHA,
      size: "third",
    },
    {
      key: "status",
      label: "Situação",
      section: "ident",
      type: "select",
      options: STATUS_CAMPANHA,
      size: "third",
      hint: "Ativar exige meta maior que zero.",
    },
    {
      key: "tipoPeriodo",
      label: "Janela de histórico",
      section: "ident",
      type: "select",
      options: JANELAS_HISTORICO,
      size: "third",
    },
    {
      key: "clienteId",
      label: "Cliente",
      section: "parceiros",
      type: "select",
      loadOptions: loadClientes,
      required: true,
      size: "md",
    },
    {
      key: "industriaId",
      label: "Indústria",
      section: "parceiros",
      type: "select",
      loadOptions: loadIndustrias,
      required: true,
      size: "md",
    },
    {
      key: "escopo",
      label: "Vale para",
      section: "parceiros",
      type: "select",
      options: ESCOPOS,
      size: "third",
      hint: "A rede soma todas as filiais (a rede fica congelada na criação).",
    },
    {
      key: "baseApuracao",
      label: "Medir pelo que",
      section: "parceiros",
      type: "select",
      options: BASES_APURACAO,
      size: "third",
      hint: "Mix mede sempre o que ele comprou.",
    },
    {
      key: "promotorId",
      label: "Promotor (opcional)",
      section: "parceiros",
      type: "select",
      loadOptions: loadPromotores,
      size: "third",
    },
    {
      key: "baseIni",
      label: "Histórico de",
      section: "periodos",
      type: "date",
      size: "sm",
      validate: dataValida,
    },
    {
      key: "baseFim",
      label: "Histórico até",
      section: "periodos",
      type: "date",
      size: "sm",
      validate: dataValida,
    },
    {
      key: "campIni",
      label: "Campanha de",
      section: "periodos",
      type: "date",
      size: "sm",
      required: true,
      validate: dataValida,
    },
    {
      key: "campFim",
      label: "Campanha até",
      section: "periodos",
      type: "date",
      size: "sm",
      required: true,
      validate: (v, d) =>
        dataValida(v) ??
        (v && d.campIni && v < d.campIni ? "Termina antes de começar." : undefined),
    },
    {
      key: "crescimento",
      label: "Crescimento",
      section: "periodos",
      mask: maskPercentBR,
      suffix: "%",
      inputMode: "numeric",
      size: "sm",
      newRow: true,
    },
    {
      key: "metaQtd",
      label: "Meta (quantidade)",
      section: "periodos",
      mask: (v) => v.replace(/\D/g, "").slice(0, 9),
      inputMode: "numeric",
      size: "sm",
      hint: "Só Mix, Positivação e Volume.",
      validate: (v, d) =>
        ehDeQuantidade(d.tipo) && !d.id && !v ? "Informe a meta deste tipo." : undefined,
    },
    {
      key: "verba",
      label: "Verba solicitada",
      section: "periodos",
      mask: maskMoneyBR,
      prefix: "R$",
      inputMode: "numeric",
      size: "sm",
    },
    { key: "tema", label: "Tema", section: "detalhes", size: "md" },
    {
      key: "equipe",
      label: "Equipe de vendas",
      section: "detalhes",
      inputMode: "numeric",
      size: "sm",
      mask: (v) => v.replace(/\D/g, "").slice(0, 4),
    },
    { key: "setor", label: "Setor", section: "detalhes", size: "md" },
    { key: "regiao", label: "Região", section: "detalhes", size: "md" },
    { key: "observacao", label: "Observação", section: "detalhes", type: "textarea", span: 2 },
    {
      key: "justificativa",
      label: "Justificativa",
      section: "detalhes",
      type: "textarea",
      span: 2,
    },
    { key: "premiacoes", label: "Premiações", section: "detalhes", type: "textarea", span: 2 },
  ];

  emptyRecord(): CampanhaRow {
    return {
      id: "",
      descricao: "",
      tipo: "CRESCIMENTO",
      status: "SIMULACAO",
      tipoPeriodo: "TRIMESTRAL",
      clienteId: "",
      clienteNome: "",
      industriaId: "",
      industriaNome: "",
      escopo: "FILIAL",
      rede: "",
      baseApuracao: "SELL_IN",
      promotorId: "",
      baseIni: "",
      baseFim: "",
      campIni: "",
      campFim: "",
      crescimento: "20,00",
      metaQtd: "",
      metaValor: "",
      verba: "",
      tema: "",
      setor: "",
      regiao: "",
      equipe: "",
      observacao: "",
      justificativa: "",
      premiacoes: "",
    };
  }

  override tituloNovo(): string {
    return "Nova campanha";
  }

  override displayName(r: CampanhaRow): string {
    return r.descricao || "Campanha";
  }

  override sectionPanel(sectionId: string) {
    return sectionId === "meta" ? CampanhaMetaPainel : undefined;
  }

  fromApi(raw: unknown): CampanhaRow {
    const r = raw as Record<string, unknown>;
    const qtd = Number(r["cmp_meta_qtd_total"] ?? 0);
    return {
      id: s(r, "cmp_codigo"),
      descricao: s(r, "cmp_descricao"),
      tipo: s(r, "cmp_tipo") || "CRESCIMENTO",
      status: s(r, "cmp_status") || "SIMULACAO",
      tipoPeriodo: s(r, "cmp_tipo_periodo") || "TRIMESTRAL",
      clienteId: s(r, "cmp_cliente_id"),
      clienteNome: s(r, "cliente_nomred") || s(r, "cliente_nome"),
      industriaId: s(r, "cmp_industria_id"),
      industriaNome: s(r, "industria_nomered") || s(r, "industria_nome"),
      escopo: s(r, "cmp_escopo") || "FILIAL",
      rede: s(r, "cmp_rede"),
      baseApuracao: s(r, "cmp_base_apuracao") || "SELL_IN",
      promotorId: s(r, "cmp_promotor_id"),
      baseIni: s(r, "cmp_periodo_base_ini").slice(0, 10),
      baseFim: s(r, "cmp_periodo_base_fim").slice(0, 10),
      campIni: s(r, "cmp_campanha_ini").slice(0, 10),
      campFim: s(r, "cmp_campanha_fim").slice(0, 10),
      crescimento: fmtPercentBR(r["cmp_perc_crescimento"]),
      metaQtd: qtd > 0 ? String(Math.round(qtd)) : "",
      metaValor: fmtMoneyBR(r["cmp_meta_valor_total"]),
      verba: fmtMoneyBR(r["cmp_verba_solicitada"]),
      tema: s(r, "cmp_tema"),
      setor: s(r, "cmp_setor"),
      regiao: s(r, "cmp_regiao"),
      equipe: Number(r["cmp_equipe_vendas"] ?? 0) > 0 ? s(r, "cmp_equipe_vendas") : "",
      observacao: s(r, "cmp_observacao"),
      justificativa: s(r, "cmp_justificativa"),
      premiacoes: s(r, "cmp_premiacoes"),
    };
  }

  toApi(d: CampanhaRow): unknown {
    return corpoDaCampanha(d);
  }

  /** Sem DELETE (como no V1): «excluir» é CANCELAR — a campanha fica no histórico com a situação Cancelada. */
  override async remove(id: string): Promise<void> {
    await api.put(`${this.endpoint}/${id}`, { cmp_status: "CANCELADA" });
  }

  override deleteConfirm(r: CampanhaRow) {
    return {
      title: `Cancelar a campanha "${this.displayName(r)}"?`,
      desc: "Campanha não se apaga: ela passa a Cancelada e continua no histórico (como no V1). Dá para reabrir mudando a situação.",
      action: "Sim, cancelar",
    };
  }

  override savedToast(isNew: boolean): string {
    return isNew ? "Campanha criada. A meta foi calculada pelo servidor." : "Campanha atualizada.";
  }
  override removedToast(): string {
    return "Campanha cancelada.";
  }
}

export const campanhaForm = new CampanhaForm();
