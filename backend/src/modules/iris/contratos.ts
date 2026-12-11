/* ============================================================================
   OS CONTRATOS DE CONSULTA — o que cada tool promete, em linguagem de contrato.

   ── Por que existem (15/09/2026) ───────────────────────────────────────────
   A suíte de conformidade do gerente da casca tem duas verificações que, hoje,
   **não medem nada**:

     C-03  campo interno não vira coluna   →  nao_avaliavel
     C-10  campo chega formatável          →  nao_avaliavel

   As duas param no MESMO `if (!contrato?.lista)`. Ele mediu e foi direto:
   *"a tool diz QUAL contrato falta; o CONTRATO é que libera a verificação"*.
   E não havia um único contrato preenchido em lugar nenhum do repositório —
   nem aqui, nem no SDK. O que a corrida entregava era diagnóstico nomeado,
   não cobertura: **0 de 4**, não 2 nem 4.

   Escrever o primeiro é nosso, não dele. Este arquivo é ele.

   ── O que um contrato NÃO é ────────────────────────────────────────────────
   **Não é documentação.** Documentação envelhece calada — foi o que aconteceu
   com a linha 239 do `DECISOES-V2.md`, que descreveu como "ABERTO" por 18 dias
   algo que um commit já tinha fechado, e me fez levar a Hamilton uma decisão
   já tomada. Contrato que mente é pior que contrato ausente, pela mesma razão
   que config que mente é pior que config ausente: **passa por verdade**.

   Por isso cada contrato daqui tem trava em `__tests__/contratos.test.ts`,
   conferida contra o payload REAL da tool. Se a query mudar e o contrato não,
   o teste reprova — e é ele que impede este arquivo de virar prosa velha.

   ── O que ele governa ──────────────────────────────────────────────────────
   `responde` / `nao_responde`  o que a consulta cobre, e com qual vizinha ela
                                se confunde. É o campo que impede a resposta
                                mentirosa — nunca vazio.
   `emite`                      quais objetos saem, e o papel de cada um.
   `manchete`                   de ONDE sai o número grande. Nunca do texto do
                                modelo: foi assim que "R$ 11.087.731,52" chegou
                                à tela sem existir no payload (IP-D-02).
   `lista.campos`               o PAPEL de cada campo — é isto que destrava a
                                C-03 (o que é `interno` não vira coluna) e a
                                C-10 (o que é `dinheiro` chega formatável).
   `vazio`                      o que a tela diz quando não há dado.
   ============================================================================ */

/* O tipo vive na casca (`@softham/iris-ui` → `core/contrato`), mas o BACKEND
   não depende do pacote do front. Declaramos a forma aqui, espelhando o
   `.d.ts` do alpha.37 — e a trava confere campo a campo contra ele. */

export type PapelDeCampo =
  "dinheiro" | "contagem" | "data" | "texto" | "interno";
export type PapelDeObjeto = "manchete" | "detalhe" | "leitura";

export interface CampoDeLista {
  papel: PapelDeCampo;
  /** Só quando a derivação automática ERRA o sentido (`uf` viraria "Uf"). */
  rotulo?: string;
}

export interface ContratoDeConsulta {
  tool: string;
  responde: string;
  nao_responde: readonly string[];
  emite: readonly { kind: string; papel: PapelDeObjeto }[];
  manchete?: { caminho: string; rotulo?: string };
  lista?: {
    chave: string;
    total?: string;
    truncado?: string;
    campos: Readonly<Record<string, CampoDeLista>>;
  };
  recorte?: { scope?: string; caveat?: string };
  companheiras?: readonly string[];
  vazio: string;
}

/* ──────────────────────────────────────────────────────────────────────────
   minha_carteira — o PRIMEIRO contrato.

   Escolhida porque é a mais simples que exercita tudo: uma lista com total
   verdadeiro, campo interno, campo de data, e vizinhas com que ela se
   confunde de verdade.
   ────────────────────────────────────────────────────────────────────────── */

