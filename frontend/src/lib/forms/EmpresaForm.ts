/**
 * DADOS DA EMPRESA — o cadastro do próprio tenant.
 *
 * ── O que é, e o que NÃO é (Hamilton, 2026-08-30) ─────────────────────────
 * Porta o item "Configurações" do menu Utilitários do V1, com o nome trocado:
 * *"Configurações"* não distinguia de *"Parâmetros"* (que é preferência de
 * usuário). Dois rótulos vagos viraram dois que se explicam — e o rótulo só
 * muda por decisão dele, que é a lição do "Por onde viajar".
 *
 * ── Por que estende BaseForm e não CadastroForm ───────────────────────────
 * `CadastroForm` pressupõe LISTA: `list()`, `POST` para novo, `PUT /{id}` para
 * editar, e a chave `id` decidindo entre os dois. Aqui não há lista nem novo:
 * é UMA linha (`empresa_status`, `emp_id = 1`) que só se edita, via
 * `PUT /empresa` sem id.
 *
 * Forçar a herança daria um `id` fantasma só para satisfazer o tipo — e é
 * exatamente esse `id` que decide `isNew` lá dentro. Um dia alguém salvaria e
 * o form tentaria CRIAR uma segunda empresa. Melhor herdar o que serve
 * (seções, campos, validação, máscaras) e escrever o ciclo, que são 20 linhas.
 *
 * ── O fiscal de NFS-e ficou de fora ───────────────────────────────────────
 * São 15 campos para um módulo que o V2 ainda não tem (o CLAUDE.md registra a
 * NFS-e como "a ÚLTIMA coisa do sistema inteiro"). Campo que ninguém preenche
 * é o mesmo defeito dos cards que saíram do dashboard ontem: está ali porque
 * o dado existe, não porque alguém decide com ele. A seção entra junto com o
 * módulo que a usa.
 */
import { Building2, MapPin, Image as ImageIcon, Users } from "lucide-react";
import { api } from "@/lib/api";
import { maskCNPJ, maskCEP, onlyDigits } from "@/lib/br-format";
import { CadastroForm, type FieldDef, type SectionDef, type Option } from "./BaseForm";

export type EmpresaDraft = {
  cnpj: string;
  nome: string;
  situacao: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  inscricao: string;
  fones: string;
  logotipo: string;
  mapasModoVendedor: string;
  carteiraPorVendedor: string;
  /** ADD% da tabela só por ação do representante ("true"/"false") */
  addSoManual: string;
};

const VAZIO: EmpresaDraft = {
  cnpj: "",
  nome: "",
  situacao: "A",
  endereco: "",
  bairro: "",
  cidade: "",
  uf: "",
  cep: "",
  inscricao: "",
  fones: "",
  logotipo: "",
  mapasModoVendedor: "1x1",
  carteiraPorVendedor: "true",
  addSoManual: "false",
};

const s = (r: Record<string, unknown>, k: string): string => (r[k] == null ? "" : String(r[k]));

/**
 * As duas regras de CARTEIRA — e elas não são preferência estética.
 *
 * `emp_carteira_por_vendedor` decide quem enxerga qual carteira no sistema
 * inteiro, IRIS incluída. Os textos abaixo dizem o efeito, não o nome da
 * coluna: quem configura precisa entender o que muda para a equipe, e
 * "1xN" sozinho não informa nada.
 */
const MODO_VENDEDOR: Option[] = [
  { value: "1x1", label: "1x1 — cada cliente tem um vendedor fixo" },
  { value: "1xN", label: "1xN — o mesmo cliente pode ser atendido por vários" },
];

const VISIBILIDADE: Option[] = [
  { value: "true", label: "Cada um vê a própria carteira" },
  { value: "false", label: "Todos veem todos os clientes" },
];

export class EmpresaForm extends CadastroForm<EmpresaDraft & { id: string }> {
  readonly titulo = "Dados da Empresa";

  /* No singular E no plural o nome é o mesmo — há UMA empresa por tenant. O
     `BaseForm` pede os dois porque foi feito para listas ("2 clientes
     excluídos"); aqui nenhum texto de plural chega à tela. */
  readonly entityName = "Dados da Empresa";
  readonly entityNamePlural = "Dados da Empresa";

  /* Função, não constante: cada chamada devolve um objeto novo. Um valor
     compartilhado viraria estado global — dois formulários abertos
     editariam o mesmo rascunho. */
  emptyRecord = (): EmpresaDraft & { id: string } => ({ ...VAZIO, id: "" });

