import React from "react";
import { separarRotuloProduto } from "../../chart/rotulo";
import { SANS, T, TECH, mix } from "../tokens";

/**
 * Rótulo de produto em UMA linha, em partes: CÓDIGO em mono e destaque (identificador, nunca truncado), NOME com
 * reticências (o texto completo vai no `title`) e INDÚSTRIA como etiqueta pequena. Nunca quebra linha.
 * Só apresentação: recebe o rótulo `<código> · <nome> · <indústria>` que o dado já traz.
 */
export const RotuloProduto: React.FC<{
  rotulo: string;
  /** Largura do código (`larguraDoCodigo` da lista); sem ela, o código ocupa o que precisa. */
  largura?: string;
  className?: string;
}> = ({ rotulo, largura, className = "" }) => {
  const { codigo, nome, industria } = separarRotuloProduto(rotulo);
  return (
    <span
      className={`flex min-w-0 items-center gap-1.5 whitespace-nowrap ${className}`}
      title={rotulo}
      data-rotulo-produto
    >
      <span
        className="shrink-0 text-[13px] font-semibold"
        style={{ fontFamily: TECH, color: T.branco, ...(largura ? { width: largura } : {}) }}
        data-parte="codigo"
      >
        {codigo}
      </span>
      <span
        className="min-w-0 flex-1 truncate text-[13px]"
        style={{ fontFamily: SANS, color: T.texto }}
        data-parte="nome"
      >
        {nome}
      </span>
      {industria && (
        <span
          className="max-w-[72px] shrink-0 truncate rounded-[3px] px-1 text-[12px] font-semibold uppercase leading-[15px] tracking-wide"
          style={{ background: mix(T.azulClaro, 16), color: T.azulClaro }}
          data-parte="industria"
        >
          {industria}
        </span>
      )}
    </span>
  );
};
