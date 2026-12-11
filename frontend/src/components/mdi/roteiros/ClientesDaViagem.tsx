import * as React from "react";
import { Check } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  dataBR,
  textoParado,
  type ClienteDaViagem,
  type ParadaDaViagem,
} from "@/lib/roteiroViagem";
import { SeloSituacao } from "./SeloSituacao";

/* ============================================================
   Os CLIENTES da viagem (F2 da revisão do itinerário, 04/12/2026; D-R1: a tela mostra clientes, não cidades).

   Cada linha é um cliente das cidades do roteiro, na ordem do trajeto; dentro da cidade, primeiro quem está em risco
   (maior valor primeiro), depois quem está em dia, por fim quem nunca comprou. Clicar na linha marca ou desmarca:
   só os marcados vão para a folha impressa, para o Google Maps e para a conta de km.

   D-R4: quem nunca comprou é PROSPECÇÃO — fica num grupo à parte, escondido até o representante pedir, e entra
   desmarcado.
   ============================================================ */

type Grupo = "risco" | "emDia" | "prospeccao";
const grupoDe = (c: ClienteDaViagem): Grupo =>
  c.emRisco ? "risco" : c.situacao === "NUNCA_COMPROU" ? "prospeccao" : "emDia";

type Linha = ClienteDaViagem & { parada: number; posicao: number } & Record<string, unknown>;

