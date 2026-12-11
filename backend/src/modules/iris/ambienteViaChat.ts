import { Request } from "express";
import {
  runIrisTurnLoop,
  toolsForIrisQuestion,
  type ProviderTurn,
  type ToolRegistry,
} from "./chat.controller";
import { decidirGuarda, guardaLigada, TEXTO_NAO_MEDIU } from "./guarda/medicao";
import { ASSUNTOS, medeAssunto } from "./guarda/assuntos";
import { registrarLacuna } from "./tools/registrar-lacuna";
import type { AnthropicMessage } from "./anthropicStream";
import { buildSystemBlocks } from "./systemPrompt";
import { getIrisContextForQuestion } from "../../shared/corpus/irisCorpus";
import { resolvePersonalVendedor } from "../../shared/scope";
import { SEM_CARTEIRA, type ToolContext } from "./tools/ctx";
import { extrairTabela } from "./tabelaDoTexto";
import { buscarCompanheiras, type Companheira } from "./antecipacao";
import type { ChamadaComArgs } from "./industriaCitada";
import { camposDePapelDoCtx } from "./ambienteRiscoIndustria";
import { podeVerMeta } from "../../shared/meta";
import { carteiraPorVendedorDoTurno } from "./tools/_carteira-propria";

/* ============================================================================
   A PONTE — quando a casca não sabe montar, o CHAT responde.

   ── O PROBLEMA QUE ISTO RESOLVE (Hamilton, 2026-08-27) ────────────────────
   A IRIS tem DUAS superfícies, e elas não sabem as mesmas coisas:

     POST /iris/chat        → 9 tools: carteira, vendas, pedidos, meta,
                              catálogo, último preço, consulta livre…
     GET  /iris/environment → 2 intenções: carteira e roteiro

   E a TELA usa a segunda. Resultado: o REP pergunta "qual meu faturamento
   esse mês", a IRIS responde **"ainda não sei responder isso com dado real"**
   — e sabe. O dado está no banco, a tool existe, o número aparece no
   dashboard atrás do modal.

   Hamilton, depois de um dia inteiro de trabalho na infraestrutura:
   *"IRIS burra como sempre"* · *"depois de um dia inteiro de testes e gastos
   ela ainda está amordaçada?"*

   Ele estava certo. A inteligência existia; faltava a ponte.

   ── O QUE ESTA PONTE FAZ, E O QUE ELA NÃO FAZ ─────────────────────────────
   Intenção que o `environment.controller` não cobre passa a rodar o MESMO
   loop de tools do chat, e a resposta volta como um objeto `narrativa` — o
   tipo que a casca **já sabe renderizar** (é o mesmo que a recusa usava).

   NÃO é uma segunda IRIS: é a mesma cognição, as mesmas tools, o mesmo
   escopo de token. O que muda é só o transporte.

   ⚠️ **O texto vem corrido, não em card montado.** Isso é uma escolha
   declarada, não um descuido: montar `Environment` para cada intenção custa
   ~650 linhas de desenho visual por lote (medido no
   `environment.controller.ts`, que gasta isso para DUAS). Entre uma resposta
   de verdade em texto e um "não sei" bem diagramado, a resposta ganha.

   Quando uma intenção merecer superfície própria, ela sobe para o
   controller — e esta ponte deixa de ser chamada para ela. As duas convivem.
   ============================================================================ */

/** Teto de tempo da ponte. Mais curto que o do chat de propósito: aqui o REP
 *  está esperando uma TELA, não conversando. Se estourar, a casca mostra o
 *  "ainda não sei" de sempre — degrada, não quebra. */
const TIMEOUT_MS = Number(process.env.IRIS_AMBIENTE_CHAT_TIMEOUT_MS ?? 25_000);

