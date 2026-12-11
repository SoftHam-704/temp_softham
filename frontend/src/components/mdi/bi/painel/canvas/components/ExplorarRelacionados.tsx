import React, { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { MONO, T } from "../tokens";

const GRADE: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
  gap: 10,
  alignContent: "start",
};

/**
 * "Explorar dados relacionados (N)": as descobertas que não couberam nos cartões da resposta, recolhidas. O botão é nativo
 * (Enter/Espaço abrem e fecham) e informa o estado por `aria-expanded`. Sem cartões (`total` 0) não desenha nada.
 */
export const ExplorarRelacionados: React.FC<{ total: number; children: React.ReactNode }> = ({
  total,
  children,
}) => {
  const [aberto, setAberto] = useState(false);
  const id = useId();
  if (total <= 0) return null;
  return (
    <div style={{ gridColumn: "span 12 / span 12" }} data-secao="explorar">
      <button
        type="button"
        aria-expanded={aberto}
        aria-controls={id}
        onClick={() => setAberto((a) => !a)}
        className="hover:bg-[color:var(--bi-card-active)] flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] transition-colors"
        style={{ background: T.card, borderColor: T.borda, color: T.texto, fontFamily: MONO }}
      >
        <ChevronRight
          size={14}
          aria-hidden
          style={{
            transform: aberto ? "rotate(90deg)" : "none",
            transition: "transform 200ms cubic-bezier(.2,.8,.2,1)",
          }}
        />
        Explorar dados relacionados ({total})
      </button>
      <div id={id} hidden={!aberto} className="mt-2.5" style={GRADE}>
        {aberto ? children : null}
      </div>
    </div>
  );
};
