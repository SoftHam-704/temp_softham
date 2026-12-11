import { Wallet, Landmark, User, MapPin, Phone, FileText } from "lucide-react";
import { CadastroForm, type FieldDef, type Option, type SectionDef } from "@/lib/forms/BaseForm";
import { maskCNPJ, maskCEP, onlyDigits, isValidCNPJ, isValidCPF } from "@/lib/br-format";
import { api } from "@/lib/api";

/* ============================================================
   FINANCEIRO — FUNDAÇÕES (herança de forms). Migração 100% fiel ao V1
   (Hamilton, 2026-07-05: "idêntico ao v1"; pele dark do V2). Backend é o
   mesmo do V1 (/financeiro/*). Grounding: batedores sobre as páginas V1 +
   financeiro_schema.sql. Estranhezas do V1 são preservadas (não "melhorar"),
   só anotadas. Soft-delete = INATIVAR (o backend faz soft, não apaga).
   ============================================================ */

function s(r: Record<string, unknown>, k: string): string {
  return r[k] == null ? "" : String(r[k]);
}
function boolStr(v: unknown): string {
  return v === false || v === "false" || v === 0 || v === "0" || v === "N" ? "false" : "true";
}

const SIM_NAO: Option[] = [
  { value: "true", label: "Sim" },
  { value: "false", label: "Não" },
];

/* CPF (11) / CNPJ (14) — máscara dinâmica pelo nº de dígitos (fiel ao V1). */
function maskCPF(v: string): string {
  const d = onlyDigits(v).slice(0, 11);
  return d
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}
export function maskCpfCnpj(v: string): string {
  return onlyDigits(v).length > 11 ? maskCNPJ(v) : maskCPF(v);
}

/** Tipo de pessoa pelo documento: 11 dígitos = física (F), 14 = jurídica (J); qualquer outro tamanho = não decide. */
export function tipoPorDocumento(doc: string): "F" | "J" | null {
  const n = onlyDigits(doc).length;
  return n === 11 ? "F" : n === 14 ? "J" : null;
}

/** Mensagem de erro do documento (em branco é permitido): tamanho certo e dígito verificador. */
export function validarDocumento(doc: string): string | undefined {
  const d = onlyDigits(doc);
  if (!d) return undefined;
  if (d.length === 11) return isValidCPF(d) ? undefined : "CPF inválido.";
  if (d.length === 14) return isValidCNPJ(d) ? undefined : "CNPJ inválido.";
  return "Documento incompleto: CPF tem 11 dígitos e CNPJ tem 14.";
}

/** Coerência manual: o tipo escolhido precisa combinar com o tamanho do documento já digitado. */
export function validarTipoComDocumento(tipo: string, doc: string): string | undefined {
  const dedoc = tipoPorDocumento(doc);
  if (!dedoc || dedoc === tipo) return undefined;
  return dedoc === "F"
    ? "O documento tem 11 dígitos (CPF): o tipo deve ser Física."
    : "O documento tem 14 dígitos (CNPJ): o tipo deve ser Jurídica.";
}

/**
 * O que a Receita preenche. "Em branco preserva": campo que a Receita não trouxe NUNCA zera o que já existe. Registro NOVO
 * recebe os valores da Receita (o CNPJ pode ter mudado de uma consulta para outra); registro JÁ SALVO só tem os campos
 * VAZIOS preenchidos (sair do campo sem mexer não reescreve a ficha).
 */
export function preencherDaReceita(
  draft: FinPessoaRow,
  r: Record<string, string | null | undefined>,
): Partial<FinPessoaRow> {
  const novo = draft.id === "";
  const pega = (
    atual: string,
    vindo: string | null | undefined,
    tratar?: (v: string) => string,
  ) => {
    const v = (vindo ?? "").trim();
    if (!v) return atual;
    if (!novo && atual.trim() !== "") return atual;
    return tratar ? tratar(v) : v;
  };
  return {
    tipoPessoa: "J",
    nomeRazao: pega(draft.nomeRazao, r.razao_social),
    nomeFantasia: pega(draft.nomeFantasia, r.nome_fantasia),
    endereco: pega(draft.endereco, r.logradouro),
    numero: pega(draft.numero, r.numero),
    complemento: pega(draft.complemento, r.complemento),
    bairro: pega(draft.bairro, r.bairro),
    cidade: pega(draft.cidade, r.municipio),
    uf: pega(draft.uf, r.uf, (v) => v.toUpperCase().slice(0, 2)),
    cep: pega(draft.cep, r.cep, maskCEP),
    email: pega(draft.email, r.email),
  };
}

