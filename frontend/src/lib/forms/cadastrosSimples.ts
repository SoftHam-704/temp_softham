import { MapPin, Map as MapIcon, Layers, Percent, FileText, MapPinned } from "lucide-react";
import {
  CadastroForm,
  type FieldDef,
  type Option,
  type RelationDef,
  type SectionDef,
} from "@/lib/forms/BaseForm";
import { maskPercentBR, fmtPercentBR } from "@/lib/br-format";
import { api } from "@/lib/api";

/* ============================================================
   CADASTROS SIMPLES — 4 classes na HERANÇA DE FORMS.
   Anatomia extraída do backend V1 em 2026-07-05 (batedor):
   - /setores    → set_*  (DELETE HARD, FK 23503 se em uso)
   - /regioes    → reg_*  (DELETE HARD; M:M cidades fica pra rodada própria)
   - /grupos     → gru_*  (DELETE HARD)
   - /grupo-desc → gde_*  (DELETE HARD; gid UNIQUE)
   Todos hard-delete → deleteConfirm honesto (nada de "inativado").
   ============================================================ */

const HARD_DELETE = (nome: string, oQue: string) => ({
  title: `Excluir "${nome}"?`,
  desc: `${oQue} é excluído DEFINITIVAMENTE (não é inativação). Se estiver em uso em outros registros, o sistema bloqueia a exclusão.`,
  action: "Sim, excluir",
});

function s(r: Record<string, unknown>, k: string): string {
  return r[k] == null ? "" : String(r[k]);
}

function numBR(v: string): number {
  if (!v) return 0;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

const SIM_NAO: Option[] = [
  { value: "true", label: "Sim" },
  { value: "false", label: "Não" },
];

/* ———————————————————————— Setores / Bairros ———————————————————————— */

export type SetorRow = {
  id: string;
  nome: string;
  cidadeId: string;
  ordem: string;
  cor: string;
  ativo: string;
  obs: string;
};

export class SetorForm extends CadastroForm<SetorRow> {
  readonly entityName = "Setor";
  readonly entityNamePlural = "Setores / Bairros";
  readonly endpoint = "/setores";

  readonly sections: SectionDef[] = [
    { id: "dados", title: "Dados do setor", icon: MapPin },
    { id: "obs", title: "Observações", icon: FileText },
  ];

  readonly fields: FieldDef<SetorRow>[] = [
    {
      key: "nome",
      label: "Nome do setor / bairro",
      section: "dados",
      required: true,
      span: 2,
      autoFocus: true,
    },
    {
      key: "cidadeId",
      label: "Cidade",
      section: "dados",
      type: "select",
      loadOptions: async () => {
        // /aux/cidades (V2, porta 3002) — o "/cidades" antigo caía no catch-all
        // /api → backend V1. Catálogo GLOBAL: 5.569 cidades ativas, por isso o
        // limite alto; o backend recusa acima do teto em vez de cortar calado.
        const { data } = await api.get("/aux/cidades", {
          params: { limit: 6000 },
        });
        const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
        return rows.map((r) => ({
          value: s(r, "cid_codigo"),
          label: [s(r, "cid_nome"), s(r, "cid_uf")].filter(Boolean).join(" · "),
        }));
      },
    },
    {
      key: "ordem",
      label: "Ordem de exibição",
      section: "dados",
      size: "sm",
      inputMode: "numeric",
      placeholder: "0",
    },
    { key: "cor", label: "Cor (hex)", section: "dados", placeholder: "#FFD200" },
    { key: "ativo", label: "Ativo", section: "dados", type: "toggle", options: SIM_NAO },
    { key: "obs", label: "Observações", section: "obs", type: "textarea", span: 2 },
  ];

  emptyRecord(): SetorRow {
    return { id: "", nome: "", cidadeId: "", ordem: "0", cor: "#FFD200", ativo: "true", obs: "" };
  }

  override displayName(r: SetorRow): string {
    return r.nome;
  }

  fromApi(raw: unknown): SetorRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "set_codigo"),
      nome: s(r, "set_nome"),
      cidadeId: s(r, "set_cidade_id"),
      ordem: s(r, "set_ordem") || "0",
      cor: s(r, "set_cor") || "#FFD200",
      ativo: r["set_ativo"] === false || r["set_ativo"] === "false" ? "false" : "true",
      obs: s(r, "set_obs"),
    };
  }

  toApi(draft: SetorRow): unknown {
    return {
      set_nome: draft.nome,
      set_cidade_id: draft.cidadeId ? Number(draft.cidadeId) : null,
      set_ordem: draft.ordem ? Number(draft.ordem) : 0,
      set_cor: draft.cor || "#FFD200",
      set_ativo: draft.ativo === "true",
      set_obs: draft.obs,
    };
  }

  override deleteConfirm(r: SetorRow) {
    return HARD_DELETE(this.displayName(r), "O setor");
  }

  override removedToast(): string {
    return "Setor excluído.";
  }
}