export type RespostaDaPonte =
  | {
      ok: true;
      texto: string;
      /** O panorama cru, quando a IRIS chamou `panorama_vendas`. É ele que
       *  vira PAINEL (métrica + gráfico + listas) em vez de texto corrido —
       *  a diferença entre o V2 e o V1 na tela do REP. */
      panorama?: unknown;
      /** O cruzamento de catálogo, quando ela chamou `curva_abc_cruzada`.
       *  Vira bloco `gap` do protocolo 0.3 — ver `ambienteGap.ts`. */
      cruzada?: unknown;
      /** O comparativo anual, quando ela chamou `comparar_anos`. Carrega o
       *  RECORTE ("até 14/08 nos dois anos"), que no 0.3 tem lugar próprio
       *  (`qualification.scope`) em vez de se perder no texto. */
      comparativo?: unknown;
      /** Itens inéditos — traz a RESSALVA de histórico curto, que no 0.3 vai
       *  em `qualification.caveat` colada ao número que ela qualifica. */
      ineditos?: unknown;
      /** Vendas do período. Agrupada por MÊS vira a ficha completa: tabela +
       *  gráfico + ticket médio — ver `ambienteVendas.ts`. */
      vendas?: unknown;
      /** Tool sem construtor próprio que devolveu lista — vira tabela
       *  genérica. É o PISO contra resposta em prosa. */
      generico?: { nome: string; dados: unknown };
      /** Nome da última tool que respondeu — alimenta o `_fonte`, para
       *  QUALQUER tool, com ou sem construtor próprio. */
      /** `meta_da_industria` → velocímetro. */
      meta?: unknown;
      /** `consultar_vendas_cruzado` em modo `serie_mensal` → a curva sobreposta
       *  (indústria inteira × um cliente). Ver `curvaSobreposta` em `ambienteGap.ts`. */
      serieCruzada?: unknown;
      /** Payloads das OUTRAS tools que responderam no mesmo turno: números legítimos delas
       *  não podem derrubar a narrativa da curva (ver `guardaDaSerie.ts`). */
      outrosPayloads?: unknown[];
      ultimaTool?: string;
      /* 🔴 ANTECIPAÇÃO (gate CC-D-06, rota A — aprovada em 11/09/2026).
       * O REP pergunta uma coisa; a decisão dele precisa de três. Estas são
       * as tools companheiras chamadas DEPOIS da resposta, por regra fixa —
       * nunca por escolha do modelo. Se alguma falhar, ela simplesmente não
       * vem: ausência de bloco é honesta, bloco estimado não. */
      companheiras?: Companheira[];
      /** O total cru do período pedido — o lado "atual" da comparação. */
      atual?: unknown;
      /** Guarda de medição (guarda/medicao.ts): quem mediu e o que se decidiu. */
      ferramentasChamadas?: string[];
      ferramentasOferecidas?: string[];
      /** As que responderam, na ordem, com os argumentos — para saber se o recorte pedido foi aplicado. */
      recortes?: ChamadaComArgs[];
      /** O selo de FATO foi retirado: nenhuma ferramenta mediu o assunto. */
      semSelo?: boolean;
      /** Frase que a casca oferece como atalho quando a IRIS não mediu. */
      sugestao?: string;
      guarda?: Record<string, unknown>;
    }
  /** `motivo` é para o LOG, nunca para o REP: ele vê a mensagem honesta que a
   *  casca já tem. Erro técnico na tela não ajuda ninguém. */
  | { ok: false; motivo: string };

/**
 * Roda o loop de tools da IRIS e devolve o texto da resposta.
 *
 * Fail-soft por desenho: qualquer falha vira `{ok:false}` e quem chama volta
 * ao ambiente de recusa. A ponte nunca pode ser o motivo de a tela quebrar —
 * ela existe para dar resposta onde antes não havia nenhuma.
 */
/**
 * A ponte é PESSOAL (D-11): responde sobre a carteira do próprio usuário. O
 * `churn.service` (`resolveVendedorScope`) dá carteira inteira a gerente/admin;
 * aqui a request que vai às tools leva o papel rebaixado para "user", e a
 * análise de risco resolve o vendedor pelo `ven_codusu`. A request original é
 * a base (protótipo): nada mais muda.
 */
export function requestPessoal(req: Request): Request {
  /* `escopoPessoal`: além do papel rebaixado, o escopo de carteira ignora o INTERRUPTOR da empresa —
     "meus clientes" é sempre o vendedor ligado a este usuário (sem vínculo = vazio). */
  return Object.create(req, {
    user: { value: { ...req.user, role: "user" }, enumerable: true },
    escopoPessoal: { value: true, enumerable: true },
  }) as Request;
}

