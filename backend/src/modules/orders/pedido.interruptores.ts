/**
 * INTERRUPTORES E LISTA DE ESCRITA DO PEDIDO (VR-4 da virada da R.O, decisão do Hamilton de 24/11/2026).
 * UMA só fonte da verdade: o serviço, as rotas, o documento, o envio e as tools da IRIS perguntam AQUI.
 *
 *  - `PEDIDO_TENANTS_ESCRITA` — lista (separada por vírgula) de NOMES EXATOS de schema onde o V2 pode gravar pedido.
 *    Ausente, vazia ou só com lixo = NINGUÉM grava (falha FECHADA). Sem curinga: `*`, `%` e padrões são descartados.
 *  - `PEDIDO_ESCRITA_ENABLED` — alavanca nº 1 de retorno: só `"true"` liga. Qualquer outra coisa desliga TODA escrita de
 *    pedido em 1 passo, mesmo com o tenant na lista.
 *  - `PEDIDO_FATURAR_ENABLED` — interruptor SEPARADO do Faturar (`/faturamento` e `/notas`): só `"true"` liga. Desligado
 *    para a R.O (D-VR-09). Independe dos dois acima.
 *
 * Lidos a cada chamada (não congelados no import): desligar é editar o ambiente e reiniciar, e os testes mudam o valor.
 */
import { ErroPedido } from "./pedido.tipos";

/** Nome de schema aceito na lista: minúsculas, dígitos e `_`. Curinga e espaço nunca entram. */
const NOME_DE_SCHEMA = /^[a-z0-9_]+$/;

/** Os schemas autorizados, em ordem de declaração, sem repetição. */
export function tenantsDeEscrita(): string[] {
  const bruto = process.env["PEDIDO_TENANTS_ESCRITA"] ?? "";
  const nomes = bruto
    .split(",")
    .map((s) => s.trim())
    .filter((s) => NOME_DE_SCHEMA.test(s));
  return [...new Set(nomes)];
}

export const tenantPodeEscrever = (schema: string): boolean =>
  tenantsDeEscrita().includes(schema);

export const escritaDePedidoLigada = (): boolean =>
  process.env["PEDIDO_ESCRITA_ENABLED"] === "true";

export const faturarLigado = (): boolean =>
  process.env["PEDIDO_FATURAR_ENABLED"] === "true";

export const ESCRITA_DESLIGADA = {
  codigo: "ESCRITA_DE_PEDIDO_DESLIGADA",
  mensagem:
    "A gravação de pedidos está desligada neste momento. Nada foi gravado; fale com a SoftHam.",
} as const;

export const FATURAR_DESLIGADO = {
  codigo: "FATURAR_DESLIGADO",
  mensagem:
    "O Faturar ainda não está liberado para a sua empresa. Registre a nota fiscal pela indústria; nada foi alterado.",
} as const;

/** 403 `ESCRITA_DE_PEDIDO_DESLIGADA` se o interruptor geral estiver desligado. */
export function exigirEscritaLigada(): void {
  if (!escritaDePedidoLigada())
    throw new ErroPedido(
      ESCRITA_DESLIGADA.codigo,
      ESCRITA_DESLIGADA.mensagem,
      403,
    );
}

/** 403 `FATURAR_DESLIGADO` se o interruptor do Faturar estiver desligado. */
export function exigirFaturarLigado(): void {
  if (!faturarLigado())
    throw new ErroPedido(
      FATURAR_DESLIGADO.codigo,
      FATURAR_DESLIGADO.mensagem,
      403,
    );
}
