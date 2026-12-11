/**
 * O elo entre o turno do chat e as prévias persistidas. Só existe quando o interruptor liga a ferramenta E o cliente
 * declarou que desenha o cartão (D6). Sem coletor, tudo segue como antes (confirmação por texto com prévia vista).
 */
import { criarPrevia, encerrarTurno, Pessoa } from "./servico";
import { lerCapacidades } from "../blocos/capacidades";
import {
  CAPACIDADE_CARTAO,
  CartaoV1,
  Consultavel,
  FERRAMENTAS_COM_CARTAO,
  FerramentaComCartao,
  Preparada,
} from "./tipos";

/** `IRIS_CONFIRMACAO_POR_BOTAO=remover_itens`. Vazio (padrão) = desligado. Lido a cada chamada. */
export function ferramentasLigadas(): ReadonlySet<FerramentaComCartao> {
  const pedidas = String(process.env.IRIS_CONFIRMACAO_POR_BOTAO ?? "")
    .split(",")
    .map((s) => s.trim());
  return new Set(FERRAMENTAS_COM_CARTAO.filter((f) => pedidas.includes(f)));
}

export interface ColetorDePrevias {
  ativa(ferramenta: FerramentaComCartao): boolean;
  registrar(
    ferramenta: FerramentaComCartao,
    preparada: Preparada,
  ): Promise<CartaoV1>;
  encerrar(estado: "confirmavel" | "descartada"): Promise<void>;
  /** Quantas prévias este turno criou (a guarda da promessa sem prévia confere o texto contra isto). */
  total(): number;
}

export function criarColetor(p: {
  capacidades: unknown;
  /** Preguiçoso: o chat sem cartão não pede conexão nenhuma. */
  banco: () => Consultavel;
  pessoa: Pessoa;
  turnoId: string;
  emitir: (evento: "previa" | "previa_estado", dados: unknown) => void;
}): ColetorDePrevias | undefined {
  const declarou = lerCapacidades(p.capacidades).has(CAPACIDADE_CARTAO);
  const ligadas = ferramentasLigadas();
  if (!declarou || ligadas.size === 0) return undefined;
  let criadas = 0;
  return {
    ativa: (f) => ligadas.has(f),
    total: () => criadas,
    async registrar(ferramenta, preparada) {
      const cartao = await criarPrevia(p.banco(), p.pessoa, {
        turnoId: p.turnoId,
        ferramenta,
        preparada,
      });
      criadas++;
      p.emitir("previa", cartao);
      return cartao;
    },
    async encerrar(estado) {
      if (criadas === 0) return;
      try {
        for (const previaId of await encerrarTurno(
          p.banco(),
          p.turnoId,
          estado,
        ))
          p.emitir("previa_estado", { v: 1, previaId, estado });
      } catch (e) {
        /* A prévia fica `pendente`: nunca vira confirmável (falha para o lado seguro). */
        console.error(
          "❌ [iris/previas] não encerrei o turno:",
          (e as Error).message,
        );
      }
    },
  };
}