export async function responderPorChat(
  req: Request,
  pergunta: string,
  apiKey: string,
  model: string,
  /** Injeções internas para testes sem rede/banco; o HTTP nunca as passa. */
  opts: {
    providerTurn?: ProviderTurn;
    toolRegistry?: ToolRegistry;
    /** F3 — sinal externo de cancelamento (ex.: a desconexão do cliente que a
     *  casca do `/iris/environment` já observa via `res.on('close')`). Ausente
     *  = nunca cancela por esse caminho. */
    sinal?: { aborted(): boolean };
  } = {},
): Promise<RespostaDaPonte> {
  try {
    const userId = req.user?.userId;
    const vendedorId = await resolvePersonalVendedor(userId);
    const tenantSchema = (req.user?.schema ?? "").trim();

    /* 🔴 O TENANT ANTES DE TUDO (Hamilton, 2026-08-28). A linha era
       `req.user?.schema || "softhamdev"` — e o fallback é um tenant REAL, com
       dados da RO CONSULT. `schema` é opcional no JwtPayload, então um token
       sem ele fazia a ponte desenhar o painel com a carteira de outra empresa.
       Vazamento entre tenants não tem grau: sem escopo, não se responde. */
    if (!tenantSchema) {
      return { ok: false, motivo: "sessão sem empresa identificada" };
    }

    /* Sem vendedor vinculado não há carteira, e toda tool aqui fala "a SUA
       carteira". O `chatHandler` barra do mesmo jeito (com uma frase honesta
       ao REP); aqui devolvemos ao chamador, que mostra o ambiente de recusa.

       Escopo NUNCA se afrouxa para a ponte funcionar: preferir a recusa a
       responder com a carteira de outro. */
    /* D-17: o gestor sem vendedor entra sobre a EMPRESA — só com a guarda ligada, porque sem ela o contexto não leva
       a sessão e nenhuma tool de empresa teria o que ler. */
    const papel = camposDePapelDoCtx(req);
    const semCarteira = vendedorId === null && papel.ehGestor && guardaLigada();
    if (vendedorId === null && !semCarteira) {
      return { ok: false, motivo: "usuário sem vendedor vinculado" };
    }
    /* 🔴 `request` é o que a tool de risco exige (`sem_request_autenticada`
       sem ele): o `chatHandler` já o passa; a ponte não passava, e a pergunta
       de risco pela TELA nunca conseguia ser medida (27/10/2026). */
    /* 🔴 SOMENTE LEITURA. A ponte não tem o ir-e-vir prévia→confirmação do
       chat: com `request` no contexto, `confirmar:true` passaria a gravar
       (inativar, descontos, remover/mesclar itens, cadastrar). `somenteLeitura`
       faz `podeConfirmar` recusar. Com a guarda desligada o contexto volta
       EXATAMENTE ao antigo (sem request, sem nada novo). */
    const guardaOn = guardaLigada();
    /* D-13: vale com a guarda ligada ou não (é só o direito de ver a meta, não é sessão). */
    const veMeta = await podeVerMeta(req);
    /* D-33 (a): o interruptor «carteira por vendedor» da empresa, também com a guarda desligada (ausente se a leitura falhar). */
    const carteiraPorVendedor = await carteiraPorVendedorDoTurno(req);
    const campoCarteira = carteiraPorVendedor !== undefined ? { carteiraPorVendedor } : {};
    const ctx: ToolContext = guardaOn
      ? {
          tenantSchema,
          vendedorId: vendedorId ?? SEM_CARTEIRA,
          request: requestPessoal(req),
          ...papel,
          veMeta,
          ...campoCarteira,
          ...(semCarteira ? { semCarteira } : {}),
          somenteLeitura: true,
        }
      : { tenantSchema, vendedorId: vendedorId ?? SEM_CARTEIRA, veMeta, ...campoCarteira };

    const contexto = await getIrisContextForQuestion(pergunta);
    /* O primeiro nome basta e é o que soa natural: "Hamilton", não
       "Hamilton Silva Master". `name` vem do token, então é o nome de quem
       está logado AGORA — nunca de outro REP. */
    const primeiroNome = (req.user?.name ?? "").trim().split(/\s+/)[0];
    const system = buildSystemBlocks(contexto.text, primeiroNome, semCarteira);
    /* Cada rodada tem mensagens e capturas PRÓPRIAS: a reexecução da guarda
       começa do zero, sem herdar o que a primeira conversou. */
    const executarRodada = async (cardapioCheio: boolean) => {
      /* M1: com a guarda ligada, `registrar_lacuna` NÃO grava durante a rodada
         (ela pode ser descartada): fica na fila e só a rodada ESCOLHIDA grava. */
      const lacunasAdiadas: unknown[] = [];
      /* Rodada que estourou o tempo continua viva em segundo plano (como no
         HEAD): daí em diante as lacunas gravam NA HORA, em vez de se perderem. */
      let gravarJa = false;
      /* F3 — quando o timeout da ponte dispara, o laço NÃO deve mais despachar
         tool nem repassar resultado tardio. Este flag liga o `sinal` do laço no
         instante do estouro — a tool em voo continua (não dá para abortá-la),
         mas o que ela devolver não vira painel. */
      let estourouPorTempo = false;
      const gravar = (args: unknown) => {
        void registrarLacuna(args as never, ctx).catch(() => undefined);
      };
      const messages: AnthropicMessage[] = [
        { role: "user", content: pergunta },
      ];

      /* O texto chega em pedaços (o loop é streaming por natureza). Aqui não há
       para quem transmitir — a casca quer o `Environment` pronto —, então
       acumulamos e devolvemos inteiro. */
      let texto = "";
      /* Guarda o resultado das tools que têm superfície própria. As demais
       seguem virando narrativa — texto honesto é melhor que painel forçado.
       ⚠️ Cada uma aqui precisa ter um construtor correspondente; capturar sem
       desenhar só gastaria memória. */
      let panorama: unknown;
      let cruzada: unknown;
      let comparativo: unknown;
      let ineditos: unknown;
      let vendas: unknown;
      /* O velocímetro da meta — 1º caminho feliz do `gauge` (2026-08-29).
       Precisa de captura própria porque `meta_da_industria` NÃO devolve
       lista: cairia no piso genérico e viraria tabela de uma linha só. */
      let meta: unknown;
      /* A curva sobreposta (indústria × cliente, mês a mês). Só o modo
       `serie_mensal` da tool tem construtor; a matriz segue para o piso. */
      let serieCruzada: unknown;
      /* Payload de toda tool que respondeu com sucesso (a curva é filtrada na devolução). */
      const payloadsDoTurno: unknown[] = [];
      /* O PISO: resultado de QUALQUER outra tool que tenha devolvido lista.
       Sem construtor próprio, vira tabela genérica em vez de virar prosa —
       ver `ambienteGenerico.ts` e o caminho que levou até ele. */
      let generico: { nome: string; dados: unknown } | undefined;
      /* O NOME da última tool que respondeu — para a proveniência. Separado do
       `generico` de propósito: aquele carrega DADOS (e só existe sem
       construtor); este carrega só a origem, e vale sempre. */
      let ultimaTool: string | undefined;
      /* Toda tool que respondeu com sucesso nesta rodada — a guarda de medição
       (guarda/medicao.ts) precisa saber QUAIS mediram, não só a última. */
      const chamadas: string[] = [];
      const recortes: ChamadaComArgs[] = [];

      /* Índice `id da chamada → argumentos`. A antecipação precisa do PERÍODO
       que a tool usou para responder — e o evento de resultado não traz os
       argumentos, só o payload. Sem este mapa a companheira teria que adivinhar
       o recorte, e adivinhar período é exatamente o que produz comparação
       falsa. */
      const argsPorChamada = new Map<string, unknown>();
      /* O resultado e os argumentos da tool que efetivamente RESPONDEU. Quando
       a IRIS encadeia tools, a última é a que responde; as anteriores são
       lookup. */
      let argsDaUltimaTool: unknown;
      let dadosDaUltimaTool: unknown;

      const corrida = runIrisTurnLoop(
        apiKey,
        system,
        messages,
        ctx,
        {
          onTextDelta: (t: string) => (texto += t),
          onToolCall: (t) => {
            argsPorChamada.set(t.id, t.input);
          },
          onToolResult: (t) => {
            if (!t.ok) return;
            /* 🔴 A PROVENIÊNCIA VALE PARA TODAS AS TOOLS, não só as sem
             construtor. Medido em produção (2026-08-29): "quanto vendi para a
             REDE ANCORA BH" respondia com o número certo e rodapé "Fonte não
             informada pelo backend" — porque só `generico` alimentava o
             `_fonte`, e as 5 tools com construtor caem no if/else acima.

             O REP lê "fonte não informada" como se o dado não tivesse origem.
             Num sistema cuja lei é "todo número vem de uma tool", isso é pior
             que estética: apaga justamente a prova. */
            chamadas.push(t.name);
            recortes.push({ nome: t.name, args: argsPorChamada.get(t.id) });
            payloadsDoTurno.push(t.dados);
            ultimaTool = t.name;
            argsDaUltimaTool = argsPorChamada.get(t.id);
            dadosDaUltimaTool = t.dados;
            if (t.name === "panorama_vendas") panorama = t.dados;
            else if (t.name === "curva_abc_cruzada") cruzada = t.dados;
            else if (t.name === "comparar_anos") comparativo = t.dados;
            else if (t.name === "itens_ineditos") ineditos = t.dados;
            else if (t.name === "consultar_vendas_periodo") vendas = t.dados;
            /* 🔴 `minhas_vendas` NO EIXO MÊS TAMBÉM ALIMENTA A FICHA (CC-E-16).
             "Quanto eu vendi em agosto?" fazia a IRIS escolher esta tool, e só
             `consultar_vendas_periodo` chegava em `vendas` — então a mesma
             pergunta dava manchete ou tabela crua conforme a escolha do
             modelo. Para o REP são a MESMA pergunta; o número grande não pode
             ser loteria.

             ⚠️ A GUARDA `agrupado_por === "mês"` É OBRIGATÓRIA AQUI, e não
             basta a que `fichaDeVendas` já tem. Se mandássemos todos os eixos
             para `vendas`, nos outros (indústria, cliente, produto, uf) a
             ficha devolveria `[]` E `generico` ficaria vazio — e o piso de
             `ambienteGap` só roda com `dados.generico`. Resultado: resposta
             SEM TABELA NENHUMA, que é regressão pior que a ausência de
             manchete. Dois caminhos, uma condição: mês vai para a ficha, o
             resto segue para o piso. */
            else if (
              t.name === "minhas_vendas" &&
              /* Os DOIS casos que a ficha sabe desenhar: a série mensal, e o
               total sozinho (consulta sem agrupamento — "quanto vendi em
               agosto?"). Nos demais eixos não há `total`, e o resultado segue
               para o piso genérico. */
              (() => {
                const v = t.dados as {
                  agrupado_por?: string;
                  total?: { valor?: unknown };
                } | null;
                return (
                  v?.agrupado_por === "mês" ||
                  typeof v?.total?.valor === "number"
                );
              })()
            )
              vendas = t.dados;
            else if (t.name === "meta_da_industria") meta = t.dados;
            else if (
              t.name === "consultar_vendas_cruzado" &&
              (t.dados as { modo?: string } | null)?.modo === "serie_mensal"
            )
              serieCruzada = t.dados;
            /* Qualquer outra: guarda a ÚLTIMA. Quando a IRIS encadeia tools, a
             última é a que responde a pergunta — as anteriores costumam ser
             lookup (resolver nome de cliente, achar código de indústria). */
            else generico = { nome: t.name, dados: t.dados };
          },
        },
        model,
        {
          cardapioCheio,
          ...(guardaOn
            ? {
                interceptar: (nome: string, args: unknown) => {
                  if (nome !== "registrar_lacuna") return undefined;
                  if (gravarJa) gravar(args);
                  else lacunasAdiadas.push(args);
                  return {
                    registrado: true,
                    mensagem:
                      "Anotei essa lacuna para a equipe SoftHam avaliar.",
                  };
                },
              }
            : {}),
          providerTurn: opts.providerTurn,
          toolRegistry: opts.toolRegistry,
          sinal: {
            aborted: () => estourouPorTempo || (opts.sinal?.aborted() ?? false),
          },
        },
      );

      /* `Promise.race` com timeout: o loop pode chamar várias tools, e cada uma
       vai ao banco. Sem teto, uma pergunta ruim deixaria a tela girando. O
       loop segue em background até terminar sozinho — não há como cancelá-lo
       no meio sem deixar tool pela metade —, mas o REP não fica esperando. */
      const estourou = Symbol("timeout");
      const resultado = await Promise.race([
        corrida.then(() => "ok" as const),
        new Promise<typeof estourou>((r) =>
          setTimeout(() => r(estourou), TIMEOUT_MS),
        ),
      ]);

      /* F3 — o timeout vira cancelamento para o que ainda está em voo: daqui
         em diante o laço não despacha ferramenta nem repassa resultado tardio
         (checkpoints 2 e 3 do loop). A ferramenta JÁ em execução segue até o
         fim — o efeito externo dela não é desfeito, só não é apresentado. */
      if (resultado === estourou) {
        estourouPorTempo = true;
        if (guardaOn) {
          gravarJa = true;
          for (const args of lacunasAdiadas.splice(0)) gravar(args);
        }
      }

      return {
        estourou: resultado === estourou,
        texto,
        panorama,
        cruzada,
        comparativo,
        ineditos,
        vendas,
        meta,
        serieCruzada,
        outrosPayloads: payloadsDoTurno.filter((p) => p !== serieCruzada),
        generico,
        ultimaTool,
        argsDaUltimaTool,
        dadosDaUltimaTool,
        chamadas,
        recortes,
        lacunasAdiadas,
        oferecidas: toolsForIrisQuestion(pergunta, cardapioCheio).map(
          (t) => t.name,
        ),
      };
    };

    /* ── A GUARDA DE MEDIÇÃO (27/10/2026) ───────────────────────────────────
     O selo de fato só vale para o que uma ferramenta MEDIU. Ver
     `guarda/medicao.ts`. Reexecuta no máximo UMA vez. */
    let rodada = await executarRodada(false);
    let guarda: Record<string, unknown> | undefined;
    let textoFinal = rodada.texto;
    let semSelo = false;
    if (guardaLigada() && !rodada.estourou && rodada.texto.trim()) {
      let decisao = decidirGuarda({
        pergunta,
        ferramentasOferecidas: rodada.oferecidas,
        ferramentasChamadas: rodada.chamadas,
        textoFinal: rodada.texto,
      });
      let reexecutou = false;
      const motivoInicial = decisao.motivo;
      if (decisao.acao === "reexecutar-com-cardapio-cheio") {
        reexecutou = true;
        const primeira = rodada;
        const segunda = await executarRodada(true);
        if (!segunda.estourou && segunda.texto.trim()) {
          rodada = segunda;
          textoFinal = segunda.texto;
        }
        /* I1: se a 1ª rodada já tinha medido e a 2ª não, fica a 1ª. */
        const mede = (r: { chamadas: string[] }) =>
          r.chamadas.some((t) => medeAssunto(t, "risco"));
        if (mede(primeira) && !mede(rodada)) {
          rodada = primeira;
          textoFinal = primeira.texto;
        }
        decisao = decidirGuarda({
          pergunta,
          ferramentasOferecidas: rodada.oferecidas,
          ferramentasChamadas: rodada.chamadas,
          textoFinal: rodada.texto,
          jaReexecutou: true,
        });
      }
      guarda = {
        acao: decisao.acao,
        motivo: decisao.motivo,
        ...(reexecutou ? { motivoReexecucao: motivoInicial } : {}),
        reexecutou,
      };
      /* M2: custo/reexecução visíveis no log (sem dado de cliente nem texto). */
      console.log(
        `🛡️ [iris/guarda] acao=${decisao.acao} assunto=${decisao.assunto ?? "-"} ` +
          `reexecutou=${reexecutou} rodadas=${reexecutou ? 2 : 1} ` +
          `chamadas=${rodada.chamadas.join("+") || "-"} ` +
          (reexecutou ? `motivo_reexecucao="${motivoInicial}" ` : "") +
          `motivo="${decisao.motivo}"`,
      );
      if (decisao.acao === "sem-selo") {
        /* Texto INTACTO; só o selo cai e entra uma linha neutra de rodapé. */
        semSelo = true;
        /* O aviso NÃO vai no texto (morria no filtro de cortesia e no corte de 40
           caracteres): a tela o monta como card próprio — ver
           `finalizarObjetosDaPonte` em environment.controller.ts. */
      }
      if (decisao.acao === "nao-mediu") {
        return {
          ok: true,
          texto: TEXTO_NAO_MEDIU,
          companheiras: [],
          semSelo: true,
          sugestao: ASSUNTOS.risco.sugestao,
          ferramentasChamadas: rodada.chamadas,
          ferramentasOferecidas: rodada.oferecidas,
          guarda,
        };
      }
    }
    rodada.texto = textoFinal;
    /* M1: grava as lacunas SÓ da rodada escolhida (e nunca quando a guarda
       substituiu a resposta por "não consegui medir"). */
    if (guardaOn && !(guarda && guarda.acao === "nao-mediu")) {
      for (const args of rodada.lacunasAdiadas) {
        try {
          await registrarLacuna(args as never, ctx);
        } catch {
          /* registrar_lacuna já nunca derruba a resposta; defesa em dobro */
        }
      }
    }

    {
      const {
        estourou,
        texto,
        panorama,
        cruzada,
        comparativo,
        ineditos,
        vendas,
        meta,
        serieCruzada,
        outrosPayloads,
        generico,
        ultimaTool,
        argsDaUltimaTool,
        dadosDaUltimaTool,
      } = rodada;
      if (estourou) {
        return { ok: false, motivo: `timeout de ${TIMEOUT_MS}ms` };
      }
      if (!texto.trim()) {
        return { ok: false, motivo: "o loop terminou sem texto" };
      }

      /* ── A ANTECIPAÇÃO roda AGORA: a resposta já está garantida, então
       qualquer falha aqui custa blocos a menos, nunca a resposta.
       Fica FORA do `Promise.race` de propósito: o REP não espera por ela, e
       ela tem teto próprio (ver `antecipacao.ts`). */
      let companheiras: Companheira[] = [];
      if (ultimaTool && !semSelo) {
        try {
          companheiras = await buscarCompanheiras(
            { tool: ultimaTool, args: argsDaUltimaTool },
            ctx,
          );
        } catch {
          /* Engolir é a escolha certa aqui e é a única exceção: a ponte existe
           para dar resposta onde não havia nenhuma, e perder isso por causa
           de um bloco extra seria trocar o certo pelo duvidoso. A ausência
           aparece como menos blocos — nunca como número inventado. */
          companheiras = [];
        }
      }
      /* `dadosDaUltimaTool` é o total do período pedido; é ele que a comparação
       usa como lado "atual". Não passa pelo texto do modelo: vem do payload. */

      return {
        ok: true,
        texto: texto.trim(),
        panorama,
        cruzada,
        comparativo,
        ineditos,
        vendas,
        meta,
        serieCruzada,
        outrosPayloads,
        generico,
        ultimaTool,
        companheiras,
        /* O total cru do período, para a comparação não precisar reler nada. */
        ...(dadosDaUltimaTool !== undefined
          ? { atual: dadosDaUltimaTool }
          : {}),
        ferramentasChamadas: rodada.chamadas,
        ferramentasOferecidas: rodada.oferecidas,
        recortes: rodada.recortes,
        ...(semSelo ? { semSelo: true } : {}),
        ...(guarda ? { guarda } : {}),
      };
    }
  } catch (erro) {
    return {
      ok: false,
      motivo: erro instanceof Error ? erro.message : "falha desconhecida",
    };
  }
}

