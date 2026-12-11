import { BaseForm, type FieldDef, type SectionDef } from "./BaseForm";
import { maskCNPJ, maskPercentBR } from "@/lib/br-format";
import { codigoNumerico, decimalDeMascara, fmtDecimalTexto } from "@/lib/pedido/formato";
import type { DefaultsCabecalho, PedidoGravado } from "@/lib/pedido/api";

/* ============================================================
   PedidoForm — o pedido na HERANÇA DE FORMS (BaseForm → classe do pedido), F8 do war game pedido-insert-edit.
   Declara SÓ o que é do pedido: seções, campos (máscara, sufixo, tamanho) e como o rascunho vira o CORPO que o servidor
   recebe. NÃO calcula nada: preço, desconto efetivo e totais são do servidor (D-01); aqui só se monta o que o REP digitou.

   Por que não é um CadastroForm: o pedido não é CRUD de endpoint único (rascunho contínuo, criar com Idempotency-Key,
   editar com If-Match, cálculo por POST /orders/calcular). Sobe direto de BaseForm; a janela desenha as seções com o
   PedKit (identidade `.ped-raiz`), guiada por estas declarações.
   ============================================================ */

/**
 * VR-2: texto sugerido para o motivo ao escolher outro vendedor. Só substitui o campo quando ele está vazio ou ainda é a
 * sugestão anterior (o que o REP editou nunca é sobrescrito). Devolve o novo motivo e a sugestão vigente.
 */
export function motivoSugerido(
  atual: string,
  sugestaoAnterior: string,
  nomeEscolhido: string | null,
): { motivo: string; sugestao: string } {
  const sugestao = nomeEscolhido ? `Venda feita por ${nomeEscolhido}` : "";
  const intocado = atual.trim() === "" || atual === sugestaoAnterior;
  return { motivo: intocado ? sugestao : atual, sugestao };
}

/** As colunas D1..D9 do cabeçalho, na ordem da cascata (RN-01). */
export const COLUNAS_D = [
  "ped_pri",
  "ped_seg",
  "ped_ter",
  "ped_qua",
  "ped_qui",
  "ped_sex",
  "ped_set",
  "ped_oit",
  "ped_nov",
] as const;

export const CHAVES_D = ["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9"] as const;
export type ChaveD = (typeof CHAVES_D)[number];

/** O que o REP digitou no cabeçalho (todo texto; máscaras já aplicadas). */
export interface PedidoRegistro extends Record<ChaveD, string> {
  /** ped_pedido ("" = pedido novo, ainda sem número) */
  id: string;
  situacao: string;
  industria: string;
  industriaNome: string;
  cliente: string;
  /** nome REDUZIDO (identificador principal; a razão social completa é detalhe) */
  clienteNome: string;
  clienteCnpj: string;
  clienteCidade: string;
  tabela: string;
  condpag: string;
  tipofrete: string;
  oc: string;
  comprador: string;
  obs: string;
  /** data do pedido `AAAA-MM-DD` ("" = pedido novo sem data digitada: o servidor usa hoje) */
  data: string;
  /** nº do pedido NA INDÚSTRIA (texto livre, até 50; em branco = não informado) */
  pedindustria: string;
  /** código da transportadora do cadastro ("" = não informada) */
  transp: string;
  /** %ADD (D10) e %Especial (D11): valem para os itens do pedido; em branco = o que a tabela/política diz */
  add: string;
  especial: string;
  /** "S" = o representante mandou trazer o ADD da TABELA para os itens (empresa em «ADD só por ação»); vazio = não */
  addTabela: string;
  /** VR-2: vendedor de EXCEÇÃO escolhido nesta edição ("" = o da carteira / o já gravado: nada é enviado) e o motivo */
  vendedor: string;
  vendedorMotivo: string;
}

