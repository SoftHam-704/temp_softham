import { Package, Boxes, Car, Tags, ShoppingBag } from "lucide-react";
import {
  CadastroForm,
  type FieldDef,
  type Option,
  type RelationDef,
  type RelRow,
  type SectionDef,
} from "@/lib/forms/BaseForm";
import { maskMoneyBR, maskPercentBR, fmtMoneyBR, fmtPercentBR } from "@/lib/br-format";
import { api } from "@/lib/api";

/* ============================================================
   ProdutoForm — a FICHA do módulo Tabela de Preços (herança de forms).
   Grounding: recon `corpus/referencia/prep-tabela-precos-v1.md` + prints de
   Hamilton (2026-07-05) + backend V1 products.controller (detail L74 / save L293).

   PARTICULARIDADE: a ficha edita DUAS tabelas ao mesmo tempo —
   identidade do produto (`cad_prod`) + o preço na TABELA SELECIONADA
   (`cad_tabelaspre`). Indústria e tabela vêm do CONTEXTO do grid (não são
   campos digitáveis) — a janela injeta em `industria`/`tabela` antes de abrir.
   Salvar = POST /products/save (upsert das duas via fn_upsert_produto).
   ============================================================ */

export type ProdutoRow = {
  id: string; // pro_id
  // contexto injetado pela janela (não editável na ficha):
  industria: string; // pro_industria / itab_idindustria
  tabela: string; // itab_tabela selecionada
  // identidade (cad_prod)
  codigo: string;
  codigoOriginal: string;
  descricao: string;
  ncm: string;
  codigoBarras: string;
  ciclo: string; // 'C' | 'L'
  origem: string; // CST 1 char ou ''
  grupo: string;
  embalagem: string;
  peso: string;
  conversao: string;
  aplicacao: string;
  linhaleve: string;
  linhapesada: string;
  linhaagricola: string;
  linhaamarela: string;
  linhautilitarios: string;
  motocicletas: string;
  offroad: string;
  // preço na tabela selecionada (cad_tabelaspre)
  precobruto: string;
  precopromo: string;
  precoespecial: string;
  prepeso: string;
  ipi: string;
  st: string;
  descontoadd: string;
  grupodesconto: string;
  replicate: string; // "true"/"false" — replicar preço p/ todas as tabelas da indústria
};

function s(r: Record<string, unknown>, k: string): string {
  return r[k] == null ? "" : String(r[k]);
}
function bool(v: unknown): string {
  return v === true || v === "true" || v === "t" ? "true" : "false";
}

export const CICLO_OPTS: Option[] = [
  { value: "C", label: "Corrente" },
  { value: "L", label: "Lançamento" },
];

/* Origem CST/SEFAZ — as opções mais usadas em autopeças (nacional × importado). */
export const ORIGEM_OPTS: Option[] = [
  { value: "", label: "— Não informada —" },
  { value: "0", label: "0 — Nacional" },
  { value: "1", label: "1 — Estrangeira (importação direta)" },
  { value: "2", label: "2 — Estrangeira (mercado interno)" },
  { value: "3", label: "3 — Nacional c/ importação > 40%" },
  { value: "5", label: "5 — Nacional c/ importação ≤ 40%" },
];

export async function loadGrupos(): Promise<Option[]> {
  const { data } = await api.get("/aux/grupos/0");
  const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({
    value: String(r.value ?? r.gru_codigo ?? ""),
    label: String(r.label ?? `${r.gru_codigo} — ${r.gru_nome ?? ""}`),
  }));
}
async function loadGruposDesconto(): Promise<Option[]> {
  const { data } = await api.get("/aux/grupo-desc");
  const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
  return [
    { value: "", label: "Nenhum" },
    ...rows.map((r) => ({
      value: String(r.value ?? r.gde_id ?? ""),
      label: String(r.label ?? `${r.gid ?? ""} — ${r.gde_nome ?? ""}`),
    })),
  ];
}

