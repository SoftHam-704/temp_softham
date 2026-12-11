import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, MessageCircle } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
/* F10: o Fechamento veste o DS do Financeiro — o kit dele (e o fin-raiz.css) vem ANTES da pele do documento */
import { FinCruz, FinHero } from "../fin/FinKit";
import { useAbasQueCabem } from "@/lib/abasQueCabem";
import "./fech-raiz.css";
import { comCodigo, linksDoContato } from "./fechFormato";
import type { ClienteRef, ContatoRef, SinalDoFechamento, Trecho } from "@/lib/fechamentoDocumento";

/* ============================================================
   FechKit — componentes base da identidade do Fechamento do mês (aditivos, só pele).
   F10 (29/11/2026): uma camada FINA sobre o FinKit do Financeiro — a raiz é `.fin-raiz.fech-raiz`, o topo é o
   `FinHero compacto`, o botão é a pílula `fin-btn`, o micro-rótulo é o `fin-rotulo`, a grade é a `fin-grade`. Estilo em
   fech-raiz.css (os `--fech-*` só apontam para `--fin-*`); docs/TEMA-FECHAMENTO.md e docs/TEMA-FINANCEIRO.md.
   Todo componente precisa estar DENTRO de um <FechRaiz>. Nenhum faz conta nem busca dado.
   ============================================================ */

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** Escopo da identidade (a raiz do Financeiro + a do documento). `janela` = ocupa a janela MDI (coluna flexível, e é o
 *  contêiner `fech` das consultas de largura); `papel` = o papel do Financeiro (`fin-papel`).
 *  F9c: aceita `ref` (a janela mede a própria caixa para reservar a área do chip da barra de tarefas). */
export const FechRaiz = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { janela?: boolean; papel?: boolean }
>(function FechRaiz({ janela, papel, className, children, ...rest }, ref) {
  return (
    <div
      {...rest}
      ref={ref}
      className={cx(
        "fin-raiz fech-raiz",
        janela && "fech-janela",
        papel && "fin-papel fech-papel",
        className,
      )}
    >
      {children}
    </div>
  );
});

/** Um parágrafo em trechos (texto + negrito). Nunca interpreta HTML. */
export function FechTrechos({ trechos }: { trechos: Trecho[] }) {
  return (
    <>
      {trechos.map((t, i) => (t.forte ? <b key={i}>{t.texto}</b> : <span key={i}>{t.texto}</span>))}
    </>
  );
}

/** Topo = o `FinHero compacto` do Financeiro: título em caixa alta (Satoshi; dígitos em Inter) com a empresa como
 *  palavra-chave em névoa + subtítulo; ações à direita (descem para baixo do título numa janela estreita). */
export function FechTopo({
  titulo,
  empresa,
  subtitulo,
  selo,
  children,
}: {
  titulo: string;
  empresa?: string | null;
  subtitulo: string;
  selo?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <FinHero compacto className="fech-topo">
      <div className="fech-topo__linha">
        <div className="fech-topo__texto">
          <h1 className="fech-topo__titulo">
            {titulo}
            {empresa && <span className="fech-topo__empresa"> — {empresa}</span>}
          </h1>
          <div className="fech-topo__sub">
            <FinCruz tipo="traco" />
            <span>{subtitulo}</span>
          </div>
        </div>
        {selo}
        {children && <div className="fech-topo__acoes">{children}</div>}
      </div>
    </FinHero>
  );
}

/** Pílula de ação = o `fin-btn` do Financeiro. `chassi` = no cabeçalho (mantido por compatibilidade: a pílula já é a
 *  do cabeçalho); `tom` = a principal da linha (a pílula CHEIA, `fin-btn--cheio`) ou a alternância ligada; `compacto` =
 *  dentro da linha da grade (o mesmo alvo de 32px, menos respiro). */
export const FechBotao = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    chassi?: boolean;
    tom?: "principal" | "ligado";
    compacto?: boolean;
  }
>(function FechBotao({ chassi, tom, compacto, className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      {...rest}
      className={cx(
        "fin-btn fech-botao",
        chassi && "fech-botao--chassi",
        tom === "principal" && "fin-btn--cheio",
        tom && `fech-botao--${tom}`,
        compacto && "fech-botao--compacto",
        className,
      )}
    >
      {children}
    </button>
  );
});

export interface AbaDoFechamento<K extends string> {
  id: K;
  rotulo: string;
  /** "1", "2b"… — o número da lista, em chip */
  numero?: string;
  /** quantas linhas a lista tem (contagem do servidor, só exibida) */
  conta?: number | null;
}

