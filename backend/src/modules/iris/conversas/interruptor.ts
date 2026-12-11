/**
 * O interruptor do caminho novo das conversas guardadas (F6b). Quatro condições, todas obrigatórias:
 *
 *  1. `IRIS_CONVERSAS` igual ao texto exato `"true"`, lido a cada chamada — nunca em cache, mesmo idioma de
 *     `blocosV1Ligado` e `carteiraPropriaLigada`;
 *  2. a capacidade `conversas_v1` declarada no corpo do chat (as rotas não declaram capacidade: elas não têm corpo);
 *  3. `req.user.schema` igual a `env.TENANT_SCHEMA`;
 *  4. o usuário é master (D-15 da F8: ligar primeiro só para ele). `IRIS_CONVERSAS_TODOS` igual a `"true"` abre para
 *     os demais — outra decisão, outro interruptor.
 *
 * A terceira é de SEGURANÇA, não de conveniência: o pool tem `search_path` fixo (`softhamdev,public`) e o número do
 * usuário se repete entre empresas. Um token de outra empresa com o mesmo `userId` escreveria conversa no schema do
 * tenant, com cara de sucesso — e o vazamento não teria grau.
 *
 * VÁRIAS EMPRESAS (`tenant-por-cnpj`): no `TENANT_POR_REQUISICAO=on` o chamador passa `schemaAtual()`, que é a empresa do
 * contexto (a do token), e o `pool` principal fixa o `search_path` dela por transação — a conversa é lida e escrita no schema
 * do token, nunca no do servidor. A empresa nova só chega aqui com `iris` liberada E preparada (as tabelas das conversas fazem
 * parte do preparo, `modules/iris/preparoPorTenant.ts`); o interruptor `IRIS_CONVERSAS` segue sendo um só para a casa toda.
 *
 * `schemaDoTenant` chega por PARÂMETRO (`env.TENANT_SCHEMA` no chamador) de propósito: este módulo não importa
 * `config/env` e continua rodando em teste sem `.env`, como o resto de `conversas/`.
 */
import type { Capacidade } from "../blocos/capacidades";

/** `IRIS_CONVERSAS=true` liga. Qualquer outro valor (inclusive `"1"`, vazio ou ausente) = desligado. */
export function conversasLigado(
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return ambiente.IRIS_CONVERSAS === "true";
}

/** Papéis do token que contam como master (`resolveRole`: `master` vira `admin`; a casa pode ser `superadmin`). */
const PAPEIS_MASTER: ReadonlySet<string> = new Set(["admin", "superadmin"]);

/** Sem papel no token = não é master (falha fechada). */
function papelLiberado(
  papel: string | undefined,
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    ambiente.IRIS_CONVERSAS_TODOS === "true" || PAPEIS_MASTER.has(papel ?? "")
  );
}

/**
 * O gate das ROTAS: interruptor ligado, o schema do token é o schema do tenant e o papel está liberado. Fora disso a rota responde 404 —
 * igual a inexistente, sem dizer que existe caminho desligado.
 */
export function rotaDeConversasAtiva(p: {
  tenantSchema: string;
  schemaDoTenant: string;
  papel: string | undefined;
  ambiente?: NodeJS.ProcessEnv;
}): boolean {
  if (p.schemaDoTenant.trim() === "") return false; // sem tenant configurado nada liga (falha fechada)
  return (
    conversasLigado(p.ambiente) &&
    p.tenantSchema.trim() === p.schemaDoTenant &&
    papelLiberado(p.papel, p.ambiente)
  );
}

/** O gate do CHAT: o das rotas **e** a capacidade declarada. Sem `conversas_v1` o stream é o de hoje, byte a byte. */
export function caminhoDeConversasAtivo(p: {
  capacidades: ReadonlySet<Capacidade>;
  tenantSchema: string;
  schemaDoTenant: string;
  papel: string | undefined;
  ambiente?: NodeJS.ProcessEnv;
}): boolean {
  return rotaDeConversasAtiva(p) && p.capacidades.has("conversas_v1");
}
