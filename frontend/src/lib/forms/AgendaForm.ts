import { CalendarClock, FileText, BellRing } from "lucide-react";
import { CadastroForm, type FieldDef, type Option, type SectionDef } from "@/lib/forms/BaseForm";
import { api } from "@/lib/api";
import { hhmm } from "@/lib/agenda";

/* ============================================================
   AgendaForm — a agenda do REP (tarefas e compromissos) na HERANÇA DE FORMS.
   Anatomia: backend V2 `modules/agenda` (Onda 2, item 2.2) + V1 `modules/agenda`.
   - /agenda (CRUD do PRÓPRIO usuário; DELETE HARD, como no V1)
   - Rito do Módulo (estranhezas do V1 ajustadas): «adiar» não vira mais status
     `adiada`; só compromisso COM hora gera aviso; sem delegação/equipe.
   - «EM BRANCO PRESERVA»: hora/descrição/cliente em branco no PUT não apagam nada.
   ============================================================ */

export type AgendaRow = {
  id: string;
  titulo: string;
  tipo: string;
  status: string;
  prioridade: string;
  data: string;
  horaInicio: string;
  horaFim: string;
  clienteId: string;
  clienteNome: string;
  descricao: string;
  avisar: string;
  antes: string;
  /** ação explícita «Sem hora»: remove a hora de um compromisso de propósito (só vale no editar) */
  semHora: string;
};

function s(r: Record<string, unknown>, k: string): string {
  return r[k] == null ? "" : String(r[k]);
}

/** Máscara de hora ao digitar: 930 → 09:30. */
export function maskHora(v: string): string {
  let d = v.replace(/\D/g, "");
  if (d[0] > "2") d = `0${d}`; // «9» já é 09
  d = d.slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

function validaHora(v: string): string | undefined {
  if (!v) return undefined;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? undefined : "Hora inválida (HH:MM).";
}

export const TIPOS_AGENDA: Option[] = [
  { value: "tarefa", label: "Tarefa" },
  { value: "lembrete", label: "Lembrete" },
  { value: "visita", label: "Visita" },
  { value: "reuniao", label: "Reunião" },
  { value: "followup", label: "Retorno (follow-up)" },
  { value: "cobranca", label: "Cobrança" },
];

export const STATUS_AGENDA: Option[] = [
  { value: "pendente", label: "Pendente" },
  { value: "em_andamento", label: "Em andamento" },
  { value: "concluida", label: "Concluída" },
  { value: "cancelada", label: "Cancelada" },
];

const PRIORIDADES: Option[] = [
  { value: "A", label: "Alta" },
  { value: "M", label: "Média" },
  { value: "B", label: "Baixa" },
];

const ANTES: Option[] = [
  { value: "0", label: "Na hora" },
  { value: "5", label: "5 minutos antes" },
  { value: "15", label: "15 minutos antes" },
  { value: "30", label: "30 minutos antes" },
  { value: "60", label: "1 hora antes" },
  { value: "120", label: "2 horas antes" },
];

const SIM_NAO: Option[] = [
  { value: "true", label: "Sim" },
  { value: "false", label: "Não" },
];

async function loadClientes(): Promise<Option[]> {
  const { data } = await api.get("/aux/clientes");
  const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({
    value: String(r.value ?? r.cli_codigo ?? ""),
    label: String(r.label ?? r.cli_nome ?? ""),
  }));
}

export class AgendaForm extends CadastroForm<AgendaRow> {
  readonly entityName = "Compromisso";
  readonly entityNamePlural = "Agenda";
  readonly endpoint = "/agenda";

  readonly sections: SectionDef[] = [
    { id: "quando", title: "O que e quando", icon: CalendarClock },
    { id: "aviso", title: "Aviso na tela", icon: BellRing },
    { id: "obs", title: "Anotações", icon: FileText },
  ];