/* ———————————————————————— Regiões ———————————————————————— */

export type RegiaoRow = { id: string; descricao: string };

export class RegiaoForm extends CadastroForm<RegiaoRow> {
  readonly entityName = "Região";
  readonly entityNamePlural = "Regiões";
  readonly endpoint = "/regioes";

  readonly sections: SectionDef[] = [
    { id: "dados", title: "Dados da região", icon: MapIcon },
    {
      id: "cidades",
      title: "Cidades da região",
      icon: MapPin,
      hint: "M:M cidades_regioes — incluir/remover; sem edição no V1",
    },
  ];

  /* Vínculo região×cidades (cidades_regioes): GET/POST /regioes/{id}/cidades,
     DELETE /regioes/{id}/cidades/{cid}. Sem PUT no V1 → grade noEdit. */
  override readonly relations: RelationDef[] = [
    {
      id: "cidades",
      title: "Cidades da região",
      endpoint: (id) => `/regioes/${id}/cidades`,
      idKey: "cid_codigo",
      addLabel: "Adicionar cidade",
      noEdit: true,
      columns: [
        { key: "cid_nome", label: "Cidade" },
        { key: "cid_uf", label: "UF" },
      ],
      fields: [
        {
          key: "cid_id",
          label: "Cidade",
          section: "",
          type: "select",
          required: true,
          loadOptions: async () => {
            // /aux/cidades (V2, porta 3002) — o "/cidades" antigo caía no catch-all
            // /api → backend V1. Catálogo GLOBAL: 5.569 cidades ativas, por isso o
            // limite alto; o backend recusa acima do teto em vez de cortar calado.
            const { data } = await api.get("/aux/cidades", {
              params: { limit: 6000 },
            });
            const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
            return rows.map((r) => ({
              value: s(r, "cid_codigo"),
              label: [s(r, "cid_nome"), s(r, "cid_uf")].filter(Boolean).join(" · "),
            }));
          },
        },
      ],
      emptyRow: () => ({ cid_id: "" }),
      toApi: (row) => ({ cid_id: Number(row.cid_id) }),
    },
  ];

  readonly fields: FieldDef<RegiaoRow>[] = [
    {
      key: "descricao",
      label: "Descrição da região",
      section: "dados",
      required: true,
      span: 2,
      autoFocus: true,
    },
  ];

  emptyRecord(): RegiaoRow {
    return { id: "", descricao: "" };
  }

  override displayName(r: RegiaoRow): string {
    return r.descricao;
  }

  fromApi(raw: unknown): RegiaoRow {
    const r = raw as Record<string, unknown>;
    return { id: s(r, "reg_codigo"), descricao: s(r, "reg_descricao") };
  }

  toApi(draft: RegiaoRow): unknown {
    return { reg_descricao: draft.descricao };
  }

  override deleteConfirm(r: RegiaoRow) {
    return HARD_DELETE(this.displayName(r), "A região");
  }

  override removedToast(): string {
    return "Região excluída.";
  }
}

