import React, { useEffect, useId, useRef, useState } from "react";
import {
  ChevronDown,
  CircleCheck,
  CircleHelp,
  Database,
  Download,
  FileImage,
  Globe,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { MONO, T, mix } from "../tokens";
import type { Camada, Resposta } from "../../engine/types";
import type { Confianca } from "../apresentacao";
import type { LinhaDeAviso } from "../mapeamento";

/* ─────────────────────── Leitura dos números ──────────────────────────── */

const NUMERO = /([+−-]?R?\$?\s?\d[\d.,]*\s?(?:%|pp|mil|mi|k)?)/g;

/** Texto corrido em sans; só os números ganham mono (tabulares), para a leitura não virar uma coluna técnica. */
export const TextoComNumeros: React.FC<{ texto: string }> = ({ texto }) => (
  <>
    {texto.split(NUMERO).map((parte, i) =>
      i % 2 === 1 ? (
        <span key={i} className="tabular-nums" style={{ fontFamily: MONO, color: T.branco }}>
          {parte}
        </span>
      ) : (
        <React.Fragment key={i}>{parte}</React.Fragment>
      ),
    )}
  </>
);

const VISIVEIS_LEITURA = 3;

export const Leitura: React.FC<{ linhas: string[]; titulo?: string }> = ({
  linhas,
  titulo = "Leitura dos números",
}) => {
  const [tudo, setTudo] = useState(false);
  const sobra = Math.max(0, linhas.length - VISIVEIS_LEITURA);
  const mostradas = tudo ? linhas : linhas.slice(0, VISIVEIS_LEITURA);
  return (
    <section
      className="rounded-xl border flex flex-col min-h-0 w-full"
      style={{ background: T.card, borderColor: T.borda }}
    >
      <header className="shrink-0 px-4 pt-2.5 pb-1.5">
        <h3 className="text-[13px] font-semibold tracking-[0.02em]" style={{ color: T.textoFraco }}>
          {titulo}
        </h3>
      </header>
      <ul className="flex-1 min-h-0 overflow-auto px-4 pb-2 space-y-1.5">
        {mostradas.map((l) => (
          <li key={l} className="flex gap-2.5 text-[14px] leading-snug" style={{ color: T.texto }}>
            <span
              className="mt-[7px] w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: T.terracotta }}
            />
            <span>
              <TextoComNumeros texto={l} />
            </span>
          </li>
        ))}
      </ul>
      {sobra > 0 && (
        <button
          type="button"
          onClick={() => setTudo((a) => !a)}
          aria-expanded={tudo}
          className="mx-4 mb-2.5 inline-flex h-6 cursor-pointer items-center gap-1 self-start text-[13px] font-semibold"
          style={{ color: T.terracottaClaro }}
        >
          <ChevronDown size={13} style={{ transform: tudo ? "rotate(180deg)" : undefined }} />
          {tudo ? "Ver menos" : `Ver mais (${sobra})`}
        </button>
      )}
    </section>
  );
};

/** "Fonte" discreta: a linha técnica (consulta, filtros) só aparece quando o usuário pede. */
export const FonteRecolhida: React.FC<{ texto: string }> = ({ texto }) => {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  return (
    <footer
      className="shrink-0 border-t px-3.5 py-0.5 text-[13px] leading-snug"
      style={{ borderColor: T.borda, color: T.textoFraco }}
      data-exclude-from-export="true"
    >
      <button
        type="button"
        onClick={() => setAberta((a) => !a)}
        aria-expanded={aberta}
        aria-controls={id}
        title="De onde vêm estes números"
        className="inline-flex h-6 cursor-pointer items-center gap-1"
        style={{ color: T.textoFraco }}
      >
        <ChevronDown size={13} style={{ transform: aberta ? "rotate(180deg)" : undefined }} />
        Fonte
      </button>
      <p id={id} hidden={!aberta} className="pb-1 break-words" style={{ color: T.texto }}>
        {aberta ? texto : null}
      </p>
    </footer>
  );
};

/* ─────────────────────────── Avisos da resposta ───────────────────────── */

export const Linha: React.FC<LinhaDeAviso> = ({ tipo, texto }) => (
  <li className="flex min-w-0 items-start gap-2 text-[13px] leading-snug">
    {tipo === "entendi" ? (
      <CircleCheck size={13} style={{ color: T.azulClaro, marginTop: 3, flexShrink: 0 }} />
    ) : tipo === "duvida" ? (
      <CircleHelp size={13} style={{ color: T.ambarClaro, marginTop: 3, flexShrink: 0 }} />
    ) : (
      <TriangleAlert size={13} style={{ color: T.ambarClaro, marginTop: 3, flexShrink: 0 }} />
    )}
    <span style={{ color: T.texto }}>{texto}</span>
  </li>
);

/** Indicador discreto do cabeçalho (ícone + contagem) que abre o popover de metodologia e legendas. Esc fecha e devolve o foco. */
export const AvisosPopover: React.FC<{ linhas: LinhaDeAviso[] }> = ({ linhas }) => {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    painel.current?.focus();
    const fora = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAberto(false);
      botao.current?.focus();
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  useEffect(() => {
    if (linhas.length === 0) setAberto(false);
  }, [linhas.length]);

  if (linhas.length === 0) return null;

  return (
    <div ref={raiz} className="relative shrink-0">
      <button
        ref={botao}
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-haspopup="dialog"
        aria-controls="popover-avisos"
        aria-label={`Metodologia e avisos: ${linhas.length}`}
        title="Metodologia e legendas de corte"
        className="hover:bg-[color:var(--bi-card-active)] flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 transition-colors"
        style={{ color: aberto ? T.branco : T.texto, background: aberto ? T.cardAtivo : undefined }}
      >
        <Info size={16} />
        <span className="text-[13px] tabular-nums" style={{ fontFamily: MONO }}>
          {linhas.length}
        </span>
      </button>

      {aberto && (
        <div
          ref={painel}
          id="popover-avisos"
          role="dialog"
          aria-label="Metodologia e avisos"
          tabIndex={-1}
          className="absolute top-10 right-0 z-40 max-h-[320px] w-[400px] max-w-[88vw] overflow-y-auto rounded-lg border p-3 shadow-2xl outline-none"
          style={{ background: T.cardAtivo, borderColor: T.borda }}
        >
          <ul className="space-y-1.5">
            {linhas.map((l) => (
              <Linha key={`${l.tipo}-${l.texto}`} {...l} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────── Fontes e gerência ────────────────────────── */

const FONTES: {
  chave: keyof Resposta["uses"];
  rotulo: string;
  cor: string;
  icone: typeof Database;
}[] = [
  { chave: "sistema", rotulo: "Sistema", cor: T.verdeClaro, icone: Database },
  { chave: "externa", rotulo: "Externa", cor: T.terracottaClaro, icone: Globe },
  { chave: "inferencia", rotulo: "Inferência", cor: T.violeta, icone: Sparkles },
];

/** Chips de fonte: acesos quando a resposta usou, esmaecidos quando não. */
export const Fontes: React.FC<{ uses: Resposta["uses"] }> = ({ uses }) => (
  <div className="flex items-center gap-1.5">
    {FONTES.map((f) => {
      const ativo = uses[f.chave];
      const Icone = f.icone;
      return (
        <span
          key={f.chave}
          className="inline-flex items-center gap-1 h-5 px-1.5 rounded text-[13px] font-medium"
          style={{
            color: ativo ? f.cor : T.serieAnterior,
            opacity: ativo ? 0.85 : 0.6,
          }}
          title={ativo ? `Fonte usada: ${f.rotulo}` : `Fonte não usada: ${f.rotulo}`}
        >
          <Icone size={12} />
          {f.rotulo}
        </span>
      );
    })}
  </div>
);

/** Gerência: PNG e PDF do cartão principal (usa `utils/exportInsight`, carregado sob demanda). */
export const Gerencia: React.FC<{
  ocupado: "png" | "pdf" | null;
  aviso: string | null;
  onExportar: (tipo: "png" | "pdf") => void;
}> = ({ ocupado, aviso, onExportar }) => (
  <div className="flex items-center gap-1" data-exclude-from-export="true">
    <span
      className="text-[13px]"
      style={{ color: aviso ? T.verdeClaro : T.textoFraco }}
      role="status"
    >
      {aviso ?? "Gerência:"}
    </span>
    {[
      {
        tipo: "png" as const,
        rotulo: "PNG",
        icone: FileImage,
        dica: "Imagem do cartão (alta resolução)",
      },
      {
        tipo: "pdf" as const,
        rotulo: "PDF",
        icone: Download,
        dica: "Relatório executivo A4 para a gerência",
      },
    ].map((b) => {
      const Icone = b.icone;
      return (
        <button
          key={b.tipo}
          type="button"
          disabled={!!ocupado}
          onClick={() => onExportar(b.tipo)}
          className="hover:bg-[color:var(--bi-card-active)] inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[13px] transition-colors disabled:cursor-wait disabled:opacity-60"
          style={{ borderColor: T.borda, color: T.texto }}
          title={b.dica}
          aria-label={`Exportar ${b.rotulo}`}
        >
          {ocupado === b.tipo ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <Icone size={12} />
          )}
          {b.rotulo}
        </button>
      );
    })}
  </div>
);

/* ─────────────────────────── Selo de confiança ────────────────────────── */

const CONF: Record<
  Confianca,
  { rotulo: string; cor: string; barras: number; icone: typeof CircleCheck }
> = {
  alta: { rotulo: "Confiança alta", cor: T.verdeClaro, barras: 3, icone: CircleCheck },
  média: { rotulo: "Confiança média", cor: T.ambarClaro, barras: 2, icone: CircleHelp },
  baixa: { rotulo: "Confiança baixa", cor: T.vermelhoClaro, barras: 1, icone: ShieldAlert },
};

/** Componente visual apenas — não existe selo "Auditado". */
export const SeloConfianca: React.FC<{ nivel: Confianca }> = ({ nivel }) => {
  const c = CONF[nivel] ?? CONF["média"];
  const Icone = c.icone;
  return (
    <span
      className="inline-flex items-center gap-1.5 h-5 px-1.5 rounded text-[13px]"
      style={{ color: c.cor, opacity: 0.85 }}
      title={c.rotulo}
    >
      <Icone size={13} />
      <span className="font-medium">{c.rotulo}</span>
      <span className="flex items-end gap-[2px] ml-0.5">
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className="w-[3px] rounded-sm"
            style={{
              height: 3 + i * 3,
              background: i <= c.barras ? c.cor : mix(T.serieAnterior, 55),
            }}
          />
        ))}
      </span>
    </span>
  );
};

/* ─────────────────────────── Crachá de camada ─────────────────────────── */

const CAMADA: Record<Camada, { cor: string }> = {
  FATO: { cor: T.azulClaro },
  ESPECIALISTA: { cor: T.terracottaClaro },
  BATEDOR: { cor: T.ambarClaro },
  ESCALA: { cor: T.verdeClaro },
};

export const CrachaCamada: React.FC<{ camada: Camada }> = ({ camada }) => {
  const c = CAMADA[camada] ?? CAMADA.FATO;
  return (
    <span
      className="inline-flex items-center h-5 px-1.5 rounded text-[13px] font-medium uppercase tracking-[0.04em]"
      style={{ color: c.cor, opacity: 0.85 }}
      title={`Camada ${camada}`}
    >
      {camada}
    </span>
  );
};