  readonly fields: FieldDef<AgendaRow>[] = [
    {
      key: "titulo",
      label: "O que é",
      section: "quando",
      required: true,
      size: "full",
      autoFocus: true,
      placeholder: "Ex.: Ligar para o comprador e confirmar o pedido",
    },
    {
      key: "tipo",
      label: "Tipo",
      section: "quando",
      type: "select",
      size: "third",
      options: TIPOS_AGENDA,
    },
    {
      key: "prioridade",
      label: "Prioridade",
      section: "quando",
      type: "select",
      size: "third",
      options: PRIORIDADES,
    },
    {
      key: "status",
      label: "Situação",
      section: "quando",
      type: "select",
      size: "third",
      options: STATUS_AGENDA,
    },
    { key: "data", label: "Data", section: "quando", type: "date", required: true, size: "third" },
    {
      key: "horaInicio",
      label: "Hora",
      section: "quando",
      size: "sm",
      inputMode: "numeric",
      placeholder: "HH:MM",
      mask: maskHora,
      validate: (v, d) =>
        validaHora(v) ??
        (v && d.semHora === "true" ? "Desligue «Sem hora» para informar a hora." : undefined),
      hint: "Sem hora = tarefa do dia, sem aviso.",
    },
    {
      key: "horaFim",
      label: "Até",
      section: "quando",
      size: "sm",
      inputMode: "numeric",
      placeholder: "HH:MM",
      mask: maskHora,
      validate: (v, d) =>
        validaHora(v) ??
        (v && d.semHora === "true" ? "Desligue «Sem hora» para informar a hora." : undefined) ??
        (v && d.horaInicio && v < d.horaInicio ? "Antes da hora inicial." : undefined),
    },
    {
      key: "semHora",
      label: "Sem hora",
      section: "quando",
      type: "toggle",
      options: SIM_NAO,
      size: "third",
      hint: "Remove a hora deste compromisso: vira tarefa do dia, sem aviso.",
    },
    {
      key: "clienteId",
      label: "Cliente (opcional)",
      section: "quando",
      type: "select",
      loadOptions: loadClientes,
      size: "full",
    },
    {
      key: "avisar",
      label: "Avisar na tela",
      section: "aviso",
      type: "toggle",
      options: SIM_NAO,
      size: "third",
      hint: "O aviso só vale para compromisso com hora.",
    },
    {
      key: "antes",
      label: "Avisar",
      section: "aviso",
      type: "select",
      size: "third",
      options: ANTES,
    },
    { key: "descricao", label: "Anotações", section: "obs", type: "textarea", size: "full" },
  ];

  emptyRecord(): AgendaRow {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    return {
      id: "",
      titulo: "",
      tipo: "tarefa",
      status: "pendente",
      prioridade: "M",
      data: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      horaInicio: "",
      horaFim: "",
      clienteId: "",
      clienteNome: "",
      descricao: "",
      avisar: "true",
      antes: "15",
      semHora: "false",
    };
  }

  override displayName(r: AgendaRow): string {
    return r.titulo;
  }

  fromApi(raw: unknown): AgendaRow {
    const r = raw as Record<string, unknown>;
    return {
      id: s(r, "id"),
      titulo: s(r, "titulo"),
      tipo: s(r, "tipo") || "tarefa",
      status: s(r, "status") || "pendente",
      prioridade: s(r, "prioridade") || "M",
      data: s(r, "data_inicio").slice(0, 10),
      horaInicio: hhmm(s(r, "hora_inicio")),
      horaFim: hhmm(s(r, "hora_fim")),
      clienteId: s(r, "cliente_id"),
      clienteNome: s(r, "cliente_nome"),
      descricao: s(r, "descricao"),
      avisar: r["lembrete_ativo"] === false ? "false" : "true",
      antes: s(r, "lembrete_antes") || "15",
      semHora: "false",
    };
  }

  /* Em branco vai em branco: o servidor NÃO apaga por isso («em branco preserva»). */
  toApi(d: AgendaRow): unknown {
    // «Sem hora» é a ação EXPLÍCITA de apagar (`limpar`); só no editar (no novo não há o que remover)
    const semHora = d.semHora === "true" && d.id !== "";
    return {
      ...(semHora ? { limpar: ["hora_inicio", "hora_fim"] } : {}),
      titulo: d.titulo,
      tipo: d.tipo,
      status: d.status === "adiada" ? "" : d.status /* legado do V1: não se regrava */,
      prioridade: d.prioridade,
      data_inicio: d.data,
      hora_inicio: semHora ? "" : d.horaInicio,
      hora_fim: semHora ? "" : d.horaFim,
      cliente_id: d.clienteId,
      descricao: d.descricao,
      lembrete_ativo: d.avisar === "true",
      lembrete_antes: Number(d.antes || 15),
    };
  }

  /* O POST devolve só o id; a ficha segue no registro salvo. */
  override async save(draft: AgendaRow): Promise<AgendaRow> {
    const salvo = await super.save(draft);
    return { ...draft, id: salvo.id || draft.id, semHora: "false" };
  }

  override deleteConfirm(r: AgendaRow) {
    return {
      title: `Excluir "${this.displayName(r)}"?`,
      desc: "O compromisso é excluído DEFINITIVAMENTE da sua agenda. Para só tirá-lo da lista, marque como concluído ou cancelado.",
      action: "Sim, excluir",
    };
  }
}

export const agendaForm = new AgendaForm();
