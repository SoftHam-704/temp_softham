import {
  User,
  MapPin,
  Landmark,
  Route,
  Users,
  Factory,
  Percent,
  Radar,
  MapPinned,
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
  maskCNPJ,
  maskPhoneBR,
  maskCEP,
  maskPercentBR,
  fmtPercentBR,
  isValidCNPJ,
  isValidEmail,
  onlyDigits,
  fetchViaCep,
} from "@/lib/br-format";
import { api } from "@/lib/api";
import { dataISO } from "@/lib/silencio";
import { exibirCEP, exibirFone, gravar, lido } from "@/lib/forms/mascarasDaFicha";

/* ============================================================
   ClienteForm — especialização da HERANÇA DE FORMS, agora em
   PARIDADE com a Ficha do Cliente do V1 (aba GERAL completa).

   Fonte do mapeamento: FichaClientePage.tsx (V1) + whitelist do
   clients.controller.ts (backend compartilhado) — extraído em
   2026-07-04, sem chute de coluna (CODEX: grounding antes de código).
   ============================================================ */

export type ClienteRow = {
  id: string;
  // I — Identificação Comercial
  cnpj: string;
  inscricao: string;
  razao: string;
  fantasia: string;
  nomeReduzido: string;
  redeLoja: string;
  status: "ativo" | "inativo";
  /** SÓ LEITURA, da grade (`GET /clients` → `ultima_compra`, AAAA-MM-DD): data do último pedido P/F.
   *  `null` = nunca comprou; `undefined` = a rota não trouxe (ficha avulsa). Nunca vai em `toApi`. */
  ultimaCompra?: string | null;
  dtAbertura: string; // yyyy-MM-dd
  classificacao: string; // cli_atuacao: P|VAR|OFC|DIST|ATA|FRO|IND|FILIAL
  compra: "S" | "N"; // cli_ignora_estat invertido: S = compra (false no banco)
  // II — Localização e Logística
  cep: string;
  endereco: string;
  numero: string;
  cidade: string;
  bairro: string;
  uf: string;
  complemento: string;
  telefone: string;
  fone2: string;
  suframa: string;
  email: string;
  emailNfe: string;
  emailFinanc: string;
  // III — Dados para Cobrança
  cepCob: string;
  endCob: string;
  cidCob: string;
  baiCob: string;
  ufCob: string;
  // IV — Distribuição e Localização
  vendedorId: string;
  regiaoId: string;
  setorId: string;
  obsPedido: string;
  /** uso INTERNO do representante: bloqueios e restrições de venda (aparece na tela de pedido) */
  obsRestrita: string;
  latitude: string;
  longitude: string;
  whatsapp: string; // cli_fone3
  /** Raspa R2: CEP/telefones COMO ESTÃO NO BANCO (formato misto). Mascarar na tela não pode mudar o que está guardado:
   *  sem mexer, o `toApi` devolve o original; mexido, grava só os dígitos. Ver `mascarasDaFicha.ts`. Não é campo. */
  lidos?: Record<string, string>;
  /** Raspa R2: `false` = a linha veio da LISTA (que traz só a identidade: sem endereço, CEP, telefones, inscrição…). Uma
   *  ficha assim NÃO pode mandar os campos que a lista não trouxe (iriam em branco e apagariam o cadastro): ver `toApi`. */
  completo?: boolean;
  /** Raspa R2: a ficha COMO FOI LIDA (registro completo). O `toApi` de um cadastro existente só manda o que o REP MUDOU:
   *  o que não mexeu não é tocado (nem para «normalizar» ""→null, nem para tirar a pontuação guardada). Não é campo. */
  original?: ClienteRow;
};

const UFS: Option[] =
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO"
    .split(" ")
    .map((uf) => ({ value: uf, label: uf }));

const CLASSIFICACOES: Option[] = [
  { value: "P", label: "P — Peças" },
  { value: "VAR", label: "VAR — Varejo" },
  { value: "OFC", label: "OFC — Oficina" },
  { value: "DIST", label: "DIST — Distribuidor" },
  { value: "ATA", label: "ATA — Atacado" },
  { value: "FRO", label: "FRO — Frota" },
  { value: "IND", label: "IND — Indústria" },
  { value: "FILIAL", label: "FILIAL" },
];

/** helper: resposta { data: [...] } ou [...] direto */
function rowsOf(data: unknown): Record<string, unknown>[] {
  const d = data as { data?: unknown };
  return (Array.isArray(d?.data) ? d.data : Array.isArray(data) ? data : []) as Record<
    string,
    unknown
  >[];
}

/** linha crua da API → RelRow (tudo string) */
function relStr(raw: unknown): RelRow {
  const out: RelRow = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>))
    out[k] = v == null ? "" : String(v);
  return out;
}