/** Teto do título grande. Acima disso a casca quebra a linha e o card perde
 *  a hierarquia — o `focusStatement` é manchete, não parágrafo. */
const TETO_DO_FOCO = 130;

/**
 * A manchete da superfície: a PRIMEIRA FRASE da resposta.
 *
 * ── Por que não um resumo ─────────────────────────────────────────────────
 * Resumir com outro modelo custaria uma segunda chamada por pergunta (e o
 * custo é justamente o que estamos protegendo). Resumir com regex inventaria.
 * A primeira frase é o único recorte que não custa nada e não mente: é texto
 * que a IRIS escreveu, na ordem em que ela escreveu.
 *
 * E funciona porque ela responde direto — "Seu faturamento em agosto de 2026
 * é de R$ 134.687,51" é exatamente a manchete que o REP quer ler grande.
 *
 * ── Dois cortes que NÃO valem, ambos vistos em resposta real ─────────────
 * 1. Ponto de milhar: "R$ 134.687,51" tem pontos no meio. Cortar no primeiro
 *    `.` daria "Seu faturamento é de R$ 134" — erro de dinheiro por descuido
 *    de string. Por isso o corte exige espaço (ou fim) depois da pontuação.
 * 2. Ponto de lista: "Suas três maiores indústrias são: 1. FULANO…" tem `1. `
 *    COM espaço, e o corte ingênuo entregava a manchete "…são: 1." — pior que
 *    o genérico, porque parece que a IRIS travou no meio. Por isso o número
 *    de item é descartado como candidato a fim de frase.
 */
