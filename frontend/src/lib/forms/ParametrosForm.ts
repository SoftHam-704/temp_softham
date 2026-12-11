/**
 * PARÂMETROS — preferências operacionais, uma linha por usuário.
 *
 * ── As duas decisões desta rodada (Hamilton, 2026-08-30) ──────────────────
 * **Tudo junto** (preferências + SMTP + IMAP, como no V1) e **modo gestão**
 * (lista de usuários; o gestor escolhe quem editar). O recon está em
 * `corpus/referencia/prep-utilitarios-v1.md` §5.
 *
 * ── A senha de e-mail ─────────────────────────────────────────────────────
 * Ela nunca chega aqui: o backend devolve `tem_senha: boolean` no lugar do
 * valor. O campo na tela nasce vazio com o rótulo dizendo se há uma
 * configurada, e deixá-lo em branco PRESERVA a que está no banco — trocar
 * exige digitar. Ver `parametros.controller.ts`, que explica por quê.
 */
import { Settings2, Package, Truck, Mail, Inbox } from "lucide-react";
import { api } from "@/lib/api";
import { CadastroForm, type FieldDef, type SectionDef, type Option } from "./BaseForm";
import { MODELOS_IMPRESSAO } from "@/lib/pedido/modelosImpressao";
import { esquecerPreferencias } from "@/lib/pedido/preferencias";

export type ParametrosDraft = {
  id: string;
  usuario: string;
  /* Interface e operação — só os `par_*` que o pedido de fato lê (raspa R2, item 5; `lib/pedido/preferencias.ts`) */
  qtdEnter: string;
  fmtPesquisa: string;
  /* Regras de negócio e produtos */
  itemDuplicado: string;
  usaDecimais: string;
  qtdDecimais: string;
  mostraCodOri: string;
  /* Processamento e logística */
  iniciaPedido: string;
  tipoFretePadrao: string;
  pedidoPadrao: string;
  separaLinhas: string;
  baixaXmlFecha: string;
  obsPadrao: string;
  /* E-mail de envio (SMTP) */
  emailServer: string;
  email: string;
  emailUser: string;
  emailPorta: string;
  emailSenha: string;
  emailTls: string;
  emailSsl: string;
  emailAlternativo: string;
  /* Central de e-mails (IMAP) */
  emailCentralAtivo: string;
  imapServer: string;
  imapPorta: string;
  imapSsl: string;
  /* Só leitura — vem do backend para a tela saber o que dizer no campo. */
  temSenha: string;
};

const SIM_NAO: Option[] = [
  { value: "S", label: "Sim" },
  { value: "N", label: "Não" },
];

const LIGA_DESLIGA: Option[] = [
  { value: "S", label: "Ativo" },
  { value: "N", label: "Inativo" },
];

const BOOL: Option[] = [
  { value: "true", label: "Sim" },
  { value: "false", label: "Não" },
];

const VAZIO: ParametrosDraft = {
  id: "",
  usuario: "",
  /* padrões do V1 (`ParametrosPage.tsx:67-74`) */
  qtdEnter: "2",
  fmtPesquisa: "D",
  itemDuplicado: "N",
  usaDecimais: "S",
  qtdDecimais: "2",
  mostraCodOri: "N",
  iniciaPedido: "P",
  tipoFretePadrao: "C",
  pedidoPadrao: "1",
  separaLinhas: "N",
  baixaXmlFecha: "N",
  obsPadrao: "",
  emailServer: "",
  email: "",
  emailUser: "",
  emailPorta: "587",
  emailSenha: "",
  emailTls: "true",
  emailSsl: "false",
  emailAlternativo: "",
  emailCentralAtivo: "false",
  imapServer: "",
  imapPorta: "993",
  imapSsl: "true",
  temSenha: "false",
};

const s = (r: Record<string, unknown>, k: string): string => (r[k] == null ? "" : String(r[k]));

export class ParametrosForm extends CadastroForm<ParametrosDraft> {
  readonly titulo = "Parâmetros";
  readonly entityName = "Parâmetros";
  readonly entityNamePlural = "Parâmetros";
  readonly endpoint = "/parametros";

  emptyRecord = (): ParametrosDraft => ({ ...VAZIO });