/**
 * Frete do vínculo cliente×indústria: o V1 grava `C`/`F` (e o pedido lê assim). A ficha chegou a gravar `CIF`/`FOB`
 * (+ variantes): na leitura viram `C`/`F`. Vazio fica vazio («em branco preserva»); valor desconhecido passa intacto.
 */
export function freteDaFicha(v: string | null | undefined): string {
  const t = (v ?? "").trim().toUpperCase();
  if (t === "C" || t.startsWith("CIF")) return "C";
  if (t === "F" || t.startsWith("FOB")) return "F";
  return (v ?? "").trim();
}

/** "12,5" | "12.5" | "" → número (0 se vazio) */
function numBR(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/** cascata "5/3/2" com os descontos > 0 */
function descCascata(r: RelRow, count: number): string {
  const parts: string[] = [];
  for (let i = 1; i <= count; i++) {
    const n = numBR(r[`cli_desc${i}`]);
    if (n > 0) parts.push(String(r[`cli_desc${i}`]).replace(".", ","));
  }
  return parts.join(" / ");
}

/** gera os 9 campos de desconto em cascata — D1 abre linha exclusiva (regra nº 4) */
function DESC_FIELDS(count: number): FieldDef<RelRow>[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `cli_desc${i + 1}`,
    label: `D${i + 1}`,
    section: "",
    newRow: i === 0,
    mask: maskPercentBR,
    suffix: "%",
    size: "xs" as const,
    inputMode: "numeric" as const,
  }));
}

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const MESES_OPTS: Option[] = MESES.map((m, i) => ({ value: String(i + 1), label: m }));

async function loadIndustrias(): Promise<Option[]> {
  const { data } = await api.get("/aux/industrias");
  return rowsOf(data).map((r) => ({
    value: String(r.for_codigo ?? ""),
    label: String(r.for_nomered ?? r.for_nome ?? ""),
  }));
}

export class ClienteForm extends CadastroForm<ClienteRow> {
  readonly entityName = "Cliente";
  readonly entityNamePlural = "Clientes";
  readonly endpoint = "/clients";

  readonly sections: SectionDef[] = [
    { id: "ident", title: "Identificação Comercial", icon: User },
    { id: "local", title: "Localização e Logística", icon: MapPin },
    { id: "cobranca", title: "Dados para Cobrança", icon: Landmark },
    { id: "distrib", title: "Distribuição e Localização", icon: Route },
    // Registros filhos — grades CRUD e listas de marcação (paridade V1):
    { id: "contatos", title: "Contatos", icon: Users },
    { id: "industrias", title: "Indústrias", icon: Factory },
    { id: "descontos", title: "Descontos", icon: Percent },
    { id: "prospeccao", title: "Prospecção", icon: Radar },
    { id: "areas", title: "Áreas", icon: MapPinned },
  ];