export function primeiraFrase(
  texto: string,
  nomeDoRep?: string,
  /* `false` quando NENHUMA tool rodou — a manchete de fallback não pode
     afirmar consulta que não houve. Ver `generico()`. */
  houveConsulta = true,
): string {
  const limpo = texto.replace(/\s+/g, " ").trim();

  /* O que descarta a enumeração NÃO é "tem dígito antes do ponto" — "R$
     134.687,51." também termina em dígito, e é fim de frase legítimo. O que
     denuncia a lista é o NÚMERO CURTO ISOLADO: "…são: 1. ACME".

     Então a regra é: um ponto precedido de 1–2 dígitos que começam palavra
     (`\s` ou `:` antes) é item de lista, não fim de frase. "51." tem dígito
     antes, mas colado a "687," — não começa palavra, e passa. */
  const ehItemDeLista = /(^|[\s:])\d{1,2}$/;
  let corte = -1;
  const candidato = /[.!?](\s|$)/g;
  for (let m = candidato.exec(limpo); m; m = candidato.exec(limpo)) {
    if (ehItemDeLista.test(limpo.slice(0, m.index))) continue;
    corte = m.index;
    break;
  }
  const frase = corte === -1 ? limpo : limpo.slice(0, corte + 1);

  /* Frase longa demais volta ao genérico em vez de sair truncada: título
     cortado no meio parece defeito, e o card logo abaixo traz o texto
     inteiro de qualquer forma. */
  if (frase.length > TETO_DO_FOCO) return generico(nomeDoRep, houveConsulta);
  return frase || generico(nomeDoRep, houveConsulta);
}

