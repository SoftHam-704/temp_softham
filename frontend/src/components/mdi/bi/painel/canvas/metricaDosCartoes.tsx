import { createContext, useContext } from "react";
import type { Cartao, Metrica } from "../rotinas/tipos";
import { ROTULO_DA_METRICA } from "../rotinas/tipos";

/**
 * O que o selo de métrica (D-BI-09) diz de um cartão: a métrica que o NÚMERO dele é e por que não segue a chave.
 * Sai do servidor (`Cartao.metrica` + `Cartao.metricaMotivo`); a tela nunca adivinha nem calcula.
 */
export interface MotivoDaMetrica {
  metrica: Metrica;
  motivo: string;
  /** O texto do selo, decidido no servidor ("Em valores", "Conta clientes", "Conta SKUs"); ausente = "Em <métrica>". */
  texto?: string;
}

/** Só o cartão que NÃO segue a chave tem selo (`metricaMotivo` presente); com a chave em Valores nenhum cartão tem. */
export function motivoDoCartao(
  c: Pick<Cartao, "metrica" | "metricaMotivo" | "metricaSelo">,
): MotivoDaMetrica | null {
  return c.metricaMotivo
    ? {
        metrica: c.metrica ?? "valores",
        motivo: c.metricaMotivo,
        ...(c.metricaSelo ? { texto: c.metricaSelo } : {}),
      }
    : null;
}

/** Texto curto do selo: "Em valores", "Em peças", "Em pedidos" (o rótulo da métrica do cartão). */
export const textoDoSelo = (m: Metrica) => `Em ${ROTULO_DA_METRICA[m].rotulo.toLowerCase()}`;

/** O motivo completo, para o title e o aria do selo. */
export const dicaDoSelo = (s: MotivoDaMetrica) =>
  `${s.texto ?? textoDoSelo(s.metrica)}: ${s.motivo}. O seletor Métricas do topo não muda este cartão.`;

/** Os selos da aba aberta, por id do cartão (mesmo desenho de `superficieContexto`): quem decide é o servidor. */
export const MotivosDaAba = createContext<ReadonlyMap<string, MotivoDaMetrica>>(new Map());

export function mapaDosMotivos(
  cartoes: Pick<Cartao, "id" | "metrica" | "metricaMotivo" | "metricaSelo">[],
) {
  const m = new Map<string, MotivoDaMetrica>();
  for (const c of cartoes) {
    const s = motivoDoCartao(c);
    if (s) m.set(c.id, s);
  }
  return m;
}

export function useMotivoDaMetrica(id: string | undefined): MotivoDaMetrica | null {
  const mapa = useContext(MotivosDaAba);
  return (id && mapa.get(id)) || null;
}
