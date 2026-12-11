import {
  Factory,
  MapPin,
  Phone,
  Handshake,
  Percent,
  Users,
  ShoppingCart,
  Bot,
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
  maskCNPJ,
  maskPhoneBR,
  maskCEP,
  maskMoneyBR,
  maskPercentBR,
  fmtMoneyBR,
  fmtPercentBR,
  isValidCNPJ,
  isValidEmail,
  onlyDigits,
  fetchViaCep,
} from "@/lib/br-format";
import { api } from "@/lib/api";
import { exibirCEP, exibirFone, gravar, lido } from "@/lib/forms/mascarasDaFicha";

/* ============================================================
   IndustriaForm — módulo Indústrias (fornecedores) na HERANÇA DE FORMS.
   Um dos três pilares comerciais (Cliente · Indústria · Tabela de Preços).

   Anatomia: batedor 2026-07-05 + greps no IndustriasPage.tsx (V1) e
   suppliers.controller.ts:
   - /suppliers (CRUD; **SOFT-delete**: for_tipo2='I' — único do sistema!)
   - for_cgc UNIQUE apenas entre ATIVAS; for_nomered máx 15 chars
   - filhos: contacts (contato_for, CRUD), customers (SÓ LEITURA — agregação
     de pedidos), ia-knowledge (registro ÚNICO upsert — conhecimento da IRIS),
     goals/{year} (metas por ano — rodada dedicada, requer editor por ano)
   ============================================================ */

export type IndustriaRow = {
  id: string;
  // Identificação
  cnpj: string;
  inscricao: string;
  razao: string;
  nomeReduzido: string;
  status: "ativo" | "inativo";
  // Endereço
  cep: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  // Comunicação
  fone: string;
  fone2: string;
  email: string;
  // Comercial
  codRep: string;
  percom: string;
  tipoFrete: string;
  homepage: string;
  catalogoPublico: string; // "true"/"false"
  minOrder: string;
  usaMenorPreco: string; // "true"/"false"
  obs2: string;
  /* Raspa R1 (30/11/2026) — os três que o V1 tinha na ficha e o V2 não mostrava */
  /** data URL (JPEG 300×200) ou "" — `for_logotipo` */
  logotipo: string;
  /** e-mail de faturamento (NFS-e) — `for_emailnfse` */
  emailNfse: string;
  /** "true"/"false" — `for_usa_seq_pedido` */
  usaSeqPedido: string;
  /** o ÚLTIMO nº já usado (o motor do pedido soma 1) — `for_seq_pedido` */
  seqPedido: string;
  /** o que veio do servidor: logotipo e sequência só vão no `toApi` quando MUDARAM (ver lá). Não são campos. */
  logotipoLido: string;
  seqPedidoLido: string;
  /** Raspa R2: o CEP/telefone COMO ESTÃO NO BANCO (formato misto). Mascarar na tela não pode mudar o que está guardado:
   *  sem mexer, o `toApi` devolve o original; mexido, grava só os dígitos. Ver `mascarasDaFicha.ts`. Não é campo. */
  lidos?: Record<string, string>;
  /** Raspa R2: a ficha COMO FOI LIDA. O `toApi` de uma indústria existente só manda o que o REP MUDOU: o que não mexeu não é
   *  tocado (nem para «normalizar» null→"", nem para tirar a pontuação guardada). Não é campo. */
  original?: IndustriaRow;
} & Record<`des${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`, string>;

const UFS: Option[] =
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO"
    .split(" ")
    .map((uf) => ({ value: uf, label: uf }));

const DESCS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

const MESES_META = [
  { key: "met_jan", label: "Jan" },
  { key: "met_fev", label: "Fev" },
  { key: "met_mar", label: "Mar" },
  { key: "met_abr", label: "Abr" },
  { key: "met_mai", label: "Mai" },
  { key: "met_jun", label: "Jun" },
  { key: "met_jul", label: "Jul" },
  { key: "met_ago", label: "Ago" },
  { key: "met_set", label: "Set" },
  { key: "met_out", label: "Out" },
  { key: "met_nov", label: "Nov" },
  { key: "met_dez", label: "Dez" },
] as const;

function s(r: Record<string, unknown>, k: string): string {
  return r[k] == null ? "" : String(r[k]);
}

function numBR(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function relStr(raw: unknown): RelRow {
  const out: RelRow = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>))
    out[k] = v == null ? "" : String(v);
  return out;
}