/**
 * A manchete de quando a IRIS não escreveu texto próprio.
 *
 * 🔴 Visto na tela em 2026-08-28: com a pergunta respondida INTEIRAMENTE por
 * card (tabela + gráfico do `comparar_anos`), ela não escreve nada — e a
 * manchete caía no genérico "Respondi com os dados do seu sistema.".
 *
 * Hamilton pediu que ela tratasse o REP pelo nome, como o V1 fazia. Pôr isso
 * só no systemPrompt não bastava: **não há texto do modelo onde o nome
 * pudesse entrar.** Aqui há.
 *
 * O nome entra na frase de sistema, que é honesta sobre o que aconteceu:
 * "Hamilton, respondi com os dados do seu sistema." Sem nome, a frase é a de
 * sempre — nunca "prezado usuário" nem um nome inventado.
 */
/**
 * O nome do REP como se ESCREVE, não como está cadastrado.
 *
 * Medido em produção (2026-08-29): a manchete saiu **"HAMILTON, respondi com
 * os dados do seu sistema"** — o cadastro guarda o nome em caixa alta, herança
 * do V1, e a frase o repassava fielmente. Fiel ao dado e errado na tela:
 * ninguém escreve o nome de um sócio gritando.
 *
 * A correção é de APRESENTAÇÃO, não de cadastro. Ninguém vai renomear 852
 * clientes e dezenas de vendedores para consertar uma saudação — e o dado
 * cadastral continua sendo o que é. Aqui só se decide como ele aparece numa
 * frase escrita para um humano ler.
 *
 * Só age quando o nome está TODO em maiúsculas: quem se cadastrou "Hamilton"
 * ou "Ana Paula" passa intacto — não é lugar de normalizar nome de gente.
 */
