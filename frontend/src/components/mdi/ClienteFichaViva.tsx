import { BadgeCheck, CircleDashed, AlertTriangle } from "lucide-react";
import { isValidCNPJ, onlyDigits } from "@/lib/br-format";
import type { ClienteRow } from "@/lib/forms/ClienteForm";

/* ============================================================
   CARTÃO VIVO da ficha — espelha o rascunho enquanto se digita.
   É só DICA: não valida, não bloqueia, não muda regra. O único
   obrigatório continua sendo o código, e "em branco preserva"
   (regra nº 6) segue valendo — campo vazio nunca é erro aqui.
   ============================================================ */

export function ClienteFichaViva({
  draft,
  percentual,
}: {
  draft: ClienteRow;
  /** 0–100, de `percentualGeral` (lib/forms/progressoFicha) */
  percentual: number;
}) {
  const dig = onlyDigits(draft.cnpj);
  const doc =
    dig.length === 14
      ? isValidCNPJ(draft.cnpj)
        ? { t: "Documento válido", cls: "text-iris", Icon: BadgeCheck }
        : { t: "CNPJ inválido", cls: "text-risk", Icon: AlertTriangle }
      : dig.length === 11
        ? { t: "CPF informado", cls: "text-iris", Icon: BadgeCheck }
        : { t: "Documento pendente", cls: "text-foreground/60", Icon: CircleDashed };
  const nome = draft.nomeReduzido || draft.razao;
  const local = draft.cidade ? `${draft.cidade} · ${draft.uf}` : "";

  return (
    <div
      aria-label="Resumo da ficha em preenchimento"
      className="flex shrink-0 items-center gap-3 border-b border-white/10 bg-[var(--mdi-nav)] px-4 py-2"
    >
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold ${doc.cls}`}
      >
        <doc.Icon className="h-4 w-4" aria-hidden />
        {doc.t}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/75">
        {nome ? <span className="font-medium text-foreground/90">{nome}</span> : "Sem nome ainda"}
        {local && <span className="text-foreground/55"> · {local}</span>}
      </span>
      <span
        className="flex shrink-0 items-center gap-2"
        title="Preenchimento da ficha: só uma dica. O único campo obrigatório é o código."
      >
        <span
          className="h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.10]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percentual}
          aria-label="Preenchimento da ficha"
        >
          <span
            className="block h-full origin-left rounded-full bg-iris"
            style={{
              transform: `scaleX(${percentual / 100})`,
              transition: "transform 300ms var(--ease-iris)",
            }}
          />
        </span>
        <span className="w-9 text-right font-mono text-[12px] tabular-nums text-foreground/70">
          {percentual}%
        </span>
      </span>
    </div>
  );
}
