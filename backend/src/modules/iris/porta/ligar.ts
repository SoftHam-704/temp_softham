/**
 * PORTA SOMBRA — Fase 5: o ÚNICO lugar que pluga a sombra real.
 *
 * Chamado uma vez no boot (por `iris.routes.ts`). Fica separado de `sombra.ts`
 * porque o executor precisa das regras que vivem nos DOIS handlers, e os
 * handlers importam `sombra.ts` — plugar daqui desfaz o ciclo.
 *
 * Ligar o executor NÃO liga a sombra: `IRIS_PORTA_SOMBRA` continua desligada
 * por padrão. A allowlist explícita de `PORTA_CONFIG` continua sendo aplicada;
 * sem flag ou tenant elegível não há rede nem escrita. Plugar só dá corpo à sombra.
 */
import { ehPerguntaDeMeta } from "../router";
import { ehPerguntaDaCarteira, ehPerguntaDeJulgamento } from "../environment.controller";
import { catalogoAtivo, toolsForIrisQuestion } from "../chat.controller";
import { clienteJev } from "./clienteJev";
import { criarExecutor, type DependenciasDoExecutor } from "./executar";
import { PORTA_CONFIG } from "./porta.config";
import { escritorDaSombra } from "./registro";
import { registrarImplementacao } from "./sombra";

/** As dependências REAIS, expostas para o teste conferir a fiação (era o ponto cego do achado 5). */
export function dependenciasReais(): DependenciasDoExecutor {
  return {
    cliente: clienteJev,
    escritor: escritorDaSombra,
    catalogo: catalogoAtivo,
    regras: {
      meta: ehPerguntaDeMeta,
      julgamento: ehPerguntaDeJulgamento,
      carteira: ehPerguntaDaCarteira,
      risco: (q) => toolsForIrisQuestion(q).some((t) => t.name === "clientes_em_risco"),
    },
    tenantsPermitidos: PORTA_CONFIG.tenantsPermitidos,
    buildSha: process.env.BUILD_SHA?.slice(0, 40) ?? null,
  };
}

let ligada = false;

export function ligarPortaSombra(): void {
  if (ligada) return;
  ligada = true;
  registrarImplementacao(criarExecutor(dependenciasReais()));
}
