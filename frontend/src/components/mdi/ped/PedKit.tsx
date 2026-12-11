import * as React from "react";
import { AlertTriangle, CheckCircle2, FileClock, XCircle } from "lucide-react";
import "./ped-raiz.css";

/* ============================================================
   PedKit — blocos visuais da identidade do Pedido (F8 etapa 1; aditivos).
   SÓ PELE: estrutura e estados. Nenhum componente calcula preço, desconto ou total: todo valor chega do chamador já
   formatado (o servidor calcula; a tela só mostra). Estilo em ped-raiz.css (tokens --ped-* escopados em `.ped-raiz`).
   Todo componente precisa estar DENTRO de um <PedRaiz>.
   ============================================================ */

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** Escopo da identidade. Envolve a janela inteira do pedido. */
export function PedRaiz({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cx("ped-raiz", className)}>
      {children}
    </div>
  );
}

/** Casca da janela: topo + (faixa) + corpo, ocupando a altura da janela MDI. */
export function PedJanela({ children }: { children: React.ReactNode }) {
  return <div className="ped-janela">{children}</div>;
}

/** Título com a palavra-chave em itálico serifado: `"Pedido *novo*"`. Números nunca entram na serifa. */
export function PedTitulo({ texto }: { texto: string }) {
  const partes = texto.split("*");
  return (
    <h1 className="ped-titulo">{partes.map((p, i) => (i % 2 === 1 ? <b key={i}>{p}</b> : p))}</h1>
  );
}

/** Barra de topo: título, identificação do pedido e ações à direita. */
export function PedTopo({
  titulo,
  numero,
  selo,
  children,
}: {
  titulo: string;
  numero?: string;
  selo?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="ped-topo">
      <PedTitulo texto={titulo} />
      {numero && <span className="ped-topo__numero">{numero}</span>}
      {selo}
      <div className="ped-topo__acoes">{children}</div>
    </div>
  );
}

export function PedPill({
  cheia,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { cheia?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx("ped-pill", cheia && "ped-pill--cheia", className)}
    >
      {children}
    </button>
  );
}

export function PedRotulo({ children }: { children: React.ReactNode }) {
  return <span className="ped-rotulo">{children}</span>;
}

/** Selo de estado (cor é complemento: o texto diz o mesmo). */
export function PedSelo({ tom, children }: { tom?: "ok" | "aviso"; children: React.ReactNode }) {
  return <span className={cx("ped-selo", tom && `ped-selo--${tom}`)}>{children}</span>;
}

/** Marca de DADO DE EXEMPLO: a prévia nunca pode parecer pedido real. */
export function PedFicticio({ children = "Dado fictício" }: { children?: React.ReactNode }) {
  return (
    <span className="ped-ficticio" role="note">
      {children}
    </span>
  );
}

export type PedFaixaTom = "neutro" | "ok" | "aviso" | "risco";

const ICONE_FAIXA = {
  neutro: FileClock,
  ok: CheckCircle2,
  aviso: AlertTriangle,
  risco: XCircle,
} as const;

/** Faixa de aviso / estado do rascunho (uma linha). Estados: salvo (ok), salvando (neutro), recuperável/conflito (aviso), erro (risco). */
export function PedFaixa({
  tom = "neutro",
  vivo,
  children,
  acoes,
  role,
}: {
  tom?: PedFaixaTom;
  /** ponto pulsante (gravando) */
  vivo?: boolean;
  children: React.ReactNode;
  acoes?: React.ReactNode;
  role?: "status" | "alert";
}) {
  const Icone = ICONE_FAIXA[tom];
  return (
    <div
      className={cx("ped-faixa", tom !== "neutro" && `ped-faixa--${tom}`)}
      role={role ?? (tom === "risco" || tom === "aviso" ? "alert" : "status")}
    >
      {vivo ? (
        <span className="ped-ponto ped-ponto--vivo" aria-hidden />
      ) : (
        <Icone className="ped-faixa__icone h-4 w-4" aria-hidden />
      )}
      <span>{children}</span>
      {acoes && <div className="ped-faixa__acoes">{acoes}</div>}
    </div>
  );
}