/* ———————————————————————— Grupos de Produtos ———————————————————————— */

export type GrupoRow = {
  id: string;
  nome: string;
  percomiss: string;
  usaPercomiss: string;
};

export class GrupoForm extends CadastroForm<GrupoRow> {
  readonly entityName = "Grupo";
  readonly entityNamePlural = "Grupos de Produtos";
  readonly endpoint = "/grupos";

  readonly sections: SectionDef[] = [
    { id: "dados", title: "Dados do grupo", icon: Layers },
    { id: "comissao", title: "Comissão própria por grupo", icon: Percent, soMaster: true },
  ];

  readonly fields: FieldDef<GrupoRow>[] = [
    {
      key: "nome",
      label: "Nome do grupo",
      section: "dados",
      required: true,
      span: 2,
      autoFocus: true,
    },
    {
      /* V1: "Usar % próprio para comissão do preposto" — preposto = o
         sub-representante/vendedor. Quando ligado, o % abaixo prevalece. */
      key: "usaPercomiss",
      label: "Usar % próprio para comissão do preposto",
      section: "comissao",
      soMaster: true,
      type: "toggle",
      options: SIM_NAO,
    },
    {
      key: "percomiss",
      label: "% comissão do preposto",
      section: "comissao",
      soMaster: true,
      mask: maskPercentBR,
      suffix: "%",
      size: "sm",
      inputMode: "numeric",
      hint: "Só entra no cálculo quando o toggle acima estiver ligado.",
    },
  ];

  emptyRecord(): GrupoRow {
    return { id: "", nome: "", percomiss: "", usaPercomiss: "false" };
  }

  override displayName(r: GrupoRow): string {
    return r.nome;
  }

  fromApi(raw: unknown): GrupoRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "gru_codigo"),
      nome: s(r, "gru_nome"),
      percomiss: fmtPercentBR(r["gru_percomiss"]),
      usaPercomiss:
        r["gru_usa_percomiss"] === true || r["gru_usa_percomiss"] === "true" ? "true" : "false",
    };
  }

  toApi(draft: GrupoRow): unknown {
    return {
      gru_nome: draft.nome,
      gru_percomiss: numBR(draft.percomiss),
      gru_usa_percomiss: draft.usaPercomiss === "true",
    };
  }

  override deleteConfirm(r: GrupoRow) {
    return HARD_DELETE(this.displayName(r), "O grupo");
  }

  override removedToast(): string {
    return "Grupo excluído.";
  }
}

/* ———————————————————————— Grupos de Descontos ———————————————————————— */

export type GrupoDescRow = {
  id: string;
  gid: string;
  nome: string;
  /** resumo dos níveis não-zero pra grade (ex.: "50,00% / 10,00%") — só exibição */
  niveis: string;
} & Record<`desc${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`, string>;