export const MINHA_CARTEIRA: ContratoDeConsulta = {
  tool: "minha_carteira",

  responde: "Quais clientes estão na minha carteira, e como falo com eles.",

  /* 🔴 O CAMPO QUE IMPEDE A RESPOSTA MENTIROSA.
     Cada linha nomeia a vizinha e diz o que a separa — porque o erro real
     medido em 29/08 foi a IRIS usar `ranking_clientes` para responder "quem
     sumiu" e aplicar o "sumiu" de cabeça, listando um cliente e explicando no
     parêntese que ele não contava. */
  nao_responde: [
    "Quanto cada cliente comprou — isso é ranking_clientes (top do período) ou consultar_vendas_periodo.",
    "Quem nunca comprou — isso é clientes_nunca_compraram; aqui vem a carteira INTEIRA, tenha comprado ou não.",
    "Quem parou de comprar — isso é clientes_que_sumiram (entre dois períodos) ou clientes_em_risco (pelo ritmo).",
    "A classificação A/B/C da carteira — isso é curva_abc.",
  ],

  emite: [
    { kind: "metrica", papel: "manchete" },
    { kind: "relacao", papel: "detalhe" },
  ],

  /* O número grande sai DAQUI — `COUNT(*) OVER ()` medido no banco, antes do
     LIMIT. Nunca do texto do modelo, nunca do tamanho da amostra: o "200 vs
     281" já custou caro nesta casa. */
  manchete: {
    caminho: "total_clientes",
    rotulo: "clientes na carteira",
  },

  lista: {
    chave: "linhas",
    total: "total_clientes",
    truncado: "truncado",

    /* As dez colunas do SELECT em `minha-carteira.ts:102`. A trava confere
       uma a uma contra o payload real: campo declarado que sumiu da query, ou
       campo da query sem declaração, reprovam. */
    campos: {
      /* 🔴 `interno` é o que destrava a C-03. Medido em produção em 14/09: o
         `cliente_id` vazava como coluna na tela do REP — id de banco, que não
         diz nada a ele e ocupa largura que falta para o resto. */
      cliente_id: { papel: "interno" },

      razao_social: { papel: "texto", rotulo: "Cliente" },
      /* O nome que circula em pedido e grade — a regra 8 dos CRUDs diz que o
         grid mostra o REDUZIDO como identificador principal. */
      nome_reduzido: { papel: "texto", rotulo: "Nome reduzido" },
      /* Fica na tela por decisão de Hamilton (15/09): "os REPs precisam ver
         porque tem muitas FILIAIS dos clientes" — o nome sozinho não
         distingue uma loja da outra dentro de uma rede. */
      cnpj: { papel: "texto", rotulo: "CNPJ" },
      cidade: { papel: "texto" },
      uf: { papel: "texto", rotulo: "UF" },
      rede_lojas: { papel: "texto", rotulo: "Rede" },
      telefone: { papel: "texto" },
      atuacao: { papel: "texto", rotulo: "Atuação" },
      /* 🔴 `data` é o que destrava a C-10 neste contrato. Até 15/09 esta
         coluna saía `format: "text"` enquanto o valor já vinha `dd/mm/aaaa` —
         dado formatado e declarado como outra coisa. */
      data_cadastro: { papel: "data", rotulo: "Cadastrado em" },
    },
  },

  recorte: {
    scope: "a carteira do REP logado, sem filtro de atividade",
    /* A lista NÃO filtra por cliente ativo de propósito: é a carteira
       inteira. A régua dos dois baldes manda filtrar ativos só em sinal de
       "agir agora" — e "quais são meus clientes" não é isso. */
    caveat:
      "inclui clientes inativos e quem nunca comprou; para agir agora, use clientes_em_risco",
  },

  vazio: "Nenhum cliente na carteira com esse filtro.",
};

/** O registro que o app entrega à casca, chaveado pelo nome da tool. */
export const CONTRATOS: Readonly<Record<string, ContratoDeConsulta>> = {
  [MINHA_CARTEIRA.tool]: MINHA_CARTEIRA,
};
