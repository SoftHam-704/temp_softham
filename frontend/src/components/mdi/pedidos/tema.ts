import { fmtReaisExibicao } from "@/lib/pedido/formato";

/* ============================================================
   Tema e helpers das telas de PEDIDOS no modelo do V1 (decisão do Hamilton, 08/11/2026: «seguir NA ÍNTEGRA o modelo do V1»).
   Identidade visual do FINANCEIRO (`.fin-raiz`, decisão do Hamilton, 09/11/2026: sem o creme do V1). Só apresentação: nada aqui calcula valor (texto vem do servidor).
   ============================================================ */

export const reais = fmtReaisExibicao;

/** «2026-11-06…» → «06/11/2026». */
export const dataBR = (d?: string | null): string => {
  if (!d) return "—";
  const [y, m, dia] = d.substring(0, 10).split("-");
  return y && m && dia ? `${dia}/${m}/${y}` : "—";
};

/** CNPJ só com dígitos → máscara; outro tamanho volta como veio. */
export const cnpjMask = (v?: string | null): string => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : (v ?? "");
};

/** O pedido nasceu no Portal do Lojista do V2? (`ped_canal_criacao = v2_portal`, ponte rev. 6; `portal` = a origem do evento) */
export function ehDoPortal(canal?: string | null): boolean {
  const c = (canal ?? "").trim();
  return c === "v2_portal" || c === "portal";
}

/** Vendedor do pedido para exibir: «NOME (código)»; 0, vazio ou inválido = sem vendedor (`null`, a tela não exibe). */
export function vendedorRotulo(
  codigo?: number | string | null,
  nome?: string | null,
): string | null {
  const t = String(codigo ?? "").trim(); // sem conta: só confere que é um código positivo
  if (!/^0*[1-9]\d*$/.test(t)) return null;
  const cod = t.replace(/^0+/, "");
  const n = (nome ?? "").trim();
  return n ? `${n} (${cod})` : String(cod);
}

/** Os dados que o REP completa ou confere no J (portal ou WhatsApp), só os que EXISTEM; fora do J, nenhum. */
export function dadosDoJ(p: {
  situacao: string;
  emailcomp?: string | null;
  cliind?: string | null;
  vendedor?: number | string | null;
  vendedorNome?: string | null;
}): { id: string; rot: string; val: string }[] {
  if (p.situacao !== "J") return [];
  return [
    { id: "email", rot: "E-mail do comprador", val: p.emailcomp },
    { id: "cliind", rot: "Cód. do cliente na indústria", val: p.cliind },
    { id: "vendedor", rot: "Vendedor", val: vendedorRotulo(p.vendedor, p.vendedorNome) },
  ].flatMap((d) => {
    const v = (d.val ?? "").trim();
    return v ? [{ id: d.id, rot: d.rot, val: v }] : [];
  });
}

/** Rótulos de situação (mesmo mapa do V1, `PedidosPage.statusLabel`). O J que nasceu no portal do V2 diz PORTAL; o J legado
 *  (V1) continua WHATSAPP. */
export function situacaoRotulo(s: string, canal?: string | null): string {
  if (s === "J" && ehDoPortal(canal)) return "PORTAL";
  switch (s) {
    case "P":
      return "PEDIDO";
    case "C":
      return "COTAÇÃO";
    case "A":
    case "CC":
      return "COT. CONFIRMADA";
    case "F":
    case "L":
      return "FATURADO";
    case "Q":
      return "FILA";
    case "U":
      return "CONSOLIDADO";
    case "G":
      return "GARANTIA";
    case "B":
      return "BONIFICAÇÃO";
    case "D":
      return "BONIF. PENDENTE";
    case "N":
      return "NOTIFICAÇÃO";
    case "E":
    case "X":
      return "EXCLUÍDO";
    case "J":
      return "WHATSAPP";
    default:
      return s;
  }
}

/** Matiz semântico da situação (mapeamento do V1: J = WHATSAPP, C = COTAÇÃO, A/CC = COT. CONFIRMADA):
 *  pedido azul · cotação âmbar (pendente) · confirmada ciano · faturado teal · whatsapp verde · garantia/bonificação roxo ·
 *  excluído neutro · desconhecido vermelho (risco). O texto do selo sempre diz a situação: cor é complemento. */
export type Matiz = "azul" | "ambar" | "ciano" | "teal" | "verde" | "roxo" | "neutro" | "vermelho";

export function situacaoMatiz(s: string): Matiz {
  switch (s) {
    case "P":
      return "azul";
    case "C":
    case "Q":
    case "D":
      return "ambar";
    case "A":
    case "CC":
    case "N":
      return "ciano";
    case "F":
    case "L":
      return "teal";
    case "J":
      return "verde";
    case "G":
    case "B":
      return "roxo";
    case "E":
    case "X":
    case "U": // D-31: consolidado em outro pedido — não conta (quem conta é o mestre)
      return "neutro";
    default:
      return "vermelho";
  }
}

/** Classes do selo: base do Financeiro (`fin-selo`) + matiz próprio; excluído mantém o tracejado do `fin-selo--cancelado`. */
export function situacaoSelo(s: string): string {
  const m = situacaoMatiz(s);
  return `pv1-selo--${m}${m === "neutro" ? " fin-selo--cancelado" : ""}`;
}

/** Faixa à esquerda do cartão da lista: a cor da situação. */
export function situacaoFaixa(s: string): string {
  return `var(--pv-${situacaoMatiz(s)})`;
}

/** Tamanho com que o editor do pedido abre (a janela cabe no piso 1366x768; o MDI limita ao que a tela dá). */
export const TAM_EDITOR = { w: 1330, h: 650 } as const;
