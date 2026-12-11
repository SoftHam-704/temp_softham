import express from "express";
import { noTenantDoServidor } from "./config/tenant";
import cors from "cors";
import { corsOptions } from "./config/cors";
import { authRoutes } from "./modules/auth/auth.routes";
import { crmRoutes } from "./modules/crm/crm.routes";
import { biRoutes } from "./modules/bi/bi.routes";
import { irisRoutes } from "./modules/iris/iris.routes";
import { auxiliaryRoutes } from "./modules/auxiliary/auxiliary.routes";
import { ordersRoutes } from "./modules/orders/orders.routes";
import {
  lerJsonDePedidos,
  tratarErroDeCorpoDePedido,
} from "./modules/orders/pedido.controller";
import { agendaRoutes } from "./modules/agenda/agenda.routes";
import { noticiasRoutes } from "./modules/noticias/noticias.routes";
import { reportsRoutes } from "./modules/reports/reports.routes";
import { empresaRoutes } from "./modules/empresa/empresa.routes";
import { parametrosRoutes } from "./modules/parametros/parametros.routes";
import { usersRoutes } from "./modules/users/users.routes";
import { clientsRoutes } from "./modules/clients/clients.routes";
import { suppliersRoutes } from "./modules/suppliers/suppliers.routes";
import { sellersRoutes } from "./modules/sellers/sellers.routes";
import { setoresRoutes } from "./modules/setores/setores.routes";
import { regioesRoutes } from "./modules/regioes/regioes.routes";
import { gruposRoutes } from "./modules/grupos/grupos.routes";
import { grupoDescRoutes } from "./modules/grupo-desc/grupo-desc.routes";
import { promoClienteRoutes } from "./modules/promo-cliente/promo-cliente.routes";
import { transportadorasRoutes } from "./modules/transportadoras/transportadoras.routes";
import { despesasRoutes } from "./modules/despesas/despesas.routes";
import { campanhasRoutes } from "./modules/campanhas/campanhas.routes";
import { emailsRoutes } from "./modules/emails/emails.routes";
import { financeiroRoutes } from "./modules/financeiro/financeiro.routes";
import { livroCaixaRoutes } from "./modules/livro-caixa/livro-caixa.routes";
import { productsRoutes } from "./modules/products/products.routes";
import { priceTablesRoutes } from "./modules/price-tables/price-tables.routes";
import { areaAtuacaoRoutes } from "./modules/area-atuacao/area-atuacao.routes";
import { roteirosRoutes } from "./modules/roteiros/roteiros.routes";
import { prontidaoRoutes } from "./modules/prontidao/prontidao.routes";
import { churnRoutes } from "./modules/churn/churn.routes";
import { estatisticasRoutes } from "./modules/estatisticas/estatisticas.routes";
import { fechamentoRoutes } from "./modules/fechamento/fechamento.routes";
import { portfolioRoutes } from "./modules/portfolio/portfolio.routes";
import { oportunidadesRoutes } from "./modules/oportunidades/oportunidades.routes";
import { comparativoRoutes } from "./modules/comparativo/comparativo.routes";
import { integracaoRoutes } from "./modules/integracao/integracao.routes";
import { customersLinkRoutes } from "./modules/customers-link/customers-link.routes";
import {
  estadoDoRefresh,
  resumoDasOutrasEmpresas,
} from "./modules/bi/refreshAgendado";
import { VERSAO } from "./shared/versao";
import { portalLojistaLigado } from "./modules/portal-pub/portal-pub.interruptores";
import {
  getIrisCorpusStatus,
  clearIrisCorpusCache,
} from "./shared/corpus/irisCorpus";

/**
 * Casca do backend V2-nativo. Serviço NOVO e ISOLADO — não herda código do
 * backend V1 (que segue servindo basesales/31 tenants em produção).
 * /auth (login V2-nativo, Fase 1 do PLANO-MIGRACAO-V2-NATIVO.md) + /crm (CRM) +
 * /bi (Fábrica de BI — Radar de Vendas) + /iris (a IRIS-de-chat, war-game F5 —
 * `POST /iris/chat`) + /aux, /orders, /orders/*, /agenda (Fase 2, missão
 * "HOME VIVA" — apoio a formulário, os 3 endpoints de pedidos que o home
 * consome, e o resumo de agenda do dia) + /clients (Fase 3 — o cadastro que
 * alimenta PREÇO e PEDIDO) + /suppliers (Indústrias — cadastro-irmão, mesmo
 * estilo de /clients) + /sellers (Vendedores — mesmo estilo, escrita
 * restrita a master/gerência via `shared/writeGuard.ts`) + /setores,
 * /regioes, /grupos, /grupo-desc, /transportadoras (os 5 catálogos — mesmo
 * estilo de /suppliers/sellers, escrita LIVRE de propósito: catálogo é
 * ferramenta de trabalho do REP, não registro administrativo) + /products
 * (Produtos/Tabela de Preços — cadastro-mestre + preço por tabela, escrita
 * restrita a master/gerência via `shared/writeGuard.ts`, mesmo estilo de
 * /sellers; pluga o `precoResolver.ts` compartilhado em
 * `/products/prices-for-order`) + /price-tables (Tabelas de Preço — LEVA 1,
 * 17 dos 18 endpoints do V1; escrita restrita a master/gerência, mesmo
 * estilo de /sellers/products; `POST /import` fica pra uma 2ª leva);
 * todo módulo futuro do V2 pluga aqui do mesmo jeito (auth/db reaproveitáveis
 * — ver src/middleware/auth.ts e src/config/db.ts).
 */
