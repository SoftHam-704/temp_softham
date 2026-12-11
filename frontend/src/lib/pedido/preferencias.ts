import { api } from "@/lib/api";

/* ============================================================
   PREFERÊNCIAS DO USUÁRIO que mudam o PEDIDO (raspa R2, item 5 — os 9 `par_*` que o V1 de fato lê).
   Fonte: `GET /parametros` (os parâmetros do PRÓPRIO usuário do token; a senha do e-mail nunca vem).
   Onde o V1 lê cada um (E2): `RepOne/src/modules/pedidos/pages/PedidoModal.tsx:1937-1955,1976`,
   `ItemsSection.tsx:225,290,353-360,1508`, `ConferenciaSection.tsx:1244,1552`, `PedidosPage.tsx:1466-1476`.
   Só leitura e só TEXTO: nada aqui converte para número de dinheiro. Uma carga por sessão de tela (cache em memória);
   falhou = os PADRÕES do V1 (a tela nunca trava por causa de preferência).
   ============================================================ */

export interface PreferenciasPedido {
  /** `par_qtdenter` 1..4: quantos campos o Enter percorre na entrada do item (V1 IS:225). Padrão 2. */
  qtdEnter: 1 | 2 | 3 | 4;
  /** `par_fmtpesquisa`: "C" = código exato (código ou conversão) · "D" = contém código/conversão/descrição (V1 IS:353-360). */
  fmtPesquisa: "C" | "D";
  /** `par_itemduplicado` = "S": o diálogo «Produto já lançado» oferece «Novo item» (V1 IS:1508). */
  itemDuplicado: boolean;
  /** `par_mostracodori` = "S": mostra a ação «Cód. original» (V1 CS:1244,1552). */
  mostraCodOri: boolean;
  /** `par_obs_padrao`: observação inicial do pedido NOVO (V1 PM:1976). */
  obsPadrao: string;
  /** `par_usadecimais` <> "N": a quantidade aceita/mostra decimais (V1 PM:1949). */
  usaDecimais: boolean;
  /** `par_qtddecimais`: casas da quantidade na exibição (V1 IS:289-292). Texto de 0 a 4. */
  qtdDecimais: number;
  /** `par_pedidopadrao`: o modelo de impressão padrão (V1 PP:1470-1472). Número do V1 (1, 13, …). */
  pedidoPadrao: number;
  /** `par_separalinhas` = "S": a impressão separa os itens por grupo de produto (V1 PP:1473 → `separateGroups`). */
  separaLinhas: boolean;
}

/** Os padrões do V1 (`ParametrosPage.tsx:67-74` e os `??` do `PedidoModal`). */
export const PREFERENCIAS_PADRAO: PreferenciasPedido = {
  qtdEnter: 2,
  fmtPesquisa: "D",
  itemDuplicado: false,
  mostraCodOri: false,
  obsPadrao: "",
  usaDecimais: true,
  qtdDecimais: 2,
  pedidoPadrao: 1,
  separaLinhas: false,
};

const NIVEIS_ENTER: Record<string, 1 | 2 | 3 | 4> = { "1": 1, "2": 2, "3": 3, "4": 4 };

const txt = (v: unknown): string => (v == null ? "" : String(v).trim());

/** Linha crua de `parametros` → preferências (pura, testável). Valor fora do domínio = o padrão do V1. */
export function preferenciasDe(
  linha: Record<string, unknown> | null | undefined,
): PreferenciasPedido {
  if (!linha) return { ...PREFERENCIAS_PADRAO };
  const p = PREFERENCIAS_PADRAO;
  const qe = txt(linha.par_qtdenter);
  const qtdEnter = NIVEIS_ENTER[qe] ?? p.qtdEnter;
  const fmt = txt(linha.par_fmtpesquisa).toUpperCase();
  const casas = txt(linha.par_qtddecimais);
  const modelo = txt(linha.par_pedidopadrao);
  return {
    qtdEnter,
    fmtPesquisa: fmt === "C" ? "C" : "D",
    itemDuplicado: txt(linha.par_itemduplicado).toUpperCase() === "S",
    mostraCodOri: txt(linha.par_mostracodori).toUpperCase() === "S",
    obsPadrao: txt(linha.par_obs_padrao),
    usaDecimais: txt(linha.par_usadecimais).toUpperCase() !== "N",
    qtdDecimais: /^[0-4]$/.test(casas) ? casas.charCodeAt(0) - 48 : p.qtdDecimais,
    pedidoPadrao: /^[1-9]\d?$/.test(modelo) ? Number.parseInt(modelo, 10) : p.pedidoPadrao,
    separaLinhas: txt(linha.par_separalinhas).toUpperCase() === "S",
  };
}

let cache: Promise<PreferenciasPedido> | null = null;

/** As preferências do usuário logado (uma carga; a falha devolve os padrões e NÃO fica no cache). */
export function carregarPreferencias(): Promise<PreferenciasPedido> {
  if (!cache) {
    cache = api
      .get("/parametros")
      .then((r) => preferenciasDe((r.data?.data ?? null) as Record<string, unknown> | null))
      .catch(() => {
        cache = null;
        return { ...PREFERENCIAS_PADRAO };
      });
  }
  return cache;
}

/** Depois de gravar Parâmetros (ou trocar de usuário): a próxima leitura vai ao servidor. */
export function esquecerPreferencias(): void {
  cache = null;
}