export class ProdutoForm extends CadastroForm<ProdutoRow> {
  readonly entityName: string = "Produto";
  readonly entityNamePlural: string = "Produtos";
  readonly endpoint = "/products"; // remove usa DELETE /products/:id (padrão); save é sobrescrito

  readonly sections: SectionDef[] = [
    { id: "identificacao", title: "Identificação", icon: Package },
    { id: "caracteristicas", title: "Características", icon: Boxes },
    { id: "linha", title: "Linha de produto", icon: Car },
    { id: "preco", title: "Tabela de preços", icon: Tags },
    { id: "vendas", title: "Quantidades vendidas", icon: ShoppingBag },
    { id: "clientes", title: "Clientes que compraram", icon: ShoppingBag },
  ];

  readonly fields: FieldDef<ProdutoRow>[] = [
    // ── Identificação ──
    { key: "codigo", label: "Código", section: "identificacao", required: true, autoFocus: true },
    {
      key: "codigoOriginal",
      label: "Código original (fabricante)",
      section: "identificacao",
    },
    { key: "descricao", label: "Descrição", section: "identificacao", required: true, size: "lg" },
    { key: "ncm", label: "NCM", section: "identificacao", size: "sm" },
    { key: "codigoBarras", label: "Código de barras (EAN-13)", section: "identificacao" },
    {
      key: "ciclo",
      label: "Ciclo de vida",
      section: "identificacao",
      type: "select",
      options: CICLO_OPTS,
    },
    {
      key: "origem",
      label: "Origem (fiscal)",
      section: "identificacao",
      type: "select",
      options: ORIGEM_OPTS,
    },
    // ── Características ──
    {
      key: "grupo",
      label: "Grupo",
      section: "caracteristicas",
      type: "select",
      loadOptions: loadGrupos,
    },
    {
      key: "embalagem",
      label: "Embalagem (múltiplo)",
      section: "caracteristicas",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "peso",
      label: "Peso (kg)",
      section: "caracteristicas",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "conversao",
      label: "Conversão",
      section: "caracteristicas",
      placeholder: "Ex.: 1 CX = 12 UN",
    },
    { key: "aplicacao", label: "Aplicação", section: "caracteristicas", type: "textarea", span: 2 },
    // ── Linha de produto (7 flags numa linha) ──
    { key: "linhaleve", label: "Leve", section: "linha", type: "toggle", size: "sm", newRow: true },
    { key: "linhapesada", label: "Pesada", section: "linha", type: "toggle", size: "sm" },
    { key: "linhaagricola", label: "Agrícola", section: "linha", type: "toggle", size: "sm" },
    { key: "linhaamarela", label: "Amarela", section: "linha", type: "toggle", size: "sm" },
    { key: "linhautilitarios", label: "Utilitários", section: "linha", type: "toggle", size: "sm" },
    { key: "motocicletas", label: "Motos", section: "linha", type: "toggle", size: "sm" },
    { key: "offroad", label: "Off-road", section: "linha", type: "toggle", size: "sm" },
    // ── Tabela de preços (o preço na tabela selecionada) ──
    {
      key: "precobruto",
      label: "Preço bruto",
      section: "preco",
      mask: maskMoneyBR,
      prefix: "R$",
      size: "sm",
      newRow: true,
      inputMode: "numeric",
    },
    {
      key: "precopromo",
      label: "Preço promo (líquido)",
      section: "preco",
      mask: maskMoneyBR,
      prefix: "R$",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "precoespecial",
      label: "Preço especial",
      section: "preco",
      mask: maskMoneyBR,
      prefix: "R$",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "prepeso",
      label: "Preço/peso (R$/kg)",
      section: "preco",
      mask: maskMoneyBR,
      prefix: "R$",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "ipi",
      label: "IPI",
      section: "preco",
      mask: maskPercentBR,
      suffix: "%",
      size: "sm",
      newRow: true,
      inputMode: "numeric",
    },
    {
      key: "st",
      label: "ST",
      section: "preco",
      mask: maskPercentBR,
      suffix: "%",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "descontoadd",
      label: "Desconto ADD",
      section: "preco",
      mask: maskPercentBR,
      suffix: "%",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "grupodesconto",
      label: "Grupo de desconto",
      section: "preco",
      type: "select",
      loadOptions: loadGruposDesconto,
    },
    {
      key: "replicate",
      label: "Replicar preço para todas as tabelas desta indústria",
      section: "preco",
      type: "toggle",
      span: 2,
    },
  ];

