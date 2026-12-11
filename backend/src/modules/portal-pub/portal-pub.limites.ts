/**
 * LIMITES DO PORTAL PÚBLICO (§9 do war game): requisições por LINK (sempre vale) e por IP, bloqueio de quem erra o link
 * em série, e o SEMÁFORO que impede o público de tomar as conexões do app do REP (pool de 5: o portal usa no máximo 2).
 * Valores = DEFAULT a confirmar (constantes nomeadas, um lugar só).
 *
 * O IP vem de `req.ip` com `trust proxy = 1` (o nginx). Se o nginx NÃO sobrescrever `X-Forwarded-For`, o IP é forjável e o
 * limite por IP cai; o limite por LINK não depende disso. Conferir o nginx na F6 (K-2 / R-PL-07).
 *
 * F6, 2º parecer (achado 1): a CHAVE do IP é o endereço IPv4 inteiro, mas em IPv6 é o prefixo /64 (`chaveDoIp`): quem tem um
 * /64 tem 2^64 endereços, e trocar de endereço a cada requisição não pode zerar o limite nem o bloqueio.
 */
import { criarLimiteTaxa } from "../../shared/limiteTaxa";
import { ErroPortal } from "./portal-pub.tipos";

export const LIMITES = {
  /** leituras por minuto, por link */
  leituraPorLink: 120,
  /** leituras por minuto, por IP */
  leituraPorIp: 300,
  /** link inválido por IP na janela; passou disso, o IP fica bloqueado */
  invalidosPorIp: 20,
  invalidosJanelaMs: 10 * 60_000,
  bloqueioMs: 15 * 60_000,
  /** F3: prévias de cotação por minuto, por link (além da leitura) */
  previaPorLink: 30,
  /** F3: envios de cotação por HORA, por link (além da leitura); reenvio idempotente também conta */
  envioPorLink: 20,
  envioJanelaMs: 60 * 60_000,
  /** F6 (achado 1): as 2 rotas POST, por IP e por minuto, contadas ANTES de ler o corpo (o JSON de até 64 KB já é trabalho) */
  cotacaoPorIp: 60,
  /** F6 (achado 3): a tabela de preços inteira (a rota mais pesada), por link e por minuto (além da leitura) */
  tabelaPorLink: 6,
  /** F6 (achado 3): os logotipos da tabela de preços (até 2 imagens de ~2 MB), por link e por minuto */
  logotiposPorLink: 6,
} as const;

/**
 * Semáforo: consultas simultâneas do portal ao banco (o pool do REP tem 5 conexões). Padrão 2 (decisão de 26/11/2026);
 * `PORTAL_MAX_CONSULTAS` ajusta sem mexer em código, sempre entre 1 e 3 (o REP precisa de pelo menos 2 conexões livres).
 */
export function maxConsultasSimultaneas(valor: string | undefined): number {
  return /^[1-3]$/.test((valor ?? "").trim()) ? Number(valor!.trim()) : 2;
}
export const MAX_CONSULTAS_SIMULTANEAS = maxConsultasSimultaneas(
  process.env.PORTAL_MAX_CONSULTAS,
);
/** Quanto uma consulta espera a vez antes de devolver 503, e quantas cabem na fila. */
export const ESPERA_MAXIMA_MS = 8_000;
export const FILA_MAXIMA = 40;

export type LimitesAjustaveis = {
  -readonly [K in keyof typeof LIMITES]: number;
};

export interface Limitadores {
  porLink: ReturnType<typeof criarLimiteTaxa>;
  porIp: ReturnType<typeof criarLimiteTaxa>;
  previaPorLink: ReturnType<typeof criarLimiteTaxa>;
  envioPorLink: ReturnType<typeof criarLimiteTaxa>;
  invalidosPorIp: ReturnType<typeof criarLimiteTaxa>;
  cotacaoPorIp: ReturnType<typeof criarLimiteTaxa>;
  tabelaPorLink: ReturnType<typeof criarLimiteTaxa>;
  logotiposPorLink: ReturnType<typeof criarLimiteTaxa>;
  /** IP → instante (ms) até quando fica bloqueado */
  bloqueados: Map<string, number>;
  bloqueioMs: number;
  /** última varredura dos bloqueios vencidos (ms) */
  varridoEm: number;
}

function criar(l: LimitesAjustaveis): Limitadores {
  return {
    porLink: criarLimiteTaxa({ limite: l.leituraPorLink }),
    porIp: criarLimiteTaxa({ limite: l.leituraPorIp }),
    previaPorLink: criarLimiteTaxa({ limite: l.previaPorLink }),
    envioPorLink: criarLimiteTaxa({
      limite: l.envioPorLink,
      janelaMs: l.envioJanelaMs,
    }),
    invalidosPorIp: criarLimiteTaxa({
      limite: l.invalidosPorIp,
      janelaMs: l.invalidosJanelaMs,
    }),
    cotacaoPorIp: criarLimiteTaxa({ limite: l.cotacaoPorIp }),
    tabelaPorLink: criarLimiteTaxa({ limite: l.tabelaPorLink }),
    logotiposPorLink: criarLimiteTaxa({ limite: l.logotiposPorLink }),
    bloqueados: new Map(),
    bloqueioMs: l.bloqueioMs,
    varridoEm: 0,
  };
}

let ativos: Limitadores = criar({ ...LIMITES });

export const limitadores = (): Limitadores => ativos;

/** Só para teste: recria os limitadores (zerados) com valores ajustados. Sem argumento, volta ao padrão. */
export function redefinirLimitadoresParaTeste(
  ajuste: Partial<LimitesAjustaveis> = {},
): void {
  ativos = criar({ ...LIMITES, ...ajuste });
}

