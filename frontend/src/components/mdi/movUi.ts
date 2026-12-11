/* ============================================================
   Classes das janelas de Movimentações da Onda 3 (Despesas, Envio e Central de E-mails) — a mesma linguagem das
   janelas padrão do MDI (CrudWindow sem tema, Agenda): fundo escuro, borda fina, acento IRIS só como sinal. A
   identidade `.fin-raiz` é do Financeiro e não é usada aqui (teste de arquitetura `identidadeFinanceiro`).
   Texto nunca abaixo de 12px.
   ============================================================ */

export const movBtn =
  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.05] px-3 text-[12.5px] text-foreground hover:bg-white/[0.10] focus:outline-none focus:ring-2 focus:ring-white/25 disabled:cursor-not-allowed disabled:opacity-50";

export const movBtnPrimario =
  "inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-iris/40 bg-iris/15 px-3 text-[13px] font-semibold text-iris hover:bg-iris/25 focus:outline-none focus:ring-2 focus:ring-iris/40 disabled:cursor-not-allowed disabled:opacity-50";

export const movInput =
  "h-9 w-full rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-foreground placeholder:text-foreground/45 focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-white/20";

export const movRotulo =
  "mb-1 block text-[12px] font-semibold uppercase tracking-wide text-foreground/60";

export const movCartao = "rounded-lg border border-white/10 bg-white/[0.03]";

export const movAviso =
  "rounded-md border border-attention/30 bg-attention/[0.08] px-3 py-2 text-[12.5px] text-attention";

export const movErro =
  "rounded-md border border-risk/30 bg-risk/[0.08] px-3 py-2 text-[12.5px] text-risk";

/** Pílula de escolha (aba/filtro). */
export const movPilula = (ativa: boolean): string =>
  `inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[12.5px] ${
    ativa
      ? "border-iris/50 bg-iris/10 font-semibold text-iris"
      : "border-white/15 bg-white/[0.03] text-muted-foreground hover:bg-white/[0.08]"
  }`;

/** Cabeçalho da DbGrid em 12px (o padrão da grade é menor): o mesmo da lista da CrudWindow. */
export const movCabecalhoGrade =
  "bg-[oklch(0.16_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60";
