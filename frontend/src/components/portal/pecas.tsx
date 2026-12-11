import type { ReactNode } from "react";
import type { ErroDoPortal } from "./portalApi";

export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <div className="pl-vazio" role="status" aria-live="polite">
      <span className="pl-giro" aria-hidden />
      <div className="pl-mudo" style={{ marginTop: 8 }}>
        {texto}
      </div>
    </div>
  );
}

export function EstadoVazio({
  icone,
  titulo,
  texto,
}: {
  icone: ReactNode;
  titulo: string;
  texto: string;
}) {
  return (
    <div className="pl-vazio">
      {icone}
      <h3>{titulo}</h3>
      <div className="pl-mudo">{texto}</div>
    </div>
  );
}

export function Falha({ erro }: { erro: ErroDoPortal }) {
  return (
    <div className="pl-erro" role="alert">
      {erro.texto}
    </div>
  );
}