/* ———————————————————————— Centro de Custo ———————————————————————— */

export type CentroCustoRow = { id: string; codigo: string; descricao: string; ativo: string };

export class CentroCustoForm extends CadastroForm<CentroCustoRow> {
  readonly entityName = "Centro de Custo";
  readonly entityNamePlural = "Centros de Custo";
  readonly endpoint = "/financeiro/centro-custo";

  readonly sections: SectionDef[] = [{ id: "dados", title: "Dados do centro", icon: Wallet }];

  readonly fields: FieldDef<CentroCustoRow>[] = [
    { key: "codigo", label: "Código", section: "dados", size: "sm", autoFocus: true },
    { key: "descricao", label: "Descrição", section: "dados", required: true, size: "lg" },
    {
      key: "ativo",
      label: "Ativo",
      section: "dados",
      type: "toggle",
      size: "sm",
      options: SIM_NAO,
    },
  ];

  emptyRecord(): CentroCustoRow {
    return { id: "", codigo: "", descricao: "", ativo: "true" };
  }
  override displayName(r: CentroCustoRow) {
    return r.descricao || r.codigo;
  }
  fromApi(raw: unknown): CentroCustoRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "id"),
      codigo: s(r, "codigo"),
      descricao: s(r, "descricao"),
      ativo: boolStr(r["ativo"]),
    };
  }
  toApi(d: CentroCustoRow): unknown {
    return { codigo: d.codigo || null, descricao: d.descricao, ativo: d.ativo === "true" };
  }
  override deleteConfirm(r: CentroCustoRow) {
    return {
      title: `Inativar "${this.displayName(r)}"?`,
      desc: "O centro de custo fica INATIVO (não é apagado). Lançamentos já feitos são preservados; ele deixa de aparecer para novos lançamentos.",
      action: "Inativar",
    };
  }
  override removedToast() {
    return "Centro de custo inativado.";
  }
}

/* ———————————————————————— Plano de Contas ———————————————————————— */

export type PlanoContasRow = {
  id: string;
  codigo: string;
  descricao: string;
  tipo: string; // R | D
  nivel: string; // 1 | 2 | 3
  idPai: string;
  ativo: string;
};

const TIPO_OPTS: Option[] = [
  { value: "R", label: "Receita" },
  { value: "D", label: "Despesa" },
];
const NIVEL_OPTS: Option[] = [
  { value: "1", label: "1 — Sintética" },
  { value: "2", label: "2 — Subgrupo" },
  { value: "3", label: "3 — Analítica" },
];

export class PlanoContasForm extends CadastroForm<PlanoContasRow> {
  readonly entityName = "Conta";
  readonly entityNamePlural = "Plano de Contas";
  readonly endpoint = "/financeiro/plano-contas";

  readonly sections: SectionDef[] = [{ id: "dados", title: "Dados da conta", icon: Landmark }];

  readonly fields: FieldDef<PlanoContasRow>[] = [
    {
      key: "codigo",
      label: "Código",
      section: "dados",
      required: true,
      size: "sm",
      autoFocus: true,
    },
    { key: "descricao", label: "Descrição", section: "dados", required: true, size: "lg" },
    {
      key: "tipo",
      label: "Tipo",
      section: "dados",
      type: "select",
      options: TIPO_OPTS,
      size: "sm",
    },
    {
      key: "nivel",
      label: "Nível",
      section: "dados",
      type: "select",
      options: NIVEL_OPTS,
      size: "third",
    },
    {
      key: "idPai",
      label: "Conta-pai",
      section: "dados",
      type: "select",
      loadOptions: async () => {
        const { data } = await api.get("/financeiro/plano-contas");
        const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
        return [
          { value: "", label: "— Nenhuma (raiz) —" },
          ...rows.map((r) => ({
            value: s(r, "id"),
            label: `${s(r, "codigo")} — ${s(r, "descricao")}`,
          })),
        ];
      },
    },
    {
      key: "ativo",
      label: "Ativo",
      section: "dados",
      type: "toggle",
      size: "sm",
      options: SIM_NAO,
    },
  ];

