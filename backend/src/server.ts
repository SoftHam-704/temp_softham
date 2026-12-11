import app from "./app";
import { env } from "./config/env";
import { comTenant } from "./config/tenantContexto";
import { fecharTodosOsPools } from "./config/pgpool";
import { agendarAquecimentoDoPanorama } from "./modules/iris/panorama.controller";
import { pool } from "./config/db";
import {
  iniciarRefreshAgendado,
  pararRefreshAgendado,
} from "./modules/bi/refreshAgendado";
import { empresasComBiParaRefresh } from "./modules/bi/preparoPorTenant";
import { empresasComIrisPreparada } from "./modules/iris/preparoPorTenant";
import {
  iniciarPurgaAgendada,
  pararPurgaAgendada,
} from "./modules/iris/previas/purgaAgendada";
import {
  iniciarManutencaoDasConversas,
  pararManutencaoDasConversas,
} from "./modules/iris/conversas/processo";

const servidor = app.listen(env.PORT, () => {
  console.log(
    `✅ [repone-v2-backend] escutando em http://localhost:${env.PORT} (schema=${env.TENANT_SCHEMA})`,
  );
  /* Nenhum agendador tem requisição: o contexto da empresa é dado aqui, e os timers deles o herdam. */
  comTenant(env.TENANT_SCHEMA, () => {
    /* O panorama do modal da IRIS nasce AQUECIDO: sem isto a 1ª abertura após um reinício esperaria a consulta fria.
       Cada passada dos três agendadores da IRIS (panorama, purga das prévias, conversas) cobre também as outras empresas com
       `iris` liberada E preparada (`empresasComIrisPreparada`, lida a cada ciclo; sem `TENANT_POR_REQUISICAO=on` é vazia). */
    agendarAquecimentoDoPanorama(
      env.TENANT_SCHEMA,
      undefined,
      empresasComIrisPreparada,
    );
    /* VR-6: refresh dos resumos do BI sem depender do sync. DESLIGADO por padrão (BI_REFRESH_AGENDADO=true liga). */
    iniciarRefreshAgendado(
      pool,
      env.TENANT_SCHEMA,
      undefined,
      empresasComBiParaRefresh,
    );
    /* Retenção D2 das prévias da IRIS (7 dias não usada, 1 ano consumida). DESLIGADA por padrão (IRIS_PREVIA_PURGA_AGENDADA=true liga). */
    iniciarPurgaAgendada(
      pool,
      env.TENANT_SCHEMA,
      undefined,
      undefined,
      empresasComIrisPreparada,
    );
    /* Conversas guardadas (F6b): recupera turno preso e purga pela função do banco. DESLIGADA por padrão — só agenda com
       `IRIS_CONVERSAS=true`, o mesmo interruptor do caminho novo. Desligado, nada é agendado. */
    iniciarManutencaoDasConversas(
      pool,
      env.TENANT_SCHEMA,
      undefined,
      undefined,
      empresasComIrisPreparada,
    );
  });
});

/* Desligamento limpo (11/11/2026). O PM2 manda SIGINT no restart; sem fechar os pools, as conexões ficavam
   penduradas no Pgpool compartilhado até o `client_idle_limit` dele (15 min), prendendo processos que a
   frota inteira divide — o repone somava 3.405 sessões abandonadas. Para de aceitar requisição, fecha os
   pools (cada um se registrou em `config/pgpool.ts`) e sai. `pool.end()` espera a consulta em andamento;
   se algo travar, sai à força em 1,5 s (o PM2 mata com SIGKILL em 1,6 s por padrão). */
let desligando = false;
async function desligar(sinal: string): Promise<void> {
  if (desligando) return;
  desligando = true;
  console.log(`[repone-v2-backend] ${sinal}: fechando conexões com o banco`);
  setTimeout(() => process.exit(0), 1_500).unref();
  pararRefreshAgendado();
  pararPurgaAgendada();
  pararManutencaoDasConversas();
  servidor.close();
  await fecharTodosOsPools();
  process.exit(0);
}
process.once("SIGINT", () => void desligar("SIGINT"));
process.once("SIGTERM", () => void desligar("SIGTERM"));
