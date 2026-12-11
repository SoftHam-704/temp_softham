import * as React from "react";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  CHAVES_D,
  PedidoForm,
  type ItemDigitado,
  type PedidoRegistro,
} from "@/lib/forms/PedidoForm";
import { maskCNPJ } from "@/lib/br-format";
import {
  calcular,
  catalogo,
  criar,
  defaults,
  editar,
  buscarClientes,
  lerCliente,
  ler,
  listarIndustrias,
  listarTabelas,
  listarTransportadoras,
  listarVendedores,
  type TransportadoraBusca,
  type VendedorDoPedido,
  type VendedoresAtribuiveis,
  ehTelaDesligada,
  mensagemDoErro,
  normalizarErro,
  rascunhoCriar,
  rascunhoDescartar,
  rascunhoLer,
  rascunhoSalvar,
  rascunhosListar,
  type ClienteBusca,
  type ErroPedidoApi,
  type IndustriaBusca,
  type PedidoGravado,
  type Previa,
  type PreviaItem,
  type ProdutoCatalogo,
  type Rascunho,
  type TabelaPreco,
} from "./api";
import { codigoNumerico, fmtDecimalTexto, qtdLegivel } from "./formato";
import {
  listarRascunhosLocais,
  registrarRascunhoLocal,
  removerRascunhoLocal,
  rascunhosEmUso,
} from "./rascunhoLocal";
import { criarIntencoes, criarMemoriaDeChaves, montarCorpoDeCriacao } from "./envio";
import { itemFoiAlterado, mesclarRecuperacao, type ItemMescla, type RegMescla } from "./mesclar";
import { criarSequencia } from "./sequencia";
import { carregarPreferencias, PREFERENCIAS_PADRAO, type PreferenciasPedido } from "./preferencias";
import { qtdExibicao, somarQuantidades } from "./quantidade";

/* ============================================================
   usePedido — o ciclo de vida da janela do pedido (F8). A tela só MOSTRA o que o servidor calcula:
   cada mudança relevante dispara POST /orders/calcular (debounce) e a resposta mais nova é a única que vale (sequência);
   o rascunho vai ao servidor por PUT /orders/rascunhos (debounce ~400 ms); gravar = POST /orders (Idempotency-Key) e,
   no pedido existente, PUT com If-Match. Nenhuma conta de preço, desconto ou total acontece aqui.
   ============================================================ */

export interface CtxPedido {
  pedido?: string;
  /** Com `pedido`: a indústria do pedido que se edita. Sem `pedido` e com `cliente`: a indústria do pedido novo. */
  industria?: number;
  /** F9a «Visualizar»: o pedido abre SOMENTE LEITURA — sem oferta de rascunho, sem autosave, sem gravar, sem editar. */
  leitura?: boolean;
  /** F9a «Imprimir»: com `leitura`, abre o diálogo de impressão/PDF do navegador assim que o pedido carrega. */
  imprimir?: boolean;
  /** Pedido NOVO já com este cliente e esta indústria (ex.: a fila do Fechamento do mês). Só vale sem `pedido`/`rascunhoId`. */
  cliente?: number;
  /** Onda 1 B2: abre a janela JÁ com este rascunho recuperado (vindo da lista de rascunhos ou de «Duplicar para outro cliente»). */
  rascunhoId?: string;
  /**
   * F6 do Fechamento do mês («Ampliar mix»): a janela abre na aba ITENS com o cartão «Expandir mix» já selecionado. Só
   * navegação: o mix é o motor de sempre (`expandirMixDoCliente`), com o cliente, a indústria e a tabela do pedido.
   */
  mix?: boolean;
}

export type EstadoRascunho = "ocioso" | "salvando" | "salvo" | "erro" | "conflito";

/** «0», «0.00» ou vazio: nada a mostrar na coluna de desconto. */
const zeroTexto = (d: string | null | undefined): boolean =>
  !d || /^-?0+(\.0+)?$/.test(String(d).trim());

export interface LinhaItem extends Record<string, unknown> {
  chave: string;
  codigo: string;
  nome: string;
  qtd: string;
  /** a quantidade como a preferência do usuário a mostra (`par_usadecimais`/`par_qtddecimais`); `qtd` segue o texto cru */
  qtdTxt: string;
  tabela: string;
  final: string;
  total: string;
  /** exibição do servidor (V1 «Resumo dos itens»): total bruto, IPI e total com impostos; nada é calculado aqui */
  totbruto: string;
  ipi: string;
  comImp: string;
  /** líquido com IPI (V1 «líq. c/ IPI»); `comImp` é com IPI+ST */
  liqIpi: string;
  /** F8c: cascata efetiva D1..D9 (texto do servidor), texto da cascata e complemento */
  des: string[];
  descTexto: string;
  complemento: string;
  camada: string;
  motivo: string;
  /** texto quando ainda não há preço do servidor para a linha */
  pendente: string;
}

export interface Recuperavel {
  id: string;
  em: string;
  rotulo: string;
  rascunho: Rascunho;
  /** I-11: motivo pelo qual a recuperação foi RECUSADA (só resta Descartar) */
  recusa?: string;
}

const ATRASO_CALCULO = 350;
const ATRASO_RASCUNHO = 400;

const MSG_INCERTA =
  "Sem resposta do servidor: o pedido PODE ter sido gravado. Confira antes de repetir; repetir o mesmo envio é seguro (não duplica).";

/** I-9: a gravação anterior CONCLUIU (a resposta se perdeu) e a recarga falhou. */
const ERRO_RECARGA_GRAVOU: ErroPedidoApi = {
  status: 0,
  codigo: "RECARGA_PENDENTE",
  mensagem:
    "Sua alteração anterior já foi gravada, mas não foi possível recarregar o pedido agora. Recarregue antes de continuar: nada será gravado até lá.",
};

/** 409 PEDIDO_ALTERADO: NADA foi gravado (outra pessoa alterou o pedido) e a recarga falhou. Texto próprio: não pode dizer que gravou. */
const ERRO_RECARGA_ALTERADO: ErroPedidoApi = {
  status: 0,
  codigo: "RECARGA_PENDENTE",
  mensagem:
    "Sua alteração NÃO foi gravada: o pedido foi alterado por outra pessoa e não foi possível recarregá-lo agora. Tente recarregar de novo; nada será gravado até lá.",
};

const erroRecarga = (motivo: "gravou" | "alterado"): ErroPedidoApi =>
  motivo === "alterado" ? ERRO_RECARGA_ALTERADO : ERRO_RECARGA_GRAVOU;

const AVISO_JA_GRAVADO = (numero: string) =>
  `O pedido ${numero} já estava gravado (o envio foi repetido). Nada foi duplicado.`;

const novaChave = () => crypto.randomUUID();

/** IPI/ST manual de um item GRAVADO para o `alterar`: cada um só quando mudou desde a abertura E está preenchido. */
function impostosAlterados(
  form: PedidoForm,
  i: ItemDigitado,
  b: ItemDigitado | undefined,
): { impostos_informados?: { ipi?: string; st?: string } } {
  const imp = form.corpoImpostos({
    ipi: (b?.ipi ?? "") !== (i.ipi ?? "") ? i.ipi : undefined,
    st: (b?.st ?? "") !== (i.st ?? "") ? i.st : undefined,
  });
  return imp ? { impostos_informados: imp } : {};
}

function conteudoDoRascunho(
  modo: "novo" | "edicao",
  reg: PedidoRegistro,
  itens: ItemDigitado[],
  removidos: number[],
  /** só em EDIÇÃO (I-11): a versão e a base (cabeçalho e itens) de onde o REP partiu, para a recuperação mesclar por campo */
  baseDeEdicao?: { baseVersao: number; baseReg: PedidoRegistro; baseItens: ItemDigitado[] },
): Record<string, unknown> {
  return { v: 1, modo, reg, itens, removidos, ...(baseDeEdicao ?? {}) };
}