export interface PedNavItem {
  id: string;
  rotulo: string;
}

/** Navegação numerada por seções (padrão da casa: seções navegáveis, não abas). */
export function PedNav({
  itens,
  ativo,
  onIr,
}: {
  itens: PedNavItem[];
  ativo: string;
  onIr: (id: string) => void;
}) {
  return (
    <nav className="ped-nav" aria-label="Seções do pedido">
      {itens.map((it, i) => (
        <button
          key={it.id}
          type="button"
          className="ped-nav__item"
          aria-current={it.id === ativo ? "true" : undefined}
          onClick={() => onIr(it.id)}
        >
          <span className="ped-nav__n">{i + 1}</span>
          <span>{it.rotulo}</span>
        </button>
      ))}
    </nav>
  );
}

/** Seção com cabeçalho DESTACADO (nunca se confunde com o fundo). `cresce` = ocupa o que sobra da altura (grade). */
export const PedSecao = React.forwardRef<
  HTMLElement,
  {
    id: string;
    titulo: string;
    dica?: React.ReactNode;
    cresce?: boolean;
    semCorpo?: boolean;
    /** deixa a lista de uma busca sair da seção (overflow visível); o cabeçalho segue arredondado */
    solta?: boolean;
    /** superfície da seção: claro (documento), teal (ajuste) ou escuro (grade). Padrão escuro. */
    tom?: "claro" | "teal" | "escuro";
    children: React.ReactNode;
  }
>(function PedSecao({ id, titulo, dica, cresce, semCorpo, solta, tom = "escuro", children }, ref) {
  return (
    <section
      ref={ref}
      id={id}
      className={cx(
        "ped-secao",
        `ped-secao--${tom}`,
        cresce && "ped-secao--cresce",
        solta && "ped-secao--solta",
      )}
      aria-labelledby={`${id}-t`}
    >
      <div className="ped-secao__cab">
        <h2 id={`${id}-t`}>{titulo}</h2>
        {dica && <span className="ped-secao__dica">{dica}</span>}
      </div>
      {semCorpo ? children : <div className="ped-secao__corpo">{children}</div>}
    </section>
  );
});

/** Parte do pedido (cliente / indústria): rótulo + nome reduzido + linha de apoio (CNPJ mascarado, cidade/UF). */
export function PedParte({
  rotulo,
  nome,
  children,
}: {
  rotulo: string;
  nome: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="ped-parte">
      <PedRotulo>{rotulo}</PedRotulo>
      <div className="ped-parte__nome" title={nome}>
        {nome}
      </div>
      {children && <div className="ped-parte__sub">{children}</div>}
    </div>
  );
}

/** Campo rotulado. `sufixo` ("%") é só visual. Sem `onMudar` é a prévia (valor inicial fixo); com `onMudar` é CONTROLADO:
 *  `valor` é o texto exibido e `mascara` (ex.: maskPercentBR) roda a cada tecla. A máscara é só digitação; nada calcula. */
