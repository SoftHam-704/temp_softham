/**
 * `GET /iris/panorama` — o "panorama do dia": o que o modal da IRIS mostra ao abrir, antes de qualquer pergunta
 * ("o que importa agora"). Pedido da casca (war game `iris-cara`, fase 1, 05/10/2026); contrato do lado dela:
 * `GET /iris/panorama` com Bearer devolve `{ success: true, data: Environment }`; sem panorama responde SEM `data`
 * e o modal declara "nada a mostrar".
 *
 * ── Decisões (Hamilton, 05/10/2026: "siga o que for correto") ──────────────
 * 1. **DETERMINÍSTICO — nenhum modelo.** O panorama é o painel da carteira (`ambienteCarteira`: SQL puro). Rodar o
 *    modelo a cada abertura do modal custaria latência e dinheiro e reabriria a rajada de "2 de 6 vazios"; aqui o
 *    custo é zero e o resultado, reproduzível. Uma narrativa gerada pode entrar depois, POR CIMA, com cache.
 * 2. **Cache em MEMÓRIA, sem tabela.** Como o conteúdo é recalculável em < 1 s, perder o cache num reinício não custa
 *    nada — então não há DDL nem tabela nova ("schema 100% justificado"). TTL curto (10 min): o "agora" do REP.
 * 3. **Uma geração por vez** (single-flight): várias janelas abrindo juntas compartilham a mesma consulta.
 * 4. **Stale-if-error**: se o banco falhar e há um panorama anterior (até 1 h), serve-o marcado como velho — melhor
 *    um panorama de ontem, avisado, do que o modal vazio. Sem nenhum, 503 (a casca cai no "nada a mostrar").
 *
 * ── Escopo ─────────────────────────────────────────────────────────────────
 * Hoje a carteira do painel é a do TENANT inteiro (igual ao `/iris/environment` quando a pergunta é de carteira), então
 * a chave do cache é só o tenant. Quando o painel passar a escopar por vendedor, a chave passa a incluir o usuário.
 */
import { Request, RequestHandler, Response } from "express";
import { escopoDoRequest } from "../../shared/carteira";
import { quemDoEscopoNoCache } from "../../shared/scope";
import { comTenant } from "../../config/tenantContexto";
import type { ambienteCarteira } from "./environment.controller";
import { ambientePanoramaDoDia } from "./panoramaDoDia";

export const TTL_MS = 10 * 60_000;
export const STALE_MAX_MS = 60 * 60_000;

type Ambiente = Awaited<ReturnType<typeof ambienteCarteira>>;

interface Entrada {
  ambiente: Ambiente | null;
  geradoEm: number;
}

export interface DepsPanorama {
  gerar: (req: Request) => Promise<Ambiente>;
  agora: () => number;
  /**
   * Chave do cache. Padrão: o tenant. O panorama REAL inclui o ESCOPO do usuário — o risco (churn) respeita a carteira de
   * quem pergunta: o master vê tudo, o operador só a sua. Sem isso o panorama do dono serviria ao vendedor.
   */
  chave?: (req: Request) => string | Promise<string>;
  /** O usuário "de aquecimento": o escopo cuja chave o servidor mantém quente (o do dono, sem filtro de carteira). */
  usuarioDeAquecimento?: (schema: string) => Request["user"];
}

/** Chave por escopo: `tenant:*` para quem vê tudo (master/gerência), `tenant:<vendedor>` para o operador. */
export async function chaveDoEscopo(req: Request): Promise<string> {
  /* A MESMA decisão que `ambienteCarteira`/`analisarChurn` usam (escopoDoRequest, que respeita o interruptor): a chave
     do cache não pode ficar mais larga que o conteúdo — senão o operador receberia o panorama da empresa depois de
     o interruptor ser religado (e vice-versa). */
  const e = await escopoDoRequest(req);
  /* …e do PAPEL: com o interruptor desligado o operador também é «livre», mas não pode dividir a entrada do gestor. */
  return `${req.user?.schema ?? "-"}:${quemDoEscopoNoCache(e, req.user?.role)}`;
}

const DEPS_REAIS: DepsPanorama = {
  gerar: ambientePanoramaDoDia,
  agora: Date.now,
  chave: chaveDoEscopo,
  usuarioDeAquecimento: (schema) =>
    ({ userId: 0, role: "admin", schema }) as Request["user"],
};

/** Sem pedido nenhum na base não há panorama a mostrar: a casca declara "nada a mostrar". */
export function panoramaVazio(a: Ambiente): boolean {
  return (
    (a as { _fonte?: { ultimo_pedido_da_base?: unknown } })._fonte
      ?.ultimo_pedido_da_base == null
  );
}

