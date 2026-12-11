/**
 * PORTA SOMBRA — Fase 4: o ESCRITOR do registro (`public.iris_porta_sombra`).
 *
 * Uma linha por turno sombreado. Esta peça só ESCREVE — nenhum código do chat
 * lê a tabela (o placar é lido por fora, por quem mede).
 *
 * ── AS TRÊS COISAS QUE ELA GARANTE ───────────────────────────────────────────
 * 1. NUNCA atrasa nem derruba o REP: fire-and-forget (`setImmediate`), sem
 *    `await` no chamador, catch interno. Falha de escrita é CONTADA
 *    (`registro_falhou`), nunca engolida (padrão de `shared/iris-uso.ts`, com
 *    a diferença que ali a falha só vai para o log e aqui vai para um contador
 *    que a Fase 5 expõe).
 * 2. NÃO disputa o pool do REP: escreve num pool PRÓPRIO (`poolDaSombra.ts`, 2
 *    conexões, `statement_timeout` de 3 s). No máximo `MAX_EM_VOO` escritas ao
 *    mesmo tempo; o excesso é DESCARTADO e contado. Um banco lento ou uma tabela
 *    travada não acumula INSERTs pendurados nem tira conexão de quem serve o REP (R-13).
 * 3. NUNCA grava pergunta crua. Três travas, em camadas:
 *      · o TIPO não tem campo de pergunta crua (só `pergunta_mascarada`);
 *      · em execução, qualquer chave fora da lista de colunas RECUSA o registro
 *        inteiro (`registro_recusado`) — quem passar `pergunta` por cima do
 *        typecheck não grava nada;
 *      · a `pergunta_mascarada` ainda passa pela VARREDURA de documento: se
 *        sobrou CNPJ/telefone/e-mail, recusa. A escrita é a última porta por
 *        onde um documento poderia ficar para sempre num banco (TTL 90 dias).
 *
 * `COLUNAS` é a ÚNICA lista de colunas do código; um teste a compara com o SQL
 * proposto (`dados/2026-10-01-iris_porta_sombra-PROPOSTA.sql`) para que o
 * código e a tabela não derivem em silêncio.
 */
import { MAX_CONEXOES_DA_SOMBRA, poolDaSombra } from "./poolDaSombra";
import { varrerDocumento } from "./varreDocumento";

export interface RegistroDaSombra {
  readonly superficie: "chat" | "environment";
  readonly tenant_schema: string;
  readonly empresa_id: number;
  readonly user_id: number;
  readonly interno: boolean;
  readonly request_id?: string | null;
  readonly config_versao: string;
  readonly build_sha?: string | null;
  readonly modelo_pedido: string;
  readonly modelo_servido?: string | null;
  /** A classe da F3, `pulado:<motivo>` ou `bloqueado_doc`. Vocabulário aberto. */
  readonly status: string;
  readonly latencia_ms?: number | null;
  readonly tokens_entrada?: number | null;
  readonly tokens_saida?: number | null;
  readonly custo_usd?: number | null;
  /** Já MASCARADA. A pergunta crua não tem campo — e não pode ter. */
  readonly pergunta_mascarada?: string | null;
  readonly n_mascaras: number;
  readonly len_pergunta: number;
  readonly tem_historico: boolean;
  readonly regra: Readonly<Record<string, unknown>>;
  readonly jev?: Readonly<Record<string, unknown>> | null;
  readonly efetivo?: Readonly<Record<string, unknown>> | null;
}

/** Colunas que o escritor preenche (as demais — id, criado_em, expira_em — nascem no banco). */
export const COLUNAS = [
  "superficie",
  "tenant_schema",
  "empresa_id",
  "user_id",
  "interno",
  "request_id",
  "config_versao",
  "build_sha",
  "modelo_pedido",
  "modelo_servido",
  "status",
  "latencia_ms",
  "tokens_entrada",
  "tokens_saida",
  "custo_usd",
  "pergunta_mascarada",
  "n_mascaras",
  "len_pergunta",
  "tem_historico",
  "regra",
  "jev",
  "efetivo",
] as const;

const COLUNAS_JSONB: ReadonlySet<string> = new Set(["regra", "jev", "efetivo"]);

/** Limites de tamanho do SQL (`varchar(n)`). Texto que vem de fora e passa do limite
 *  faz o INSERT inteiro falhar — e a linha que se perderia (ex.: `modelo_servido_diferente`)
 *  é justamente a mais útil. Então CORTA em vez de perder. */
const LIMITES: Readonly<Record<string, number>> = {
  request_id: 64,
  build_sha: 40,
  modelo_pedido: 40,
  modelo_servido: 40,
  status: 40,
  tenant_schema: 63,
};

/** Todo TEXTO (valor de string) dentro de um objeto — só o texto: números como
 *  `0,9788123` não são documento e não podem reprovar a linha. */
function textosDe(v: unknown, saida: string[] = [], fundura = 0): string[] {
  if (fundura > 8) return saida;
  if (typeof v === "string") saida.push(v);
  else if (Array.isArray(v)) for (const x of v) textosDe(x, saida, fundura + 1);
  else if (v && typeof v === "object") for (const x of Object.values(v)) textosDe(x, saida, fundura + 1);
  return saida;
}