export function PedCampo({
  rotulo,
  valor,
  sufixo,
  numerico,
  somenteLeitura,
  aria,
  onMudar,
  mascara,
  placeholder,
  invalido,
  maxLength,
  tipo,
  min,
  max,
  inputRef,
  onKeyDown,
  onBlur,
}: {
  rotulo: string;
  valor: string;
  sufixo?: string;
  numerico?: boolean;
  somenteLeitura?: boolean;
  aria?: string;
  onMudar?: (v: string) => void;
  mascara?: (v: string) => string;
  placeholder?: string;
  invalido?: boolean;
  maxLength?: number;
  /** `type` do input (ex.: "date"); só forma, a faixa válida é do servidor */
  tipo?: string;
  min?: string;
  max?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
}) {
  const id = React.useId();
  const controlado = onMudar !== undefined;
  return (
    <div className="ped-campo">
      <label className="ped-campo__rot" htmlFor={id}>
        {rotulo}
      </label>
      <div className="ped-campo__caixa">
        <input
          id={id}
          ref={inputRef}
          className={cx("ped-campo__in", (numerico || sufixo) && "ped-campo__in--num")}
          {...(controlado ? { value: valor } : { defaultValue: valor })}
          onChange={
            controlado
              ? (e) => onMudar(mascara ? mascara(e.target.value) : e.target.value)
              : undefined
          }
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          readOnly={somenteLeitura}
          aria-label={aria}
          aria-invalid={invalido || undefined}
          placeholder={placeholder}
          maxLength={maxLength}
          type={tipo}
          min={min}
          max={max}
          inputMode={numerico || sufixo ? "decimal" : undefined}
          autoComplete="off"
        />
        {sufixo && <span className="ped-campo__sufixo">{sufixo}</span>}
      </div>
    </div>
  );
}

