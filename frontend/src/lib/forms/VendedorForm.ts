import {
  UserCheck,
  MapPin,
  Phone,
  Briefcase,
  FileText,
  Factory,
  Map as MapIcon,
  Target,
} from "lucide-react";
import {
  CadastroForm,
  type FieldDef,
  type Option,
  type RelationDef,
  type RelRow,
  type SectionDef,
} from "@/lib/forms/BaseForm";
import {
  maskPhoneBR,
  maskCEP,
  maskMoneyBR,
  maskPercentBR,
  maskDDMM,
  fmtMoneyBR,
  fmtPercentBR,
  isValidEmail,
  onlyDigits,
  fetchViaCep,
} from "@/lib/br-format";
import { api } from "@/lib/api";

/* ============================================================
   VendedorForm — módulo Vendedores na HERANÇA DE FORMS.
   Anatomia: batedor 2026-07-05 + grep no sellers.controller.ts:
   - /sellers (CRUD; DELETE HARD linha 175)
   - filhos: industries (PK vin_industria; PUT só atualiza vin_percom),
     regions (SEM PUT — só incluir/remover), metas (PK met_id;
     duplicidade vendedor+ano+indústria barrada no backend).
   Estranhezas do V1 ajustadas na entrada (ver corpus/modulo-vendedores).
   ============================================================ */

export type VendedorRow = {
  id: string;
  nome: string;
  cpf: string;
  rg: string;
  ctps: string;
  aniversario: string;
  filiacao: string;
  cep: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  fone1: string;
  fone2: string;
  email: string;
  dtAdmissao: string;
  dtDemissao: string;
  status: "ativo" | "inativo";
  cumpreMetas: "S" | "N";
  codUsu: string;
  nomeUsu: string;
  obs: string;
};

const UFS: Option[] =
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO"
    .split(" ")
    .map((uf) => ({ value: uf, label: uf }));

const MES_KEYS = [
  "met_jan",
  "met_fev",
  "met_mar",
  "met_abr",
  "met_mai",
  "met_jun",
  "met_jul",
  "met_ago",
  "met_set",
  "met_out",
  "met_nov",
  "met_dez",
] as const;
const MES_LABELS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

function s(r: Record<string, unknown>, k: string): string {
  return r[k] == null ? "" : String(r[k]);
}

function numBR(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function rowsOf(data: unknown): Record<string, unknown>[] {
  const d = data as { data?: unknown };
  return (Array.isArray(d?.data) ? d.data : Array.isArray(data) ? data : []) as Record<
    string,
    unknown
  >[];
}

function relStr(raw: unknown): RelRow {
  const out: RelRow = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>))
    out[k] = v == null ? "" : String(v);
  return out;
}

async function loadIndustrias(): Promise<Option[]> {
  const { data } = await api.get("/aux/industrias");
  return rowsOf(data).map((r) => ({
    value: s(r, "for_codigo"),
    label: s(r, "for_nomered") || s(r, "for_nome"),
  }));
}

async function loadRegioes(): Promise<Option[]> {
  const { data } = await api.get("/regioes");
  return rowsOf(data).map((r) => ({
    value: s(r, "reg_codigo"),
    label: s(r, "reg_descricao"),
  }));
}

type UsuarioParaLigar = {
  codigo: number;
  usuario: string | null;
  nome: string | null;
  sobrenome: string | null;
  ativo: boolean;
  ven_codigo: number | null;
  ven_nome: string | null;
};