  readonly sections: SectionDef[] = [
    { id: "identificacao", title: "Identificação", icon: Building2 },
    { id: "endereco", title: "Endereço", icon: MapPin },
    { id: "marca", title: "Marca", icon: ImageIcon },
    { id: "carteira", title: "Carteira e mapas", icon: Users },
  ];

  readonly fields: FieldDef<EmpresaDraft & { id: string }>[] = [
    /* CNPJ PRIMEIRO, com busca na Receita — regra nº 7 da casa (CLAUDE.md):
       "sempre que houver campo de CNPJ, ele é o PRIMEIRO do form, com
       pesquisa na Receita". */
    {
      key: "cnpj",
      label: "CNPJ",
      section: "identificacao",
      size: "third",
      mask: maskCNPJ,
      inputMode: "numeric",
      autoFocus: true,
      hint: "Preencha e saia do campo: o resto vem da Receita.",
      onBlurAsync: async (draft, { patch, setBusy }) => {
        const digits = onlyDigits(draft.cnpj);
        if (digits.length !== 14) return;
        setBusy(true);
        try {
          const { data } = await api.get(`/aux/cnpj/${digits}`);
          const r = (data?.data ?? data ?? {}) as Record<string, string>;
          /* `|| draft.x` em cada campo: a Receita completa o que está vazio,
             nunca sobrescreve o que alguém digitou. É a lei "EM BRANCO
             PRESERVA" aplicada na direção inversa. */
          patch({
            nome: r.razao_social || draft.nome,
            endereco: r.logradouro
              ? `${r.logradouro}${r.numero ? ", " + r.numero : ""}`
              : draft.endereco,
            bairro: r.bairro || draft.bairro,
            cidade: r.municipio || draft.cidade,
            uf: r.uf || draft.uf,
            cep: r.cep ? maskCEP(r.cep) : draft.cep,
          });
        } catch {
          /* Consulta externa fora do ar não é erro de cadastro — segue no
             preenchimento manual, sem alarme na tela. */
        } finally {
          setBusy(false);
        }
      },
    },
    {
      key: "nome",
      label: "Razão social",
      section: "identificacao",
      size: "lg",
      required: true,
    },
    {
      key: "inscricao",
      label: "Inscrição estadual",
      section: "identificacao",
      size: "third",
    },
    {
      key: "fones",
      label: "Telefones",
      section: "identificacao",
      size: "third",
      inputMode: "tel",
      hint: "Separe por / quando houver mais de um.",
    },

    { key: "endereco", label: "Logradouro", section: "endereco", size: "lg" },
    { key: "bairro", label: "Bairro", section: "endereco", size: "third" },
    { key: "cidade", label: "Cidade", section: "endereco", size: "third" },
    {
      key: "uf",
      label: "UF",
      section: "endereco",
      size: "sm",
      /* Duas letras, sempre. Achado desta rodada: o tenant do lab tem
         `emp_uf = "M "` — alguém gravou uma letra só e o `char(2)` completou
         com espaço. A validação impede que o V2 repita. */
      mask: (v) =>
        v
          .toUpperCase()
          .replace(/[^A-Z]/g, "")
          .slice(0, 2),
      validate: (v) => (v && v.length !== 2 ? "UF tem 2 letras (ex.: MG)." : undefined),
    },
    {
      key: "cep",
      label: "CEP",
      section: "endereco",
      size: "sm",
      mask: maskCEP,
      inputMode: "numeric",
    },

    {
      key: "logotipo",
      label: "Logotipo",
      section: "marca",
      size: "full",
      hint: "Aparece nos relatórios e documentos gerados pelo sistema.",
    },

    {
      key: "mapasModoVendedor",
      label: "Atendimento por vendedor",
      section: "carteira",
      type: "select",
      size: "lg",
      options: MODO_VENDEDOR,
      hint: "Vale para os mapas estatísticos e para a divisão da carteira.",
    },
    {
      key: "carteiraPorVendedor",
      label: "Visibilidade da carteira",
      section: "carteira",
      type: "select",
      size: "lg",
      options: VISIBILIDADE,
      /* Esta escolha muda o que TODO MUNDO enxerga, IRIS incluída — a tela
         precisa dizer isso antes de alguém mexer por curiosidade. */
      hint: "Muda o que vendedores e promotores enxergam em todo o sistema, inclusive nas respostas da IRIS.",
    },
    {
      key: "addSoManual",
      label: "ADD% da tabela",
      section: "carteira",
      type: "select",
      size: "lg",
      options: [
        { value: "false", label: "Entra sozinho em todo item (padrão)" },
        { value: "true", label: "Só quando o representante aplicar («% Adicional»)" },
      ],
      hint: "Use a segunda opção quando o desconto adicional só vale para o cliente que cumpriu uma meta que só o representante conhece. O pedido avisa os itens com ADD% que ficaram sem ele.",
    },
  ];