/** Seletor rotulado (tabela de preços, frete…). Controlado. */
export function PedSelect({
  rotulo,
  valor,
  opcoes,
  onMudar,
  desabilitado,
  aria,
}: {
  rotulo: string;
  valor: string;
  opcoes: { value: string; label: string }[];
  onMudar: (v: string) => void;
  desabilitado?: boolean;
  aria?: string;
}) {
  const id = React.useId();
  return (
    <div className="ped-campo">
      <label className="ped-campo__rot" htmlFor={id}>
        {rotulo}
      </label>
      <div className="ped-campo__caixa">
        <select
          id={id}
          className="ped-campo__in ped-campo__in--sel"
          value={valor}
          disabled={desabilitado}
          aria-label={aria}
          onChange={(e) => onMudar(e.target.value)}
        >
          {opcoes.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export interface PedOpcaoBusca {
  chave: string;
  /** o que identifica (nome reduzido / CÓDIGO do produto) */
  principal: string;
  /** apoio (CNPJ mascarado, cidade/UF, nome do produto) */
  apoio?: string;
}

/** Busca com lista (cliente, indústria, produto). Só desenha e emite eventos: quem busca é o chamador. Teclado: ↓ ↑ Enter Esc. */
export function PedBusca({
  rotulo,
  texto,
  opcoes,
  onTexto,
  onEscolher,
  placeholder,
  carregando,
  desabilitado,
  aria,
  inputRef,
  onEnterSemLista,
}: {
  rotulo: string;
  texto: string;
  opcoes: PedOpcaoBusca[];
  onTexto: (t: string) => void;
  onEscolher: (o: PedOpcaoBusca) => void;
  placeholder?: string;
  carregando?: boolean;
  desabilitado?: boolean;
  aria?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Enter com a lista fechada (ex.: pular para a quantidade) */
  onEnterSemLista?: () => void;
}) {
  const id = React.useId();
  const [aberta, setAberta] = React.useState(false);
  const [i, setI] = React.useState(0);
  const lista = aberta && opcoes.length > 0;
  React.useEffect(() => setI(0), [opcoes]);
  return (
    <div className="ped-campo ped-busca">
      <label className="ped-campo__rot" htmlFor={id}>
        {rotulo}
      </label>
      <div className="ped-campo__caixa">
        <input
          id={id}
          ref={inputRef}
          className="ped-campo__in"
          role="combobox"
          aria-expanded={lista}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          aria-label={aria}
          value={texto}
          placeholder={placeholder}
          disabled={desabilitado}
          autoComplete="off"
          onChange={(e) => {
            onTexto(e.target.value);
            setAberta(true);
          }}
          onFocus={() => setAberta(true)}
          onBlur={() => window.setTimeout(() => setAberta(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && opcoes.length) {
              e.preventDefault();
              setAberta(true);
              setI((x) => Math.min(x + 1, opcoes.length - 1));
            } else if (e.key === "ArrowUp" && opcoes.length) {
              e.preventDefault();
              setI((x) => Math.max(x - 1, 0));
            } else if (e.key === "Enter") {
              if (lista) {
                e.preventDefault();
                onEscolher(opcoes[i]!);
                setAberta(false);
              } else if (onEnterSemLista) {
                e.preventDefault();
                onEnterSemLista();
              }
            } else if (e.key === "Escape" && aberta) {
              e.stopPropagation();
              setAberta(false);
            }
          }}
        />
        {carregando && <span className="ped-busca__carga" aria-hidden />}
      </div>
      {lista && (
        <ul id={`${id}-lista`} className="ped-busca__lista" role="listbox">
          {opcoes.map((o, k) => (
            <li
              key={o.chave}
              role="option"
              aria-selected={k === i}
              className="ped-busca__opcao"
              onMouseDown={(e) => {
                e.preventDefault();
                onEscolher(o);
                setAberta(false);
              }}
              onMouseEnter={() => setI(k)}
            >
              <span className="ped-busca__principal">{o.principal}</span>
              {o.apoio && <span className="ped-busca__apoio">{o.apoio}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Grade de campos com N colunas. */
export function PedCampos({
  colunas = 4,
  children,
}: {
  colunas?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="ped-campos" style={{ ["--ped-colunas" as string]: colunas }}>
      {children}
    </div>
  );
}

/** Cascata D1..D9 numa linha só e, logo abaixo, %ADD e %Especial em linha própria rotulada (D-10.c). Os valores chegam
 *  prontos (a cascata é do servidor). Com `onMudar*` os campos são controlados (digitação mascarada). */
export function PedDescontos({
  valores,
  adicional,
  especial,
  onMudar,
  onMudarAdicional,
  onMudarEspecial,
  mascara,
}: {
  valores: string[];
  adicional: string;
  especial: string;
  onMudar?: (indice: number, v: string) => void;
  onMudarAdicional?: (v: string) => void;
  onMudarEspecial?: (v: string) => void;
  mascara?: (v: string) => string;
}) {
  return (
    <div className="ped-descontos-bloco">
      <div className="ped-descontos" role="group" aria-label="Cascata de descontos D1 a D9">
        {valores.map((v, i) => (
          <PedCampo
            key={i}
            rotulo={`D${i + 1}`}
            valor={v}
            sufixo="%"
            aria={`Desconto ${i + 1}`}
            onMudar={onMudar ? (x) => onMudar(i, x) : undefined}
            mascara={mascara}
          />
        ))}
      </div>
      <div
        className="ped-descontos ped-descontos--extras"
        role="group"
        aria-label="Descontos adicionais"
      >
        <PedCampo
          rotulo="%ADD"
          valor={adicional}
          sufixo="%"
          aria="Desconto adicional %ADD"
          onMudar={onMudarAdicional}
          mascara={mascara}
        />
        <PedCampo
          rotulo="%Especial"
          valor={especial}
          sufixo="%"
          aria="Desconto %Especial"
          onMudar={onMudarEspecial}
          mascara={mascara}
        />
      </div>
    </div>
  );
}

/** Moldura da grade de itens: o conteúdo é uma `DbGrid` com `headerClassName="ped-grade__cab"` e `footerClassName="ped-grade__rod"`. */
export function PedGrade({ children }: { children: React.ReactNode }) {
  return <div className="ped-grade">{children}</div>;
}

/** Rodapé de totais. Cada total chega formatado do servidor; o destaque é o líquido do pedido. */
export function PedTotais({
  itens,
}: {
  itens: { rotulo: string; valor: string; destaque?: boolean }[];
}) {
  return (
    <div className="ped-totais" role="group" aria-label="Totais do pedido">
      {itens.map((t) => (
        <div key={t.rotulo} className={cx("ped-total", t.destaque && "ped-total--destaque")}>
          <span className="ped-total__rot">{t.rotulo}</span>
          <span className="ped-total__valor">{t.valor}</span>
        </div>
      ))}
    </div>
  );
}