const app = express();

/* Atrás do nginx (1 salto): `req.ip` é o cliente de verdade, não o proxy. Alimenta o limite por IP do portal público (F2 do war game
   portal-lojista). DEPENDE de o nginx SOBRESCREVER `X-Forwarded-For` (conferir na F6, K-2): senão o IP é forjável e só o limite por
   LINK vale. Nenhuma outra rota usa `req.ip` além do log de login. */
app.set("trust proxy", 1);
/* Portal do Lojista (war game portal-lojista, F2): leitura pública por LINK, sem JWT. Carregado SÓ com PORTAL_LOJISTA_ENABLED=true
   (e o schema em PORTAL_TENANTS, conferido de novo na montagem e a cada requisição). Desligado, o caminho não existe (404) e o módulo
   nem entra na memória do processo. O `require` é de propósito (carga condicional em build CommonJS).
   FICA ANTES do CORS de propósito: o roteador do portal responde TUDO sob /portal-pub (inclusive o OPTIONS e o 404), então o CORS
   do app nunca roda ali — a rota só serve a própria origem, sem cookies, e nenhuma origem de fora é liberada. */
if (portalLojistaLigado()) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { montarPortalPub } =
    require("./modules/portal-pub/portal-pub.montagem") as typeof import("./modules/portal-pub/portal-pub.montagem");
  /* O portal atende só a empresa do servidor. */
  app.use("/portal-pub", noTenantDoServidor);
  montarPortalPub(app);
}
app.use(cors(corsOptions));
// /orders aceita corpo de até 1 MB (pedido de 1.024 itens ~ 119 KB); o resto segue com o limite padrão (F7, parecer I-5).
app.use("/orders", lerJsonDePedidos);
// /price-tables/importar-arquivo recebe o TEXTO da planilha (até 8 MB de caracteres): limite próprio, o resto segue o padrão.
app.use("/price-tables/importar-arquivo", express.json({ limit: "12mb" }));
app.use(express.json());

// Health check do serviço inteiro (raiz — distinto de /crm/health, que é o health
// do módulo CRM especificamente; ambos respondem sem auth).
app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "repone-v2-backend",
    version: VERSAO.version,
    commit: VERSAO.commit,
    ts: new Date().toISOString(),
    /* VR-6: o refresh dos resumos do BI (sem texto de erro: /health é público). */
    biRefresh: (() => {
      const e = estadoDoRefresh();
      return {
        ligado: e.ligado,
        intervaloMin: e.intervaloMin,
        ultimaEm: e.ultima?.em ?? null,
        ultimaEstado: e.ultima?.resultado.estado ?? null,
        falhasSeguidas: e.falhasSeguidas,
        /* As outras empresas: só contagens (sem nomes) para a monitoração ver falha ou refresh parado. */
        outrasEmpresas: resumoDasOutrasEmpresas(),
      };
    })(),
  });
});

// Saúde do CÉREBRO da IRIS + DETECTOR DE FALLBACK SILENCIOSO (ADR-0016). Exercita o
// provider ao vivo e devolve o modo REAL (storin|disk): { ok, mode, docs, bytes,
// slots, bucket, geradoEm } (+ `warning` quando um fallback silencioso é detectado).
// `?fresh=1` força releitura (ignora o cache de 5 min) — diagnóstico na hora.
// HTTP 503 quando `ok:false`, pra monitoração pegar sem parsear o corpo. Sem
// conteúdo/segredo — responde sem auth, como /health.
app.get("/iris-corpus/health", async (req, res) => {
  try {
    if (req.query.fresh) clearIrisCorpusCache();
    const status = await getIrisCorpusStatus();
    res.status(status.ok ? 200 : 503).json(status);
  } catch (e: unknown) {
    res.status(500).json({ ok: false, error: (e as Error)?.message });
  }
});