/** Uma vaga por conexão do pool da sombra: não adianta aceitar mais do que ele atende. */
export const MAX_EM_VOO = MAX_CONEXOES_DA_SOMBRA;

export const contagemDoRegistro = {
  gravados: 0,
  registro_falhou: 0,
  registro_recusado: 0,
  registro_descartado: 0,
};

export type Executar = (sql: string, params: unknown[]) => Promise<unknown>;

/** O executor de produção: o pool PRÓPRIO da sombra (`poolDaSombra.ts`), nunca o do REP. */
const executarPadrao: Executar = (sql, params) => poolDaSombra.query(sql, params);

const SQL_INSERT = `INSERT INTO public.iris_porta_sombra (${COLUNAS.join(", ")}) VALUES (${COLUNAS.map(
  (c, i) => (COLUNAS_JSONB.has(c) ? `$${i + 1}::jsonb` : `$${i + 1}`),
).join(", ")})`;

/** Por que um registro seria recusado, ou `null` se está são. Puro. */
export function motivoDeRecusa(registro: unknown): string | null {
  if (!registro || typeof registro !== "object" || Array.isArray(registro)) return "registro não é um objeto";
  const permitidas: ReadonlySet<string> = new Set(COLUNAS);
  const estranha = Object.keys(registro).find((k) => !permitidas.has(k));
  if (estranha) return `chave fora da lista de colunas: ${estranha}`;
  const r = registro as Record<string, unknown>;
  /* `regra`, `jev` e `efetivo` são jsonb livres: argumento de tool ou trecho de
     resposta pode carregar CNPJ ou telefone. A varredura olha o TEXTO de dentro. */
  for (const col of COLUNAS_JSONB) {
    const v = r[col];
    if (v === undefined || v === null) continue;
    if (typeof v !== "object" || Array.isArray(v)) return `${col} não é um objeto`;
    if (textosDe(v).some((t) => !varrerDocumento(t).limpo)) return `${col} tem documento/contato dentro`;
  }
  const pergunta = r.pergunta_mascarada;
  if (pergunta !== undefined && pergunta !== null) {
    if (typeof pergunta !== "string") return "pergunta_mascarada não é texto";
    if (!varrerDocumento(pergunta).limpo) return "pergunta_mascarada ainda tem documento/contato";
  }
  return null;
}

/** Uma escrita que não volta neste prazo deixa de ocupar a vaga (e conta como falha). */
export const TEMPO_MAX_DA_ESCRITA_MS = 5_000;

export function criarEscritor(
  deps: { executar?: Executar; log?: (msg: string) => void; tempoMaxMs?: number } = {},
) {
  const executar = deps.executar ?? executarPadrao;
  const tempoMaxMs = deps.tempoMaxMs ?? TEMPO_MAX_DA_ESCRITA_MS;
  const log = deps.log ?? ((m: string) => console.warn(`[iris/porta/registro] ${m}`));
  let emVoo = 0;

  /** Fire-and-forget. Devolve `void` de propósito: não há nada para esperar. */
  function gravar(registro: RegistroDaSombra): void {
    setImmediate(() => {
      try {
        const recusa = motivoDeRecusa(registro);
        if (recusa) {
          contagemDoRegistro.registro_recusado++;
          log(`registro RECUSADO (nada foi gravado): ${recusa}`);
          return;
        }
        if (emVoo >= MAX_EM_VOO) {
          contagemDoRegistro.registro_descartado++;
          return;
        }
        const r = registro as unknown as Record<string, unknown>;
        const params = COLUNAS.map((c) => {
          let v = r[c];
          if (v === undefined) return null;
          if (typeof v === "string" && c in LIMITES) v = v.slice(0, LIMITES[c]);
          return COLUNAS_JSONB.has(c) && v !== null ? JSON.stringify(v) : v;
        });
        emVoo++;
        let pendente: Promise<unknown>;
        try {
          pendente = Promise.resolve(executar(SQL_INSERT, params));
        } catch (e) {
          emVoo--;
          contagemDoRegistro.registro_falhou++;
          log(`registro_falhou (síncrono): ${e instanceof Error ? e.message : String(e)}`);
          return;
        }
        /* A vaga é liberada UMA vez só: pela escrita, ou pelo prazo — o que vier
           primeiro. Sem o prazo, 8 escritas penduradas fechariam a porta para sempre. */
        let liberada = false;
        const liberar = (): boolean => {
          if (liberada) return false;
          liberada = true;
          emVoo--;
          return true;
        };
        const prazo = setTimeout(() => {
          if (liberar()) {
            contagemDoRegistro.registro_falhou++;
            log(`registro_falhou: a escrita passou de ${tempoMaxMs} ms e deixou de ocupar a vaga`);
          }
        }, tempoMaxMs);
        pendente.then(
          () => {
            clearTimeout(prazo);
            if (liberar()) contagemDoRegistro.gravados++;
          },
          (e: unknown) => {
            clearTimeout(prazo);
            if (liberar()) {
              contagemDoRegistro.registro_falhou++;
              log(`registro_falhou: ${e instanceof Error ? e.message : String(e)}`);
            }
          },
        );
      } catch (e) {
        contagemDoRegistro.registro_falhou++;
        log(`registro_falhou (inesperado): ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  }

  return { gravar, emVoo: () => emVoo };
}

/** O escritor de produção — um por processo. */
export const escritorDaSombra = criarEscritor();