/** Item como o REP o digitou. O preço NUNCA mora aqui: vem do cálculo do servidor, por `chave`. */
export interface ItemDigitado {
  /** identificador local estável (não vai ao servidor) */
  chave: string;
  /** só em item já gravado */
  lancto?: number;
  produto: string;
  nome?: string;
  /** quantidade digitada ("12" | "1,5") */
  quantidade: string;
  /** preço-base informado pelo REP (opcional; D-49: o digitado prevalece, com aviso) */
  bruto?: string;
  /** complemento do item (`ite_embuch`): digitado, ou copiado da conversão / do código original (raspa R2, item 7) */
  complemento?: string;
  /** IPI/ST MANUAL (raspa R3b; V1 Conferência «5 · IPI/ST»): percentual digitado ("12,50"); vazio = mantém o da tabela/gravado */
  ipi?: string;
  st?: string;
}

const SIT_NOVO = [
  { value: "", label: "Padrão do usuário" },
  { value: "P", label: "Pedido" },
  { value: "C", label: "Cotação" },
];

export class PedidoForm extends BaseForm<PedidoRegistro> {
  readonly entityName = "Pedido";
  readonly entityNamePlural = "Pedidos";

  readonly sections: SectionDef[] = [
    { id: "ped-cab", title: "Cabeçalho do pedido" },
    { id: "ped-desc", title: "Cascata de descontos", hint: "D1 a D9 (aplicados pelo servidor)" },
    { id: "ped-itens", title: "Itens do pedido" },
    { id: "ped-totais", title: "Totais" },
  ];

  readonly fields: FieldDef<PedidoRegistro>[] = [
    // cliente e indústria têm seletor próprio na janela (busca); aqui entram só para a validação
    { key: "cliente", label: "Cliente", section: "ped-cab", required: true },
    { key: "industria", label: "Indústria", section: "ped-cab", required: true },
    {
      key: "tabela",
      label: "Tabela de preços",
      section: "ped-cab",
      type: "select",
      required: true,
    },
    { key: "condpag", label: "Pagamento", section: "ped-cab", placeholder: "30/60/90 dias" },
    {
      key: "tipofrete",
      label: "Frete",
      section: "ped-cab",
      type: "select",
      options: [
        { value: "C", label: "CIF" },
        { value: "F", label: "FOB" },
      ],
    },
    { key: "oc", label: "OC do cliente", section: "ped-cab" },
    { key: "comprador", label: "Comprador", section: "ped-cab" },
    { key: "obs", label: "Observação", section: "ped-cab" },
    {
      key: "data",
      label: "Data do pedido",
      section: "ped-cab",
      type: "date",
      hint: "Em branco: hoje. Entre 01/01/2000 e hoje.",
    },
    { key: "pedindustria", label: "Nº na indústria", section: "ped-cab" },
    { key: "transp", label: "Transportadora", section: "ped-cab", type: "select" },
    {
      key: "situacao",
      label: "Situação inicial",
      section: "ped-cab",
      type: "select",
      options: SIT_NOVO,
    },
    ...CHAVES_D.map((k, i): FieldDef<PedidoRegistro> => ({
      key: k,
      label: `D${i + 1}`,
      section: "ped-desc",
      size: "xs",
      suffix: "%",
      mask: maskPercentBR,
      newRow: i === 0,
      inputMode: "numeric",
    })),
    {
      key: "add",
      label: "%ADD",
      section: "ped-desc",
      size: "sm",
      suffix: "%",
      mask: maskPercentBR,
      newRow: true,
      hint: "Vale para todos os itens. Em branco: vale o que a tabela diz.",
    },
    {
      key: "especial",
      label: "%Especial",
      section: "ped-desc",
      size: "sm",
      suffix: "%",
      mask: maskPercentBR,
      hint: "Vale para todos os itens. Em branco: não se aplica.",
    },
  ];

  emptyRecord(): PedidoRegistro {
    return {
      id: "",
      situacao: "",
      industria: "",
      industriaNome: "",
      cliente: "",
      clienteNome: "",
      clienteCnpj: "",
      clienteCidade: "",
      tabela: "",
      condpag: "",
      tipofrete: "C",
      oc: "",
      comprador: "",
      obs: "",
      data: "",
      pedindustria: "",
      transp: "",
      d1: "",
      d2: "",
      d3: "",
      d4: "",
      d5: "",
      d6: "",
      d7: "",
      d8: "",
      d9: "",
      add: "",
      especial: "",
      addTabela: "",
      vendedor: "",
      vendedorMotivo: "",
    };
  }

  displayName(r: PedidoRegistro): string {
    return r.id || "Pedido novo";
  }