export function rotuloDoUsuario(u: UsuarioParaLigar): string {
  const nome = [u.nome, u.sobrenome]
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return [
    `${(u.usuario ?? "").trim() || "(sem login)"}${nome ? ` — ${nome}` : ""} (código ${u.codigo})`,
    u.ativo ? "" : "inativo",
    u.ven_codigo ? `ligado a ${u.ven_nome ?? `vendedor ${u.ven_codigo}`}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

async function opcoesDeUsuario(): Promise<Option[]> {
  const { data } = await api.get("/sellers/user-options");
  const linhas = (data?.data ?? []) as UsuarioParaLigar[];
  return linhas.map((u) => ({ value: String(u.codigo), label: rotuloDoUsuario(u) }));
}

export class VendedorForm extends CadastroForm<VendedorRow> {
  readonly entityName = "Vendedor";
  readonly entityNamePlural = "Vendedores";
  readonly endpoint = "/sellers";

  readonly sections: SectionDef[] = [
    { id: "ident", title: "Identificação", icon: UserCheck },
    { id: "endereco", title: "Endereço", icon: MapPin },
    { id: "contato", title: "Contato", icon: Phone },
    { id: "prof", title: "Dados profissionais", icon: Briefcase },
    { id: "obs", title: "Observações", icon: FileText },
    { id: "industrias", title: "Indústrias atendidas", icon: Factory },
    { id: "regioes", title: "Regiões de atuação", icon: MapIcon },
    { id: "metas", title: "Metas anuais", icon: Target },
  ];

  readonly fields: FieldDef<VendedorRow>[] = [
    {
      key: "nome",
      label: "Nome completo",
      section: "ident",
      required: true,
      span: 2,
      autoFocus: true,
    },
    { key: "cpf", label: "CPF", section: "ident", inputMode: "numeric" },
    { key: "rg", label: "RG", section: "ident" },
    { key: "ctps", label: "CTPS", section: "ident" },
    {
      // 🔴 correção do Rito (medição no banco 2026-08-04): ven_aniversario é
      // varchar(6) — dia+mês, SEM ano ("22/09", "0705"...). Um type="date"
      // manda "YYYY-MM-DD" (10 chars) e estoura no primeiro save. Texto com
      // máscara DD/MM (5 chars), dentro do limite da coluna.
      key: "aniversario",
      label: "Aniversário",
      section: "ident",
      mask: maskDDMM,
      placeholder: "DD/MM",
      inputMode: "numeric",
      hint: "Só dia e mês — o cadastro não guarda o ano de nascimento.",
    },
    { key: "filiacao", label: "Filiação", section: "ident", span: 2 },

    {
      key: "cep",
      label: "CEP",
      section: "endereco",
      mask: maskCEP,
      placeholder: "00000-000",
      inputMode: "numeric",
      hint: "Saia do campo — buscamos o endereço.",
      onBlurAsync: async (draft, { patch, setError, setBusy }) => {
        if (onlyDigits(draft.cep).length !== 8) return;
        setBusy(true);
        const addr = await fetchViaCep(draft.cep);
        setBusy(false);
        if (!addr) {
          setError("CEP não encontrado.");
          return;
        }
        setError(undefined);
        patch({
          endereco: addr.logradouro || draft.endereco,
          bairro: addr.bairro || draft.bairro,
          cidade: addr.cidade || draft.cidade,
          uf: addr.uf || draft.uf,
        });
      },
    },
    { key: "endereco", label: "Endereço", section: "endereco" },
    { key: "bairro", label: "Bairro", section: "endereco" },
    { key: "cidade", label: "Cidade", section: "endereco" },
    { key: "uf", label: "UF", section: "endereco", type: "select", options: UFS },

    { key: "fone1", label: "Telefone 1", section: "contato", mask: maskPhoneBR, inputMode: "tel" },
    { key: "fone2", label: "Telefone 2", section: "contato", mask: maskPhoneBR, inputMode: "tel" },
    {
      key: "email",
      label: "E-mail",
      section: "contato",
      inputMode: "email",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },

    { key: "dtAdmissao", label: "Data de admissão", section: "prof", type: "date" },
    { key: "dtDemissao", label: "Data de demissão", section: "prof", type: "date" },
    {
      key: "status",
      label: "Status",
      section: "prof",
      type: "toggle",
      options: [
        { value: "ativo", label: "ATIVO" },
        { value: "inativo", label: "INATIVO" },
      ],
    },
    {
      key: "cumpreMetas",
      label: "Cumpre metas?",
      section: "prof",
      type: "toggle",
      options: [
        { value: "S", label: "SIM" },
        { value: "N", label: "NÃO" },
      ],
      hint: "Não = funcionário de serviço interno: não vende, não visita e não aparece como vendedor no fechamento — os clientes da carteira dele somam em «Sem dono» (ven_cumpremetas).",
    },
    {
      key: "codUsu",
      label: "Usuário do sistema (login)",
      section: "prof",
      type: "select",
      loadOptions: opcoesDeUsuario,
      opcaoVazia: "— Sem usuário —",
      rotuloForaDaLista: (v) => `Código ${v} — usuário não encontrado na lista`,
      hint: "Liga o vendedor ao login do sistema. Cada usuário só pode estar ligado a um vendedor.",
    },

    { key: "obs", label: "Observações", section: "obs", type: "textarea", span: 2 },
  ];

  /* —— filhos —— */
  override readonly relations: RelationDef[] = [
    {
      id: "industrias",
      title: "Indústrias atendidas",
      endpoint: (id) => `/sellers/${id}/industries`,
      idKey: "vin_industria",
      addLabel: "Vincular indústria",
      columns: [
        { key: "industria_nome", label: "Indústria" },
        { key: "vin_percom", label: "% comissão", align: "right", mono: true, soMaster: true },
      ],
      fields: [
        {
          key: "vin_industria",
          label: "Indústria",
          section: "",
          type: "select",
          required: true,
          lockOnEdit: true,
          loadOptions: loadIndustrias,
        },
        {
          key: "vin_percom",
          label: "% comissão",
          section: "",
          soMaster: true, // sigilo: só o master vê (lib/sigiloComissao.ts)
          mask: maskPercentBR,
          suffix: "%",
          size: "sm",
          inputMode: "numeric",
        },
      ],
      emptyRow: () => ({ vin_industria: "", vin_percom: "" }),
      fromApi: (raw) => {
        const r = relStr(raw);
        if (!r.industria_nome) r.industria_nome = r.for_nomered || r.for_nome || "";
        r.vin_percom = fmtPercentBR(r.vin_percom);
        return r;
      },
      toApi: (row) => ({
        vin_industria: Number(row.vin_industria),
        vin_percom: numBR(row.vin_percom),
      }),
    },
    {
      id: "regioes",
      title: "Regiões de atuação",
      endpoint: (id) => `/sellers/${id}/regions`,
      idKey: "vin_regiao",
      addLabel: "Adicionar região",
      noEdit: true, // V1 não tem PUT — só incluir/remover
      columns: [{ key: "reg_nome", label: "Região" }],
      fields: [
        {
          key: "vin_regiao",
          label: "Região",
          section: "",
          type: "select",
          required: true,
          loadOptions: loadRegioes,
        },
      ],
      emptyRow: () => ({ vin_regiao: "" }),
      toApi: (row) => ({ vin_regiao: Number(row.vin_regiao) }),
    },
    {
      id: "metas",
      title: "Metas anuais",
      endpoint: (id) => `/sellers/${id}/metas`,
      idKey: "met_id",
      addLabel: "Nova meta",
      columns: [
        { key: "met_ano", label: "Ano", mono: true },
        { key: "industria_nome", label: "Indústria" },
        { key: "totalAno", label: "Total do ano", align: "right", mono: true },
      ],
      fields: [
        {
          key: "met_ano",
          label: "Ano",
          section: "",
          required: true,
          lockOnEdit: true,
          inputMode: "numeric",
          placeholder: String(new Date().getFullYear()),
        },
        {
          key: "met_industria",
          label: "Indústria",
          section: "",
          type: "select",
          required: true,
          lockOnEdit: true,
          loadOptions: loadIndustrias,
        },
        ...MES_KEYS.map((k, i): FieldDef<RelRow> => ({
          key: k,
          label: MES_LABELS[i],
          section: "",
          mask: maskMoneyBR,
          inputMode: "numeric",
          placeholder: "0,00",
        })),
      ],
      emptyRow: () => ({
        met_id: "",
        met_ano: String(new Date().getFullYear()),
        met_industria: "",
        ...Object.fromEntries(MES_KEYS.map((k) => [k, ""])),
      }),
      fromApi: (raw) => {
        const r = relStr(raw);
        if (!r.industria_nome) r.industria_nome = r.for_nomered || r.for_nome || "";
        const total = MES_KEYS.reduce((acc, k) => acc + numBR(r[k]), 0);
        r.totalAno = total > 0 ? total.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "—";
        for (const k of MES_KEYS) r[k] = fmtMoneyBR(r[k]);
        return r;
      },
      toApi: (row) => ({
        met_ano: Number(row.met_ano),
        met_industria: Number(row.met_industria),
        ...Object.fromEntries(MES_KEYS.map((k) => [k, numBR(row[k])])),
      }),
    },
  ];

  emptyRecord(): VendedorRow {
    return {
      id: "",
      nome: "",
      cpf: "",
      rg: "",
      ctps: "",
      aniversario: "",
      filiacao: "",
      cep: "",
      endereco: "",
      bairro: "",
      cidade: "",
      uf: "SP",
      fone1: "",
      fone2: "",
      email: "",
      dtAdmissao: "",
      dtDemissao: "",
      status: "ativo",
      cumpreMetas: "S",
      codUsu: "",
      nomeUsu: "",
      obs: "",
    };
  }

  override displayName(r: VendedorRow): string {
    return r.nome;
  }

  fromApi(raw: unknown): VendedorRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "ven_codigo"),
      nome: s(r, "ven_nome"),
      cpf: s(r, "ven_cpf"),
      rg: s(r, "ven_rg"),
      ctps: s(r, "ven_ctps"),
      // Texto puro, não fatia como data ISO (a coluna nunca guarda ano —
      // ver o campo "aniversario" acima). Dado legado sujo (ex.: "0705" sem
      // barra) chega como está; o REP corrige ao editar, a máscara cuida da
      // digitação daí em diante.
      aniversario: s(r, "ven_aniversario"),
      filiacao: s(r, "ven_filiacao"),
      cep: s(r, "ven_cep"),
      endereco: s(r, "ven_endereco"),
      bairro: s(r, "ven_bairro"),
      cidade: s(r, "ven_cidade"),
      uf: s(r, "ven_uf") || "SP",
      fone1: s(r, "ven_fone1"),
      fone2: s(r, "ven_fone2"),
      email: s(r, "ven_email"),
      dtAdmissao: s(r, "ven_dtadmissao").slice(0, 10),
      dtDemissao: s(r, "ven_dtdemissao").slice(0, 10),
      status: r["ven_status"] === "I" ? "inativo" : "ativo",
      cumpreMetas: r["ven_cumpremetas"] === "N" ? "N" : "S",
      codUsu: s(r, "ven_codusu") === "0" ? "" : s(r, "ven_codusu"),
      nomeUsu: s(r, "ven_nomeusu"),
      obs: s(r, "ven_obs"),
    };
  }

  toApi(draft: VendedorRow): unknown {
    return {
      ven_nome: draft.nome,
      ven_cpf: draft.cpf,
      ven_rg: draft.rg,
      ven_ctps: draft.ctps,
      ven_aniversario: draft.aniversario || null,
      ven_filiacao: draft.filiacao,
      ven_cep: draft.cep,
      ven_endereco: draft.endereco,
      ven_bairro: draft.bairro,
      ven_cidade: draft.cidade,
      ven_uf: draft.uf,
      ven_fone1: draft.fone1,
      ven_fone2: draft.fone2,
      ven_email: draft.email,
      ven_dtadmissao: draft.dtAdmissao || null,
      ven_dtdemissao: draft.dtDemissao || null,
      ven_status: draft.status === "ativo" ? "A" : "I",
      ven_cumpremetas: draft.cumpreMetas,
      ven_codusu: draft.codUsu ? Number(draft.codUsu) : 0,
      ven_nomeusu: draft.nomeUsu,
      ven_obs: draft.obs,
    };
  }

  override deleteConfirm(r: VendedorRow) {
    return {
      title: `Excluir "${this.displayName(r)}"?`,
      desc: "No V1 esta exclusão é DEFINITIVA (não é inativação). Se o vendedor tiver movimento, o banco bloqueia — prefira marcar como INATIVO no campo Status.",
      action: "Sim, excluir",
    };
  }

  override removedToast(): string {
    return "Vendedor excluído.";
  }
}

export const vendedorForm = new VendedorForm();