/**
 * A chave de limite de um IP (F6, 2º parecer, achado 1): IPv4 (e IPv4 mapeado em IPv6, `::ffff:1.2.3.4`) = o endereço;
 * IPv6 = o prefixo /64 normalizado (`2001:db8:0:1::/64`), seja qual for a grafia. Sem IP = uma chave fixa (todos juntos).
 */
export function chaveDoIp(ip: string | undefined): string {
  const bruto = (ip ?? "").trim().toLowerCase();
  if (!bruto) return "desconhecido";
  if (!bruto.includes(":")) return bruto;
  const semZona = bruto.split("%")[0]!;
  const mapeado = /^(?:0{0,4}:){0,5}:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(
    semZona,
  );
  if (mapeado) return mapeado[1]!;
  const [cabeca = "", cauda, ...sobra] = semZona.split("::");
  if (sobra.length > 0) return semZona; // grafia inválida: a chave é o texto (nunca quebra)
  const grupos = (s: string): string[] =>
    s === ""
      ? []
      : s.split(":").flatMap((g) => (g.includes(".") ? ["0", "0"] : [g]));
  const a = grupos(cabeca);
  const b = cauda === undefined ? [] : grupos(cauda);
  const zeros = cauda === undefined ? 0 : Math.max(0, 8 - a.length - b.length);
  const todos = [...a, ...Array<string>(zeros).fill("0"), ...b];
  if (todos.length !== 8 || todos.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) {
    return semZona;
  }
  return `${todos
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** `true` (e o tempo a esperar, em s) se o IP está bloqueado por errar o link em série. */
export function ipBloqueado(ip: string, agora = Date.now()): number | null {
  const ate = ativos.bloqueados.get(ip);
  if (ate === undefined) return null;
  if (ate <= agora) {
    ativos.bloqueados.delete(ip);
    return null;
  }
  return Math.ceil((ate - agora) / 1000);
}

/** Registra um link inválido vindo deste IP; passou do teto, bloqueia o IP. */
export function registrarLinkInvalido(ip: string, agora = Date.now()): void {
  if (ativos.invalidosPorIp.excedeu(ip, agora)) {
    varrerBloqueios(agora);
    ativos.bloqueados.set(ip, agora + ativos.bloqueioMs);
  }
}

/** Bloqueios vencidos saem da memória (F6, achado 1: IP que nunca volta não fica para sempre). No máximo 1 varredura por minuto. */
function varrerBloqueios(agora: number): void {
  if (agora - ativos.varridoEm < 60_000) return;
  ativos.varridoEm = agora;
  for (const [ip, ate] of ativos.bloqueados) {
    if (ate <= agora) ativos.bloqueados.delete(ip);
  }
}

/* ============================== semáforo ============================== */

interface Espera {
  liberar: () => void;
  timer: NodeJS.Timeout;
}

export class Semaforo {
  private ocupados = 0;
  private readonly fila: Espera[] = [];
  /** o maior número de consultas simultâneas já visto (prova nos testes) */
  maximoVisto = 0;

  constructor(
    private readonly capacidade: number,
    private readonly esperaMaximaMs: number,
    private readonly filaMaxima: number,
  ) {}

  /** Pede uma vaga; quem não consegue em `esperaMaximaMs` (ou com a fila cheia) recebe 503. */
  adquirir(): Promise<void> {
    if (this.ocupados < this.capacidade) {
      this.entrar();
      return Promise.resolve();
    }
    if (this.fila.length >= this.filaMaxima) {
      return Promise.reject(new ErroPortal("OCUPADO"));
    }
    return new Promise<void>((resolve, reject) => {
      const espera: Espera = {
        liberar: () => {
          clearTimeout(espera.timer);
          this.entrar();
          resolve();
        },
        timer: setTimeout(() => {
          const i = this.fila.indexOf(espera);
          if (i >= 0) this.fila.splice(i, 1);
          reject(new ErroPortal("OCUPADO"));
        }, this.esperaMaximaMs),
      };
      this.fila.push(espera);
    });
  }

  private entrar(): void {
    this.ocupados++;
    if (this.ocupados > this.maximoVisto) this.maximoVisto = this.ocupados;
  }

  liberar(): void {
    this.ocupados--;
    this.fila.shift()?.liberar();
  }

  /** Só para teste. */
  get emUso(): number {
    return this.ocupados;
  }
  get naFila(): number {
    return this.fila.length;
  }
}

export const semaforoDoPortal = new Semaforo(
  MAX_CONSULTAS_SIMULTANEAS,
  ESPERA_MAXIMA_MS,
  FILA_MAXIMA,
);

/**
 * F6, 2º parecer (achado 1): a FILA DA TRIAGEM do token (a consulta leve que diz se o link existe, antes da transação). Uma
 * triagem por vez, fila curta e espera curta: todos os tokens inventados JUNTOS ocupam no máximo 1 das vagas do
 * `semaforoDoPortal` (a triagem também passa por ele: o público nunca passa de `MAX_CONSULTAS_SIMULTANEAS` conexões, NP-6), e o
 * excesso recebe 503 na hora, sem tocar no banco. Link já conhecido nem entra nesta fila (`portal-pub.middleware.ts`).
 */
export const ESPERA_DA_TRIAGEM_MS = 2_000;
export const FILA_DA_TRIAGEM = 20;
export const semaforoDaTriagem = new Semaforo(
  1,
  ESPERA_DA_TRIAGEM_MS,
  FILA_DA_TRIAGEM,
);
