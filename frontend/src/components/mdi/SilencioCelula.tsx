import {
  diasDesde,
  faixaDoSilencio,
  textoSilencio,
  fmtDataBR,
  ROTULO_FAIXA,
  TOM_SILENCIO,
} from "@/lib/silencio";

/** Célula "Silêncio" da grade: dias desde a última compra na régua 90/180 (a mesma do Raio-X). */
export function SilencioCelula({
  iso,
  hoje,
}: {
  /** AAAA-MM-DD · null = nunca comprou · undefined = a rota não trouxe o dado */
  iso: string | null | undefined;
  hoje: Date;
}) {
  if (iso === undefined) return <span className="text-foreground/50">—</span>;
  const dias = iso ? diasDesde(iso, hoje) : null;
  const faixa = faixaDoSilencio(dias);
  const t = TOM_SILENCIO[faixa];
  return (
    <span
      className={`inline-flex items-center gap-1.5 tabular-nums ${t.texto}`}
      title={
        iso ? `${ROTULO_FAIXA[faixa]} · última compra em ${fmtDataBR(iso)}` : ROTULO_FAIXA.nunca
      }
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${t.ponto}`} aria-hidden />
      <span className="text-[12.5px] font-semibold">{textoSilencio(dias)}</span>
      {faixa === "atencao" && <span className="text-[12px] font-normal">· atenção</span>}
      {faixa === "inativo" && <span className="text-[12px] font-normal">· inativo</span>}
    </span>
  );
}