function moneyCurto(n: number): string {
  const v = Number(n) || 0;
  if (v <= 0) return "—";
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000)} mil`;
  return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
}

export function ClientesDaViagem({
  paradas,
  clientes,
  marcados,
  onAlternar,
  isLoading,
  erro,
}: {
  paradas: ParadaDaViagem[];
  clientes: ClienteDaViagem[];
  marcados: Set<number>;
  onAlternar: (clienteId: number) => void;
  isLoading: boolean;
  erro: string | null;
}) {
  const [mostrar, setMostrar] = React.useState<Record<Grupo, boolean>>({
    risco: true,
    emDia: true,
    prospeccao: false,
  });

  const contagem = React.useMemo(() => {
    const n: Record<Grupo, number> = { risco: 0, emDia: 0, prospeccao: 0 };
    for (const c of clientes) n[grupoDe(c)]++;
    return n;
  }, [clientes]);

  /* A ordem do trajeto vem das paradas; a ordem dentro da cidade, do servidor (risco por valor → em dia → nunca). */
  const linhas = React.useMemo((): Linha[] => {
    const ordem = new Map(paradas.map((p) => [p.cidadeId, p.ordem]));
    return clientes
      .map((c, posicao) => ({ ...c, parada: ordem.get(c.cidadeId) ?? 999, posicao }) as Linha)
      .filter((c) => mostrar[grupoDe(c)] || marcados.has(c.clienteId))
      .sort((a, b) => a.parada - b.parada || a.posicao - b.posicao);
  }, [clientes, paradas, mostrar, marcados]);

  const cols: DbGridCol<Linha>[] = [
    {
      key: "marca",
      label: "",
      w: 34,
      align: "center",
      sortable: false,
      render: (r) => (
        <span
          aria-hidden
          className={`inline-flex h-4 w-4 items-center justify-center rounded border ${
            marcados.has(r.clienteId)
              ? "border-iris bg-iris text-[oklch(0.15_0.02_220)]"
              : "border-white/30"
          }`}
        >
          {marcados.has(r.clienteId) && <Check className="h-3 w-3" strokeWidth={3} />}
        </span>
      ),
    },
    {
      key: "parada",
      label: "Cidade",
      w: 150,
      /* Ordena pela ordem do ROTEIRO, mas sem número: a numeração da viagem é a do trajeto das cidades marcadas
         (mapa, folha e Google Maps), e um segundo número aqui confundia. */
      sortVal: (r) => r.parada * 100_000 + r.posicao,
      render: (r) => (
        <span className="truncate" title={r.cidade}>
          {r.cidade}
        </span>
      ),
    },
    {
      key: "nome",
      label: "Cliente",
      w: 230,
      sortVal: (r) => r.nome,
      render: (r) => (
        <span className="truncate" title={r.nome}>
          <span className="font-mono text-[12px] text-foreground/45">{r.clienteId}</span> {r.nome}
        </span>
      ),
    },
    {
      key: "situacao",
      label: "Situação",
      w: 140,
      sortVal: (r) => r.situacao,
      render: (r) => <SeloSituacao estado={r.situacao} />,
    },
    {
      key: "ultima",
      label: "Última compra",
      w: 150,
      tabular: true,
      sortVal: (r) => r.diasParado ?? 99_999,
      render: (r) =>
        r.ultimaCompra ? (
          <span title={textoParado(r)}>
            {dataBR(r.ultimaCompra)} <span className="text-foreground/45">({r.diasParado}d)</span>
          </span>
        ) : (
          <span className="text-foreground/45">nunca comprou</span>
        ),
    },
    {
      key: "valor",
      label: "A menos",
      w: 96,
      align: "right",
      tabular: true,
      firstDir: -1,
      sortVal: (r) => r.valorEmRisco,
      render: (r) => (
        <span className={r.valorEmRisco > 0 ? "text-risk" : "text-foreground/40"}>
          {moneyCurto(r.valorEmRisco)}
        </span>
      ),
    },
    {
      key: "telefone",
      label: "Telefone",
      w: 130,
      mono: true,
      sortable: false,
      render: (r) => r.telefone ?? <span className="text-foreground/40">—</span>,
    },
    {
      key: "motivo",
      label: "Por quê",
      w: 260,
      flex: true,
      sortable: false,
      render: (r) => (
        <span className="truncate text-foreground/70" title={r.motivo}>
          {r.motivo}
        </span>
      ),
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/10 px-5 py-2">
        <span className="mr-1 text-[12px] text-foreground/55">Mostrar:</span>
        <Chip
          ativo={mostrar.risco}
          onClick={() => setMostrar((m) => ({ ...m, risco: !m.risco }))}
          label={`Em risco (${contagem.risco})`}
          titulo="Perdidos, atrasados, sangrando e encolhendo. Entram marcados."
        />
        <Chip
          ativo={mostrar.emDia}
          onClick={() => setMostrar((m) => ({ ...m, emDia: !m.emDia }))}
          label={`Em dia (${contagem.emDia})`}
          titulo="Comprando no ritmo, ou com poucas compras para afirmar um ritmo. Entram desmarcados: marque quem quiser aproveitar na viagem."
        />
        <Chip
          ativo={mostrar.prospeccao}
          onClick={() => setMostrar((m) => ({ ...m, prospeccao: !m.prospeccao }))}
          label={`Prospecção: nunca compraram (${contagem.prospeccao})`}
          titulo="Cadastrados que nunca compraram. Ficam desmarcados."
        />
        <span className="ml-auto text-[12px] text-foreground/45">
          Clique na linha para marcar ou desmarcar
        </span>
      </div>
      {erro ? (
        <div className="px-5 py-6 text-[13px] text-risk">{erro}</div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <DbGrid<Linha>
            cols={cols}
            rows={linhas}
            rowKey={(r) => String(r.clienteId)}
            storageKey={chaveGrade("roteiros-clientes")}
            onRowClick={(r) => onAlternar(r.clienteId)}
            isLoading={isLoading}
            emptyText="Nenhum cliente para mostrar com estes filtros."
            ordemInicial={{ key: "parada", dir: 1 }}
            rowClassName={(r) => (marcados.has(r.clienteId) ? "" : "opacity-60")}
            keyboardNav
            ariaLabel="Clientes da viagem"
          />
        </div>
      )}
    </div>
  );
}

function Chip({
  ativo,
  onClick,
  label,
  titulo,
}: {
  ativo: boolean;
  onClick: () => void;
  label: string;
  titulo: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      title={titulo}
      className={`rounded-md border px-2 py-0.5 text-[12px] transition-colors duration-200 ease-[cubic-bezier(.2,.8,.2,1)] ${
        ativo
          ? "border-iris/40 bg-iris/10 text-iris"
          : "border-white/12 bg-white/[0.02] text-foreground/55 hover:text-foreground/80"
      }`}
    >
      {label}
    </button>
  );
}
