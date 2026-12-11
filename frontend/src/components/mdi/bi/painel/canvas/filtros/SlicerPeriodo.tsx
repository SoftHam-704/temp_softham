import React, { useRef, useState } from "react";
import { CalendarRange, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { monthName } from "../../engine/format";
import type { FiltroGlobal } from "../../filtros/tipos";
import { MONO, T, mix } from "../tokens";

interface Contexto {
  /** Primeiro e último mês com venda (`ano*12 + mês-1`). */
  min: number;
  max: number;
  /** "dd/mm/aaaa". */
  ultimoDia?: string;
}

interface Props {
  filtro: FiltroGlobal;
  ctx: Contexto | null;
  onAplicar: (p: { anos: number[]; meses: number[] }) => void;
  /** No cabeçalho de 49 px: sem o prefixo "Período:" no botão (o nome acessível continua inteiro). */
  compacto?: boolean;
}

const MAX_ANOS = 2;

/** Anos do banco e o mês do "dados até" — tudo do contexto, nada fixo no código. */
export function limitesDoPeriodo(ctx: Contexto | null) {
  if (!ctx) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(ctx.ultimoDia ?? "");
  const anoMax = m ? Number(m[3]) : Math.floor(ctx.max / 12);
  const mesMax = m ? Number(m[2]) : (ctx.max % 12) + 1;
  const anos: number[] = [];
  for (let a = anoMax; a >= Math.floor(ctx.min / 12); a--) anos.push(a);
  return { anos, anoMax, mesMax };
}

export function rotuloDoPeriodo(f: FiltroGlobal): string {
  const anos = f.anos ?? [];
  const meses = f.meses ?? [];
  const a = anos.length === 0 ? "Últimos 12 meses" : [...anos].sort((x, y) => y - x).join(" × ");
  if (!meses.length) return a;
  const tri = trimestreExato(meses);
  if (tri && anos.length === 1) return `T${tri} ${anos[0]}`;
  const m = meses.length <= 2 ? meses.map(monthName).join(", ") : `${meses.length} meses`;
  return `${a} · ${m}`;
}

const TRIMESTRES = [1, 2, 3, 4] as const;
const mesesDoTrimestre = (t: number) => [t * 3 - 2, t * 3 - 1, t * 3];

/** Trimestre (1..4) quando `meses` é exatamente os 3 meses dele; senão `null`. */
function trimestreExato(meses: number[]): number | null {
  if (meses.length !== 3) return null;
  const t = TRIMESTRES.find((q) => mesesDoTrimestre(q).every((m) => meses.includes(m)));
  return t ?? null;
}

export const SlicerPeriodo: React.FC<Props> = ({ filtro, ctx, onAplicar, compacto }) => {
  const lim = limitesDoPeriodo(ctx);
  const [aberto, setAberto] = useState(false);
  const [anos, setAnos] = useState<number[]>([]);
  const [meses, setMeses] = useState<number[]>([]);
  const cancelar = useRef(false);

  const aplicadoAnos = filtro.anos ?? [];
  const aplicadoMeses = filtro.meses ?? [];
  const ativo = aplicadoAnos.length > 0 || aplicadoMeses.length > 0;
  const n = aplicadoAnos.length + aplicadoMeses.length;
  const texto = rotuloDoPeriodo(filtro);

  const mesBloqueado = (m: number, principal: number | undefined) =>
    !!lim && principal === lim.anoMax && m > lim.mesMax;

  const abrir = () => {
    cancelar.current = false;
    setAnos([...aplicadoAnos]);
    setMeses([...aplicadoMeses]);
    setAberto(true);
  };
  const fechar = (aplicar: boolean, por?: { anos: number[]; meses: number[] }) => {
    setAberto(false);
    if (!aplicar) return;
    const novo = por ?? { anos, meses };
    const a = [...novo.anos].sort((x, y) => x - y);
    const m = [...novo.meses].sort((x, y) => x - y);
    const igual =
      a.join() === [...aplicadoAnos].sort((x, y) => x - y).join() &&
      m.join() === [...aplicadoMeses].sort((x, y) => x - y).join();
    if (!igual) onAplicar({ anos: a, meses: m });
  };

  const alternarAno = (a: number) => {
    const novos = anos.includes(a) ? anos.filter((x) => x !== a) : [...anos, a];
    setAnos(novos);
    const principal = novos.length ? Math.max(...novos) : undefined;
    setMeses((p) => p.filter((m) => !mesBloqueado(m, principal)));
  };
  const alternarMes = (m: number) =>
    setMeses((p) => (p.includes(m) ? p.filter((x) => x !== m) : [...p, m]));

  const principal = anos.length ? Math.max(...anos) : undefined;
  /** Meses do trimestre já realizados (no ano principal); o resto é futuro. */
  const mesesLivres = (t: number) => mesesDoTrimestre(t).filter((m) => !mesBloqueado(m, principal));
  const alternarTrimestre = (t: number) => {
    const alvo = mesesLivres(t);
    if (!alvo.length) return;
    setMeses((p) =>
      alvo.every((m) => p.includes(m))
        ? p.filter((x) => !alvo.includes(x))
        : [...new Set([...p, ...alvo])],
    );
  };
  const predefinicoes = lim
    ? [
        { id: "12m", rotulo: "Últimos 12 meses (padrão)", anos: [] as number[] },
        { id: "corrente", rotulo: "Ano corrente", anos: [lim.anoMax] },
        ...(lim.anos.includes(lim.anoMax - 1)
          ? [{ id: "anterior", rotulo: "Ano anterior", anos: [lim.anoMax - 1] }]
          : []),
      ]
    : [];

  return (
    <Popover
      open={aberto}
      onOpenChange={(a) => {
        if (a) abrir();
        else {
          fechar(!cancelar.current);
          cancelar.current = false;
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slicer="periodo"
          aria-label={`Período: ${texto}`}
          title={`Período: ${texto}`}
          className="flex h-8 min-w-8 max-w-[260px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[13px] whitespace-nowrap transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
          style={{
            background: ativo ? mix(T.terracotta, 14) : T.painel,
            borderColor: ativo ? mix(T.terracotta, 60) : T.borda,
            color: ativo ? T.branco : T.texto,
          }}
        >
          <CalendarRange
            size={15}
            aria-hidden
            style={{ color: ativo ? T.terracottaClaro : T.textoFraco }}
          />
          <span className="truncate @max-[1149px]:hidden">
            {!compacto && <span style={{ color: T.textoFraco }}>Período: </span>}
            {texto}
          </span>
          {ativo && (
            <span
              data-contagem
              className="hidden rounded-full px-1.5 text-[13px] tabular-nums @max-[1149px]:inline"
              style={{
                background: T.terracotta,
                color: "var(--bi-primary-foreground)",
                fontFamily: MONO,
              }}
            >
              {n}
            </span>
          )}
          <ChevronDown
            size={14}
            aria-hidden
            className="@max-[1279px]:hidden"
            style={{ color: T.textoFraco }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[300px] border p-3"
        style={{ background: T.card, borderColor: T.borda, color: T.texto }}
        onEscapeKeyDown={() => {
          cancelar.current = true;
        }}
      >
        {!lim ? (
          <p className="text-[13px]" style={{ color: T.textoFraco }}>
            O período fica disponível quando o banco responde.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <div role="group" aria-label="Predefinições" className="flex flex-col gap-1">
              {predefinicoes.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => fechar(true, { anos: p.anos, meses: [] })}
                  className="h-8 cursor-pointer rounded-md px-2 text-left text-[13px] hover:bg-[var(--bi-card-active)]"
                  style={{ color: T.branco }}
                >
                  {p.rotulo}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Anos (no máximo 2)">
              <p className="mb-1 text-[13px]" style={{ color: T.textoFraco }}>
                Anos (até 2; com dois, o maior contra o menor)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {lim.anos.map((a) => {
                  const marcado = anos.includes(a);
                  const bloqueado = !marcado && anos.length >= MAX_ANOS;
                  return (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={marcado}
                      aria-disabled={bloqueado}
                      title={bloqueado ? "No máximo 2 anos" : undefined}
                      onClick={() => !bloqueado && alternarAno(a)}
                      className="h-8 min-w-14 cursor-pointer rounded-md border px-2 text-[13px] tabular-nums aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                      style={{
                        fontFamily: MONO,
                        borderColor: marcado ? T.terracotta : T.borda,
                        background: marcado ? mix(T.terracotta, 22) : "transparent",
                        color: marcado ? T.branco : T.texto,
                      }}
                    >
                      {a}
                    </button>
                  );
                })}
              </div>
            </div>
            <div role="group" aria-label="Meses">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-[13px]" style={{ color: T.textoFraco }}>
                  Meses (podem ser salteados)
                </p>
                <button
                  type="button"
                  onClick={() => setMeses([])}
                  aria-pressed={meses.length === 0}
                  className="h-8 cursor-pointer rounded-md px-2 text-[13px]"
                  style={{ color: meses.length === 0 ? T.terracottaClaro : T.texto }}
                >
                  Ano todo
                </button>
              </div>
              <div role="group" aria-label="Trimestres" className="mb-1.5 grid grid-cols-4 gap-1.5">
                {TRIMESTRES.map((t) => {
                  const livres = mesesLivres(t);
                  const parcial = livres.length > 0 && livres.length < 3;
                  const sem = livres.length === 0;
                  const marcado = !sem && livres.every((m) => meses.includes(m));
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={marcado}
                      disabled={sem}
                      title={
                        sem
                          ? "Trimestre ainda sem vendas realizadas"
                          : parcial
                            ? "Trimestre em andamento"
                            : undefined
                      }
                      onClick={() => alternarTrimestre(t)}
                      className="h-8 cursor-pointer rounded-md border text-[13px] font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-40"
                      style={{
                        fontFamily: MONO,
                        borderColor: marcado ? T.terracotta : T.borda,
                        borderStyle: parcial ? "dashed" : "solid",
                        background: marcado ? mix(T.terracotta, 22) : "transparent",
                        color: marcado ? T.branco : T.texto,
                      }}
                    >
                      T{t}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                  const marcado = meses.includes(m);
                  const futuro = mesBloqueado(m, principal);
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={marcado}
                      disabled={futuro}
                      title={futuro ? "Mês ainda sem vendas realizadas" : undefined}
                      onClick={() => alternarMes(m)}
                      className="h-8 cursor-pointer rounded-md border text-[13px] disabled:cursor-not-allowed disabled:opacity-40"
                      style={{
                        borderColor: marcado ? T.terracotta : T.borda,
                        background: marcado ? mix(T.terracotta, 22) : "transparent",
                        color: marcado ? T.branco : T.texto,
                      }}
                    >
                      {monthName(m)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => fechar(true)}
                className="h-8 cursor-pointer rounded-md px-3 text-[13px] font-semibold"
                style={{ background: T.terracotta, color: "var(--bi-primary-foreground)" }}
              >
                Aplicar
              </button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
