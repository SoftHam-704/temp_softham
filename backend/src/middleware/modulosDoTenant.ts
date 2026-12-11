/**
 * O QUE UMA EMPRESA NOVA AINDA NÃO TEM (Hamilton, 11/12/2026; war game `tenant-por-cnpj`).
 *
 * Quem não é a empresa do servidor (`env.TENANT_SCHEMA`) entra SEM IRIS, BI, portal do lojista e integrações
 * (Customers, envio de e-mail, pedido por e-mail), a menos que o módulo seja liberado para ela em
 * `TENANT_MODULOS_LIBERADOS`. `/v1` e o portal público já são presos à empresa do servidor.
 * A trava é aplicada pelo `authMiddleware`, num lugar só: rota nova sob estes caminhos já nasce fechada.
 */
import type { Request } from "express";
import { ehTenantDoServidor } from "../config/tenant";
import { moduloAberto } from "../shared/moduloAberto";
import {
  MODULO_SEM_PREPARO_POR_TENANT,
  recusaDoModulo,
  type ModuloDoTenant,
  type RecusaDeModulo,
} from "../config/modulosLiberados";

export const MODULO_NAO_HABILITADO = "MODULO_NAO_HABILITADO";

/**
 * Cada caminho fechado pertence a um módulo. `TENANT_MODULOS_LIBERADOS` (`config/modulosLiberados.ts`) abre módulo a módulo,
 * por empresa; o que não estiver liberado segue 403. Sobre o caminho em minúsculas (o Express não diferencia caixa) e sem a
 * query string. `lab` não está aqui: é a trava `requireLabTenant`, rota a rota.
 */
const FORA: ReadonlyArray<{
  caminho: RegExp;
  modulo: ModuloDoTenant;
  verbo?: string;
}> = [
  { caminho: /^\/iris(\/|$)/, modulo: "iris" },
  { caminho: /^\/orders\/iris-painel(\/|$)/, modulo: "iris" },
  { caminho: /^\/bi(\/|$)/, modulo: "bi" },
  { caminho: /^\/clients\/portal-lojista(\/|$)/, modulo: "portal" },
  { caminho: /^\/clients\/[^/]+\/portal-link(\/|$)/, modulo: "portal" },
  {
    caminho: /^\/orders\/[^/]+\/[^/]+\/aceitar-portal(\/|$)/,
    modulo: "portal",
  },
  { caminho: /^\/customers(\/|$)/, modulo: "customers" },
  { caminho: /^\/emails(\/|$)/, modulo: "email" },
  { caminho: /^\/parametros\/email\/testar(\/|$)/, modulo: "email" },
  {
    caminho: /^\/orders\/[^/]+\/[^/]+\/envios\/?$/,
    modulo: "email",
    verbo: "POST",
  },
  {
    caminho: /^\/orders\/[^/]+\/[^/]+\/envios\/[^/]+\/confirmar(\/|$)/,
    modulo: "email",
  },
];

/** O módulo a que a rota pertence, ou `null` se a rota não é de módulo fechado. */
export function moduloDaRota(req: Request): ModuloDoTenant | null {
  const caminho = `${req.baseUrl ?? ""}${req.path ?? ""}`.toLowerCase();
  const achada = FORA.find(
    (r) => (!r.verbo || r.verbo === req.method) && r.caminho.test(caminho),
  );
  return achada?.modulo ?? null;
}

/** Recusa (com o código) para a empresa na rota, ou `null` se passa. Empresa do servidor: sempre `null`. */
export function recusaDaRota(req: Request, schema: string): RecusaDeModulo {
  const modulo = moduloDaRota(req);
  return modulo ? recusaDoModulo(schema, modulo) : null;
}

/**
 * Preparo do BANCO por empresa, para os módulos que o exigem além do código (`bi` e `iris`). Assíncrono e curto (resposta
 * guardada alguns segundos). Falha FECHADA: erro ao conferir = não preparado. `null` = passa (empresa do servidor, rota de
 * outro módulo ou preparo confirmado).
 */
export async function recusaDePreparoDaRota(
  req: Request,
  schema: string,
): Promise<RecusaDeModulo> {
  if (ehTenantDoServidor(schema)) return null;
  const modulo = moduloDaRota(req);
  if (modulo !== "bi" && modulo !== "iris") return null;
  return (await moduloAberto(schema, modulo))
    ? null
    : MODULO_SEM_PREPARO_POR_TENANT;
}
