import React, { useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import type { FaixaDoKpi } from "../../engine/types";
import { textoDoDicionario, type TextoDoDicionario } from "../../glossario";
import type { Selo } from "../filtros/selo";
import { fonteComPrefixo, type LinhaDeAviso } from "../mapeamento";
import { MONO, T, mix } from "../tokens";
import { Linha, TextoComNumeros } from "./blocos";

/** O que o ⓘ de um cartão explica: tudo que antes ficava escrito em cima, embaixo ou em faixa. */
export interface ExplicacaoDoCartao {
  /** Frases de apoio (base, período, "contra R$ …", fórmula): o texto que o cartão compacto deixa de mostrar. */
  apoio?: string[];
  faixa?: FaixaDoKpi;
  /** Leitura dos números (só aritmética). */
  leitura?: string[];
  /** "Fonte: …": a origem do número. */
  evidencia?: string;
  /** O que o cartão fez com o filtro global (só com filtro ativo). */
  selo?: Selo | null;
  /** Avisos que mudam o número e que SÓ este cartão tem (os que valem para a aba toda moram no selo ⚠ do rodapé). */
  avisos?: LinhaDeAviso[];
  /** Frases extras (ex.: origem de cada narrativa). */
  extras?: string[];
  /**
   * Id da entrada do dicionário dos cartões (`glossario/`): traz o texto fixo de O que mostra, Como ler, Colunas, Medidas e
   * Cuidados. Sem entrada (ou `null`), o ⓘ fica só com o que o cartão tem neste momento.
   */
  dicionarioId?: string | null;
}

const TEM_DINAMICO = (e: ExplicacaoDoCartao) =>
  !!(
    e.apoio?.length ||
    e.faixa ||
    e.leitura?.length ||
    e.evidencia ||
    e.selo ||
    e.avisos?.length ||
    e.extras?.length
  );

const normalizar = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Cada informação aparece UMA vez: a fonte e as frases dos avisos que o texto de apoio já traz (rodapé da tabela, por
 * exemplo) saem do apoio, já que têm linha própria no ⓘ.
 */
export function apoioSemRepetir(e: ExplicacaoDoCartao): string[] {
  const jaDitas: string[] = [];
  if (e.evidencia) jaDitas.push(fonteComPrefixo(e.evidencia), e.evidencia);
  for (const a of e.avisos ?? []) jaDitas.push(a.texto);
  const limpos = (e.apoio ?? []).map((p) => {
    let r = p;
    for (const d of jaDitas) if (d.trim()) r = r.split(d).join(" ");
    return r
      .replace(/^\s*Fonte:\s*/i, "")
      .replace(/\s*Fonte:\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  });
  return limpos.filter((p) => p && !/^(Fonte:)?\s*[.•·]*$/i.test(p));
}

const TEM = (e: ExplicacaoDoCartao) => TEM_DINAMICO(e) || !!textoDoDicionario(e.dicionarioId);

/** Título curto de uma seção do ⓘ. */
const TituloDeSecao: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h4
    className="mb-1 text-[12px] font-semibold tracking-wide uppercase"
    style={{ color: T.textoFraco }}
  >
    {children}
  </h4>
);

const Marcador: React.FC = () => (
  <span
    aria-hidden
    className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full"
    style={{ background: T.textoFraco }}
  />
);

const ListaComMarcador: React.FC<{ itens: string[] }> = ({ itens }) => (
  <ul className="space-y-1">
    {itens.map((t) => (
      <li key={t} className="flex gap-2">
        <Marcador />
        <span className="break-words">{t}</span>
      </li>
    ))}
  </ul>
);

/** O texto fixo do cartão, em seções: O que mostra · Como ler · Colunas · Medidas e regras · Cuidados. */
const SecoesDoDicionario: React.FC<{ d: TextoDoDicionario }> = ({ d }) => (
  <div data-info-dicionario={d.id} className="space-y-3">
    <section data-info-secao="o-que-mostra">
      <TituloDeSecao>O que mostra</TituloDeSecao>
      <p className="break-words">{d.oQueMostra}</p>
    </section>
    {d.comoLer.length > 0 && (
      <section data-info-secao="como-ler">
        <TituloDeSecao>Como ler</TituloDeSecao>
        <ListaComMarcador itens={d.comoLer} />
      </section>
    )}
    {d.colunas.length > 0 && (
      <section data-info-secao="colunas">
        <TituloDeSecao>Colunas</TituloDeSecao>
        <dl className="space-y-1.5">
          {d.colunas.map((c) => (
            <div key={c.nome}>
              <dt className="font-semibold" style={{ color: T.branco }}>
                {c.nome}
              </dt>
              <dd className="break-words">{c.significado}</dd>
            </div>
          ))}
        </dl>
      </section>
    )}
    {d.medidas.length > 0 && (
      <section data-info-secao="medidas">
        <TituloDeSecao>Medidas e regras</TituloDeSecao>
        <ListaComMarcador itens={d.medidas} />
      </section>
    )}
    {d.cuidados.length > 0 && (
      <section
        data-info-secao="cuidados"
        className="rounded-md border px-2 py-1.5"
        style={{ borderColor: mix(T.ambarClaro, 33), background: mix(T.ambarClaro, 10) }}
      >
        <TituloDeSecao>Cuidados</TituloDeSecao>
        <ListaComMarcador itens={d.cuidados} />
      </section>
    )}
  </div>
);

/**
 * O ⓘ do cartão: texto no hover, no clique e no teclado (Enter/Espaço abre, Esc fecha e devolve o foco). Com aviso próprio
 * que muda o número, o ícone ganha o ponto âmbar (⚠). Cartão sem nada a explicar não ganha ⓘ.
 */
export const InfoCartao: React.FC<{
  titulo: string;
  explicacao: ExplicacaoDoCartao;
  /** De que lado do ícone o painel se abre: `end` (padrão) para ícone à direita do cartão; `start` quando o ícone está à esquerda. */
  alinhar?: "start" | "end";
}> = ({ titulo, explicacao: e, alinhar = "end" }) => {
  const [aberto, setAberto] = useState(false);
  const [fixado, setFixado] = useState(false);
  const idDoTitulo = useId();
  const espera = useRef<number | null>(null);
  const limpar = () => {
    if (espera.current != null) window.clearTimeout(espera.current);
    espera.current = null;
  };
  useEffect(() => limpar, []);
  if (!TEM(e)) return null;

  const abrirNoHover = () => {
    limpar();
    setAberto(true);
  };
  const fecharNoHover = () => {
    limpar();
    if (!fixado) espera.current = window.setTimeout(() => setAberto(false), 140);
  };
  const temAviso = !!e.avisos?.length;
  const dicionario = textoDoDicionario(e.dicionarioId);
  const apoio = apoioSemRepetir(e);
  const dinamico = TEM_DINAMICO({ ...e, apoio });
  // "Cuidados" que o cartão já diz em aviso/apoio não se repetem
  const ditas = new Set([...apoio, ...(e.avisos ?? []).map((a) => a.texto)].map(normalizar));
  const dicionarioSemRepetir = dicionario && {
    ...dicionario,
    cuidados: dicionario.cuidados.filter((c) => !ditas.has(normalizar(c))),
  };

  return (
    <Popover
      open={aberto}
      onOpenChange={(a) => {
        setAberto(a);
        if (!a) setFixado(false);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-info-cartao
          data-com-aviso={temAviso ? "" : undefined}
          aria-label={`Sobre este número: ${titulo}${temAviso ? " (com aviso)" : ""}`}
          onClick={(ev) => {
            // clique "fixa" o que o hover abriu (não fecha na hora)
            ev.preventDefault();
            limpar();
            if (aberto && fixado) {
              setAberto(false);
              setFixado(false);
            } else {
              setAberto(true);
              setFixado(true);
            }
          }}
          onPointerEnter={abrirNoHover}
          onPointerLeave={fecharNoHover}
          className="relative flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
          style={{
            borderColor: temAviso ? mix(T.ambarClaro, 60) : T.borda,
            color: temAviso ? T.ambarClaro : T.textoFraco,
          }}
        >
          <Info size={13} aria-hidden />
          {temAviso && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full"
              style={{ background: T.ambarClaro }}
            />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align={alinhar}
        collisionPadding={8}
        onPointerEnter={abrirNoHover}
        onPointerLeave={fecharNoHover}
        onOpenAutoFocus={(ev) => {
          // aberto pelo hover não rouba o foco; pelo teclado/clique, o foco entra no painel
          if (!fixado) ev.preventDefault();
        }}
        aria-labelledby={idDoTitulo}
        className={`${dicionario ? "w-[420px]" : "w-[360px]"} max-h-[min(520px,var(--radix-popover-content-available-height,520px))] max-w-[calc(100vw-16px)] overflow-y-auto border p-3 text-[13px] leading-snug`}
        style={{ background: T.cardAtivo, borderColor: T.borda, color: T.texto }}
        data-info-conteudo
      >
        <p id={idDoTitulo} className="mb-1.5 text-[14px] font-semibold" style={{ color: T.branco }}>
          {titulo}
        </p>
        {dicionarioSemRepetir && <SecoesDoDicionario d={dicionarioSemRepetir} />}
        {dinamico && (
          <section
            data-info-agora=""
            className={dicionario ? "mt-3 border-t pt-3" : ""}
            style={dicionario ? { borderColor: T.borda } : undefined}
          >
            {dicionario && <TituloDeSecao>Situação atual</TituloDeSecao>}
            <div className="space-y-2">
              {apoio.map((t) => (
                <p key={t} className="break-words whitespace-pre-line">
                  <TextoComNumeros texto={t} />
                </p>
              ))}
              {e.faixa && (
                <p data-info-faixa={e.faixa.cor} title={e.faixa.detalhe}>
                  {e.faixa.texto}
                  {e.faixa.provisoria && (
                    <span
                      className="ml-1.5 rounded border px-1 font-semibold"
                      style={{ borderColor: T.borda, color: T.ambarClaro }}
                    >
                      provisória
                    </span>
                  )}
                  <span className="mt-0.5 block" style={{ color: T.textoFraco }}>
                    {e.faixa.detalhe}
                  </span>
                </p>
              )}
              {e.leitura && e.leitura.length > 0 && (
                <ul className="space-y-1">
                  {e.leitura.map((l) => (
                    <li key={l} className="flex gap-2">
                      <span
                        className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: T.textoFraco }}
                      />
                      <span>
                        <TextoComNumeros texto={l} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {e.extras?.map((t) => (
                <p key={t} className="break-words" style={{ color: T.textoFraco }}>
                  {t}
                </p>
              ))}
              {e.avisos && e.avisos.length > 0 && (
                <ul
                  className="space-y-1 rounded-md border px-2 py-1.5"
                  style={{ borderColor: mix(T.ambarClaro, 33), background: mix(T.ambarClaro, 10) }}
                >
                  {e.avisos.map((a) => (
                    <Linha key={`${a.tipo}-${a.texto}`} {...a} />
                  ))}
                </ul>
              )}
              {e.selo && (
                <p title={e.selo.dica} style={{ color: T.textoFraco }}>
                  {e.selo.texto}
                </p>
              )}
              {e.evidencia && (
                <p className="break-words" style={{ color: T.textoFraco }}>
                  <span style={{ fontFamily: MONO }}>Fonte: </span>
                  {fonteComPrefixo(e.evidencia)}
                </p>
              )}
            </div>
          </section>
        )}
      </PopoverContent>
    </Popover>
  );
};