/** VR-2: a troca de vendedor não entra na prévia de cálculo (não muda preço; digitar o motivo não pode recalcular). */
function semVendedor(c: Record<string, unknown>): Record<string, unknown> {
  const { ped_vendedor: _v, ped_vendedor_motivo: _m, ...resto } = c;
  return resto;
}

export function usePedido(ctx: CtxPedido | undefined) {
  const form = React.useMemo(() => new PedidoForm(), []);
  const userId = useAuthStore((s) => s.user?.id);
  const inicioEdicao = ctx?.pedido !== undefined && ctx.industria !== undefined;
  const leitura = !!ctx?.leitura && inicioEdicao;

  const [reg, setReg] = React.useState<PedidoRegistro>(() => form.emptyRecord());
  const [itens, setItens] = React.useState<ItemDigitado[]>([]);
  const [removidos, setRemovidos] = React.useState<number[]>([]);
  const [modo, setModo] = React.useState<"novo" | "edicao">(inicioEdicao ? "edicao" : "novo");
  const [pedido, setPedido] = React.useState<PedidoGravado | null>(null);
  const [carregando, setCarregando] = React.useState(inicioEdicao);
  const [sujo, setSujo] = React.useState(false);
  const base = React.useRef<{ reg: PedidoRegistro; itens: ItemDigitado[] } | null>(null);

  /* raspa R2, item 5: as preferências do usuário que o pedido obedece (`par_*`; uma carga por sessão; falha = os padrões do V1) */
  const [prefs, setPrefs] = React.useState<PreferenciasPedido>(PREFERENCIAS_PADRAO);
  const [prefsProntas, setPrefsProntas] = React.useState(false);
  React.useEffect(() => {
    let vivo = true;
    void carregarPreferencias().then((x) => {
      if (!vivo) return;
      setPrefs(x);
      setPrefsProntas(true);
    });
    return () => {
      vivo = false;
    };
  }, []);
  /* o interruptor «Permitir itens repetidos» do PEDIDO (V1 `PedidoModal.tsx:1091-1125`): `null` = vale o parâmetro do usuário */
  const [repetidoDoPedido, setRepetidoDoPedido] = React.useState<boolean | null>(null);
  const permiteRepetido = repetidoDoPedido ?? prefs.itemDuplicado;
  /* `par_obs_padrao` (V1 `PedidoModal.tsx:1976`): a observação inicial do pedido NOVO. Só preenche o que está vazio (nunca pisa no
     que o REP ou o rascunho trouxeram) e não marca o rascunho como sujo; a obs particular do cliente só entra se seguir vazia. */
  React.useEffect(() => {
    if (!prefsProntas || inicioEdicao || ctx?.rascunhoId || !prefs.obsPadrao) return;
    setReg((r) => (r.obs.trim() === "" ? { ...r, obs: prefs.obsPadrao } : r));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsProntas]);

  const [tabelas, setTabelas] = React.useState<TabelaPreco[]>([]);
  const [transportadoras, setTransportadoras] = React.useState<TransportadoraBusca[]>([]);
  /** VR-2: vendedor gravado/padrão da carteira (com nomes) e a lista que a gerência pode escolher */
  const [vendedorInfo, setVendedorInfo] = React.useState<VendedorDoPedido | null>(null);
  const [vendedores, setVendedores] = React.useState<VendedoresAtribuiveis>({
    pode_escolher: false,
    vendedores: [],
  });
  const [bloqueado, setBloqueado] = React.useState(false);
  /** frase do servidor quando a tela foi desligada pelo interruptor geral (VR-4); `null` = bloqueio de ambiente (ensaio) */
  const [bloqueioFrase, setBloqueioFrase] = React.useState<string | null>(null);
  const [erroGeral, setErroGeral] = React.useState<ErroPedidoApi | null>(null);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [gravando, setGravando] = React.useState(false);
  /** I-3: o rascunho já virou pedido com OUTRO conteúdo (409). Gravar fica bloqueado até o REP escolher uma das duas saídas. */
  const jaGravadoRef = React.useRef(false);
  const [jaGravado, setJaGravado] = React.useState<{
    ped_pedido: string;
    ped_industria: number;
    versao: number;
  } | null>(null);
  jaGravadoRef.current = jaGravado !== null;
  const [mostrarErros, setMostrarErros] = React.useState(false);
  /** I-9/C-17: a gravação anterior foi concluída mas a recarga falhou; o Gravar fica bloqueado até recarregar com sucesso. */
  const [precisaRecarregar, setPrecisaRecarregar] = React.useState(false);
  const precisaRecarregarRef = React.useRef(false);
  /** por que a recarga está pendente: «gravou» (I-9) × «alterado» (409): cada um tem a sua mensagem */
  const motivoRecargaRef = React.useRef<"gravou" | "alterado">("gravou");
  precisaRecarregarRef.current = precisaRecarregar;

  /* ---------------- tratamento comum de erro ---------------- */
  const tratar = React.useCallback((e: unknown): ErroPedidoApi => {
    const n = normalizarErro(e);
    if (ehTelaDesligada(n.codigo)) {
      setBloqueado(true);
      setBloqueioFrase(n.codigo === "ESCRITA_DE_PEDIDO_DESLIGADA" ? mensagemDoErro(n) : null);
    }
    return n;
  }, []);

  /* ---------------- alterações do REP (todas marcam o rascunho como sujo) ---------------- */
  const setCampo = React.useCallback(
    <K extends keyof PedidoRegistro>(k: K, v: PedidoRegistro[K]) => {
      if (leitura) return;
      setReg((r) => ({ ...r, [k]: v }));
      setSujo(true);
    },
    [leitura],
  );

  const adicionarItem = React.useCallback(
    (it: Omit<ItemDigitado, "chave">) => {
      if (leitura) return;
      setItens((l) => [...l, { ...it, chave: novaChave() }]);
      setSujo(true);
    },
    [leitura],
  );

  const alterarItem = React.useCallback(
    (chave: string, patch: Partial<ItemDigitado>) => {
      if (leitura) return;
      setItens((l) => l.map((i) => (i.chave === chave ? { ...i, ...patch } : i)));
      setSujo(true);
    },
    [leitura],
  );

  /** Raspa R2, item 6: o item que já tem este código (o V1 compara o código digitado em maiúsculas, `ItemsSection.tsx:701-710`). */
  const produtoLancado = React.useCallback(
    (codigo: string): ItemDigitado | undefined => {
      const k = codigo.trim().toUpperCase();
      return k ? itens.find((i) => i.produto.trim().toUpperCase() === k) : undefined;
    },
    [itens],
  );

  /** «Sim, aumentar» (V1 `handleSumDuplicate`, IS:812-836): soma na linha existente. Soma de TEXTO (sem número de JS); o dinheiro
   *  o servidor recalcula. Devolve a quantidade nova, ou `null` se alguma das duas não for legível (nada muda). */
  const somarAoItem = React.useCallback(
    (chave: string, qtd: string): string | null => {
      if (leitura) return null;
      const alvo = itens.find((i) => i.chave === chave);
      const nova = alvo ? somarQuantidades(alvo.quantidade, qtd) : null;
      if (!alvo || nova === null) return null;
      setItens((l) => l.map((i) => (i.chave === chave ? { ...i, quantidade: nova } : i)));
      setSujo(true);
      return nova;
    },
    [itens, leitura],
  );

  /** Ações em lote (raspa R2, item 7): aplica vários retoques de uma vez (último preço, múltiplos, complemento). */
  const alterarItens = React.useCallback(
    (patches: Map<string, Partial<ItemDigitado>>) => {
      if (leitura || patches.size === 0) return;
      setItens((l) => l.map((i) => (patches.has(i.chave) ? { ...i, ...patches.get(i.chave) } : i)));
      setSujo(true);
    },
    [leitura],
  );

  /** «Excluir todos» (V1 CS:674-684): tira todos os itens; os gravados vão para «remover» e só saem ao gravar. */
  const removerTodos = React.useCallback(() => {
    if (leitura) return;
    setItens((l) => {
      const gravados = l.flatMap((i) => (i.lancto !== undefined ? [i.lancto] : []));
      setRemovidos((r) => [...r, ...gravados.filter((x) => !r.includes(x))]);
      return [];
    });
    setSujo(true);
  }, [leitura]);

  const removerItem = React.useCallback(
    (chave: string) => {
      if (leitura) return;
      setItens((l) => {
        const alvo = l.find((i) => i.chave === chave);
        if (alvo?.lancto !== undefined) {
          const lancto = alvo.lancto;
          setRemovidos((r) => (r.includes(lancto) ? r : [...r, lancto]));
        }
        return l.filter((i) => i.chave !== chave);
      });
      setSujo(true);
    },
    [leitura],
  );

  /* ---------------- política do cliente × indústria (GET /orders/defaults) ---------------- */
  const aplicarPolitica = React.useCallback(
    async (cliente: string, industria: string) => {
      if (!cliente || !industria) return;
      try {
        const d = await defaults(codigoNumerico(cliente), codigoNumerico(industria));
        setReg((r) =>
          r.cliente === cliente && r.industria === industria ? form.aplicarDefaults(r, d) : r,
        );
        if (d.vendedor) setVendedorInfo(d.vendedor);
        setSujo(true);
      } catch (e) {
        setErroGeral(tratar(e));
      }
    },
    [form, tratar],
  );

  const escolherCliente = React.useCallback(
    (c: ClienteBusca) => {
      const cod = String(c.cli_codigo);
      setReg((r) => ({
        ...r,
        cliente: cod,
        vendedor: "", // a exceção era de OUTRO cliente: o vendedor volta a ser o da carteira do novo
        vendedorMotivo: "",
        clienteNome: c.cli_nomred || c.cli_nome || cod,
        clienteCnpj: maskCNPJ(c.cli_cnpj ?? ""),
        clienteCidade: [c.cli_cidade, c.cli_uf].filter(Boolean).join(" / "),
      }));
      setSujo(true);
      setAviso(null);
      if (itens.length === 0) void aplicarPolitica(cod, reg.industria);
      else
        setAviso(
          "Cliente trocado com itens no pedido: reveja a tabela e os descontos (use “Reaplicar política”).",
        );
    },
    [aplicarPolitica, itens.length, reg.industria],
  );

  const escolherIndustria = React.useCallback(
    (i: IndustriaBusca) => {
      const cod = String(i.for_codigo);
      setReg((r) => ({
        ...r,
        industria: cod,
        industriaNome: i.for_nomered || i.for_nome || cod,
        tabela: "",
      }));
      setSujo(true);
      void aplicarPolitica(reg.cliente, cod);
    },
    [aplicarPolitica, reg.cliente],
  );

  const reaplicarPolitica = React.useCallback(
    () => aplicarPolitica(reg.cliente, reg.industria),
    [aplicarPolitica, reg.cliente, reg.industria],
  );

  /* Pedido NOVO aberto de fora com cliente × indústria (fila do Fechamento do mês): preenche os dois e aplica a política,
     como se o REP os tivesse escolhido. Uma vez, na abertura; sem rascunho pedido e fora da edição/leitura. */
  React.useEffect(() => {
    if (inicioEdicao || ctx?.rascunhoId || !ctx?.cliente || !ctx.industria) return;
    let vivo = true;
    void (async () => {
      const [cli, inds] = await Promise.all([
        lerCliente(ctx.cliente!),
        listarIndustrias().catch(() => []),
      ]);
      if (!vivo || !cli) return;
      const ind = inds.find((i) => i.for_codigo === ctx.industria);
      const cod = String(cli.cli_codigo);
      const codInd = String(ctx.industria);
      setReg((r) => ({
        ...r,
        cliente: cod,
        vendedor: "",
        vendedorMotivo: "",
        clienteNome: cli.cli_nomred || cli.cli_nome || cod,
        clienteCnpj: maskCNPJ(cli.cli_cnpj ?? ""),
        clienteCidade: [cli.cli_cidade, cli.cli_uf].filter(Boolean).join(" / "),
        industria: codInd,
        industriaNome: ind?.for_nomered || ind?.for_nome || codInd,
        tabela: "",
      }));
      void aplicarPolitica(cod, codInd);
    })();
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* cadastro de transportadoras (uma carga; falha não trava o pedido: o campo é opcional) */
  React.useEffect(() => {
    let vivo = true;
    listarTransportadoras()
      .then((t) => vivo && setTransportadoras(t))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  /* VR-2: quem a gerência pode escolher como vendedor (uma carga; falha não trava o pedido: o padrão segue valendo) */
  React.useEffect(() => {
    let vivo = true;
    listarVendedores()
      .then((v) => vivo && setVendedores(v))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  /* tabelas de preço da indústria escolhida */
  React.useEffect(() => {
    if (!reg.industria) {
      setTabelas([]);
      return;
    }
    let vivo = true;
    listarTabelas(codigoNumerico(reg.industria))
      .then((t) => vivo && setTabelas(t))
      .catch((e) => vivo && setErroGeral(tratar(e)));
    return () => {
      vivo = false;
    };
  }, [reg.industria, tratar]);

  /* ---------------- CÁLCULO: o servidor é quem calcula; a resposta velha é descartada ---------------- */
  const seq = React.useRef(criarSequencia()).current;
  const [calc, setCalc] = React.useState<{ previa: Previa; chaves: string[] } | null>(null);
  const [calculando, setCalculando] = React.useState(false);
  const [erroCalc, setErroCalc] = React.useState<ErroPedidoApi | null>(null);

  const corpoCalc = React.useMemo(() => {
    if (!reg.cliente || !reg.industria || !reg.tabela) return null;
    const novos = itens.filter((i) => i.lancto === undefined && form.itemCompleto(i));
    return {
      chaves: novos.map((i) => i.chave),
      corpo: {
        ...semVendedor(form.corpoCabecalho(reg, { novo: modo === "novo" })),
        itens: novos.map((i) => form.corpoItem(i, reg)),
      },
    };
  }, [form, reg, itens, modo]);
  const chaveCalc = corpoCalc ? JSON.stringify(corpoCalc) : "";

  React.useEffect(() => {
    if (bloqueado || carregando) return;
    seq.invalidar(); // o que estiver em voo é de um estado anterior
    const semNada = !corpoCalc || (modo === "edicao" && corpoCalc.chaves.length === 0);
    if (semNada) {
      setCalc(null);
      setCalculando(false);
      setErroCalc(null);
      return;
    }
    setCalculando(true);
    const t = window.setTimeout(async () => {
      const n = seq.nova();
      try {
        const previa = await calcular(corpoCalc.corpo);
        if (!seq.vale(n)) return; // chegou depois de uma resposta mais nova: descarta
        setCalc({ previa, chaves: corpoCalc.chaves });
        setErroCalc(null);
      } catch (e) {
        if (!seq.vale(n)) return;
        setCalc(null);
        setErroCalc(tratar(e));
      } finally {
        if (seq.vale(n)) setCalculando(false);
      }
    }, ATRASO_CALCULO);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveCalc, bloqueado, carregando, modo]);

  React.useEffect(() => () => seq.invalidar(), [seq]);

  /* ---------------- RASCUNHO contínuo ---------------- */
  const rascId = React.useRef<string | null>(null);
  /** Uma intenção = um id gerado no cliente (envio.ts): o rascunho a criar tem SEMPRE o mesmo id até ser criado. */
  const intencoes = React.useRef(criarIntencoes()).current;
  /** Sobe a cada gravação: um salvamento automático iniciado ANTES dela não pode mostrar erro nem recriar rascunho depois (C-3). */
  const epocaGravacao = React.useRef(0);
  const rascVersao = React.useRef(0);
  const emVoo = React.useRef(false);
  const pendente = React.useRef(false);
  const [estadoRasc, setEstadoRasc] = React.useState<EstadoRascunho>("ocioso");
  const [rascEm, setRascEm] = React.useState<string | null>(null);
  const [recuperavel, setRecuperavel] = React.useState<Recuperavel | null>(null);

  const snap = React.useRef<Record<string, unknown>>({});
  snap.current = conteudoDoRascunho(
    modo,
    reg,
    itens,
    removidos,
    modo === "edicao" && pedido && base.current
      ? { baseVersao: pedido.versao, baseReg: base.current.reg, baseItens: base.current.itens }
      : undefined,
  );
  const chaveSnap = JSON.stringify(snap.current);

  const rotuloRascunho = () =>
    reg.clienteNome || reg.industriaNome
      ? [reg.clienteNome, reg.industriaNome].filter(Boolean).join(" · ")
      : "Pedido sem cliente";

  const salvarRascunho = React.useCallback(async () => {
    if (!userId || leitura) return;
    if (emVoo.current) {
      pendente.current = true;
      return;
    }
    emVoo.current = true;
    const epoca = epocaGravacao.current;
    setEstadoRasc("salvando");
    try {
      do {
        if (epoca !== epocaGravacao.current) return; // a gravação passou na frente: este laço é de um estado anterior
        pendente.current = false;
        const conteudo = snap.current;
        const tipo = conteudo.modo === "edicao" ? "edicao" : "novo";
        const alvoPedido = pedido ?? undefined;
        let r: Rascunho;
        if (!rascId.current) {
          r = await rascunhoCriar({
            id: intencoes.idParaRascunho(),
            tipo,
            ...(tipo === "edicao" && alvoPedido
              ? { ped_pedido: alvoPedido.ped_pedido, ped_industria: alvoPedido.ped_industria }
              : {}),
            conteudo,
          });
          if (epoca !== epocaGravacao.current) {
            intencoes.soltarPendente();
            void rascunhoDescartar(r.id).catch(() => undefined); // nasceu depois da gravação: órfão
            return;
          }
          // I-6: uma resposta atrasada nunca sobrescreve o rascunho que a janela já tem
          if (rascId.current && rascId.current !== r.id) return;
          rascId.current = r.id;
          intencoes.rascunhoCriado();
          rascunhosEmUso.add(r.id);
        } else {
          r = await rascunhoSalvar(rascId.current, rascVersao.current, conteudo);
        }
        if (epoca !== epocaGravacao.current) return; // C-5: a gravação passou na frente; nada de «Rascunho salvo» nem índice local
        rascVersao.current = r.versao;
        registrarRascunhoLocal(userId, {
          id: r.id,
          tipo,
          alvo: alvoPedido ? `${alvoPedido.ped_pedido}/${alvoPedido.ped_industria}` : undefined,
          em: r.atualizado_em,
          rotulo: rotuloRascunho(),
        });
        setRascEm(r.atualizado_em);
      } while (pendente.current);
      setEstadoRasc("salvo");
    } catch (e) {
      if (jaGravadoRef.current) return; // o rascunho já virou pedido: PUT tardio não é erro a mostrar
      {
        const nn = normalizarErro(e);
        if (nn.codigo === "RASCUNHO_ENCERRADO" && nn.pedido && snap.current.modo === "edicao") {
          setEstadoRasc("ocioso"); // I-9: em edição, a gravação anterior consumiu o rascunho; o Gravar trata (recarrega e segue)
          return;
        }
      }
      if (epoca !== epocaGravacao.current) return; // falha de um salvamento que a gravação já tornou obsoleto: sem faixa falsa
      const n = tratar(e);
      setEstadoRasc(n.codigo === "RASCUNHO_ALTERADO" ? "conflito" : "erro");
      // 5xx/sem rede: só o estado «erro» do rascunho (a faixa diz que será reenviado); não sobrescreve o aviso do Gravar
      if (
        n.codigo !== "RASCUNHO_ALTERADO" &&
        n.codigo !== "SEM_REDE" &&
        n.status > 0 &&
        n.status < 500
      )
        setErroGeral(n);
    } finally {
      emVoo.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, pedido, tratar]);

  React.useEffect(() => {
    // `jaGravado`: o rascunho da janela já virou pedido; o salvamento automático NÃO cria outro (3ª revisão, I-5)
    // `precisaRecarregar` (I-11): a janela espera uma recarga; o autosave NÃO cria rascunho com o digitado velho
    if (
      leitura ||
      !sujo ||
      bloqueado ||
      carregando ||
      gravando ||
      jaGravado ||
      precisaRecarregar ||
      estadoRasc === "conflito"
    )
      return;
    const vazio = modo === "novo" && !reg.cliente && !reg.industria && itens.length === 0;
    if (vazio) return;
    const t = window.setTimeout(() => void salvarRascunho(), ATRASO_RASCUNHO);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sujo, chaveSnap, bloqueado, carregando, gravando, jaGravado, precisaRecarregar]);

  React.useEffect(
    () => () => {
      if (rascId.current) rascunhosEmUso.delete(rascId.current);
    },
    [],
  );

  const aplicarConteudo = React.useCallback(
    (c: Record<string, unknown>) => {
      const r = c.reg as PedidoRegistro | undefined;
      if (r) setReg({ ...form.emptyRecord(), ...r });
      setItens(Array.isArray(c.itens) ? (c.itens as ItemDigitado[]) : []);
      setRemovidos(Array.isArray(c.removidos) ? (c.removidos as number[]) : []);
    },
    [form],
  );

  const descartarRascunhoAtual = React.useCallback(async () => {
    const id = rascId.current;
    if (!id) return;
    rascId.current = null;
    rascunhosEmUso.delete(id);
    if (userId) removerRascunhoLocal(userId, id);
    try {
      await rascunhoDescartar(id);
    } catch {
      /* já não existe: o objetivo (sumir) foi cumprido */
    }
  }, [userId]);

  const recuperar = React.useCallback(async () => {
    if (!recuperavel) return;
    const r = recuperavel.rascunho;
    // I-8: rascunho «novo» nunca se aplica a uma janela em edição (nem o de edição a uma janela nova)
    if (r.tipo !== (modo === "edicao" ? "edicao" : "novo")) {
      setRecuperavel(null);
      return;
    }
    if (modo === "edicao") {
      // I-11: merge por campo
      // I-11: recuperar rascunho de EDIÇÃO nunca é às cegas: mescla por campo/item contra o pedido que está no servidor AGORA
      if (carregando || !pedido || !base.current) {
        // C-4: nunca em silêncio — o pedido ainda está carregando (o botão também fica desabilitado nesse intervalo)
        setAviso("Aguarde o pedido terminar de carregar para recuperar o rascunho.");
        return;
      }
      const c = r.conteudo as Record<string, unknown>;
      const res = mesclarRecuperacao(
        {
          baseVersao: c.baseVersao as number | undefined,
          baseReg: c.baseReg as RegMescla | undefined,
          baseItens: c.baseItens as ItemMescla[] | undefined,
          reg: (c.reg ?? {}) as RegMescla,
          itens: (Array.isArray(c.itens) ? c.itens : []) as ItemMescla[],
          removidos: Array.isArray(c.removidos) ? (c.removidos as number[]) : [],
        },
        {
          versao: pedido.versao,
          reg: base.current.reg as unknown as RegMescla,
          itens: base.current.itens as unknown as ItemMescla[],
        },
        (k) => form.fields.find((f) => f.key === (k as never))?.label ?? k,
      );
      if (res.acao === "recusar") {
        setRecuperavel((x) => (x ? { ...x, recusa: res.motivo } : x));
        return;
      }
      await descartarRascunhoAtual();
      setReg(res.reg as unknown as PedidoRegistro);
      setItens(res.itens as unknown as ItemDigitado[]);
      setRemovidos(res.removidos);
      rascId.current = r.id;
      rascVersao.current = r.versao;
      rascunhosEmUso.add(r.id);
      setRecuperavel(null);
      setSujo(true); // o autosave rebaseia o rascunho na versão ATUAL
      setEstadoRasc("salvo");
      setRascEm(r.atualizado_em);
      setAviso(
        res.acao === "aplicar"
          ? "Rascunho recuperado."
          : `Rascunho recuperado sobre a versão ${pedido.versao} do pedido (ele mudou desde que você digitou).` +
              (res.aplicados.length
                ? ` Mantido do seu rascunho: ${res.aplicados.join("; ")}.`
                : "") +
              (res.conflitos.length
                ? ` Ficou o valor do servidor (conflito): ${res.conflitos.join("; ")}.`
                : ""),
      );
      return;
    }
    await descartarRascunhoAtual(); // o que a janela já começou a digitar cede lugar ao recuperado
    aplicarConteudo(r.conteudo);
    rascId.current = r.id;
    rascVersao.current = r.versao;
    rascunhosEmUso.add(r.id);
    setRecuperavel(null);
    setSujo(false);
    setEstadoRasc("salvo");
    setRascEm(r.atualizado_em);
  }, [recuperavel, modo, carregando, pedido, form, descartarRascunhoAtual, aplicarConteudo]);

  /* Onda 1 B2: o rascunho pedido por `ctx.rascunhoId` é recuperado assim que a janela está pronta para recebê-lo */
  const autoRecuperar = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!autoRecuperar.current || recuperavel?.id !== autoRecuperar.current || carregando) return;
    if (recuperavel.recusa || (inicioEdicao && !pedido)) return;
    autoRecuperar.current = null;
    void recuperar();
  }, [recuperavel, carregando, pedido, inicioEdicao, recuperar]);

  const descartarRecuperavel = React.useCallback(async () => {
    if (!recuperavel) return;
    const id = recuperavel.id;
    setRecuperavel(null);
    if (userId) removerRascunhoLocal(userId, id);
    try {
      await rascunhoDescartar(id);
    } catch {
      /* idem */
    }
  }, [recuperavel, userId]);

  /** Conflito de rascunho: busca a versão mais nova do servidor e continua dela. */
  const recarregarRascunho = React.useCallback(async () => {
    if (!rascId.current) return;
    try {
      const r = await rascunhoLer(rascId.current);
      aplicarConteudo(r.conteudo);
      rascVersao.current = r.versao;
      setSujo(false);
      setEstadoRasc("salvo");
      setRascEm(r.atualizado_em);
    } catch (e) {
      setErroGeral(tratar(e));
    }
  }, [aplicarConteudo, tratar]);

  /* ---------------- abertura: pedido existente e rascunho recuperável ---------------- */
  const carregarPedido = React.useCallback(
    async (numero: string, industria: number) => {
      setCarregando(true);
      try {
        const p = await ler(numero, industria);
        const cli = await lerCliente(p.ped_cliente);
        const inds = await listarIndustrias().catch(() => [] as IndustriaBusca[]);
        const ind = inds.find((x) => x.for_codigo === p.ped_industria);
        const r0: PedidoRegistro = {
          ...form.deGravado(form.emptyRecord(), p),
          clienteNome: cli?.cli_nomred || cli?.cli_nome || String(p.ped_cliente),
          clienteCnpj: maskCNPJ(cli?.cli_cnpj ?? ""),
          clienteCidade: [cli?.cli_cidade, cli?.cli_uf].filter(Boolean).join(" / "),
          industriaNome: ind?.for_nomered || ind?.for_nome || String(p.ped_industria),
        };
        const linhas: ItemDigitado[] = p.itens.map((i) => ({
          chave: `l${i.ite_lancto}`,
          lancto: i.ite_lancto,
          produto: i.ite_produto,
          nome: i.ite_nomeprod ?? undefined,
          quantidade: qtdLegivel(i.ite_quant),
          complemento: i.ite_embuch ?? "",
        }));
        setPedido(p);
        setReg(r0);
        if (p.cabecalho?.vendedor) setVendedorInfo(p.cabecalho.vendedor);
        setItens(linhas);
        setRemovidos([]);
        setModo("edicao");
        base.current = { reg: r0, itens: linhas };
        setErroGeral(null);
        setPrecisaRecarregar(false);
        return p;
      } catch (e) {
        const n = tratar(e);
        // C-21: se a janela já está esperando uma recarga (RECARGA_PENDENTE), o erro de rede NÃO substitui a faixa/botão
        setErroGeral(precisaRecarregarRef.current ? erroRecarga(motivoRecargaRef.current) : n);
        return null;
      } finally {
        setCarregando(false);
      }
    },
    [form, tratar],
  );

  React.useEffect(() => {
    if (inicioEdicao) void carregarPedido(ctx!.pedido!, ctx!.industria!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (!userId || leitura) return; // F9a: visualizar não oferece (nem lê) rascunho
    let vivo = true;
    const alvo = inicioEdicao ? `${ctx!.pedido}/${ctx!.industria}` : undefined;
    void (async () => {
      /* Onda 1 B2: o REP escolheu este rascunho na lista (ou acabou de criá-lo): a janela o oferece e o recupera sozinha. */
      if (ctx?.rascunhoId) {
        try {
          const r = await rascunhoLer(ctx.rascunhoId);
          if (r.estado !== "aberto") {
            if (vivo) setAviso("Este rascunho já foi gravado ou descartado.");
          } else if (rascunhosEmUso.has(r.id)) {
            if (vivo) setAviso("Este rascunho já está aberto em outra janela.");
          } else if (vivo) {
            const reg = ((r.conteudo as { reg?: Record<string, unknown> }).reg ?? {}) as Record<
              string,
              unknown
            >;
            autoRecuperar.current = r.id;
            setRecuperavel({
              id: r.id,
              em: r.atualizado_em,
              rotulo:
                [reg.clienteNome, reg.industriaNome].filter(Boolean).join(" · ") ||
                "Pedido sem cliente",
              rascunho: r,
            });
          }
        } catch {
          if (vivo) setAviso("Não foi possível abrir este rascunho agora.");
        }
        return;
      }
      /* F7.1: a fonte é a LISTA do servidor (vale em qualquer navegador/máquina). O índice local só entra se a rota falhar. */
      let doServidor: { id: string; rotulo: string }[] | null = null;
      try {
        doServidor = (
          await rascunhosListar(
            inicioEdicao
              ? { tipo: "edicao", pedido: ctx!.pedido, industria: ctx!.industria }
              : { tipo: "novo" },
          )
        ).map((e) => ({
          id: e.id,
          rotulo:
            [e.cliente_nome, e.industria_nome].filter(Boolean).join(" · ") || "Pedido sem cliente",
        }));
      } catch {
        doServidor = null; // rota fora do ar / sem permissão: cai no índice local
      }
      const candidatos = (
        doServidor ??
        listarRascunhosLocais(userId)
          .filter((e) => (alvo ? e.tipo === "edicao" && e.alvo === alvo : e.tipo === "novo"))
          .map((e) => ({ id: e.id, rotulo: e.rotulo }))
      ).filter((e) => !rascunhosEmUso.has(e.id));
      for (const e of candidatos) {
        try {
          const r = await rascunhoLer(e.id);
          if (r.estado === "aberto") {
            if (vivo)
              setRecuperavel({ id: e.id, em: r.atualizado_em, rotulo: e.rotulo, rascunho: r });
            return;
          }
          removerRascunhoLocal(userId, e.id);
        } catch (err) {
          const n = normalizarErro(err);
          if (n.status === 404) removerRascunhoLocal(userId, e.id);
          else return; // sem rede / sem permissão: tenta de novo na próxima abertura
        }
      }
    })();
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  /* ---------------- GRAVAR ---------------- */
  /* Chave por CORPO enviado (conteúdo + rascunho_id): reenviar o mesmo envio reaproveita a chave (ver envio.ts). */
  const envio = React.useRef(criarMemoriaDeChaves());
  const chaveDeEnvio = (corpo: unknown): string => envio.current.chaveDe(corpo);

  /** O servidor recusou o rascunho (sumiu, foi descartado ou já virou pedido): a janela o solta; o que foi digitado fica. */
  const soltarRascunho = React.useCallback(
    (id: string) => {
      if (rascId.current === id) rascId.current = null;
      rascunhosEmUso.delete(id);
      if (userId) removerRascunhoLocal(userId, id);
    },
    [userId],
  );

  const erros = React.useMemo(() => form.validate(reg), [form, reg]);

  const aposGravar = React.useCallback(
    async (p: PedidoGravado, nomes: PedidoRegistro, consumidoId: string | null = null) => {
      const linhas: ItemDigitado[] = p.itens.map((i) => ({
        chave: `l${i.ite_lancto}`,
        lancto: i.ite_lancto,
        produto: i.ite_produto,
        nome: i.ite_nomeprod ?? undefined,
        quantidade: qtdLegivel(i.ite_quant),
        complemento: i.ite_embuch ?? "",
      }));
      const r1 = form.deGravado(nomes, p);
      // o que a gravação devolveu (`ped_vendedor`) é o vendedor vigente; o nome vem da lista da gerência, se estiver nela
      setVendedorInfo((v) =>
        v
          ? {
              ...v,
              codigo: p.ped_vendedor,
              nome:
                vendedores.vendedores.find((x) => x.codigo === p.ped_vendedor)?.nome ??
                (v.codigo === p.ped_vendedor ? v.nome : null),
            }
          : v,
      );
      setPedido(p);
      setReg(r1);
      setItens(linhas);
      setRemovidos([]);
      setModo("edicao");
      base.current = { reg: r1, itens: linhas };
      setSujo(false);
      setErroGeral(null);
      setAviso(null);
      envio.current.limpar();
      epocaGravacao.current++; // salvamento automático que ainda estava em voo é de ANTES da gravação
      if (consumidoId) {
        // F7.1: o servidor já consumiu o rascunho NA MESMA transação do pedido; não há o que descartar (um DELETE daria 409)
        soltarRascunho(consumidoId);
        // o salvamento automático pode ter criado OUTRO rascunho depois do envio: esse sim vira órfão e é descartado
        if (rascId.current) await descartarRascunhoAtual();
      } else {
        await descartarRascunhoAtual(); // o rascunho cumpriu o papel
      }
      intencoes.soltarPendente(); // a janela muda de modo (novo → edição): o próximo rascunho é outra intenção
      setRecuperavel(null); // I-8: idem, depois de gravar
      setEstadoRasc("ocioso");
    },
    [form, descartarRascunhoAtual, soltarRascunho, intencoes, vendedores.vendedores],
  );

  /**
   * A gravação NUNCA sai sem rascunho: garante um rascunho no servidor ANTES do envio. Uma intenção = um id gerado AQUI
   * (envio.ts): o rascunho é criado com esse id, e tentar de novo (tempo esgotado, resposta perdida, autosave junto) usa
   * SEMPRE o mesmo id, que o servidor deduplica. Não há desistência que crie outro rascunho. Falha depois das tentativas =
   * lança, e o Gravar não envia nada. `idForcado`: «Gravar como NOVO» (rascunho decidido uma vez por confirmação).
   */
  const garantirRascunho = React.useCallback(
    async (idForcado?: string): Promise<string> => {
      if (!idForcado) {
        for (let i = 0; emVoo.current && i < 400; i++) await new Promise((r) => setTimeout(r, 50));
        if (rascId.current) return rascId.current;
      }
      const tipo: "novo" | "edicao" = modo === "edicao" ? "edicao" : "novo";
      const id = idForcado ?? intencoes.idParaRascunho();
      let ultimo: unknown = null;
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          const r = await rascunhoCriar({
            id,
            tipo,
            ...(tipo === "edicao" && pedido
              ? { ped_pedido: pedido.ped_pedido, ped_industria: pedido.ped_industria }
              : {}),
            conteudo: snap.current,
          });
          rascId.current = r.id;
          rascVersao.current = r.versao;
          rascunhosEmUso.add(r.id);
          if (!idForcado) intencoes.rascunhoCriado();
          if (userId)
            registrarRascunhoLocal(userId, {
              id: r.id,
              tipo,
              alvo: pedido ? `${pedido.ped_pedido}/${pedido.ped_industria}` : undefined,
              em: r.atualizado_em,
              rotulo: rotuloRascunho(),
            });
          return r.id;
        } catch (e) {
          ultimo = e;
          const n = normalizarErro(e);
          if (idForcado && n.codigo === "RASCUNHO_ENCERRADO") return idForcado; // já consumido: o POST dá replay ou 409
          if (n.status >= 400 && n.status < 500) {
            if (!idForcado) intencoes.soltarPendente(); // id recusado de vez (em uso por outro dono): o próximo nasce novo
            throw e;
          }
          await new Promise((r) => setTimeout(r, 400)); // sem rede / tempo esgotado / 5xx: o MESMO id de novo
        }
      }
      throw ultimo;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, modo, pedido],
  );

  const gravar = React.useCallback(
    async (opcoes?: { comoNovo?: boolean }) => {
      if (gravando || bloqueado || leitura) return;
      if (jaGravado && !opcoes?.comoNovo) return; // I-3: nunca cria pedido novo por clique comum neste estado
      if (precisaRecarregar) {
        setErroGeral(erroRecarga(motivoRecargaRef.current));
        return;
      }
      setMostrarErros(true);
      if (Object.keys(erros).length > 0) {
        setAviso("Faltam dados para gravar: escolha o cliente, a indústria e a tabela de preços.");
        return;
      }
      setAviso(null);
      setRecuperavel(null); // I-8: a oferta de «Recuperar» não sobrevive a uma gravação (nem se aplica a pedido já gravado)
      setGravando(true);
      setErroGeral(null);
      try {
        if (modo === "novo") {
          const completos = itens.filter((i) => form.itemCompleto(i));
          const corpo = {
            ...form.corpoCabecalho(reg, { novo: true }),
            itens: completos.map((i) => form.corpoItem(i, reg)),
          };
          /* Desenho: SEMPRE com rascunho, e UMA intenção = UM id (envio.ts). 1) garante o rascunho no servidor (id do
             cliente; retry com o MESMO id; sem ele, não envia); 2) POST com `rascunho_id`; 3) rascunho recusado
             (NAO_ENCONTRADO/ENCERRADO: sumiu ou foi descartado em outra aba) = cria um rascunho NOVO e reenvia com ele;
             4) 409 RASCUNHO_JA_GRAVADO = a janela FICA presa a esse rascunho (já gravado), o Gravar bloqueia e o autosave não
             cria outro; «Gravar como NOVO» = rascunho novo decidido UMA vez por confirmação e reutilizado até o desfecho
             (resposta perdida → confirmar de novo reenvia com o MESMO rascunho e a MESMA chave = replay). */
          let idForcado: string | undefined;
          if (opcoes?.comoNovo) {
            idForcado = intencoes.comoNovoId() ?? undefined;
            if (!idForcado) {
              if (rascId.current) {
                rascunhosEmUso.delete(rascId.current);
                rascId.current = null;
              }
              idForcado = intencoes.iniciarComoNovo();
            }
          }
          let rid: string;
          try {
            rid = await garantirRascunho(idForcado);
          } catch (e) {
            const n = tratar(e);
            setErroGeral({
              ...n,
              mensagem:
                n.status === 0 || n.status >= 500
                  ? "Sem conexão com o servidor: nada foi gravado. O que você digitou continua na tela; tente de novo."
                  : n.mensagem,
            });
            return;
          }
          const enviar = (id: string) => {
            const corpoR = montarCorpoDeCriacao(corpo, id);
            return criar(corpoR, envio.current.chaveDe(corpoR));
          };
          let p: PedidoGravado;
          try {
            p = await enviar(rid);
          } catch (e) {
            const n = normalizarErro(e);
            if (n.codigo === "RASCUNHO_JA_GRAVADO" && n.pedido) {
              intencoes.concluirComoNovo(); // esse rascunho «novo» já foi consumido: a próxima confirmação nasce com outro
              jaGravadoRef.current = true;
              setJaGravado(n.pedido);
              setErroGeral(null);
              return;
            }
            if (n.codigo === "RASCUNHO_NAO_ENCONTRADO" || n.codigo === "RASCUNHO_ENCERRADO") {
              soltarRascunho(rid);
              intencoes.concluirComoNovo();
              rid = await garantirRascunho();
              p = await enviar(rid);
            } else if (n.status === 0 || n.status >= 500) {
              // resposta que não chegou: o pedido PODE ter sido gravado. Repetir é seguro (mesmo rascunho, mesma chave).
              setErroGeral({ ...n, mensagem: MSG_INCERTA });
              return;
            } else {
              throw e;
            }
          }
          intencoes.concluirComoNovo();
          const consumidoId: string | null = rid;
          setJaGravado(null);
          await aposGravar(p, reg, consumidoId);
          if (p.replay) setAviso(AVISO_JA_GRAVADO(p.ped_pedido));
        } else if (pedido && base.current) {
          const cab = form.corpoCabecalho(reg, { novo: false });
          const cabBase = form.corpoCabecalho(base.current.reg, { novo: false });
          const mudou = Object.fromEntries(
            Object.entries(cab).filter(
              ([k, v]) => JSON.stringify(cabBase[k]) !== JSON.stringify(v),
            ),
          );
          const incluir = itens
            .filter((i) => i.lancto === undefined && form.itemCompleto(i))
            .map((i) => form.corpoItem(i, reg));
          /* raspa R2: além da quantidade, o complemento (conversão / cód. original) e o preço-base («Último preço») de item
             GRAVADO vão em `alterar` — cada campo só quando mudou desde a abertura (em branco preserva) */
          const alterar = itens.flatMap((i) => {
            const b = base.current!.itens.find((x) => x.lancto === i.lancto);
            if (i.lancto === undefined || !itemFoiAlterado(i, b)) return [];
            const corpoI = form.corpoItem(i, reg);
            return [
              {
                ite_lancto: i.lancto,
                ...(b?.quantidade !== i.quantidade ? { quantidade: corpoI.quantidade } : {}),
                ...((b?.complemento ?? "") !== (i.complemento ?? "")
                  ? { complemento: (i.complemento ?? "").trim() }
                  : {}),
                ...(corpoI.bruto_informado !== undefined && (b?.bruto ?? "") !== (i.bruto ?? "")
                  ? { bruto_informado: corpoI.bruto_informado }
                  : {}),
                // raspa R3b: IPI/ST manual — só o que mudou e foi preenchido (apagar o campo = manter o gravado)
                ...impostosAlterados(form, i, b),
              },
            ];
          });
          const corpo: Record<string, unknown> = {
            ...mudou,
            ...(incluir.length || alterar.length || removidos.length
              ? {
                  itens: {
                    ...(incluir.length ? { incluir } : {}),
                    ...(alterar.length ? { alterar } : {}),
                    ...(removidos.length ? { remover: removidos } : {}),
                  },
                }
              : {}),
          };
          if (Object.keys(corpo).length === 0) {
            setAviso("Nada foi alterado desde que o pedido foi aberto.");
            return;
          }
          // I-8: o PUT também leva SEMPRE o rascunho de edição, consumido na mesma transação (atômico)
          let ridE: string;
          try {
            ridE = await garantirRascunho();
          } catch (e) {
            const n = tratar(e);
            setErroGeral({
              ...n,
              mensagem:
                n.status === 0 || n.status >= 500
                  ? "Sem conexão com o servidor: nada foi gravado. O que você digitou continua na tela; tente de novo."
                  : n.mensagem,
            });
            return;
          }
          const enviarE = (id: string) => {
            const corpoR = { ...corpo, rascunho_id: id };
            return editar(
              pedido.ped_pedido,
              pedido.ped_industria,
              pedido.versao,
              corpoR,
              chaveDeEnvio(corpoR),
            );
          };
          let p: PedidoGravado;
          try {
            p = await enviarE(ridE);
          } catch (e) {
            const n = normalizarErro(e);
            if (
              n.codigo === "RASCUNHO_JA_GRAVADO" ||
              (n.codigo === "RASCUNHO_ENCERRADO" && n.pedido)
            ) {
              // I-9/I-10: a edição anterior JÁ gravou e consumiu este rascunho (a resposta se perdeu). A janela SOLTA o
              // rascunho consumido, recarrega o pedido (versão/ETag novas) e MOSTRA O PEDIDO COMO ESTÁ NO SERVIDOR: nada do
              // que foi digitado é reaplicado (reaplicar comparando com a versão antiga sobrescreveria a alteração de
              // terceiros, e reaplicar itens duplicaria linhas). O aviso lista pelo NOME o que foi descartado.
              const digitado = reg as unknown as Record<string, unknown>;
              soltarRascunho(ridE); // I-9: solta o rascunho consumido
              intencoes.soltarPendente();
              const recarregado = await carregarPedido(pedido.ped_pedido, pedido.ped_industria);
              if (!recarregado) {
                // C-17: não afirma que recarregou; bloqueia o Gravar até recarregar com sucesso
                setPrecisaRecarregar(true);
                motivoRecargaRef.current = "gravou";
                setErroGeral(ERRO_RECARGA_GRAVOU);
                return;
              }
              setSujo(false); // I-10: nada é reaplicado
              // C-18: o que é "descartado" se mede contra o pedido RECARREGADO (o que já está gravado na versão nova não
              // entra: senão o REP obedeceria o «refaça» e duplicaria a linha).
              const gravadoAgora = base.current.reg as unknown as Record<string, unknown>;
              const camposDescartados = Object.keys(digitado)
                .filter((k) => digitado[k] !== gravadoAgora[k])
                .map((k) => form.fields.find((f) => f.key === (k as never))?.label ?? k);
              const noPedido = base.current.itens;
              const itensDescartados = [
                ...incluir
                  .map((i) => String((i as { produto?: unknown }).produto))
                  .filter((cod) => !noPedido.some((b) => b.produto === cod))
                  .map((cod) => `incluir ${cod}`),
                ...itens
                  .filter((i) => i.lancto !== undefined)
                  .filter((i) => {
                    const g = noPedido.find((b) => b.lancto === i.lancto);
                    return g !== undefined && g.quantidade !== i.quantidade;
                  })
                  .map((i) => `quantidade de ${i.produto}`),
                ...removidos
                  .filter((l) => noPedido.some((b) => b.lancto === l))
                  .map((l) => `remover ${noPedido.find((b) => b.lancto === l)!.produto}`),
              ];
              const lista = [...camposDescartados, ...itensDescartados];
              setAviso(
                `Sua alteração anterior já foi gravada (versão ${recarregado.versao}). O pedido foi recarregado; o que você digitou depois não foi aplicado — confira e refaça se preciso.` +
                  (lista.length ? ` Descartado: ${lista.join("; ")}.` : ""),
              );
              return;
            }
            if (n.codigo === "RASCUNHO_NAO_ENCONTRADO" || n.codigo === "RASCUNHO_ENCERRADO") {
              soltarRascunho(ridE);
              ridE = await garantirRascunho();
              p = await enviarE(ridE);
            } else if (n.status === 0 || n.status >= 500) {
              setErroGeral({ ...n, mensagem: MSG_INCERTA });
              return;
            } else {
              throw e;
            }
          }
          await aposGravar(p, reg, ridE);
          if (p.replay) setAviso(AVISO_JA_GRAVADO(p.ped_pedido));
        }
      } catch (e) {
        setErroGeral(tratar(e));
      } finally {
        setGravando(false);
      }
    },
    [
      leitura,
      gravando,
      bloqueado,
      jaGravado,
      precisaRecarregar,
      garantirRascunho,
      carregarPedido,
      intencoes,
      erros,
      modo,
      itens,
      form,
      reg,
      pedido,
      removidos,
      aposGravar,
      tratar,
      soltarRascunho,
    ],
  );

  /** 409 de versão: descarta o que está na tela e abre a versão que o servidor tem agora. */
  const recarregarPedido = React.useCallback(async () => {
    if (!pedido) return;
    const p = await carregarPedido(pedido.ped_pedido, pedido.ped_industria);
    if (!p) {
      // I-11/C-17: sem recarga não há como continuar: bloqueia o Gravar e o autosave até recarregar com sucesso
      motivoRecargaRef.current = "alterado"; // 409: NADA foi gravado; a mensagem não pode dizer o contrário
      setPrecisaRecarregar(true);
      setErroGeral(ERRO_RECARGA_ALTERADO);
      return;
    }
    // I-11: o rascunho velho (com a digitação descartada) é FECHADO: não pode voltar numa próxima abertura
    // Ordem real: await carregarPedido → setSujo(false) → soltarPendente → await descartarRascunhoAtual. O `sujo` é limpo logo
    // depois da recarga e ANTES do await do descarte, para o autosave não recriar rascunho com o conteúdo recarregado.
    setSujo(false);
    intencoes.soltarPendente();
    await descartarRascunhoAtual(); // I-11: fecha o rascunho velho
  }, [pedido, carregarPedido, descartarRascunhoAtual, intencoes]);

  /* ---------------- derivados para a tela (só apresentação) ---------------- */
  const precos = React.useMemo(() => {
    const m = new Map<string, PreviaItem>();
    calc?.chaves.forEach((chave, i) => {
      const p = calc.previa.itens.find((x) => x.indice === i);
      if (p) m.set(chave, p);
    });
    return m;
  }, [calc]);

  const linhas: LinhaItem[] = React.useMemo(() => {
    const gravados = new Map(pedido?.itens.map((i) => [i.ite_lancto, i]));
    return itens.map((it) => {
      const sv = it.lancto !== undefined ? gravados.get(it.lancto) : undefined;
      const p = precos.get(it.chave);
      const baseItem = base.current?.itens.find((b) => b.lancto === it.lancto);
      const alterada = sv !== undefined && itemFoiAlterado(it, baseItem);
      return {
        chave: it.chave,
        codigo: it.produto,
        nome: it.nome ?? p?.nome ?? sv?.ite_nomeprod ?? "",
        qtd: it.quantidade,
        qtdTxt: qtdExibicao(it.quantidade, prefs),
        tabela: fmtDecimalTexto(p?.puni ?? sv?.ite_puni),
        final: fmtDecimalTexto(p?.puniliq ?? sv?.ite_puniliq),
        total: fmtDecimalTexto(p?.totliquido ?? sv?.ite_totliquido),
        totbruto: fmtDecimalTexto(p?.totbruto ?? sv?.ite_totbruto),
        ipi: fmtDecimalTexto(p?.ipi ?? sv?.ite_ipi),
        comImp: fmtDecimalTexto(p?.valcomst ?? sv?.ite_valcomst),
        liqIpi: fmtDecimalTexto(p?.valcomipi ?? sv?.ite_valcomipi),
        des: (p?.des ?? sv?.ite_des ?? [])
          .slice(0, 11)
          .map((d) => (zeroTexto(d) ? "" : fmtDecimalTexto(d))),
        descTexto: p?.descontos_texto ?? sv?.ite_descontos ?? "",
        complemento: it.complemento ?? p?.complemento ?? sv?.ite_embuch ?? "",
        camada: p?.camada ?? sv?.ite_camada_preco ?? "",
        motivo: p?.motivo ?? sv?.ite_motivo_preco ?? "",
        pendente: alterada
          ? "Alterado: o servidor recalcula ao gravar"
          : sv || p
            ? ""
            : form.itemCompleto(it)
              ? erroCalc
                ? "Sem preço: veja o aviso"
                : "Calculando…"
              : "Informe a quantidade",
      };
    });
  }, [itens, precos, pedido, erroCalc, form, prefs]);

  const totais = modo === "novo" ? (calc?.previa.totais ?? null) : (pedido?.totais ?? null);

  const avisos = React.useMemo(() => {
    const a = [...(modo === "edicao" ? (pedido?.avisos ?? []) : [])];
    if (calc) a.push(...calc.previa.avisos);
    return a;
  }, [modo, pedido, calc]);

  const pedidoMinimo =
    (modo === "novo" ? calc?.previa.pedido_minimo : pedido?.pedido_minimo) ?? null;

  /** há mudança de DINHEIRO ainda não gravada no servidor? (o total da tela é o da última gravação/cálculo) */
  const totalDesatualizado =
    modo === "edicao" &&
    (removidos.length > 0 ||
      itens.some(
        (i) =>
          i.lancto === undefined ||
          itemFoiAlterado(
            i,
            base.current?.itens.find((b) => b.lancto === i.lancto),
          ),
      ));

  return {
    form,
    reg,
    /** F10e-4: há alteração NÃO gravada (o «Enviar à indústria» exige o pedido gravado) */
    sujo,
    setCampo,
    itens,
    linhas,
    adicionarItem,
    alterarItem,
    removerItem,
    /* raspa R2 (itens 5, 6 e 7) */
    prefs,
    permiteRepetido,
    repetidoDoPedido,
    setRepetidoDoPedido,
    produtoLancado,
    somarAoItem,
    alterarItens,
    removerTodos,
    modo,
    leitura,
    pedido,
    carregando,
    tabelas,
    transportadoras,
    vendedorInfo,
    vendedores,
    escolherCliente,
    escolherIndustria,
    reaplicarPolitica,
    calculando,
    erroCalc,
    totais,
    avisos,
    pedidoMinimo,
    totalDesatualizado,
    estadoRasc,
    rascEm,
    recuperavel,
    recuperar,
    descartarRecuperavel,
    recarregarRascunho,
    erros: mostrarErros ? erros : {},
    gravando,
    gravar,
    jaGravado,
    precisaRecarregar,
    gravarComoNovo: () => gravar({ comoNovo: true }),
    recarregarPedido,
    erroGeral,
    setErroGeral,
    aviso,
    setAviso,
    bloqueado,
    bloqueioFrase,
    mensagem: erroGeral ? mensagemDoErro(erroGeral) : null,
    CHAVES_D,
    buscarClientes,
    listarIndustrias,
    catalogo: catalogo as (industria: number) => Promise<ProdutoCatalogo[]>,
  };
}