  /* Read-only: histórico do produto (sub-abas do V1) */
  override readonly relations: RelationDef[] = [
    {
      id: "vendas",
      title: "Quantidades vendidas",
      endpoint: (id) => `/products/${id}/sales-summary`,
      idKey: "mes",
      readOnly: true,
      columns: [
        { key: "mes", label: "Mês" },
        { key: "qtd", label: "Quantidade", align: "right" },
      ],
      fields: [],
      emptyRow: () => ({}),
      fromApi: (raw) => {
        // sales-summary (itens_ped): { periodo: "MM/YYYY", total_qtd }
        const r = raw as Record<string, unknown>;
        return { mes: s(r, "periodo") || s(r, "mes"), qtd: s(r, "total_qtd") || s(r, "qtd") };
      },
    },
    {
      id: "clientes",
      title: "Clientes que compraram",
      endpoint: (id) => `/products/${id}/purchase-history`,
      idKey: "cliente",
      readOnly: true,
      columns: [
        { key: "cliente", label: "Cliente" },
        { key: "data", label: "Última compra" },
      ],
      fields: [],
      emptyRow: () => ({}),
      fromApi: (raw) => {
        // purchase-history (itens_ped): { cliente_nome, ultima_compra }
        const r = raw as Record<string, unknown>;
        return {
          cliente: s(r, "cliente_nome") || s(r, "cli_nomred"),
          data: (s(r, "ultima_compra") || s(r, "data")).slice(0, 10),
        };
      },
    },
  ];

  emptyRecord(): ProdutoRow {
    return {
      id: "",
      industria: "",
      tabela: "",
      codigo: "",
      codigoOriginal: "",
      descricao: "",
      ncm: "",
      codigoBarras: "",
      ciclo: "C",
      origem: "",
      grupo: "",
      embalagem: "",
      peso: "",
      conversao: "",
      aplicacao: "",
      linhaleve: "false",
      linhapesada: "false",
      linhaagricola: "false",
      linhaamarela: "false",
      linhautilitarios: "false",
      motocicletas: "false",
      offroad: "false",
      precobruto: "",
      precopromo: "",
      precoespecial: "",
      prepeso: "",
      ipi: "",
      st: "",
      descontoadd: "",
      grupodesconto: "",
      replicate: "false",
    };
  }

  override displayName(r: ProdutoRow): string {
    return r.descricao || r.codigo;
  }

  fromApi(raw: unknown): ProdutoRow {
    const r = raw as Record<string, unknown>;
    const base = this.emptyRecord();
    return {
      ...base,
      id: s(r, "pro_id"),
      industria: s(r, "pro_industria") || s(r, "itab_idindustria"),
      tabela: s(r, "itab_tabela"),
      codigo: s(r, "pro_codprod"),
      codigoOriginal: s(r, "pro_codigooriginal"),
      descricao: s(r, "pro_nome"),
      ncm: s(r, "pro_ncm"),
      codigoBarras: s(r, "pro_codbarras"),
      ciclo: s(r, "pro_ciclo") || "C",
      origem: s(r, "pro_origem"),
      grupo: s(r, "pro_grupo"),
      embalagem: s(r, "pro_embalagem") === "0" ? "" : s(r, "pro_embalagem"),
      peso: s(r, "pro_peso") === "0" ? "" : s(r, "pro_peso"),
      conversao: s(r, "pro_conversao"),
      aplicacao: s(r, "pro_aplicacao"),
      linhaleve: bool(r["pro_linhaleve"]),
      linhapesada: bool(r["pro_linhapesada"]),
      linhaagricola: bool(r["pro_linhaagricola"]),
      linhaamarela: bool(r["pro_linhaamarela"]),
      linhautilitarios: bool(r["pro_linhautilitarios"]),
      motocicletas: bool(r["pro_motocicletas"]),
      offroad: bool(r["pro_offroad"]),
      precobruto: fmtMoneyBR(r["itab_precobruto"]),
      precopromo: fmtMoneyBR(r["itab_precopromo"]),
      precoespecial: fmtMoneyBR(r["itab_precoespecial"]),
      prepeso: fmtMoneyBR(r["itab_prepeso"]),
      ipi: fmtPercentBR(r["itab_ipi"]),
      st: fmtPercentBR(r["itab_st"]),
      descontoadd: fmtPercentBR(r["itab_descontoadd"]),
      grupodesconto: s(r, "itab_grupodesconto"),
      replicate: "false",
    };
  }