  readonly fields: FieldDef<ClienteRow>[] = [
    /* —— I. Identificação Comercial —— */
    {
      key: "cnpj",
      label: "CNPJ / CPF",
      section: "ident",
      mask: maskCNPJ,
      placeholder: "00.000.000/0000-00",
      inputMode: "numeric",
      autoFocus: true,
      destaque: true,
      hint: "Saia do campo — buscamos os dados na Receita.",
      validate: (v) =>
        v && onlyDigits(v).length === 14 && !isValidCNPJ(v) ? "CNPJ inválido." : undefined,
      onBlurAsync: async (draft, { patch, setError, setBusy }) => {
        const digits = onlyDigits(draft.cnpj);
        if (digits.length !== 14) return;
        setBusy(true);
        try {
          const { data } = await api.get(`/aux/cnpj/${digits}`);
          const r = (data?.data ?? data ?? {}) as Record<string, string>;
          setError(undefined);
          patch({
            razao: r.razao_social || draft.razao,
            fantasia: r.nome_fantasia || draft.fantasia,
            endereco: r.logradouro || draft.endereco,
            numero: r.numero || draft.numero,
            bairro: r.bairro || draft.bairro,
            cidade: r.municipio || draft.cidade,
            uf: r.uf || draft.uf,
            cep: r.cep ? maskCEP(r.cep) : draft.cep,
            email: r.email || draft.email,
            dtAbertura: (r.data_inicio_atividade || draft.dtAbertura || "").slice(0, 10),
          });
        } catch {
          // consulta externa indisponível não é erro de cadastro — segue manual
        } finally {
          setBusy(false);
        }
      },
    },
    { key: "inscricao", label: "Inscrição Estadual", section: "ident" },
    { key: "razao", label: "Razão social", section: "ident", required: true, span: 2 },
    { key: "fantasia", label: "Nome fantasia", section: "ident" },
    {
      key: "nomeReduzido",
      label: "Nome reduzido (ERP)",
      section: "ident",
      hint: "Usado na busca e na listagem. Vazio = razão social.",
    },
    { key: "redeLoja", label: "Rede de lojas / Holding", section: "ident" },
    /* WhatsApp na 1ª seção (Hamilton, 09/10/2026): é por onde o REP fala com o cliente, não um dado de logística.
       Continua sendo `cli_fone3` no banco. */
    {
      key: "whatsapp",
      label: "WhatsApp",
      section: "ident",
      mask: maskPhoneBR,
      placeholder: "(00) 00000-0000",
      inputMode: "tel",
    },
    {
      key: "status",
      label: "Status",
      section: "ident",
      type: "toggle",
      options: [
        { value: "ativo", label: "ATIVO" },
        { value: "inativo", label: "INATIVO" },
      ],
    },
    { key: "dtAbertura", label: "Data de abertura", section: "ident", type: "date" },
    {
      key: "classificacao",
      label: "Classificação",
      section: "ident",
      type: "select",
      options: CLASSIFICACOES,
    },
    {
      key: "compra",
      label: "Compra?",
      section: "ident",
      type: "toggle",
      options: [
        { value: "S", label: "COMPRA" },
        { value: "N", label: "NÃO COMPRA" },
      ],
      hint: '"Não compra" sai dos estatísticos (cli_ignora_estat).',
    },

    /* —— II. Localização e Logística —— */
    {
      key: "cep",
      label: "CEP",
      section: "local",
      mask: maskCEP,
      placeholder: "00000-000",
      inputMode: "numeric",
      hint: "Saia do campo — buscamos o endereço.",
      validate: (v) => (v && onlyDigits(v).length !== 8 ? "CEP incompleto." : undefined),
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
    { key: "endereco", label: "Endereço", section: "local" },
    { key: "numero", label: "Nº", section: "local" },
    { key: "cidade", label: "Cidade", section: "local" },
    { key: "bairro", label: "Bairro", section: "local" },
    { key: "uf", label: "UF", section: "local", type: "select", options: UFS },
    {
      key: "complemento",
      label: "Complemento",
      section: "local",
      placeholder: "Apto, sala, rodovia…",
    },
    {
      key: "telefone",
      label: "Telefone 1",
      section: "local",
      mask: maskPhoneBR,
      placeholder: "(00) 00000-0000",
      inputMode: "tel",
      validate: (v) => (v && onlyDigits(v).length < 10 ? "Telefone incompleto." : undefined),
    },
    {
      key: "fone2",
      label: "Telefone 2",
      section: "local",
      mask: maskPhoneBR,
      placeholder: "(00) 00000-0000",
      inputMode: "tel",
    },
    { key: "suframa", label: "SUFRAMA", section: "local", placeholder: "Inscrição Suframa" },
    {
      key: "email",
      label: "E-mail principal",
      section: "local",
      span: 2,
      inputMode: "email",
      placeholder: "contato@empresa.com.br",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },
    {
      key: "emailNfe",
      label: "E-mail para NF-e",
      section: "local",
      inputMode: "email",
      placeholder: "nfe@empresa.com.br",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },
    {
      key: "emailFinanc",
      label: "E-mail para financeiro",
      section: "local",
      inputMode: "email",
      placeholder: "financeiro@empresa.com.br",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },

    /* —— III. Dados para Cobrança —— */
    {
      key: "cepCob",
      label: "CEP cobrança",
      section: "cobranca",
      mask: maskCEP,
      placeholder: "00000-000",
      inputMode: "numeric",
    },
    { key: "endCob", label: "Endereço de cobrança", section: "cobranca", span: 2 },
    { key: "cidCob", label: "Cidade cobrança", section: "cobranca" },
    { key: "baiCob", label: "Bairro cobrança", section: "cobranca" },
    { key: "ufCob", label: "UF cob.", section: "cobranca", type: "select", options: UFS },

    /* —— IV. Distribuição e Localização —— */
    {
      key: "vendedorId",
      label: "Vendedor",
      section: "distrib",
      type: "select",
      loadOptions: async () => {
        const { data } = await api.get("/aux/vendedores");
        return rowsOf(data).map((r) => ({
          value: String(r.ven_codigo ?? ""),
          label: String(r.ven_nome ?? ""),
        }));
      },
    },
    {
      key: "regiaoId",
      label: "Região",
      section: "distrib",
      type: "select",
      loadOptions: async () => {
        const { data } = await api.get("/aux/regioes");
        return rowsOf(data).map((r) => ({
          value: String(r.reg_codigo ?? ""),
          label: String(r.reg_descricao ?? r.reg_nome ?? ""),
        }));
      },
    },
    {
      key: "setorId",
      label: "Setor / Bairro",
      section: "distrib",
      type: "select",
      loadOptions: async () => {
        const { data } = await api.get("/setores", { params: { limit: 200 } });
        return rowsOf(data).map((r) => ({
          value: String(r.set_codigo ?? ""),
          label: [r.set_nome, r.cid_nome].filter(Boolean).join(" · "),
        }));
      },
    },
    {
      key: "obsPedido",
      label: "Observação no pedido",
      section: "distrib",
      type: "textarea",
      span: 2,
      rows: 3,
      placeholder: "Instruções para o vendedor…",
    },
    {
      key: "obsRestrita",
      label: "Observação restrita (uso interno)",
      section: "distrib",
      type: "textarea",
      span: 2,
      rows: 3,
      placeholder:
        "Bloqueios, restrições e o que impede de vender para este cliente. Só o representante vê; aparece na tela de pedido.",
    },
    { key: "latitude", label: "Latitude", section: "distrib", inputMode: "numeric" },
    { key: "longitude", label: "Longitude", section: "distrib", inputMode: "numeric" },
  ];

  /* ============================================================
     REGISTROS FILHOS — anatomia extraída do V1 (2026-07-04)
     ============================================================ */

  override readonly relations: RelationDef[] = [
    /* —— Contatos (cli_aniv) — com a regra da REDE de Hamilton —— */
    {
      id: "contatos",
      title: "Contatos",
      endpoint: (id) => `/clients/${id}/contacts`,
      idKey: "ani_lancto",
      addLabel: "Novo contato",
      columns: [
        { key: "ani_nome", label: "Nome" },
        { key: "ani_funcao", label: "Cargo" },
        { key: "ani_fone", label: "Telefone", mono: true },
        { key: "ani_email", label: "E-mail" },
        { key: "aniversario", label: "Aniversário", align: "center" },
      ],
      fields: [
        { key: "ani_nome", label: "Nome", section: "", required: true },
        { key: "ani_funcao", label: "Cargo / função", section: "" },
        { key: "ani_fone", label: "Telefone", section: "", mask: maskPhoneBR, inputMode: "tel" },
        { key: "ani_email", label: "E-mail", section: "", inputMode: "email" },
        { key: "ani_diaaniv", label: "Dia aniv. (1–31)", section: "", inputMode: "numeric" },
        { key: "ani_mes", label: "Mês aniv.", section: "", type: "select", options: MESES_OPTS },
        { key: "ani_timequetorce", label: "Time que torce", section: "" },
        { key: "ani_esportepreferido", label: "Esporte preferido", section: "" },
        { key: "ani_hobby", label: "Hobby", section: "" },
        { key: "ani_obs", label: "Observações", section: "", type: "textarea", span: 2 },
      ],
      emptyRow: () => ({
        ani_lancto: "",
        ani_nome: "",
        ani_funcao: "",
        ani_fone: "",
        ani_email: "",
        ani_diaaniv: "",
        ani_mes: "",
        ani_timequetorce: "",
        ani_esportepreferido: "",
        ani_hobby: "",
        ani_obs: "",
      }),
      fromApi: (raw) => {
        const r = relStr(raw);
        const mes = Number(r.ani_mes);
        r.aniversario =
          r.ani_diaaniv && mes >= 1 && mes <= 12 ? `${r.ani_diaaniv}/${MESES[mes - 1]}` : "";
        /* Raspa R2: telefone mascarado na grade e na ficha do contato; o original do banco segue ao lado */
        r.lido__ani_fone = r.ani_fone;
        r.ani_fone = exibirFone(r.ani_fone);
        return r;
      },
      toApi: (row) => ({
        ani_nome: row.ani_nome,
        ani_funcao: row.ani_funcao || null,
        ani_fone: gravar(row.ani_fone ?? "", row.lido__ani_fone) || null,
        ani_email: row.ani_email || null,
        ani_diaaniv: row.ani_diaaniv ? Number(row.ani_diaaniv) : null,
        ani_mes: row.ani_mes ? Number(row.ani_mes) : null,
        ani_timequetorce: row.ani_timequetorce || null,
        ani_esportepreferido: row.ani_esportepreferido || null,
        ani_hobby: row.ani_hobby || null,
        ani_obs: row.ani_obs || null,
      }),
      // Regra de Hamilton: filiais da mesma rede repetem contatos sem necessidade.
      // Aqui a ficha MOSTRA os contatos da rede e importa sem redigitar.
      aggregate: {
        title: (d) => {
          const rede = (d as ClienteRow).redeLoja?.trim();
          return rede ? `Contatos da rede "${rede}" (outras filiais)` : null;
        },
        note: "só leitura — importe em vez de redigitar",
        columns: [
          { key: "ani_nome", label: "Nome" },
          { key: "ani_funcao", label: "Cargo" },
          { key: "ani_fone", label: "Telefone", mono: true },
          { key: "origem", label: "Filial" },
        ],
        fetchRows: async (d) => {
          const draft = d as ClienteRow;
          const rede = draft.redeLoja.trim().toUpperCase();
          const { data } = await api.get("/clients", { params: { page: 1, limit: 500 } });
          const irmas = rowsOf(data)
            .filter(
              (c) =>
                String(c.cli_redeloja ?? "")
                  .trim()
                  .toUpperCase() === rede && String(c.cli_codigo) !== draft.id,
            )
            .slice(0, 10);
          const lots = await Promise.all(
            irmas.map(async (c) => {
              try {
                const { data: cd } = await api.get(`/clients/${c.cli_codigo}/contacts`);
                return rowsOf(cd).map((ct) => ({
                  ...relStr(ct),
                  origem: String(c.cli_nomred ?? c.cli_nome ?? c.cli_codigo),
                }));
              } catch {
                return [];
              }
            }),
          );
          return lots.flat();
        },
        importRow: async (parentId, row) => {
          await api.post(`/clients/${parentId}/contacts`, {
            ani_nome: row.ani_nome,
            ani_funcao: row.ani_funcao || null,
            ani_fone: row.ani_fone || null,
            ani_email: row.ani_email || null,
            ani_diaaniv: row.ani_diaaniv ? Number(row.ani_diaaniv) : null,
            ani_mes: row.ani_mes ? Number(row.ani_mes) : null,
            ani_timequetorce: row.ani_timequetorce || null,
            ani_esportepreferido: row.ani_esportepreferido || null,
            ani_hobby: row.ani_hobby || null,
            ani_obs: row.ani_obs || null,
          });
        },
      },
    },

    /* —— Indústrias (cli_ind) — política comercial PARTICULAR do cliente,
          mesmo sendo filial (regra de Hamilton: nunca herda da rede) —— */
    {
      id: "industrias",
      title: "Indústrias",
      endpoint: (id) => `/clients/${id}/industries`,
      idKey: "cli_lancamento",
      saveMode: "upsert",
      addLabel: "Vincular indústria",
      columns: [
        { key: "industria_nome", label: "Indústria" },
        { key: "cli_canal", label: "Canal", align: "center" },
        { key: "cli_tabela", label: "Tabela", mono: true },
        { key: "cli_prazopg", label: "Cond. pagto", mono: true },
        { key: "frete_txt", label: "Frete", align: "center" },
        { key: "descontos", label: "Descontos", mono: true },
        { key: "cli_codcliind", label: "Cód. na ind.", mono: true },
      ],
      fields: [
        {
          key: "cli_forcodigo",
          label: "Indústria",
          section: "",
          type: "select",
          required: true,
          lockOnEdit: true,
          loadOptions: loadIndustrias,
        },
        {
          key: "cli_transportadora",
          label: "Transportadora",
          section: "",
          type: "select",
          loadOptions: async () => {
            // o backend já entrega {value,label} prontos (aux/transportadoras)
            const { data } = await api.get("/aux/transportadoras");
            return rowsOf(data).map((r) => ({
              value: String(r.value ?? r.tra_codigo ?? ""),
              label: String(r.label ?? r.tra_nome ?? ""),
            }));
          },
        },
        {
          key: "cli_canal",
          label: "Canal",
          section: "",
          type: "select",
          options: [
            { value: "varejo", label: "Varejo" },
            { value: "distribuidor", label: "Distribuidor" },
          ],
        },
        {
          key: "cli_tabela",
          label: "Tabela de preço",
          section: "",
          type: "select",
          loadOptionsDep: {
            dependsOn: "cli_forcodigo",
            load: async (forCod) => {
              // o backend já entrega {value,label} prontos (aux/price-tables)
              const { data } = await api.get(`/aux/price-tables/${forCod}`);
              return rowsOf(data).map((r) => ({
                value: String(r.value ?? r.itab_tabela ?? ""),
                label: String(r.label ?? r.itab_tabela ?? ""),
              }));
            },
          },
        },
        /* Condições pagto + Frete + Cód. na indústria: 3 na mesma linha
           (Hamilton, 2026-07-05). */
        {
          key: "cli_prazopg",
          label: "Condições pagto",
          section: "",
          size: "third",
          newRow: true,
          placeholder: "28/35/42 DDL",
        },
        {
          key: "cli_frete",
          label: "Frete",
          section: "",
          type: "select",
          size: "third",
          options: [
            { value: "C", label: "CIF" },
            { value: "F", label: "FOB" },
          ],
        },
        { key: "cli_codcliind", label: "Cód. na indústria", section: "", size: "third" },
        { key: "cli_comprador", label: "Resp. compras", section: "" },
        { key: "cli_emailcomprador", label: "E-mail compras", section: "", inputMode: "email" },
        ...DESC_FIELDS(9),
        {
          /* %ADD e %Especial ficam SEPARADOS da cascata, em linha própria
             (Hamilton, 2026-07-05 — a semântica deles rende conversa futura). */
          key: "cli_desc10",
          label: "% ADD",
          section: "",
          newRow: true,
          mask: maskPercentBR,
          suffix: "%",
          size: "sm",
          inputMode: "numeric",
        },
        {
          key: "cli_desc11",
          label: "% Especial",
          section: "",
          mask: maskPercentBR,
          suffix: "%",
          size: "sm",
          inputMode: "numeric",
        },
        {
          key: "cli_obsparticular",
          label: "Observações (sairá nos pedidos)",
          section: "",
          type: "textarea",
          span: 2,
        },
      ],
      emptyRow: () => ({
        cli_lancamento: "",
        cli_forcodigo: "",
        cli_transportadora: "",
        cli_canal: "varejo",
        cli_tabela: "",
        cli_prazopg: "",
        cli_frete: "",
        cli_comprador: "",
        cli_emailcomprador: "",
        cli_codcliind: "",
        cli_obsparticular: "",
        ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`cli_desc${i + 1}`, ""])),
      }),
      fromApi: (raw) => {
        const r = relStr(raw);
        r.descontos = descCascata(r, 9);
        r.cli_frete = freteDaFicha(r.cli_frete);
        r.frete_txt = r.cli_frete === "C" ? "CIF" : r.cli_frete === "F" ? "FOB" : r.cli_frete;
        for (let i = 1; i <= 11; i++) {
          const k = `cli_desc${i}`;
          r[k] = fmtPercentBR(r[k]);
        }
        return r;
      },
      toApi: (row) => ({
        cli_forcodigo: Number(row.cli_forcodigo),
        cli_transportadora: row.cli_transportadora ? Number(row.cli_transportadora) : null,
        cli_canal: row.cli_canal || "varejo",
        cli_tabela: row.cli_tabela || "",
        cli_prazopg: row.cli_prazopg || "",
        cli_frete: row.cli_frete || "",
        cli_comprador: row.cli_comprador || "",
        cli_emailcomprador: row.cli_emailcomprador || "",
        cli_codcliind: row.cli_codcliind || "",
        cli_obsparticular: row.cli_obsparticular || "",
        ...Object.fromEntries(
          Array.from({ length: 11 }, (_, i) => [
            `cli_desc${i + 1}`,
            numBR(row[`cli_desc${i + 1}`]),
          ]),
        ),
      }),
    },

    /* —— Descontos por grupo (cli_descpro) — chave composta —— */
    {
      id: "descontos",
      title: "Descontos",
      endpoint: (id) => `/clients/${id}/discounts`,
      idKey: "rid",
      saveMode: "upsert",
      deletePath: (id, row) => `/clients/${id}/discounts/${row.cli_forcodigo}/${row.cli_grupo}`,
      addLabel: "Novo desconto",
      columns: [
        { key: "industria_nome", label: "Indústria" },
        { key: "grupo_nome", label: "Grupo de produto" },
        { key: "descontos", label: "Descontos (1º–9º)", mono: true },
      ],
      fields: [
        {
          key: "cli_forcodigo",
          label: "Indústria",
          section: "",
          type: "select",
          required: true,
          lockOnEdit: true,
          loadOptions: loadIndustrias,
        },
        {
          key: "cli_grupo",
          label: "Grupo de produto",
          section: "",
          type: "select",
          required: true,
          lockOnEdit: true,
          loadOptionsDep: {
            dependsOn: "cli_forcodigo",
            load: async (forCod) => {
              // o backend já entrega {value,label} prontos (aux/grupos)
              const { data } = await api.get(`/aux/grupos/${forCod}`);
              return rowsOf(data).map((r) => ({
                value: String(r.value ?? r.gru_codigo ?? ""),
                label: String(r.label ?? `${r.gru_codigo} — ${r.gru_nome ?? ""}`),
              }));
            },
          },
        },
        ...DESC_FIELDS(9),
      ],
      emptyRow: () => ({
        rid: "",
        cli_forcodigo: "",
        cli_grupo: "",
        ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`cli_desc${i + 1}`, ""])),
      }),
      fromApi: (raw) => {
        const r = relStr(raw);
        r.rid = `${r.cli_forcodigo}-${r.cli_grupo}`;
        r.descontos = descCascata(r, 9);
        for (let i = 1; i <= 9; i++) {
          const k = `cli_desc${i}`;
          r[k] = fmtPercentBR(r[k]);
        }
        return r;
      },
      toApi: (row) => ({
        cli_forcodigo: Number(row.cli_forcodigo),
        cli_grupo: Number(row.cli_grupo),
        ...Object.fromEntries(
          Array.from({ length: 9 }, (_, i) => [`cli_desc${i + 1}`, numBR(row[`cli_desc${i + 1}`])]),
        ),
      }),
    },

    /* —— Prospecção (indclientes) — lista de marcação, PUT replace —— */
    {
      id: "prospeccao",
      title: "Prospecção",
      endpoint: (id) => `/clients/${id}/prospeccao`,
      idKey: "id",
      mode: "toggle",
      togglePayloadKey: "industryIds",
      columns: [],
      fields: [],
      emptyRow: () => ({}),
    },

    /* —— Áreas de atuação (atua_cli × public.area_atu) — idem —— */
    {
      id: "areas",
      title: "Áreas",
      endpoint: (id) => `/clients/${id}/areas`,
      idKey: "id",
      mode: "toggle",
      togglePayloadKey: "areaIds",
      columns: [],
      fields: [],
      emptyRow: () => ({}),
    },
  ];

  emptyRecord(): ClienteRow {
    return {
      id: "",
      cnpj: "",
      inscricao: "",
      razao: "",
      fantasia: "",
      nomeReduzido: "",
      redeLoja: "",
      status: "ativo",
      dtAbertura: "",
      classificacao: "",
      compra: "S",
      cep: "",
      endereco: "",
      numero: "",
      cidade: "",
      bairro: "",
      uf: "SP",
      complemento: "",
      telefone: "",
      fone2: "",
      suframa: "",
      email: "",
      emailNfe: "",
      emailFinanc: "",
      cepCob: "",
      endCob: "",
      cidCob: "",
      baiCob: "",
      ufCob: "",
      vendedorId: "",
      regiaoId: "",
      setorId: "",
      obsPedido: "",
      obsRestrita: "",
      latitude: "",
      longitude: "",
      whatsapp: "",
    };
  }

  override displayName(r: ClienteRow): string {
    return r.razao || r.nomeReduzido || "";
  }

  /** "Copiar endereço principal" — mesma função do V1 (copiarEnderecoCobranca). */
  override sectionAction(sectionId: string) {
    if (sectionId !== "cobranca") return undefined;
    return {
      label: "Copiar endereço principal",
      run: (draft: ClienteRow, patch: (p: Partial<ClienteRow>) => void) => {
        patch({
          cepCob: draft.cep,
          endCob: draft.endereco,
          cidCob: draft.cidade,
          baiCob: draft.bairro,
          ufCob: draft.uf,
        });
      },
    };
  }

  fromApi(raw: unknown): ClienteRow {
    const linha = this.linhaDaApi(raw);
    return linha.completo ? { ...linha, original: linha } : linha;
  }

  private linhaDaApi(raw: unknown): ClienteRow {
    const r = raw as Record<string, unknown>;
    const s = (k: string) => (r[k] == null ? "" : String(r[k]));
    return {
      id: s("cli_codigo"),
      cnpj: maskCNPJ(s("cli_cnpj")),
      inscricao: s("cli_inscricao"),
      razao: s("cli_nome"),
      fantasia: s("cli_fantasia"),
      nomeReduzido: s("cli_nomred"),
      redeLoja: s("cli_redeloja"),
      status: r["cli_tipopes"] === "A" ? "ativo" : "inativo",
      ultimaCompra: "ultima_compra" in r ? dataISO(r["ultima_compra"]) : undefined,
      dtAbertura: s("cli_dtabertura").slice(0, 10),
      classificacao: s("cli_atuacao"),
      compra: r["cli_ignora_estat"] === true || r["cli_ignora_estat"] === "true" ? "N" : "S",
      cep: exibirCEP(r["cli_cep"]),
      endereco: s("cli_endereco"),
      numero: s("cli_endnum"),
      cidade: s("cli_cidade"),
      bairro: s("cli_bairro"),
      uf: s("cli_uf") || "SP",
      complemento: s("cli_complemento"),
      telefone: exibirFone(r["cli_fone1"]),
      fone2: exibirFone(r["cli_fone2"]),
      suframa: s("cli_suframa"),
      email: s("cli_email"),
      emailNfe: s("cli_emailnfe"),
      emailFinanc: s("cli_emailfinanc"),
      cepCob: exibirCEP(r["cli_cepcob"]),
      endCob: s("cli_endcob"),
      cidCob: s("cli_cidcob"),
      baiCob: s("cli_baicob"),
      ufCob: s("cli_ufcob"),
      vendedorId: s("cli_vendedor_id") || s("cli_vendedor"),
      regiaoId: s("cli_regiao_id") || s("cli_regiao2"),
      setorId: s("cli_setor_id"),
      obsPedido: s("cli_obspedido"),
      obsRestrita: s("cli_obsrestrita"),
      latitude: s("cli_latitude"),
      longitude: s("cli_longitude"),
      whatsapp: exibirFone(r["cli_fone3"]),
      completo: "cli_endereco" in r,
      lidos: {
        cnpj: lido(r["cli_cnpj"]),
        cep: lido(r["cli_cep"]),
        telefone: lido(r["cli_fone1"]),
        fone2: lido(r["cli_fone2"]),
        cepCob: lido(r["cli_cepcob"]),
        whatsapp: lido(r["cli_fone3"]),
      },
    };
  }

  /** A ficha completa (a lista traz só a identidade). Ver `CadastroForm.carregar` e `ClientesCrudWindow.abrirCliente`. */
  override async carregar(linha: ClienteRow): Promise<ClienteRow> {
    const { data } = await api.get(`${this.endpoint}/${linha.id}`);
    return this.afterLoad(this.fromApi(data?.data ?? data));
  }

  toApi(draft: ClienteRow): unknown {
    const corpo = this.corpoCompleto(draft);
    if (draft.completo !== false) {
      if (!draft.original) return corpo; // cliente novo: tudo vai
      const antes = this.corpoCompleto(draft.original);
      return Object.fromEntries(
        Object.entries(corpo).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(antes[k])),
      );
    }
    /* Raspa R2 — ficha aberta pela LISTA e salva antes de o registro completo chegar: só vai o que a lista TROUXE
       (identidade, e-mail, vendedor, status). O resto não foi lido, então não é tocado («em branco preserva»; sem isto o
       servidor gravava endereço, CEP, telefones e inscrição em branco: o cadastro inteiro era apagado). */
    const DA_LISTA = [
      "cli_nome",
      "cli_nomred",
      "cli_fantasia",
      "cli_cnpj",
      "cli_redeloja",
      "cli_tipopes",
      "cli_atuacao",
      "cli_email",
      "cli_vendedor_id",
    ];
    return Object.fromEntries(Object.entries(corpo).filter(([k]) => DA_LISTA.includes(k)));
  }

  private corpoCompleto(draft: ClienteRow): Record<string, unknown> {
    return {
      cli_nome: draft.razao,
      cli_nomred: draft.nomeReduzido || draft.razao,
      cli_fantasia: draft.fantasia,
      cli_cnpj: gravar(draft.cnpj, draft.lidos?.cnpj) || null,
      cli_inscricao: draft.inscricao,
      cli_redeloja: draft.redeLoja,
      cli_tipopes: draft.status === "ativo" ? "A" : "I",
      cli_dtabertura: draft.dtAbertura || null,
      cli_atuacao: draft.classificacao || null,
      cli_ignora_estat: draft.compra === "N",
      cli_cep: gravar(draft.cep, draft.lidos?.cep),
      cli_endereco: draft.endereco,
      cli_endnum: draft.numero,
      cli_cidade: draft.cidade,
      cli_bairro: draft.bairro,
      cli_uf: draft.uf,
      cli_complemento: draft.complemento,
      cli_fone1: gravar(draft.telefone, draft.lidos?.telefone),
      cli_fone2: gravar(draft.fone2, draft.lidos?.fone2),
      cli_suframa: draft.suframa,
      cli_email: draft.email,
      cli_emailnfe: draft.emailNfe,
      cli_emailfinanc: draft.emailFinanc,
      cli_cepcob: gravar(draft.cepCob, draft.lidos?.cepCob),
      cli_endcob: draft.endCob,
      cli_cidcob: draft.cidCob,
      cli_baicob: draft.baiCob,
      cli_ufcob: draft.ufCob,
      cli_vendedor_id: draft.vendedorId ? Number(draft.vendedorId) : null,
      cli_regiao_id: draft.regiaoId ? Number(draft.regiaoId) : null,
      cli_setor_id: draft.setorId ? Number(draft.setorId) : null,
      cli_obspedido: draft.obsPedido,
      /* null LIMPA: o impedimento acabou (a chave ausente nunca apaga) */
      cli_obsrestrita: draft.obsRestrita.trim() || null,
      cli_latitude: draft.latitude || null,
      cli_longitude: draft.longitude || null,
      cli_fone3: gravar(draft.whatsapp, draft.lidos?.whatsapp),
    };
  }

  override deleteConfirm(r: ClienteRow) {
    return {
      title: `Excluir "${this.displayName(r)}"?`,
      desc: "O cliente é inativado (cli_tipopes='I') — sai da carteira ativa, mas o histórico é preservado.",
      action: "Sim, excluir",
    };
  }
}

/** Instância única — as classes de form são stateless (estado vive no useCadastro). */
export const clienteForm = new ClienteForm();