  readonly sections: SectionDef[] = [
    { id: "interface", title: "Interface e operação", icon: Settings2 },
    { id: "produtos", title: "Regras de negócio e produtos", icon: Package },
    { id: "logistica", title: "Processamento e logística", icon: Truck },
    { id: "smtp", title: "E-mail de envio (SMTP)", icon: Mail },
    { id: "imap", title: "Central de e-mails (IMAP)", icon: Inbox },
  ];

  readonly fields: FieldDef<ParametrosDraft>[] = [
    /* ── Interface e operação ─────────────────────────────────────────── */
    /* Raspa R2 (item 5): ficaram SÓ os parâmetros que o pedido obedece. Os 11 que nem o V1 lia (ordem dos pedidos, pesquisa de
       cliente, tipo de CRM, zerar desconto em promoção, validade de promoção, salvar automaticamente, desconto por grupo, ordem
       de impressão, confirmação de leitura, mostrar impostos, mostrar pedidos novos) saíram da tela: ela prometia um ajuste que
       ninguém cumpria. As colunas continuam no banco, intocadas (a tela não as manda mais; o servidor as ignora). */
    {
      key: "qtdEnter",
      label: "Campos que o Enter percorre",
      section: "interface",
      type: "select",
      size: "md",
      options: [
        { value: "1", label: "1 — Explosivo: código e quantidade (a quantidade é obrigatória)" },
        { value: "2", label: "2 — código, complemento e quantidade" },
        { value: "3", label: "3 — idem (a cascata é do servidor)" },
        { value: "4", label: "4 — e também o preço-base" },
      ],
      hint: "A “velocidade de digitação” do V1 na entrada do item.",
    },
    {
      key: "fmtPesquisa",
      label: "Pesquisa de produto",
      section: "interface",
      type: "select",
      size: "third",
      options: [
        { value: "C", label: "Código exato (ou conversão)" },
        { value: "D", label: "Código, conversão ou descrição" },
      ],
    },

    /* ── Regras de negócio e produtos ─────────────────────────────────── */
    {
      key: "itemDuplicado",
      label: "Produto já lançado",
      section: "produtos",
      type: "select",
      size: "third",
      options: [
        { value: "S", label: "Pergunta e oferece «Novo item»" },
        { value: "N", label: "Pergunta e só soma" },
      ],
      hint: "O pedido sempre pergunta; com «Novo item» dá para lançar outra linha do mesmo produto.",
    },
    {
      key: "usaDecimais",
      label: "Usar decimais na quantidade",
      section: "produtos",
      type: "select",
      size: "third",
      options: LIGA_DESLIGA,
    },
    {
      key: "qtdDecimais",
      label: "Casas decimais",
      section: "produtos",
      type: "select",
      size: "sm",
      options: ["0", "1", "2", "3"].map((v) => ({ value: v, label: v })),
    },
    {
      key: "mostraCodOri",
      label: "Ação «Cód. original» nos itens",
      section: "produtos",
      type: "select",
      size: "third",
      options: [
        { value: "S", label: "Mostrar" },
        { value: "N", label: "Ocultar" },
      ],
      newRow: true,
    },

    /* ── Processamento e logística ────────────────────────────────────── */
    {
      key: "iniciaPedido",
      label: "Iniciar pedido como",
      section: "logistica",
      type: "select",
      size: "third",
      options: [
        { value: "P", label: "Pedido" },
        { value: "C", label: "Cotação" },
      ],
    },
    {
      key: "tipoFretePadrao",
      label: "Frete padrão",
      section: "logistica",
      type: "select",
      size: "third",
      options: [
        { value: "C", label: "CIF — a indústria paga" },
        { value: "F", label: "FOB — o cliente paga" },
      ],
    },
    {
      key: "pedidoPadrao",
      label: "Modelo de impressão padrão",
      section: "logistica",
      type: "select",
      size: "md",
      options: MODELOS_IMPRESSAO.map((m) => ({
        value: String(m.numero),
        label: `${m.nome} (modelo ${m.numero})`,
      })),
      hint: "O diálogo «Imprimir pedido» abre neste modelo.",
    },
    {
      key: "separaLinhas",
      label: "Separar itens por grupo",
      section: "logistica",
      type: "select",
      size: "third",
      options: LIGA_DESLIGA,
      newRow: true,
    },
    {
      key: "baixaXmlFecha",
      label: "Baixa por XML fecha o pedido",
      section: "logistica",
      type: "select",
      size: "third",
      options: [
        { value: "S", label: "Sim — fechar quando o saldo zerar" },
        { value: "N", label: "Não — manter em aberto" },
      ],
    },
    {
      key: "obsPadrao",
      label: "Observação padrão do pedido",
      section: "logistica",
      type: "textarea",
      size: "full",
      rows: 3,
      hint: "Entra preenchida em todo pedido novo; dá para editar na hora.",
    },

    /* ── SMTP ─────────────────────────────────────────────────────────── */
    {
      key: "emailServer",
      label: "Servidor de saída",
      section: "smtp",
      size: "lg",
      placeholder: "smtp.office365.com",
    },
    {
      key: "emailPorta",
      label: "Porta",
      section: "smtp",
      size: "sm",
      inputMode: "numeric",
      mask: (v) => v.replace(/\D/g, "").slice(0, 5),
    },
    { key: "email", label: "E-mail", section: "smtp", size: "lg" },
    { key: "emailUser", label: "Usuário", section: "smtp", size: "lg" },
    {
      key: "emailSenha",
      label: "Senha",
      section: "smtp",
      size: "third",
      /* O campo abre SEMPRE vazio — a senha não trafega do servidor. O hint é
         quem diz se já existe uma, e o backend preserva quando fica em
         branco. Ver `parametros.controller.ts`. */
      hint: "Deixe em branco para manter a senha atual.",
      placeholder: "••••••••",
    },
    {
      key: "emailTls",
      label: "TLS",
      section: "smtp",
      type: "select",
      size: "sm",
      options: BOOL,
    },
    {
      key: "emailSsl",
      label: "SSL",
      section: "smtp",
      type: "select",
      size: "sm",
      options: BOOL,
    },
    {
      key: "emailAlternativo",
      label: "Cópia para",
      section: "smtp",
      size: "lg",
      placeholder: "copia@empresa.com",
    },

    /* ── IMAP ─────────────────────────────────────────────────────────── */
    {
      key: "emailCentralAtivo",
      label: "Central de e-mails",
      section: "imap",
      type: "select",
      size: "third",
      options: BOOL,
      hint: "Quando ligada, a IRIS lê e classifica o e-mail recebido.",
    },
    {
      key: "imapServer",
      label: "Servidor de entrada",
      section: "imap",
      size: "lg",
      placeholder: "imap.office365.com",
    },
    {
      key: "imapPorta",
      label: "Porta",
      section: "imap",
      size: "sm",
      inputMode: "numeric",
      mask: (v) => v.replace(/\D/g, "").slice(0, 5),
    },
    {
      key: "imapSsl",
      label: "SSL",
      section: "imap",
      type: "select",
      size: "sm",
      options: BOOL,
    },
  ];