const DESCS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export class GrupoDescForm extends CadastroForm<GrupoDescRow> {
  readonly entityName = "Grupo de Descontos";
  readonly entityNamePlural = "Grupos de Descontos";
  readonly endpoint = "/grupo-desc";

  readonly sections: SectionDef[] = [
    { id: "dados", title: "Identificação", icon: Percent },
    { id: "descontos", title: "Cascata de descontos", icon: Percent },
  ];

  readonly fields: FieldDef<GrupoDescRow>[] = [
    {
      key: "gid",
      label: "Identificador",
      section: "dados",
      required: true,
      size: "sm",
      autoFocus: true,
      hint: "Sigla ÚNICA do grupo (ex.: IMP) — o backend rejeita duplicada.",
    },
    { key: "nome", label: "Descrição", section: "dados", size: "lg" },
    ...DESCS.map((n): FieldDef<GrupoDescRow> => ({
      key: `desc${n}`,
      label: `${n}º`,
      section: "descontos",
      newRow: n === 1,
      mask: maskPercentBR,
      suffix: "%",
      size: "xs",
      inputMode: "numeric",
    })),
  ];

  emptyRecord(): GrupoDescRow {
    return {
      id: "",
      gid: "",
      nome: "",
      niveis: "",
      desc1: "",
      desc2: "",
      desc3: "",
      desc4: "",
      desc5: "",
      desc6: "",
      desc7: "",
      desc8: "",
      desc9: "",
    };
  }

  override displayName(r: GrupoDescRow): string {
    return r.nome || r.gid;
  }

  fromApi(raw: unknown): GrupoDescRow {
    const r = raw as Record<string, unknown>;
    const out = {
      id: s(r, "gde_id"),
      gid: s(r, "gid"),
      nome: s(r, "gde_nome"),
      niveis: "",
    } as GrupoDescRow;
    const partes: string[] = [];
    for (const n of DESCS) {
      const f = fmtPercentBR(r[`gde_desc${n}`]);
      out[`desc${n}`] = f;
      if (f) partes.push(`${f}%`);
    }
    out.niveis = partes.join(" / ") || "—";
    return out;
  }

  toApi(draft: GrupoDescRow): unknown {
    const out: Record<string, unknown> = { gid: draft.gid, gde_nome: draft.nome };
    for (const n of DESCS) out[`gde_desc${n}`] = numBR(draft[`desc${n}`]);
    return out;
  }

  override deleteConfirm(r: GrupoDescRow) {
    return HARD_DELETE(this.displayName(r), "O grupo de descontos");
  }

  override removedToast(): string {
    return "Grupo de descontos excluído.";
  }
}

/* ———————————————————————— Área de Atuação ————————————————————————
   Catálogo public.area_atu (atu_id/atu_descricao/atu_sel). O cliente marca
   suas áreas na ficha (seção Áreas, toggle atua_cli). CRUD do catálogo:
   /area-atuacao — create/update/delete são SUPERADMIN no backend (403 se não).
   Estranheza ajustada (Rito): atu_sel (flag "selecionar", default 'S') vira o
   toggle honesto "Disponível para clientes". Hard-delete com trava de FK. */

export type AreaAtuRow = {
  id: string;
  descricao: string;
  disponivel: string;
};

export class AreaAtuForm extends CadastroForm<AreaAtuRow> {
  readonly entityName = "Área de atuação";
  readonly entityNamePlural = "Áreas de Atuação";
  readonly endpoint = "/area-atuacao";

  readonly sections: SectionDef[] = [{ id: "dados", title: "Dados da área", icon: MapPinned }];

  readonly fields: FieldDef<AreaAtuRow>[] = [
    {
      key: "descricao",
      label: "Descrição da área",
      section: "dados",
      required: true,
      size: "lg",
      autoFocus: true,
      hint: "Ex.: Serviços · Varejo · Atacado · Agropecuária — o cliente marca as dele na ficha.",
    },
    {
      key: "disponivel",
      label: "Disponível para clientes",
      section: "dados",
      type: "toggle",
      size: "sm",
      hint: "Se ligado, aparece na lista que o cliente marca (era o atu_sel do V1).",
    },
  ];

  emptyRecord(): AreaAtuRow {
    return { id: "", descricao: "", disponivel: "true" };
  }

  override displayName(r: AreaAtuRow): string {
    return r.descricao;
  }

  fromApi(raw: unknown): AreaAtuRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "atu_id"),
      descricao: s(r, "atu_descricao"),
      disponivel: r["atu_sel"] === "N" ? "false" : "true",
    };
  }

  toApi(draft: AreaAtuRow): unknown {
    return {
      atu_descricao: draft.descricao,
      atu_sel: draft.disponivel === "false" ? "N" : "S",
    };
  }

  override deleteConfirm(r: AreaAtuRow) {
    return HARD_DELETE(this.displayName(r), "A área de atuação");
  }

  override removedToast(): string {
    return "Área de atuação excluída.";
  }
}

export const setorForm = new SetorForm();
export const regiaoForm = new RegiaoForm();
export const grupoForm = new GrupoForm();
export const grupoDescForm = new GrupoDescForm();
export const areaAtuForm = new AreaAtuForm();