export class IndustriaForm extends CadastroForm<IndustriaRow> {
  readonly entityName = "Indústria";
  readonly entityNamePlural = "Indústrias";
  readonly endpoint = "/suppliers";

  readonly sections: SectionDef[] = [
    { id: "ident", title: "Identificação e Status", icon: Factory },
    { id: "endereco", title: "Endereço e Localização", icon: MapPin },
    { id: "contato", title: "Comunicação Direta", icon: Phone },
    { id: "comercial", title: "Política Comercial", icon: Handshake },
    { id: "descontos", title: "Descontos Padrão (D1–D10)", icon: Percent },
    { id: "contatos", title: "Contatos", icon: Users },
    { id: "clientes", title: "Clientes que já compraram", icon: ShoppingCart },
    { id: "ia", title: "IA / WhatsApp — conhecimento da IRIS", icon: Bot },
    { id: "metas", title: "Meta Anual", icon: Target, hint: "planejamento de volume por mês" },
  ];

  readonly fields: FieldDef<IndustriaRow>[] = [
    /* —— Identificação e Status —— */
    {
      key: "cnpj",
      label: "CNPJ",
      section: "ident",
      mask: maskCNPJ,
      placeholder: "00.000.000/0000-00",
      inputMode: "numeric",
      autoFocus: true,
      hint: "Saia do campo — buscamos os dados na Receita. Único entre indústrias ATIVAS.",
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
            endereco: r.logradouro || draft.endereco,
            bairro: r.bairro || draft.bairro,
            cidade: r.municipio || draft.cidade,
            uf: r.uf || draft.uf,
            cep: r.cep ? maskCEP(r.cep) : draft.cep,
            email: r.email || draft.email,
          });
        } catch {
          // consulta externa indisponível não é erro de cadastro — segue manual
        } finally {
          setBusy(false);
        }
      },
    },
    { key: "inscricao", label: "Inscrição Estadual", section: "ident" },
    { key: "razao", label: "Razão social completa", section: "ident", required: true, span: 2 },
    {
      key: "nomeReduzido",
      label: "Nome reduzido (máx. 15)",
      section: "ident",
      required: true,
      hint: "Aparece em pedidos, grades e na IRIS — máximo 15 caracteres.",
      validate: (v) => (v.length > 15 ? "Máximo de 15 caracteres." : undefined),
    },
    {
      key: "status",
      label: "Situação",
      section: "ident",
      type: "toggle",
      options: [
        { value: "ativo", label: "ATIVA" },
        { value: "inativo", label: "INATIVA" },
      ],
    },
    {
      /* Raspa R1: o «Logotipo Institucional» do V1 (`for_logotipo`). Reduzido no navegador a 300×200 JPEG sobre branco
         (a regra do V1); sai no portal do lojista (tabela de preços) — `portal-pub.leitura.ts`. */
      key: "logotipo",
      label: "Logotipo da indústria",
      section: "ident",
      type: "image",
      imagem: { largura: 300, altura: 200 },
      size: "full",
      hint: "PNG, JPEG ou WebP. A imagem é reduzida a 300×200 antes de gravar. Aparece no portal do lojista.",
    },

    /* —— Endereço —— */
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
    { key: "endereco", label: "Logradouro / Endereço", section: "endereco" },
    { key: "bairro", label: "Bairro", section: "endereco" },
    { key: "cidade", label: "Cidade", section: "endereco" },
    { key: "uf", label: "UF", section: "endereco", type: "select", options: UFS },

    /* —— Comunicação —— */
    {
      key: "fone",
      label: "Telefone fixo",
      section: "contato",
      mask: maskPhoneBR,
      inputMode: "tel",
    },
    {
      key: "fone2",
      label: "Telefone auxiliar",
      section: "contato",
      mask: maskPhoneBR,
      inputMode: "tel",
    },
    {
      key: "email",
      label: "E-mail corporativo",
      section: "contato",
      inputMode: "email",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },

    /* —— Política Comercial —— */
    {
      key: "codRep",
      label: "Cód. do representante na indústria",
      section: "comercial",
      hint: "Seu código de REP no sistema DELES.",
    },
    {
      key: "percom",
      label: "Comissão de venda (%)",
      section: "comercial",
      soMaster: true, // sigilo: só o master vê (lib/sigiloComissao.ts)
      mask: maskPercentBR,
      suffix: "%",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "tipoFrete",
      label: "Tipo de frete padrão",
      section: "comercial",
      type: "select",
      options: [
        { value: "C", label: "CIF (indústria paga)" },
        { value: "F", label: "FOB (cliente paga)" },
      ],
    },
    {
      key: "minOrder",
      label: "Pedido mínimo (R$)",
      section: "comercial",
      mask: maskMoneyBR,
      prefix: "R$",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "homepage",
      label: "Link do catálogo (download)",
      section: "comercial",
      span: 2,
      placeholder: "https://… (PDF, Drive, OneDrive…)",
    },
    {
      key: "catalogoPublico",
      label: "Catálogo visível no portal?",
      section: "comercial",
      type: "toggle",
      options: [
        { value: "true", label: "Público" },
        { value: "false", label: "Privado" },
      ],
    },
    {
      key: "usaMenorPreco",
      label: "Usa menor preço?",
      section: "comercial",
      type: "toggle",
      options: [
        { value: "true", label: "Sim" },
        { value: "false", label: "Não" },
      ],
      hint: "ON: ignora a hierarquia Líquido>Especial>Bruto e vale o MENOR preço final (ver corpus).",
    },
    {
      /* Raspa R1: `for_emailnfse` — o destino da nota de serviço, separado do e-mail de pedidos (V1). */
      key: "emailNfse",
      label: "E-mail de faturamento (NFS-e)",
      section: "comercial",
      inputMode: "email",
      placeholder: "faturamento@industria.com",
      hint: "Para onde vai a NFS-e. Vazio = usa o e-mail corporativo. (O envio da NFS-e chega com o módulo de notas.)",
      validate: (v) => (v && !isValidEmail(v) ? "E-mail inválido." : undefined),
    },
    {
      /* Raspa R1: o portal de algumas fábricas exige nº de pedido PRÓPRIO, em sequência. Com a chave ligada, o pedido
         novo desta indústria sai com o último nº + 1 (`pedido.repositorio.ts`, o contador é somado no servidor). */
      key: "usaSeqPedido",
      label: "Nº de pedido próprio da indústria?",
      section: "comercial",
      type: "toggle",
      options: [
        { value: "true", label: "Sim" },
        { value: "false", label: "Não" },
      ],
      hint: "Ligue quando o portal da fábrica exige numeração própria.",
    },
    {
      key: "seqPedido",
      label: "Último nº de pedido usado",
      section: "comercial",
      size: "sm",
      inputMode: "numeric",
      mask: onlyDigits,
      hint: "O próximo pedido sai com este nº + 1. Ajuste só para alinhar com o portal da fábrica.",
    },
    {
      key: "obs2",
      label: "Condições comerciais e observações internas",
      section: "comercial",
      type: "textarea",
      span: 2,
      rows: 4,
      placeholder:
        "Ex: Frete CIF acima de R$ 3.000 · Pedido mínimo R$ 1.500 · Desconto por pontualidade 2%…",
    },

    /* —— Descontos padrão D1–D10 —— */
    ...DESCS.map((n): FieldDef<IndustriaRow> => ({
      key: `des${n}`,
      label: `D${n}`,
      section: "descontos",
      mask: maskPercentBR,
      suffix: "%",
      size: "xs",
      inputMode: "numeric",
    })),
  ];

  /* —— filhos —— */
  override readonly relations: RelationDef[] = [
    /* Contatos (contato_for) — CRUD completo */
    {
      id: "contatos",
      title: "Contatos",
      endpoint: (id) => `/suppliers/${id}/contacts`,
      idKey: "con_codigo",
      addLabel: "Novo contato",
      columns: [
        { key: "con_nome", label: "Nome" },
        { key: "con_cargo", label: "Cargo" },
        { key: "con_telefone", label: "Telefone", mono: true },
        { key: "con_celular", label: "Celular/WhatsApp", mono: true },
        { key: "con_email", label: "E-mail" },
      ],
      fields: [
        { key: "con_nome", label: "Nome", section: "", required: true },
        { key: "con_cargo", label: "Cargo", section: "" },
        {
          key: "con_telefone",
          label: "Telefone / ramal",
          section: "",
          mask: maskPhoneBR,
          inputMode: "tel",
        },
        {
          key: "con_celular",
          label: "Celular / WhatsApp",
          section: "",
          mask: maskPhoneBR,
          inputMode: "tel",
        },
        { key: "con_email", label: "E-mail", section: "", inputMode: "email" },
        { key: "con_dtnasc", label: "Aniversário", section: "", type: "date" },
        { key: "con_timequetorce", label: "Time que torce", section: "" },
        { key: "con_esportepreferido", label: "Esporte preferido", section: "" },
        { key: "con_hobby", label: "Hobby", section: "" },
        { key: "con_obs", label: "Observações", section: "", type: "textarea", span: 2 },
      ],
      emptyRow: () => ({
        con_codigo: "",
        con_nome: "",
        con_cargo: "",
        con_telefone: "",
        con_celular: "",
        con_email: "",
        con_dtnasc: "",
        con_timequetorce: "",
        con_esportepreferido: "",
        con_hobby: "",
        con_obs: "",
      }),
      fromApi: (raw) => {
        const r = relStr(raw);
        r.con_dtnasc = r.con_dtnasc.slice(0, 10);
        /* Raspa R2: mascarado na grade e na ficha do contato; o original do banco segue ao lado (`lido__*`) */
        for (const k of ["con_telefone", "con_celular"] as const) {
          r[`lido__${k}`] = r[k];
          r[k] = exibirFone(r[k]);
        }
        return r;
      },
      toApi: (row) => ({
        con_nome: row.con_nome,
        con_cargo: row.con_cargo || null,
        con_telefone: gravar(row.con_telefone ?? "", row.lido__con_telefone) || null,
        con_celular: gravar(row.con_celular ?? "", row.lido__con_celular) || null,
        con_email: row.con_email || null,
        con_dtnasc: row.con_dtnasc || null,
        con_timequetorce: row.con_timequetorce || null,
        con_esportepreferido: row.con_esportepreferido || null,
        con_hobby: row.con_hobby || null,
        con_obs: row.con_obs || null,
      }),
    },

    /* Clientes que já compraram — SÓ LEITURA (agregação de pedidos) */
    {
      id: "clientes",
      title: "Clientes que já compraram",
      endpoint: (id) => `/suppliers/${id}/customers`,
      idKey: "cli_codigo",
      readOnly: true,
      columns: [
        { key: "cli_nomred", label: "Cliente" },
        { key: "cli_cidade", label: "Cidade" },
        { key: "ultima_compra", label: "Última compra", align: "center", mono: true },
        { key: "qtd_pedidos", label: "Pedidos", align: "center", mono: true },
        { key: "total_compras", label: "Total comprado", align: "right", mono: true },
      ],
      fields: [],
      emptyRow: () => ({}),
      // Chaves = as que o backend devolve (suppliers.controller listSupplierCustomersHandler).
      fromApi: (raw) => {
        const r = relStr(raw);
        if (r.total_compras) {
          const n = Number(r.total_compras);
          if (Number.isFinite(n))
            r.total_compras = n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
        }
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.ultima_compra ?? "");
        if (m) r.ultima_compra = `${m[3]}/${m[2]}/${m[1]}`;
        return r;
      },
    },

    /* IA / WhatsApp — registro ÚNICO (ia_conhecimento, upsert). O REP ensina a IRIS. */
    {
      id: "ia",
      title: "IA / WhatsApp",
      endpoint: (id) => `/suppliers/${id}/ia-knowledge`,
      idKey: "for_codigo",
      mode: "single",
      columns: [],
      fields: [
        {
          key: "nome_marca",
          label: "Nome da marca (para a IA)",
          section: "",
          hint: "Como a IRIS deve chamar a empresa nas conversas.",
        },
        {
          key: "persona_ia",
          label: "Persona / tom de voz",
          section: "",
          hint: 'Como a IRIS se comporta com os lojistas. Ex.: "Consultora técnica, linguagem profissional".',
        },
        {
          key: "palavras_chave",
          label: "Palavras-chave (match rápido)",
          section: "",
          span: 2,
          hint: "Termos que ativam esta marca imediatamente. Separe por vírgula.",
        },
        {
          // Decisão de Hamilton 2026-07-05: este campo é ORIENTAÇÃO humana, não
          // inventário — o que a indústria vende a IRIS consulta ao vivo (tools).
          key: "resumo_negocio",
          label: "Orientações do REP para a IRIS (diferenciais, argumentos, restrições)",
          section: "",
          type: "textarea",
          span: 2,
          rows: 5,
          hint:
            "Escreva o que SÓ VOCÊ sabe: diferenciais, argumentos de venda, restrições " +
            "(ex.: 'nunca prometa prazo'). O que a indústria VENDE a IRIS consulta ao vivo " +
            "no catálogo — não precisa listar produtos aqui.",
        },
      ],
      emptyRow: () => ({ nome_marca: "", persona_ia: "", palavras_chave: "", resumo_negocio: "" }),
      toApi: (row) => ({
        nome_marca: row.nome_marca || null,
        persona_ia: row.persona_ia || null,
        palavras_chave: row.palavras_chave || null,
        resumo_negocio: row.resumo_negocio || null,
      }),
    },

    /* Meta Anual (ind_metas) — registro por ANO, GET/PUT /goals/{ano} (upsert).
       Regras e funções da meta: definidas com Hamilton "no momento oportuno" —
       por ora o editor alimenta a tabela com os 12 valores mensais. */
    {
      id: "metas",
      title: "Meta Anual",
      endpoint: (id) => `/suppliers/${id}/goals`,
      idKey: "met_ano",
      mode: "yearly",
      saveVerb: "put",
      soGerenciaGrava: true,
      nota: "Mês em branco mantém o valor que já está gravado. Para zerar, digite 0.",
      columns: [],
      fields: MESES_META.map((m) => ({
        key: m.key,
        label: m.label,
        section: "",
        mask: maskMoneyBR,
        inputMode: "numeric" as const,
        placeholder: "0,00",
      })),
      emptyRow: () => Object.fromEntries(MESES_META.map((m) => [m.key, ""])),
      fromApi: (raw) => {
        const r = relStr(raw);
        for (const m of MESES_META) r[m.key] = fmtMoneyBR(r[m.key]);
        return r;
      },
      /* «Em branco preserva»: mês vazio vai como null e o servidor não toca nele; "0,00" zera. */
      toApi: (row) =>
        Object.fromEntries(
          MESES_META.map((m) => [m.key, row[m.key]?.trim() ? numBR(row[m.key]) : null]),
        ),
    },
  ];

  emptyRecord(): IndustriaRow {
    return {
      id: "",
      cnpj: "",
      inscricao: "",
      razao: "",
      nomeReduzido: "",
      status: "ativo",
      cep: "",
      endereco: "",
      bairro: "",
      cidade: "",
      uf: "SP",
      fone: "",
      fone2: "",
      email: "",
      codRep: "",
      percom: "",
      tipoFrete: "C",
      homepage: "",
      catalogoPublico: "true",
      minOrder: "",
      usaMenorPreco: "false",
      obs2: "",
      logotipo: "",
      emailNfse: "",
      usaSeqPedido: "false",
      seqPedido: "",
      logotipoLido: "",
      seqPedidoLido: "",
      ...(Object.fromEntries(DESCS.map((n) => [`des${n}`, ""])) as Record<
        `des${(typeof DESCS)[number]}`,
        string
      >),
    };
  }

  override displayName(r: IndustriaRow): string {
    return r.nomeReduzido || r.razao;
  }

  fromApi(raw: unknown): IndustriaRow {
    const r = raw as Record<string, unknown>;
    const out = {
      id: s(r, "for_codigo"),
      cnpj: maskCNPJ(s(r, "for_cgc")),
      inscricao: s(r, "for_inscricao"),
      razao: s(r, "for_nome"),
      nomeReduzido: s(r, "for_nomered"),
      status: r["for_tipo2"] === "I" ? "inativo" : "ativo",
      cep: exibirCEP(r["for_cep"]),
      endereco: s(r, "for_endereco"),
      bairro: s(r, "for_bairro"),
      cidade: s(r, "for_cidade"),
      uf: s(r, "for_uf") || "SP",
      fone: exibirFone(r["for_fone"]),
      fone2: exibirFone(r["for_fone2"]),
      email: s(r, "for_email"),
      codRep: s(r, "for_codrep"),
      percom: fmtPercentBR(r["for_percom"]),
      tipoFrete: s(r, "for_tipofrete") || "C",
      homepage: s(r, "for_homepage"),
      catalogoPublico:
        r["for_catalogo_publico"] === false || r["for_catalogo_publico"] === "false"
          ? "false"
          : "true",
      minOrder: fmtMoneyBR(r["for_min_order"]),
      usaMenorPreco:
        r["for_usa_menor_preco"] === true || r["for_usa_menor_preco"] === "true" ? "true" : "false",
      obs2: s(r, "for_obs2"),
      /* a LISTA não traz o logotipo (de propósito); a ficha completa (`carregar`) traz */
      logotipo: s(r, "for_logotipo"),
      emailNfse: s(r, "for_emailnfse"),
      usaSeqPedido:
        r["for_usa_seq_pedido"] === true || r["for_usa_seq_pedido"] === "true" ? "true" : "false",
      seqPedido: s(r, "for_seq_pedido"),
      logotipoLido: s(r, "for_logotipo"),
      seqPedidoLido: s(r, "for_seq_pedido"),
      lidos: {
        cnpj: lido(r["for_cgc"]),
        cep: lido(r["for_cep"]),
        fone: lido(r["for_fone"]),
        fone2: lido(r["for_fone2"]),
      },
    } as unknown as IndustriaRow;
    for (const n of DESCS) {
      out[`des${n}`] = fmtPercentBR(r[`for_des${n}`]);
    }
    return { ...out, original: out };
  }

  toApi(draft: IndustriaRow): unknown {
    const corpo = this.corpoCompleto(draft);
    if (!draft.original) return corpo; // indústria nova: tudo vai
    const antes = this.corpoCompleto(draft.original);
    return Object.fromEntries(
      Object.entries(corpo).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(antes[k])),
    );
  }

  private corpoCompleto(draft: IndustriaRow): Record<string, unknown> {
    return {
      for_nome: draft.razao,
      for_nomered: draft.nomeReduzido,
      for_cgc: gravar(draft.cnpj, draft.lidos?.cnpj) || null,
      for_inscricao: draft.inscricao,
      for_tipo2: draft.status === "ativo" ? "A" : "I",
      for_cep: gravar(draft.cep, draft.lidos?.cep),
      for_endereco: draft.endereco,
      for_bairro: draft.bairro,
      for_cidade: draft.cidade,
      for_uf: draft.uf,
      for_fone: gravar(draft.fone, draft.lidos?.fone),
      for_fone2: gravar(draft.fone2, draft.lidos?.fone2),
      for_email: draft.email,
      for_codrep: draft.codRep,
      for_percom: numBR(draft.percom),
      for_tipofrete: draft.tipoFrete || "C",
      for_homepage: draft.homepage,
      for_catalogo_publico: draft.catalogoPublico === "true",
      for_min_order: numBR(draft.minOrder),
      for_usa_menor_preco: draft.usaMenorPreco === "true",
      for_obs2: draft.obs2,
      ...Object.fromEntries(DESCS.map((n) => [`for_des${n}`, numBR(draft[`des${n}`])])),
      for_emailnfse: draft.emailNfse,
      for_usa_seq_pedido: draft.usaSeqPedido === "true",
      ...this.soOQueMudou(draft),
    };
  }

  /**
   * Raspa R1 — logotipo e sequência só vão ao servidor quando o usuário MEXEU neles:
   *  - logotipo: a lista não o traz; abrir a ficha pela lista e salvar não pode apagá-lo («em branco preserva»).
   *    `""` só vai quando havia imagem e o usuário clicou «Remover» (a ação explícita).
   *  - sequência: o motor do pedido soma 1 ao contador a cada pedido novo. Reenviar o valor lido ao abrir a ficha
   *    VOLTARIA o contador se um pedido saiu nesse meio-tempo (nº repetido no portal da fábrica). Estranheza do V1
   *    (que regravava a ficha inteira) que não entra.
   */
  private soOQueMudou(d: IndustriaRow): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (d.logotipo !== d.logotipoLido) out.for_logotipo = d.logotipo;
    const seq = onlyDigits(d.seqPedido);
    if (seq !== "" && seq !== onlyDigits(d.seqPedidoLido)) out.for_seq_pedido = Number(seq);
    return out;
  }

  /** A ficha completa (com o logotipo, que a lista não traz). Ver `CadastroForm.carregar`. */
  override async carregar(linha: IndustriaRow): Promise<IndustriaRow> {
    const { data } = await api.get(`${this.endpoint}/${linha.id}`);
    return this.afterLoad(this.fromApi(data?.data ?? data));
  }

  /** Único cadastro com SOFT-delete no V1 — o texto reflete a verdade. */
  override deleteConfirm(r: IndustriaRow) {
    return {
      title: `Inativar "${this.displayName(r)}"?`,
      desc: "A indústria é INATIVADA (for_tipo2='I') — sai das listas ativas e do portal, mas todo o histórico de pedidos e tabelas permanece. Pode ser reativada depois.",
      action: "Sim, inativar",
    };
  }

  override removedToast(): string {
    return "Indústria inativada.";
  }
}

export const industriaForm = new IndustriaForm();