export function nomeParaSaudacao(bruto?: string): string {
  const n = (bruto ?? "").trim();
  if (!n) return "";
  /* `toLocaleUpperCase('pt-BR')` para que "JOSÉ" case com ele mesmo — a
     comparação com acento em locale errado deixaria passar. */
  if (n !== n.toLocaleUpperCase("pt-BR")) return n;
  return n.charAt(0) + n.slice(1).toLocaleLowerCase("pt-BR");
}

function generico(nome?: string, houveConsulta = true): string {
  const n = nomeParaSaudacao(nome);
  /* 🔴 A SEGUNDA ocorrência do mesmo defeito (2026-09-01), achada ao varrer
     por recomendação do Curador: "respondi com os dados do seu sistema" é
     afirmação de PROCEDÊNCIA, e saía sempre — inclusive numa leitura de
     ofício, que não tocou dado nenhum.

     Sem consulta, a manchete diz o que a resposta É: uma leitura, não um
     extrato. Ninguém precisa ser avisado de que a IRIS respondeu — o que
     muda a confiança do REP é saber DE ONDE veio. */
  if (!houveConsulta) {
    return n ? `${n}, aqui está o que eu penso.` : "Aqui está o que eu penso.";
  }
  return n
    ? `${n}, respondi com os dados do seu sistema.`
    : "Respondi com os dados do seu sistema.";
}

/**
 * Embrulha a resposta do chat no formato que a casca renderiza.
 *
 * Usa `kind: "narrativa"` — o MESMO objeto que o ambiente de recusa já usava,
 * então a casca não precisa de nenhuma mudança para exibir isto.
 */
/**
 * Tira o markdown do texto — a casca renderiza TEXTO PURO.
 *
 * O modelo escreve `**R$ 140.263,48**` por hábito, e a superfície da IRIS
 * mostrava os asteriscos crus na tela (Hamilton, 2026-08-28). Pedir ao
 * modelo que não use markdown seria menos confiável: instrução de formato é
 * a primeira coisa que ele esquece quando a pergunta é complexa.
 *
 * Só os marcadores que ele de fato usa em resposta de dado: negrito,
 * itálico, código. Não é um parser de markdown — é a faxina do que aparece.
 */
