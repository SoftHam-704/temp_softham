/**
 * LIMITE DE GERAÇÕES SIMULTÂNEAS do documento (F10e-1, parecer C3). Montar e desenhar o PDF é trabalho de CPU no mesmo
 * processo do servidor (~1 s para 718 itens, ~2,6 s para 2.000): sem teto, uma fila de cliques ocupa o event loop e a tela
 * dos outros representantes engasga. No máximo `MAXIMO` gerações ao mesmo tempo POR PROCESSO; a seguinte recebe 503 com
 * `Retry-After` e uma mensagem de REP, em vez de esperar numa fila invisível.
 *
 * Por que semáforo e não `worker_thread`: o worker exigiria serializar a fotografia e as imagens para a outra thread,
 * resolver o caminho das fontes e do `pdfmake` dentro dela em três ambientes (tsx, vitest, `dist/`) e tratar morte do
 * worker; é bem mais código e mais modos de falha do que o problema pede hoje. O semáforo protege o servidor com ~20 linhas.
 */
import { ErroPedido } from "../pedido.tipos";

export const MAXIMO_DE_GERACOES = 2;
export const RETRY_AFTER_SEGUNDOS = 3;

export class SemaforoDeDocumento {
  private em_curso = 0;
  constructor(private readonly maximo: number = MAXIMO_DE_GERACOES) {}

  /** Devolve a função de LIBERAR, ou `null` se já há `maximo` gerações em curso. */
  tentarEntrar(): (() => void) | null {
    if (this.em_curso >= this.maximo) return null;
    this.em_curso++;
    let liberado = false;
    return () => {
      if (liberado) return;
      liberado = true;
      this.em_curso--;
    };
  }

  get ocupados(): number {
    return this.em_curso;
  }
}

export const semaforoDoDocumento = new SemaforoDeDocumento();

export function erroDocumentoOcupado(): ErroPedido {
  return new ErroPedido(
    "DOCUMENTO_OCUPADO",
    "Estamos montando outros documentos agora. Aguarde alguns segundos e tente de novo.",
    503,
  );
}

/** Roda `fn` dentro do semáforo; sem vaga, lança `DOCUMENTO_OCUPADO` (o controlador põe o `Retry-After`). */
export async function comVagaDeDocumento<T>(
  fn: () => Promise<T>,
  semaforo: SemaforoDeDocumento = semaforoDoDocumento,
): Promise<T> {
  const liberar = semaforo.tentarEntrar();
  if (!liberar) throw erroDocumentoOcupado();
  try {
    return await fn();
  } finally {
    liberar();
  }
}