  /* toApi não é usado pelo save padrão (sobrescrito abaixo), mas mantém o contrato. */
  toApi(draft: ProdutoRow): unknown {
    return this.saveBody(draft);
  }

  private numBR(v: string): number {
    if (!v) return 0;
    const n = Number(String(v).replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }

  private saveBody(d: ProdutoRow) {
    return {
      industria: d.industria,
      tabela: d.tabela,
      codigo: d.codigo,
      codigoOriginal: d.codigoOriginal,
      descricao: d.descricao,
      ncm: d.ncm,
      codigoBarras: d.codigoBarras,
      ciclo: d.ciclo || "C",
      origem: d.origem || "",
      grupo: d.grupo ? Number(d.grupo) : null,
      embalagem: d.embalagem ? Number(d.embalagem) : null,
      peso: this.numBR(d.peso),
      conversao: d.conversao,
      aplicacao: d.aplicacao,
      linhaleve: d.linhaleve === "true",
      linhapesada: d.linhapesada === "true",
      linhaagricola: d.linhaagricola === "true",
      linhaamarela: d.linhaamarela === "true",
      linhautilitarios: d.linhautilitarios === "true",
      motocicletas: d.motocicletas === "true",
      offroad: d.offroad === "true",
      // preços: vazio = zerar (semântica do V1); impostos vazio = não mexer → mandamos o número
      precobruto: this.numBR(d.precobruto),
      precopromo: this.numBR(d.precopromo),
      precoespecial: this.numBR(d.precoespecial),
      prepeso: this.numBR(d.prepeso),
      ipi: this.numBR(d.ipi),
      st: this.numBR(d.st),
      descontoadd: this.numBR(d.descontoadd),
      grupodesconto: d.grupodesconto ? Number(d.grupodesconto) : null,
      replicate: d.replicate === "true",
    };
  }

  /** Carrega a ficha (produto + preço na tabela selecionada). */
  async loadDetail(proId: string, tabela: string): Promise<ProdutoRow> {
    const { data } = await api.get(`/products/detail/${proId}`, { params: { tabela } });
    const row = this.fromApi(data?.data ?? data);
    row.tabela = tabela; // garante o contexto mesmo se o produto não tiver preço nessa tabela
    return row;
  }

  /** Salvar = POST /products/save (upsert das duas tabelas via função PL/pgSQL). */
  override async save(draft: ProdutoRow): Promise<ProdutoRow> {
    const { data } = await api.post("/products/save", this.saveBody(this.beforeSave(draft)));
    const newId = String((data?.id ?? data?.data?.pro_id ?? draft.id) || "");
    return { ...draft, id: newId };
  }

  override deleteConfirm(r: ProdutoRow) {
    return {
      title: `Excluir "${this.displayName(r)}"?`,
      desc: "O produto é excluído DEFINITIVAMENTE do catálogo (e seus preços em todas as tabelas). Se estiver em pedidos, o banco bloqueia a exclusão.",
      action: "Sim, excluir",
    };
  }

  override savedToast(): string {
    return "Produto salvo.";
  }
  override removedToast(): string {
    return "Produto excluído.";
  }
}

export const produtoForm = new ProdutoForm();