/** O miolo de uma aba (número da lista, rótulo, contagem) — o mesmo na barra, na medida e no menu «Mais». */
function MioloDaAba<K extends string>({ a }: { a: AbaDoFechamento<K> }) {
  return (
    <>
      {a.numero && <span className="fech-aba__num">{a.numero}</span>}
      {a.rotulo}
      {a.conta != null && <span className="fech-aba__conta">{a.conta}</span>}
    </>
  );
}

/** A barra de links do documento, como abas acessíveis (setas, Home/End). Uma seção por vez: a grade ganha a altura.
 *  F10: numa janela estreita as abas que não cabem vão para o menu «Mais» (a aberta fica sempre na barra; as setas
 *  continuam percorrendo TODAS). As larguras vêm de cópias invisíveis das abas, remedidas quando a barra muda de tamanho. */
export function FechAbas<K extends string>({
  itens,
  ativo,
  onIr,
  prefixo,
  rotulo = "Seções do plano",
}: {
  itens: AbaDoFechamento<K>[];
  ativo: K;
  onIr: (id: K) => void;
  /** prefixo dos ids (aba/painel) — único por janela */
  prefixo: string;
  rotulo?: string;
}) {
  const refs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const faixa = React.useRef<HTMLDivElement>(null);
  const medida = React.useRef<HTMLDivElement>(null);
  /** a aba que o teclado escolheu: recebe o foco depois de entrar na barra */
  const focoPendente = React.useRef<string | null>(null);
  const aberta = itens.findIndex((a) => a.id === ativo);
  const visiveis = useAbasQueCabem(faixa, medida, itens.length, aberta);

  React.useLayoutEffect(() => {
    const id = focoPendente.current;
    if (id && refs.current[id]) {
      refs.current[id]?.focus();
      focoPendente.current = null;
    }
  });

  const teclas = (e: React.KeyboardEvent) => {
    const i = aberta;
    const ult = itens.length - 1;
    const alvo =
      e.key === "ArrowRight"
        ? i === ult
          ? 0
          : i + 1
        : e.key === "ArrowLeft"
          ? i === 0
            ? ult
            : i - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? ult
              : -1;
    if (alvo < 0) return;
    e.preventDefault();
    const id = itens[alvo].id;
    focoPendente.current = id;
    onIr(id);
    refs.current[id]?.focus();
  };
  const naBarra = visiveis.filter((i) => i < itens.length).map((i) => itens[i]);
  const noMais = itens.filter((_, i) => !visiveis.includes(i));
  return (
    <div className="fech-abas-faixa" ref={faixa} data-abas={itens.map((a) => a.id).join(",")}>
      <div className="fech-abas" role="tablist" aria-label={rotulo}>
        {naBarra.map((a) => {
          const sel = a.id === ativo;
          return (
            <button
              key={a.id}
              ref={(el) => {
                refs.current[a.id] = el;
              }}
              type="button"
              role="tab"
              id={`${prefixo}-aba-${a.id}`}
              aria-controls={`${prefixo}-painel-${a.id}`}
              aria-selected={sel}
              tabIndex={sel ? 0 : -1}
              className="fech-aba"
              onClick={() => onIr(a.id)}
              onKeyDown={teclas}
            >
              <MioloDaAba a={a} />
            </button>
          );
        })}
      </div>
      {noMais.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="fin-btn fech-botao fech-botao--compacto fech-abas__mais"
              data-abas-mais
              aria-label={`Mais seções do plano (${noMais.length})`}
            >
              Mais <span className="fech-abas__mais-n">{noMais.length}</span>
              <ChevronDown className="h-4 w-4" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="z-[100000] max-h-80 min-w-[240px] overflow-y-auto text-[13px]"
          >
            {noMais.map((a) => (
              <DropdownMenuItem
                key={a.id}
                data-aba-mais={a.id}
                className="gap-2 py-2 text-[13px] focus:bg-iris/15 focus:text-foreground"
                onSelect={() => onIr(a.id)}
              >
                {a.numero && (
                  <span className="min-w-[22px] rounded bg-white/10 px-1 text-center text-[12px] font-semibold tabular-nums">
                    {a.numero}
                  </span>
                )}
                {a.rotulo}
                {a.conta != null && (
                  <span className="ml-auto pl-3 text-[12px] tabular-nums text-muted-foreground">
                    {a.conta}
                  </span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {/* as cópias que MEDEM cada aba e o «Mais» (invisíveis, sem papel de aba, fora do foco e do leitor de tela) */}
      <div className="fech-abas__medida" ref={medida} aria-hidden>
        {itens.map((a) => (
          <span key={a.id} className="fech-aba">
            <MioloDaAba a={a} />
          </span>
        ))}
        <span className="fin-btn fech-botao fech-botao--compacto">
          Mais <span className="fech-abas__mais-n">{itens.length}</span>
          <ChevronDown className="h-4 w-4" aria-hidden />
        </span>
      </div>
    </div>
  );
}

/** Painel de uma aba. `grade` = a cabeça em cima e a grade com o resto da altura. */
export function FechPainel({
  prefixo,
  id,
  grade,
  children,
}: {
  prefixo: string;
  id: string;
  grade?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      role="tabpanel"
      id={`${prefixo}-painel-${id}`}
      aria-labelledby={`${prefixo}-aba-${id}`}
      className={cx("fech-painel", grade && "fech-painel--grade")}
    >
      {children}
    </section>
  );
}

/** Micro-rótulo em caixa alta (12px) = o `fin-rotulo` do Financeiro. */
export function FechRotulo({
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...rest} className={cx("fin-rotulo fech-rotulo", className)}>
      {children}
    </span>
  );
}

/** Selo com texto; o tom é sinal (ok/aviso/risco), nunca a única informação. */
export function FechSelo({
  tom = "neutro",
  children,
  title,
}: {
  tom?: SinalDoFechamento;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <span className={cx("fech-selo", tom !== "neutro" && `fech-selo--${tom}`)} title={title}>
      {children}
    </span>
  );
}

/** Cliente com o código ao lado (o código identifica; nome repete). Loja de rede: a rede antes, em tinta mais clara. */
export function FechCliente({ cliente }: { cliente: ClienteRef }) {
  const titulo = comCodigo(cliente.nome, cliente.codigo);
  return (
    <span title={cliente.rede ? `${cliente.rede} — ${titulo}` : titulo}>
      {cliente.rede && <span className="fech-cliente__rede">{cliente.rede} · </span>}
      {cliente.nome} <span className="fech-cliente__cod">({cliente.codigo})</span>
    </span>
  );
}

/** Telefone clicável: o número liga (`tel:` só com dígitos); o ícone abre o WhatsApp (`wa.me` só com dígitos). */
export function FechTelefone({ contato, cliente }: { contato: ContatoRef; cliente?: ClienteRef }) {
  const l = linksDoContato(contato);
  if (!l) return <span className="fech-fone__cru">—</span>;
  const quem = cliente ? ` ${cliente.nome}` : "";
  return (
    <span className="fech-fone">
      {l.ligar ? (
        <a href={l.ligar} aria-label={`Ligar para${quem} ${l.texto}`}>
          {l.texto}
        </a>
      ) : (
        <span className="fech-fone__cru">{l.texto}</span>
      )}
      {l.whatsapp && (
        <a
          href={l.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="fech-fone__whats"
          aria-label={`WhatsApp de${quem || " cliente"}`}
          title="Abrir no WhatsApp"
        >
          <MessageCircle className="h-4 w-4" aria-hidden />
        </a>
      )}
    </span>
  );
}

/** Seletor segmentado (ex.: Por rede | Por loja). */
export function FechSegmento<K extends string>({
  opcoes,
  valor,
  onMudar,
  rotulo,
}: {
  opcoes: { id: K; rotulo: string }[];
  valor: K;
  onMudar: (id: K) => void;
  rotulo: string;
}) {
  return (
    <div className="fech-segmento" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === valor}
          onClick={() => onMudar(o.id)}
        >
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

/** Moldura da grade de trabalho (a DbGrid vai dentro), com a pele da grade do Financeiro (`fin-grade`). `teto` =
 *  tabela curta, com altura máxima. */
export function FechGrade({
  teto,
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { teto?: boolean }) {
  return (
    <div {...rest} className={cx("fin-grade fech-grade", teto && "fech-grade--teto", className)}>
      {children}
    </div>
  );
}

/** A folha de papel (portal em <body>; o gancho que a liga: `useImpressaoDoFechamento`) — o PAPEL do Financeiro
 *  (`.fin-raiz.fin-papel`, como o FinImpressao). `children` = o documento em sequência (`DocumentoImpresso`). */
export function FechFolha({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fin-raiz fin-papel fech-raiz fech-papel fech-impressao fin-impressao"
      data-fech-impressao
    >
      {children}
    </div>,
    document.body,
  );
}

/** Selo de dado fictício (só prévia). */
export function FechFicticio({ children }: { children: React.ReactNode }) {
  return <span className="fech-ficticio">{children}</span>;
}