  /** CNPJ sempre mascarado (regra 7 dos CRUDs): na ficha e na linha de apoio. */
  mascararCnpj(cnpj: string | null | undefined): string {
    return maskCNPJ(cnpj ?? "");
  }

  /** Política do cliente × indústria (GET /orders/defaults) → campos do cabeçalho. O servidor oferece; o REP edita. */
  aplicarDefaults(r: PedidoRegistro, d: DefaultsCabecalho): PedidoRegistro {
    const novo: PedidoRegistro = {
      ...r,
      tabela: d.ped_tabela ?? r.tabela,
      condpag: d.ped_condpag ?? "",
      tipofrete: d.ped_tipofrete ?? r.tipofrete,
      comprador: d.ped_comprador ?? r.comprador,
      transp: d.ped_transp ? String(d.ped_transp) : r.transp,
      // raspa R2 (item 5, V1 `PedidoModal.tsx:1795-1812`): a observação PARTICULAR do cliente nesta indústria entra SÓ se a
      // observação do pedido está vazia (a inicial vem de `par_obs_padrao`); nunca sobrescreve o que o REP já escreveu
      obs: r.obs.trim() !== "" ? r.obs : (d.ped_obs ?? "").trim(),
    };
    COLUNAS_D.forEach((col, i) => {
      // "0.00" vira "0,00" (explícito): em branco significa "não informado" e o servidor cobraria os padrões
      novo[CHAVES_D[i]!] = fmtDecimalTexto(d.descontos[col] ?? "0");
    });
    return novo;
  }

  /** Pedido gravado → registro (modo edição). Nomes de cliente/indústria chegam por busca à parte. */
  deGravado(r: PedidoRegistro, p: PedidoGravado): PedidoRegistro {
    const base: PedidoRegistro = {
      ...r,
      id: p.ped_pedido,
      situacao: p.ped_situacao,
      industria: String(p.ped_industria),
      cliente: String(p.ped_cliente),
      tabela: p.ped_tabela,
      data: p.ped_data ?? "",
      // o que foi escolhido já está gravado: a tela volta a mostrar o vendedor gravado, sem nada pendente
      vendedor: "",
      vendedorMotivo: "",
    };
    // F7.1: a leitura traz o cabeçalho inteiro. Só a resposta de LEITURA o traz; gravar/editar não, e aí o que a tela
    // já tinha fica como está. Coluna vazia no servidor vira campo em branco (e "em branco preserva" ao gravar).
    const c = p.cabecalho;
    if (!c) return base;
    base.condpag = c.ped_condpag ?? "";
    base.tipofrete = c.ped_tipofrete ?? r.tipofrete;
    base.oc = c.ped_oc ?? "";
    base.comprador = c.ped_comprador ?? "";
    base.obs = c.ped_obs ?? "";
    base.pedindustria = c.ped_pedindustria ?? "";
    // `ped_transp` 0 = sem transportadora (coluna NOT NULL no legado)
    base.transp = c.ped_transp ? String(c.ped_transp) : "";
    COLUNAS_D.forEach((col, i) => {
      const v = c.descontos[col];
      base[CHAVES_D[i]!] = v == null ? "" : fmtDecimalTexto(v);
    });
    return base;
  }

  /** Cabeçalho → corpo do servidor. "EM BRANCO PRESERVA": campo em branco NÃO vai (só o código é obrigatório). */
  corpoCabecalho(r: PedidoRegistro, opcoes: { novo: boolean }): Record<string, unknown> {
    const c: Record<string, unknown> = {
      ped_cliente: codigoNumerico(r.cliente),
      ped_industria: codigoNumerico(r.industria),
      ped_tabela: r.tabela,
    };
    if (opcoes.novo && r.situacao) c.ped_situacao = r.situacao;
    COLUNAS_D.forEach((col, i) => {
      const v = decimalDeMascara(r[CHAVES_D[i]!]);
      if (v !== undefined) c[col] = v;
    });
    const texto: [string, string][] = [
      ["ped_condpag", r.condpag],
      ["ped_tipofrete", r.tipofrete],
      ["ped_oc", r.oc],
      ["ped_comprador", r.comprador],
      ["ped_obs", r.obs],
    ];
    for (const [k, v] of texto) if (v.trim() !== "") c[k] = v.trim();
    // F8c: data, nº na indústria e transportadora — também "em branco preserva" (o servidor valida faixa e cadastro)
    // VR-2: só vai ao servidor quando o REP escolheu OUTRO vendedor (ele confere permissão, vendedor ativo e motivo)
    if (r.vendedor.trim() !== "") {
      c.ped_vendedor = codigoNumerico(r.vendedor);
      c.ped_vendedor_motivo = r.vendedorMotivo.trim();
    }
    if (r.data.trim() !== "") c.ped_data = r.data.trim();
    if (r.pedindustria.trim() !== "") c.ped_pedindustria = r.pedindustria.trim();
    const transp = codigoNumerico(r.transp);
    if (r.transp.trim() !== "" && transp > 0) c.ped_transp = transp;
    return c;
  }