app.use("/auth", authRoutes);
app.use("/crm", crmRoutes);
/* BI como janela MDI (war game bi-janela-mdi, F2): carregado SÓ com BI_JANELA=1. Desligado, o caminho não existe (404) e o
   módulo nem entra na memória do processo. O `require` é de propósito (carga condicional em build CommonJS). */
if (process.env.BI_JANELA === "1") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { painelRoutes } =
    require("./modules/bi/painel/painel.routes") as typeof import("./modules/bi/painel/painel.routes");
  app.use("/bi/painel", painelRoutes);
}
app.use("/bi", biRoutes);
app.use("/iris", irisRoutes);
app.use("/aux", auxiliaryRoutes);
app.use("/orders", ordersRoutes);
app.use("/agenda", agendaRoutes);
/* Raspa R1 (30/11/2026): notícias da SoftHam — leitura do master (`public.noticias`), a mesma fonte do V1. */
app.use("/noticias", noticiasRoutes);
app.use("/reports", reportsRoutes);
app.use("/empresa", empresaRoutes);
app.use("/parametros", parametrosRoutes);
app.use("/users", usersRoutes);
app.use("/clients", clientsRoutes);
/* Raspa R3b (30/11/2026): promoção do cliente (091 do V1) — o motor do pedido lê a promo vigente. */
app.use("/promo-cliente", promoClienteRoutes);
app.use("/suppliers", suppliersRoutes);
app.use("/sellers", sellersRoutes);
app.use("/setores", setoresRoutes);
app.use("/regioes", regioesRoutes);
app.use("/grupos", gruposRoutes);
app.use("/grupo-desc", grupoDescRoutes);
app.use("/transportadoras", transportadorasRoutes);
/* Onda 3 (Movimentações do V1 sem dono no V2): Despesas de Viagem, Campanhas e E-mails (envio em massa + Central, só
   leitura). Escrita/envio/leitura da caixa atrás de interruptores próprios, desligados por padrão (ver cada módulo). */
app.use("/despesas", despesasRoutes);
app.use("/campanhas", campanhasRoutes);
app.use("/emails", emailsRoutes);

/* Financeiro + Livro Caixa — porte NA ÍNTEGRA do V1 (2026-08-28, decisão de
   Hamilton: "o módulo financeiro será uma cópia na íntegra do v1 pois ele é
   usado como referência na frota inteira"). O frontend já chamava estas rotas
   e recebia 404: as telas existiam, as 13 tabelas `fin_*` existiam, o backend
   nunca havia sido portado. */
app.use("/financeiro", financeiroRoutes);
app.use("/livro-caixa", livroCaixaRoutes);
app.use("/products", productsRoutes);
app.use("/price-tables", priceTablesRoutes);
app.use("/area-atuacao", areaAtuacaoRoutes);
app.use("/roteiros", roteirosRoutes);
/* Check-list dos cadastros (Utilitários, 04/12/2026): o que falta preencher para o sistema e a IRIS funcionarem inteiros. */
app.use("/prontidao", prontidaoRoutes);
app.use("/churn", churnRoutes);
app.use("/estatisticas", estatisticasRoutes);
/* Fechamento do mês (F1 do war game plano-fechamento): retrato + manchete + fila "de sempre que faltou", prontos. */
app.use("/fechamento", fechamentoRoutes);
app.use("/portfolio", portfolioRoutes);
app.use("/oportunidades", oportunidadesRoutes);
app.use("/comparativo", comparativoRoutes);
/* API de integração (leitura, chave de serviço): fora é /api/v1. Sem INTEGRACAO_CHAVES fica desligada (503). */
app.use("/v1", noTenantDoServidor, integracaoRoutes);
/* Link assinado que abre o Customers (PartsCRM) para o usuário logado. Desligado (503) sem CUSTOMERS_LINK_PRIVATE_KEY. */
app.use("/customers", customersLinkRoutes);

/* Erros do parser de corpo (JSON malformado = 400, grande demais = 413) em /orders: corpo no formato da RN-52, não HTML. */
app.use("/orders", tratarErroDeCorpoDePedido);

// ── Log no boot: o modo ativo do corpus fica VISÍVEL no arranque (o remédio contra
//    o fallback silencioso — se o Storin falhar apesar da credencial, o ⚠️ aparece
//    aqui, ninguém serve corpus de disco defasado sem perceber). ────────────────
void getIrisCorpusStatus()
  .then((s) => {
    const alerta = s.ok ? "" : `  ⚠️ ${s.warning ?? "verificar"}`;
    console.log(`[corpus] modo ativo = ${s.mode} (${s.docs} docs)${alerta}`);
  })
  .catch((e: unknown) =>
    console.log(
      `[corpus] modo ativo = indisponível (${(e as Error)?.message})`,
    ),
  );

export default app;