export function semMarkdown(texto: string): string {
  return texto
    .replace(/\*\*(.+?)\*\*/g, "$1") // **negrito**
    .replace(/(^|[\s(])\*(?!\s)(.+?)(?<!\s)\*/g, "$1$2") // *itálico*, sem comer multiplicação
    .replace(/`([^`]+)`/g, "$1") // `código`
    .replace(/^#{1,6}\s+/gm, ""); // ## títulos
}

export function ambienteDeTexto(
  pergunta: string,
  texto: string,
  nomeDoRep?: string,
  /**
   * 🔴 A TOOL que de fato rodou — ou `undefined` quando nenhuma rodou.
   *
   * ── O achado do Curador (2026-09-01) ───────────────────────────────────
   * A IRIS respondeu uma pergunta de julgamento inteiramente com ofício:
   * recomendou ligar, explicou por quê, **sem um único número**. E o rodapé
   * dizia *"Consultei o banco para responder"*.
   *
   * Ela não consultou. Não podia — nem sabia de qual cliente se falava.
   *
   * O carimbo dependia só de `restante.length >= 40`: uma resposta 100% de
   * ofício recebia o mesmo selo que uma tabela de faturamento. E a
   * assimetria que ele nomeou é o que torna isto pior que o caso de 31/08:
   * lá os números eram certos e a pergunta era outra — o REP podia
   * conferir. Aqui **não há número para conferir**, sobra só o carimbo,
   * atestando uma consulta que não houve.
   *
   * ── E o defeito é NOSSO, de ontem ──────────────────────────────────────
   * Antes, pergunta de julgamento nem chegava ao chat: todo card vinha
   * mesmo depois de tools, e a etiqueta era verdadeira **por acidente do
   * roteamento**. Abrir a ponte criou a primeira classe de resposta
   * legítima sem consulta — que é exatamente o que a terceira lei manda
   * existir.
   *
   * Regra que fica: **texto fixo que assume "se chegou aqui, houve tool"
   * nasceu num mundo que deixou de existir.** Sem sinal, não se carimba —
   * não mostrar rodapé é melhor que mostrar um falso.
   */
  ultimaTool?: string,
) {
  /* ── A REDE DE SEGURANÇA (2026-08-28) ────────────────────────────────────
     Se sobrou tabela em markdown no texto, ela vira `relacao` ANTES da
     faxina — o `semMarkdown` come os pipes pela metade e deixa a matriz
     ilegível no meio do parágrafo, que foi exatamente o que o REP viu.

     Por que aqui e não no prompt: a lei "não desenhe tabela no texto" JÁ
     está no systemPrompt, e ela tabulou assim mesmo (medido: 45 pipes na
     tela). Instrução não vence hábito de LLM; conversão determinística
     vence. Detalhe do reconhecedor em `tabelaDoTexto.ts`. */
  const tabela = extrairTabela(texto);
  const limpo = semMarkdown(tabela ? tabela.textoLimpo : texto);
  const manchete = primeiraFrase(limpo, nomeDoRep, Boolean(ultimaTool));

  /* ── A RESPOSTA NÃO PODE APARECER DUAS VEZES (Hamilton, 2026-08-28) ──────
     A casca renderiza o `focusStatement` como manchete E o `payload.text` no
     card. Quando a resposta é CURTA — "Seu faturamento em agosto foi de
     R$ 140.263,48, com 4.371 produtos em 501 pedidos." — a primeira frase É
     quase o texto inteiro, e o REP lia a mesma coisa duas vezes na tela.

     Regra: o card só repete o texto quando há algo ALÉM da manchete. Se a
     manchete já cobre a resposta, o card fica com o resto (ou some, e a
     manchete responde sozinha). O corte é por tamanho porque é o que a
     duplicação é: sobreposição, não semântica. */
  /* 🔴 `startsWith` não bastava depois que a tabela passou a SAIR do texto
     (visto na tela em 2026-08-28): o que sobra são os dois pedaços que
     cercavam a tabela, colados por uma linha em branco. A manchete — montada
     a partir desse texto já limpo — atravessa o buraco e deixa de ser
     prefixo, então o card repetia a resposta inteira embaixo dela.

     A comparação certa é sobre o texto NORMALIZADO (espaço colapsado): é
     assim que os dois chegam ao olho do REP, e é a duplicação que ele vê. */
  const achatar = (s: string) => s.replace(/\s+/g, " ").trim();
  const planoLimpo = achatar(limpo);
  const planoManchete = achatar(manchete);

  const restante = planoLimpo.startsWith(planoManchete)
    ? planoLimpo.slice(planoManchete.length).trim()
    : planoLimpo === planoManchete
      ? ""
      : limpo;
  const cardVale = restante.length >= 40;

  return {
    cognition: "presente",
    focusStatement: manchete,
    objects: [
      /* A tabela vem PRIMEIRO: é o dado que o REP pediu. A narrativa é a
         leitura dele, e leitura vem depois do fato. */
      ...(tabela
        ? [
            {
              id: "tabela-do-texto",
              kind: "relacao" as const,
              title: "O que o número mostra",
              icon: "table",
              weight: 1,
              accent: "lumina",
              payload: {
                kind: "relacao" as const,
                columns: tabela.columns,
                rows: tabela.rows,
                totalRows: tabela.rows.length,
                displayedRows: tabela.rows.length,
                truncated: false,
              },
            },
          ]
        : []),
      ...(cardVale
        ? [
            {
              id: "resposta-chat",
              kind: "narrativa",
              /* 🔴 Era "O que eu encontrei" — o MESMO título da tabela
                 genérica, e a tela mostrava dois cards homônimos (visto em
                 2026-08-29). A tabela é o ACHADO; isto é a leitura dele. */
              title: "Leitura da IRIS",
              icon: "sparkles",
              /* 🔴 PESO 0,9 — era 1 até 14/09/2026 (IP-D-02b).
                 MEDIDO nas capturas `01-antecipacao` e `04-generico-itens`:
                 `tabela-generica` (relação) e `resposta-chat` (narrativa)
                 saíam AMBOS em peso 1. Pelo contrato da casca — escrito em
                 `ambienteVendas.ts`, confirmado por João em 12/09 —

                     noTopo   = objetos com weight >= maiorPeso
                     manchete = noTopo.length === 1 && kind === "metrica"

                 empate MATA a manchete. Dois objetos no topo, nenhum deles
                 `metrica`: o turno inteiro perdia o número grande, sem erro
                 nenhum aparecer. É a forma do silêncio — a tela não reclama,
                 só deixa de promover.

                 A ordem aqui é a do sentido, não do desempate: a TABELA é o
                 achado, a narrativa é a LEITURA dele. Leitura não disputa o
                 topo com o fato que ela lê. */
              weight: 0.9,
              accent: "aureole",
              payload: {
                kind: "narrativa",
                text: restante,
                /* Honestidade de origem — agora ligada ao FATO, não ao
                   comprimento do texto. Com tool, o carimbo diz o que houve;
                   sem tool, NÃO HÁ CARIMBO. A ausência é a informação certa:
                   uma leitura de ofício não vem do banco e não deve fingir
                   que veio. Ver o comentário do parâmetro `ultimaTool`. */
                ...(ultimaTool
                  ? { emphasis: "Consultei o banco para responder" }
                  : {}),
              },
            },
          ]
        : []),
    ],
    insights: [],
    timeline: [],
    suggestions: [
      { id: "s1", phrase: "Mostre minha carteira de clientes" },
      { id: "s2", phrase: "Por onde eu devo viajar?" },
      { id: "s3", phrase: `Detalhe melhor: ${pergunta.slice(0, 60)}` },
    ],
  };
}