export function criarPanoramaHandler(deps: DepsPanorama = DEPS_REAIS) {
  const cache = new Map<string, Entrada>();
  const emVoo = new Map<string, Promise<Entrada>>();

  /** UMA geração por tenant por vez (single-flight): quem chegar enquanto ela roda compartilha o resultado. */
  function gerarUma(chave: string, req: Request): Promise<Entrada> {
    let voo = emVoo.get(chave);
    if (!voo) {
      voo = deps
        .gerar(req)
        .then((ambiente) => {
          const e: Entrada = {
            ambiente: panoramaVazio(ambiente) ? null : ambiente,
            geradoEm: deps.agora(),
          };
          cache.set(chave, e);
          return e;
        })
        .finally(() => emVoo.delete(chave));
      emVoo.set(chave, voo);
    }
    return voo;
  }

  const chaveDe = async (req: Request) =>
    deps.chave ? deps.chave(req) : (req.user?.schema ?? "-");

  async function obter(
    req: Request,
  ): Promise<{ entrada: Entrada; origem: "hit" | "miss" | "stale" }> {
    const chave = await chaveDe(req);
    const idade = (e: Entrada) => deps.agora() - e.geradoEm;
    const atual = cache.get(chave);
    if (atual && idade(atual) < TTL_MS)
      return { entrada: atual, origem: "hit" };

    /* STALE-WHILE-REVALIDATE: com um panorama de até 1 h, o REP recebe-o NA HORA e a regeneração roda por trás.
       A 1ª consulta fria do Postgres levou 8 s (medido em 05/10/2026, cache do banco vazio); isso nunca pode cair no
       colo de quem abriu o modal. Falha da regeneração só vai para o log: o REP continua com o último bom. */
    if (atual && idade(atual) < STALE_MAX_MS) {
      gerarUma(chave, req).catch((err) =>
        console.error(
          "❌ [IRIS/panorama] regeneração falhou, mantendo o anterior:",
          (err as Error).message,
        ),
      );
      return { entrada: atual, origem: "stale" };
    }

    /* Sem nada utilizável (1ª vez após reiniciar, ou panorama com mais de 1 h): aí sim espera. */
    return { entrada: await gerarUma(chave, req), origem: "miss" };
  }

  const handler: RequestHandler = async (req: Request, res: Response) => {
    try {
      const { entrada, origem } = await obter(req);
      res.setHeader("Cache-Control", "private, no-store"); // quem cacheia é o servidor, não o navegador
      res.setHeader("X-Panorama", origem);
      const meta = {
        geradoEm: new Date(entrada.geradoEm).toISOString(),
        origem,
      };
      if (!entrada.ambiente) {
        res.json({ success: true, meta }); // sem `data`: a casca declara "nada a mostrar"
        return;
      }
      res.json({ success: true, data: entrada.ambiente, meta });
    } catch (error: any) {
      console.error(
        "❌ [IRIS/panorama] indisponível:",
        error?.message ?? error,
      );
      res
        .status(503)
        .json({ success: false, message: "Panorama indisponível." });
    }
  };

  /** Gera o panorama ANTES de alguém pedir (ao subir e a cada intervalo). Nunca lança. */
  async function aquecer(schema: string): Promise<void> {
    try {
      const req = {
        user: deps.usuarioDeAquecimento?.(schema) ?? { schema },
      } as unknown as Request;
      await gerarUma(await chaveDe(req), req);
    } catch (err) {
      console.error(
        "❌ [IRIS/panorama] aquecimento falhou:",
        (err as Error).message,
      );
    }
  }

  /**
   * As OUTRAS empresas (`tenant-por-cnpj`): cada uma com `iris` liberada e preparada é aquecida na própria vez, uma por vez,
   * dentro do contexto dela (o pool principal exige a empresa). A lista é lida a cada ciclo; falha ao listar ou ao aquecer
   * uma empresa vira log e não pula as demais. A chave do cache já leva o schema, então empresas nunca dividem entrada.
   */
  async function aquecerOutras(
    outrasEmpresas: () => Promise<string[]>,
    doServidor: string,
  ): Promise<void> {
    let lista: string[] = [];
    try {
      lista = await outrasEmpresas();
    } catch (err) {
      console.error(
        "❌ [IRIS/panorama] não consegui listar as outras empresas:",
        (err as Error).message,
      );
      return;
    }
    for (const outra of new Set(lista)) {
      if (outra === doServidor) continue;
      await comTenant(outra, () => aquecer(outra)); // `aquecer` nunca lança
    }
  }

  /**
   * Aquece agora e a cada `intervaloMs` (padrão 9 min, abaixo do TTL de 10): o panorama NUNCA expira para o REP, e a
   * consulta mantém quentes as páginas do banco. Custo: ~0,5 s de leitura a cada 9 min. O timer não segura o processo.
   * `outrasEmpresas` (opcional) acrescenta, a cada passada, as demais empresas liberadas e preparadas; ausente, é como antes.
   */
  function agendarAquecimento(
    schema: string,
    intervaloMs = 9 * 60_000,
    outrasEmpresas?: () => Promise<string[]>,
  ): NodeJS.Timeout {
    void aquecer(schema);
    if (outrasEmpresas) void aquecerOutras(outrasEmpresas, schema);
    const t = setInterval(() => {
      void aquecer(schema);
      if (outrasEmpresas) void aquecerOutras(outrasEmpresas, schema);
    }, intervaloMs);
    t.unref();
    return t;
  }

  return {
    handler,
    limparCache: () => cache.clear(),
    aquecer,
    aquecerOutras,
    agendarAquecimento,
  };
}

const instancia = criarPanoramaHandler();
export const panoramaHandler = instancia.handler;
/** Chamado pelo servidor ao subir. */
export const agendarAquecimentoDoPanorama = instancia.agendarAquecimento;
