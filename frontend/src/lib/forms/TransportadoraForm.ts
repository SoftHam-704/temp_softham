import { Truck, MapPin, Phone, FileText } from "lucide-react";
import { CadastroForm, type FieldDef, type Option, type SectionDef } from "@/lib/forms/BaseForm";
import {
  maskCNPJ,
  maskPhoneBR,
  maskCEP,
  isValidCNPJ,
  isValidEmail,
  onlyDigits,
  fetchViaCep,
} from "@/lib/br-format";

/* ============================================================
   TransportadoraForm — CRUD simples na HERANÇA DE FORMS.
   Colunas extraídas do V1 (transportadoras.controller.ts):
   tra_codigo (PK), tra_nome, tra_cgc, tra_inscricao, tra_endereco,
   tra_bairro, tra_cep, tra_cidade, tra_uf, tra_fone, tra_email,
   tra_contato, tra_obs. Endpoints REST completos em /transportadoras.
   ============================================================ */

export type TransportadoraRow = {
  id: string;
  nome: string;
  cnpj: string;
  inscricao: string;
  contato: string;
  cep: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  fone: string;
  email: string;
  obs: string;
};

const UFS: Option[] =
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO"
    .split(" ")
    .map((uf) => ({ value: uf, label: uf }));

export class TransportadoraForm extends CadastroForm<TransportadoraRow> {
  readonly entityName = "Transportadora";
  readonly entityNamePlural = "Transportadoras";
  readonly endpoint = "/transportadoras";

  readonly sections: SectionDef[] = [
    { id: "ident", title: "Identificação", icon: Truck },
    { id: "endereco", title: "Endereço", icon: MapPin },
    { id: "contato", title: "Contato", icon: Phone },
    { id: "obs", title: "Observações", icon: FileText },
  ];

  readonly fields: FieldDef<TransportadoraRow>[] = [
    {
      key: "nome",
      label: "Nome / Razão social",
      section: "ident",
      required: true,
      span: 2,
      autoFocus: true,
    },
    {
      key: "cnpj",
      label: "CNPJ",
      section: "ident",
      mask: maskCNPJ,
      placeholder: "00.000.000/0000-00",
      inputMode: "numeric",
      validate: (v) => (v && !isValidCNPJ(v) ? "CNPJ inválido." : undefined),
    },
    { key: "inscricao", label: "Inscrição Estadual", section: "ident" },
    {
      key: "cep",
      label: "CEP",
      section: "endereco",
      mask: maskCEP,
      placeholder: "00000-000",
      inputMode: "numeric",
      size: "sm",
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
    { key: "uf", label: "UF", section: "endereco", type: "select", options: UFS, size: "xs" },
    { key: "contato", label: "Pessoa de contato", section: "contato" },
    {
      key: "fone",
      label: "Telefone",
      section: "contato",
      mask: maskPhoneBR,
      placeholder: "(00) 00000-0000",
      inputMode: "tel",
    },
    {
      key: "email",
      label: "E-mail",
      section: "contato",
      inputMode: "email",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },
    { key: "obs", label: "Observações", section: "obs", type: "textarea", span: 2 },
  ];

  emptyRecord(): TransportadoraRow {
    return {
      id: "",
      nome: "",
      cnpj: "",
      inscricao: "",
      contato: "",
      cep: "",
      endereco: "",
      bairro: "",
      cidade: "",
      uf: "SP",
      fone: "",
      email: "",
      obs: "",
    };
  }

  override displayName(r: TransportadoraRow): string {
    return r.nome;
  }

  fromApi(raw: unknown): TransportadoraRow {
    const r = raw as Record<string, unknown>;
    const s = (k: string) => (r[k] == null ? "" : String(r[k]));
    return {
      id: s("tra_codigo"),
      nome: s("tra_nome"),
      // Correção do Rito (missão "5 catálogos", 2026-08-03): o backend agora
      // grava `tra_cgc` só com dígitos (regra da casa nº7 — CNPJ sempre
      // mascarado). `fromApi` é o único lugar que sabe formatar pra grid E
      // ficha (o `mask` do FieldDef só reage a digitação, não a carga
      // inicial) — mesmo padrão do CNPJ em `ClienteForm`/`IndustriaForm`.
      cnpj: maskCNPJ(s("tra_cgc")),
      inscricao: s("tra_inscricao"),
      contato: s("tra_contato"),
      cep: s("tra_cep"),
      endereco: s("tra_endereco"),
      bairro: s("tra_bairro"),
      cidade: s("tra_cidade"),
      uf: s("tra_uf") || "SP",
      fone: s("tra_fone"),
      email: s("tra_email"),
      obs: s("tra_obs"),
    };
  }

  toApi(draft: TransportadoraRow): unknown {
    return {
      tra_nome: draft.nome,
      tra_cgc: onlyDigits(draft.cnpj) || null,
      tra_inscricao: draft.inscricao,
      tra_contato: draft.contato,
      tra_cep: draft.cep,
      tra_endereco: draft.endereco,
      tra_bairro: draft.bairro,
      tra_cidade: draft.cidade,
      tra_uf: draft.uf,
      tra_fone: draft.fone,
      tra_email: draft.email,
      tra_obs: draft.obs,
    };
  }
}

export const transportadoraForm = new TransportadoraForm();