  /** Item → corpo do servidor (só o que o REP informou; o preço o servidor deriva). */
  corpoItem(it: ItemDigitado, r: PedidoRegistro): Record<string, unknown> {
    const corpo: Record<string, unknown> = {
      produto: it.produto,
      quantidade: decimalDeMascara(it.quantidade) ?? it.quantidade,
    };
    const base = decimalDeMascara(it.bruto);
    if (base !== undefined) corpo.bruto_informado = base;
    // «em branco preserva»: complemento vazio não vai (o servidor grava o que a tabela/cadastro dizem: nada)
    if (it.complemento !== undefined && it.complemento.trim() !== "")
      corpo.complemento = it.complemento.trim();
    // IPI/ST manual: só o que o REP digitou vai; o servidor refaz os valores com imposto (SUFRAMA = 0)
    const impostos = this.corpoImpostos(it);
    if (impostos) corpo.impostos_informados = impostos;
    const d10 = decimalDeMascara(r.add);
    const d11 = decimalDeMascara(r.especial);
    if (d10 !== undefined || d11 !== undefined) {
      corpo.descontos_informados = {
        ...(d10 !== undefined ? { d10 } : {}),
        ...(d11 !== undefined ? { d11 } : {}),
      };
    }
    // O ADD da tabela entra UMA vez: o %ADD digitado no cabeçalho SUBSTITUI o da tabela (nunca se somam), então com os dois
    // preenchidos só o digitado vai. Sem digitado, `add_da_tabela` manda o servidor trazer o ADD de CADA item.
    if (r.addTabela === "S" && d10 === undefined) corpo.add_da_tabela = true;
    return corpo;
  }

  /** O IPI/ST digitado no item, em texto decimal da API; `undefined` quando nenhum dos dois foi informado (em branco preserva). */
  corpoImpostos(it: Pick<ItemDigitado, "ipi" | "st">): { ipi?: string; st?: string } | undefined {
    const ipi = decimalDeMascara(it.ipi);
    const st = decimalDeMascara(it.st);
    if (ipi === undefined && st === undefined) return undefined;
    return { ...(ipi !== undefined ? { ipi } : {}), ...(st !== undefined ? { st } : {}) };
  }

  /**
   * Os descontos do cabeçalho como o catálogo os recebe: o MESMO que `corpoItem`/`corpoCabecalho` mandam à prévia
   * (D1..D9 em branco = 0; %ADD/%Especial só se preenchidos). Só monta o que o REP digitou; quem calcula é o servidor.
   */
  paramsCatalogo(r: PedidoRegistro): Record<string, string> {
    const p: Record<string, string> = {};
    CHAVES_D.forEach((k, i) => {
      p[`d${i + 1}`] = decimalDeMascara(r[k]) ?? "0";
    });
    const add = decimalDeMascara(r.add);
    const especial = decimalDeMascara(r.especial);
    if (add !== undefined) p.add = add;
    if (especial !== undefined) p.especial = especial;
    return p;
  }

  /** O item tem o mínimo para ir ao cálculo? (código e quantidade legível, maior que zero) */
  itemCompleto(it: ItemDigitado): boolean {
    const q = decimalDeMascara(it.quantidade);
    return it.produto.trim() !== "" && q !== undefined && q.replace(/[0.]/g, "") !== "";
  }
}