  fromApi(raw: unknown): ParametrosDraft {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      id: s(r, "par_id"),
      usuario: s(r, "par_usuario"),
      qtdEnter: /^[1-4]$/.test(s(r, "par_qtdenter")) ? s(r, "par_qtdenter") : "2",
      fmtPesquisa: s(r, "par_fmtpesquisa") || "D",
      itemDuplicado: s(r, "par_itemduplicado") || "N",
      usaDecimais: s(r, "par_usadecimais") || "S",
      qtdDecimais: s(r, "par_qtddecimais") || "2",
      mostraCodOri: s(r, "par_mostracodori") || "N",
      iniciaPedido: s(r, "par_iniciapedido") || "P",
      tipoFretePadrao: s(r, "par_tipofretepadrao") || "C",
      pedidoPadrao: s(r, "par_pedidopadrao") || "1",
      separaLinhas: s(r, "par_separalinhas") || "N",
      baixaXmlFecha: s(r, "par_baixa_xml_fecha") || "N",
      obsPadrao: s(r, "par_obs_padrao"),
      emailServer: s(r, "par_emailserver"),
      email: s(r, "par_email"),
      emailUser: s(r, "par_emailuser"),
      emailPorta: s(r, "par_emailporta") || "587",
      /* SEMPRE vazio: a senha não vem do servidor, por desenho. */
      emailSenha: "",
      emailTls: String(r.par_emailtls ?? true),
      emailSsl: String(r.par_emailssl ?? false),
      emailAlternativo: s(r, "par_emailalternativo"),
      emailCentralAtivo: String(r.par_email_central_ativo ?? false),
      imapServer: s(r, "par_imap_server"),
      imapPorta: s(r, "par_imap_porta") || "993",
      imapSsl: String(r.par_imap_ssl ?? true),
      temSenha: String(r.tem_senha ?? false),
    };
  }

  toApi(d: ParametrosDraft): Record<string, unknown> {
    const body: Record<string, unknown> = {
      par_usuario: Number(d.usuario),
      par_qtdenter: Number(d.qtdEnter) || 2,
      par_fmtpesquisa: d.fmtPesquisa,
      par_itemduplicado: d.itemDuplicado,
      par_usadecimais: d.usaDecimais,
      par_qtddecimais: /^\d$/.test(d.qtdDecimais) ? Number(d.qtdDecimais) : 2,
      par_mostracodori: d.mostraCodOri,
      par_iniciapedido: d.iniciaPedido,
      par_tipofretepadrao: d.tipoFretePadrao,
      /* o número do V1 é preservado mesmo que o V2 ainda não desenhe aquele modelo (o select mostra o que existe) */
      par_pedidopadrao: Number(d.pedidoPadrao) || 1,
      par_separalinhas: d.separaLinhas,
      par_baixa_xml_fecha: d.baixaXmlFecha,
      par_obs_padrao: d.obsPadrao,
      par_emailserver: d.emailServer,
      par_email: d.email,
      par_emailuser: d.emailUser,
      par_emailporta: Number(d.emailPorta) || 587,
      par_emailtls: d.emailTls === "true",
      par_emailssl: d.emailSsl === "true",
      par_emailalternativo: d.emailAlternativo,
      par_email_central_ativo: d.emailCentralAtivo === "true",
      par_imap_server: d.imapServer,
      par_imap_porta: Number(d.imapPorta) || 993,
      par_imap_ssl: d.imapSsl === "true",
    };
    /* A senha só viaja quando alguém digitou. Campo vazio nem entra no
       payload — é o backend que preserva, e mandar `""` seria pedir para
       apagar. */
    if (d.emailSenha.trim()) body.par_emailpassword = d.emailSenha;
    return body;
  }

  /* ── O ciclo: uma linha por usuário, escolhido pelo gestor ─────────────── */

  /** A lista da tela de gestão — quem existe e quem já tem configuração. */
  async listarUsuarios(): Promise<{ id: number; nome: string; configurado: boolean }[]> {
    const { data } = await api.get(`${this.endpoint}/users`);
    return (data?.data ?? []) as {
      id: number;
      nome: string;
      configurado: boolean;
    }[];
  }

  /** Os parâmetros de UM usuário. Sem linha ainda → abre nos padrões. */
  async carregarDe(userId: number): Promise<ParametrosDraft> {
    const { data } = await api.get(`${this.endpoint}/${userId}`);
    if (!data?.data) return { ...VAZIO, usuario: String(userId) };
    return this.fromApi(data.data);
  }

  async list(): Promise<ParametrosDraft[]> {
    const { data } = await api.get(this.endpoint);
    return data?.data ? [this.fromApi(data.data)] : [];
  }

  /**
   * SEMPRE `POST` — o backend faz o upsert.
   *
   * O `CadastroForm` decidiria entre criar e atualizar pelo `id` vazio, e
   * aqui isso não vale: usuário sem linha tem `id` vazio e mesmo assim o
   * verbo é o mesmo. Quem sabe se insere ou atualiza é o servidor, que
   * consulta a linha antes.
   */
  async save(draft: ParametrosDraft): Promise<ParametrosDraft> {
    const { data } = await api.post(this.endpoint, this.toApi(draft));
    /* o pedido relê as preferências na próxima janela (raspa R2: os `par_*` agora mudam o editor e a impressão) */
    esquecerPreferencias();
    return this.fromApi(data?.data ?? data);
  }

  /** Não se exclui a preferência de alguém — zera-se, editando. */
  async remove(): Promise<void> {
    throw new Error("Os parâmetros não são excluídos — só editados.");
  }
}

export const parametrosForm = new ParametrosForm();