  /** A API devolve `emp_*`; a ficha trabalha com nomes legíveis. */
  fromApi(raw: unknown): EmpresaDraft & { id: string } {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      id: s(r, "emp_id") || "1",
      /* Máscara já no `fromApi` — regra nº 7: "se o campo tem máscara, o
         fromApi já entrega mascarado", na ficha E no grid. */
      cnpj: maskCNPJ(s(r, "emp_cnpj")),
      nome: s(r, "emp_nome"),
      situacao: s(r, "emp_situacao") || "A",
      endereco: s(r, "emp_endereco"),
      bairro: s(r, "emp_bairro"),
      cidade: s(r, "emp_cidade"),
      /* `.trim()`: o `char(2)` do Postgres devolve "M " com espaço. Sem isto,
         a UF chega à tela com um branco invisível grudado. */
      uf: s(r, "emp_uf").trim().toUpperCase(),
      cep: maskCEP(s(r, "emp_cep")),
      inscricao: s(r, "emp_inscricao"),
      fones: s(r, "emp_fones"),
      logotipo: s(r, "emp_logotipo"),
      mapasModoVendedor: s(r, "emp_mapas_modo_vendedor") || "1x1",
      carteiraPorVendedor: String(r.emp_carteira_por_vendedor ?? true),
      addSoManual: String(r.emp_add_so_manual ?? false),
    };
  }

  toApi(d: EmpresaDraft & { id: string }): Record<string, unknown> {
    return {
      /* Dígitos crus no banco — a máscara é da tela, não do dado. */
      emp_cnpj: onlyDigits(d.cnpj),
      emp_nome: d.nome,
      emp_endereco: d.endereco,
      emp_bairro: d.bairro,
      emp_cidade: d.cidade,
      emp_uf: d.uf.trim().toUpperCase(),
      emp_cep: onlyDigits(d.cep),
      emp_inscricao: d.inscricao,
      emp_fones: d.fones,
      emp_logotipo: d.logotipo,
      emp_mapas_modo_vendedor: d.mapasModoVendedor,
      emp_carteira_por_vendedor: d.carteiraPorVendedor === "true",
      emp_add_so_manual: d.addSoManual === "true",
    };
  }

  /* ── O ciclo: um registro só, sem lista e sem "novo" ───────────────────── */

  readonly endpoint = "/empresa";

  /** `list` existe pelo contrato; devolve a ÚNICA linha, para a tela abrir
      direto na ficha em vez de numa grade de um item só. */
  async list(): Promise<(EmpresaDraft & { id: string })[]> {
    const { data } = await api.get(this.endpoint);
    /* Tenant sem linha de empresa é situação real (base recém-criada), não
       erro: a ficha abre em branco e alguém preenche. */
    if (!data?.data) return [];
    return [this.fromApi(data.data)];
  }

  /**
   * SEMPRE `PUT`, nunca `POST`.
   *
   * O `CadastroForm` decide entre criar e atualizar pelo `id` vazio — e aqui
   * isso seria uma armadilha: um `id` perdido na resposta faria o form tentar
   * CRIAR uma segunda empresa no tenant. Há uma linha, ela existe desde a
   * criação da base, e o único verbo que faz sentido é editar.
   */
  async save(draft: EmpresaDraft & { id: string }): Promise<EmpresaDraft & { id: string }> {
    const { data } = await api.put(this.endpoint, this.toApi(draft));
    const salvo = this.fromApi(data?.data ?? data);
    /* Mesma trava do CadastroForm: o id que entrou é o id que sai. */
    return salvo.id ? salvo : { ...salvo, id: draft.id || "1" };
  }

  /** Não se exclui a própria empresa. O contrato pede o método; a resposta
      honesta é recusar, não fingir que apagou. */
  async remove(): Promise<void> {
    throw new Error("O cadastro da empresa não pode ser excluído — só editado.");
  }
}

export const empresaForm = new EmpresaForm();