  emptyRecord(): PlanoContasRow {
    return { id: "", codigo: "", descricao: "", tipo: "D", nivel: "3", idPai: "", ativo: "true" };
  }
  override displayName(r: PlanoContasRow) {
    return r.descricao || r.codigo;
  }
  fromApi(raw: unknown): PlanoContasRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "id"),
      codigo: s(r, "codigo"),
      descricao: s(r, "descricao"),
      tipo: s(r, "tipo") || "D",
      nivel: s(r, "nivel") || "3",
      idPai: s(r, "id_pai"),
      ativo: boolStr(r["ativo"]),
    };
  }
  toApi(d: PlanoContasRow): unknown {
    return {
      codigo: d.codigo,
      descricao: d.descricao,
      tipo: d.tipo || "D",
      nivel: d.nivel ? Number(d.nivel) : 3,
      id_pai: d.idPai ? Number(d.idPai) : null,
      ativo: d.ativo === "true",
    };
  }
  override deleteConfirm(r: PlanoContasRow) {
    return {
      title: `Inativar a conta "${this.displayName(r)}"?`,
      desc: "A conta do plano fica INATIVA (não é apagada). Lançamentos já classificados nela são preservados; ela deixa de aparecer para novas classificações.",
      action: "Inativar",
    };
  }
  override removedToast() {
    return "Conta inativada.";
  }
}

/* ———————————————— Fin Clientes / Fornecedores (17 campos idênticos) ———————————————— */

export type FinPessoaRow = {
  id: string;
  tipoPessoa: string; // F | J
  cpfCnpj: string;
  nomeRazao: string;
  nomeFantasia: string;
  endereco: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  telefone: string;
  celular: string;
  email: string;
  observacoes: string;
  ativo: string;
};

const TIPO_PESSOA: Option[] = [
  { value: "J", label: "Jurídica (PJ)" },
  { value: "F", label: "Física (PF)" },
];

/* Base compartilhada — cliente e fornecedor financeiros têm estrutura IDÊNTICA
   no V1 (mesmas 17 colunas); só muda o endpoint e o rótulo. */
abstract class FinPessoaForm extends CadastroForm<FinPessoaRow> {
  readonly sections: SectionDef[] = [
    { id: "identificacao", title: "Identificação", icon: User },
    { id: "endereco", title: "Endereço", icon: MapPin },
    { id: "contato", title: "Contato", icon: Phone },
    { id: "obs", title: "Observações", icon: FileText },
  ];

  readonly fields: FieldDef<FinPessoaRow>[] = [
    /* REGRA 7 do CLAUDE.md: o documento é o PRIMEIRO campo, com máscara sempre, dígito verificador e busca na Receita. */
    {
      key: "cpfCnpj",
      label: "CPF / CNPJ",
      section: "identificacao",
      mask: maskCpfCnpj,
      placeholder: "00.000.000/0000-00",
      inputMode: "numeric",
      size: "md",
      autoFocus: true,
      destaque: true,
      hint: "Saia do campo: o tipo de pessoa é ajustado e, se for CNPJ, buscamos os dados na Receita.",
      validate: (v) => validarDocumento(v),
      /* Sem `setBusy` de propósito: o FormRenderer troca o botão "Buscar" (que recebe o foco no Tab) pelo spinner, e o
         foco cairia no <body> no meio do preenchimento por teclado. A ficha só ganha os dados quando a Receita responde. */
      onBlurAsync: async (draft, { patch, setError }) => {
        const tipo = tipoPorDocumento(draft.cpfCnpj);
        if (!tipo) return;
        if (tipo !== draft.tipoPessoa) patch({ tipoPessoa: tipo });
        const digits = onlyDigits(draft.cpfCnpj);
        if (tipo !== "J" || !isValidCNPJ(digits)) return;
        try {
          const { data } = await api.get(`/aux/cnpj/${digits}`);
          const r = (data?.data ?? data ?? {}) as Record<string, string>;
          setError(undefined);
          patch(preencherDaReceita(draft, r));
        } catch {
          setError(
            "Não foi possível consultar a Receita agora. Preencha os dados à mão; o cadastro pode ser salvo normalmente.",
          );
        }
      },
    },
    {
      key: "tipoPessoa",
      label: "Tipo de pessoa",
      section: "identificacao",
      type: "select",
      options: TIPO_PESSOA,
      size: "sm",
      validate: (v, draft) => validarTipoComDocumento(v, draft.cpfCnpj),
    },
    {
      key: "nomeRazao",
      label: "Razão social / Nome",
      section: "identificacao",
      required: true,
      size: "lg",
    },
    { key: "nomeFantasia", label: "Nome fantasia", section: "identificacao", size: "lg" },
    { key: "endereco", label: "Endereço", section: "endereco", size: "lg" },
    { key: "numero", label: "Número", section: "endereco", size: "xs" },
    { key: "complemento", label: "Complemento", section: "endereco", size: "sm" },
    { key: "bairro", label: "Bairro", section: "endereco", size: "sm" },
    { key: "cidade", label: "Cidade", section: "endereco", size: "sm" },
    { key: "uf", label: "UF", section: "endereco", size: "xs" },
    { key: "cep", label: "CEP", section: "endereco", mask: maskCEP, size: "sm" },
    { key: "telefone", label: "Telefone", section: "contato", size: "sm" },
    { key: "celular", label: "Celular", section: "contato", size: "sm" },
    { key: "email", label: "E-mail", section: "contato", size: "lg" },
    { key: "observacoes", label: "Observações", section: "obs", type: "textarea", span: 2 },
    {
      key: "ativo",
      label: "Ativo",
      section: "identificacao",
      type: "toggle",
      size: "sm",
      options: SIM_NAO,
    },
  ];

  emptyRecord(): FinPessoaRow {
    return {
      id: "",
      tipoPessoa: "J",
      cpfCnpj: "",
      nomeRazao: "",
      nomeFantasia: "",
      endereco: "",
      numero: "",
      complemento: "",
      bairro: "",
      cidade: "",
      uf: "",
      cep: "",
      telefone: "",
      celular: "",
      email: "",
      observacoes: "",
      ativo: "true",
    };
  }
  override displayName(r: FinPessoaRow) {
    return r.nomeFantasia || r.nomeRazao;
  }
  fromApi(raw: unknown): FinPessoaRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "id"),
      tipoPessoa: s(r, "tipo_pessoa") || "J",
      cpfCnpj: maskCpfCnpj(s(r, "cpf_cnpj")),
      nomeRazao: s(r, "nome_razao"),
      nomeFantasia: s(r, "nome_fantasia"),
      endereco: s(r, "endereco"),
      numero: s(r, "numero"),
      complemento: s(r, "complemento"),
      bairro: s(r, "bairro"),
      cidade: s(r, "cidade"),
      uf: s(r, "uf"),
      cep: s(r, "cep"),
      telefone: s(r, "telefone"),
      celular: s(r, "celular"),
      email: s(r, "email"),
      observacoes: s(r, "observacoes"),
      ativo: boolStr(r["ativo"]),
    };
  }
  toApi(d: FinPessoaRow): unknown {
    return {
      tipo_pessoa: d.tipoPessoa || "J",
      cpf_cnpj: onlyDigits(d.cpfCnpj) || null,
      nome_razao: d.nomeRazao,
      nome_fantasia: d.nomeFantasia || null,
      endereco: d.endereco || null,
      numero: d.numero || null,
      complemento: d.complemento || null,
      bairro: d.bairro || null,
      cidade: d.cidade || null,
      uf: d.uf || null,
      cep: onlyDigits(d.cep) || null,
      telefone: d.telefone || null,
      celular: d.celular || null,
      email: d.email || null,
      observacoes: d.observacoes || null,
      ativo: d.ativo === "true",
    };
  }
}

export class FinClienteForm extends FinPessoaForm {
  readonly entityName = "Cliente financeiro";
  readonly entityNamePlural = "Clientes (Financeiro)";
  readonly endpoint = "/financeiro/fin-clientes";

  override deleteConfirm(r: FinPessoaRow) {
    return {
      title: `Inativar "${this.displayName(r)}"?`,
      desc: "O cliente financeiro fica INATIVO (não é apagado). Contas a receber já lançadas são preservadas.",
      action: "Inativar",
    };
  }
  override removedToast() {
    return "Cliente inativado.";
  }
}

export class FinFornecedorForm extends FinPessoaForm {
  readonly entityName = "Fornecedor";
  readonly entityNamePlural = "Fornecedores (Financeiro)";
  readonly endpoint = "/financeiro/fin-fornecedores";

  override deleteConfirm(r: FinPessoaRow) {
    return {
      title: `Inativar "${this.displayName(r)}"?`,
      desc: "O fornecedor fica INATIVO (não é apagado). Contas a pagar já lançadas são preservadas.",
      action: "Inativar",
    };
  }
  override removedToast() {
    return "Fornecedor inativado.";
  }
}

export const centroCustoForm = new CentroCustoForm();
export const planoContasForm = new PlanoContasForm();
export const finClienteForm = new FinClienteForm();
export const finFornecedorForm = new FinFornecedorForm();
