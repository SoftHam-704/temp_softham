import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  Inbox,
  Loader2,
  Paperclip,
  PlugZap,
  RefreshCw,
  Settings,
  UserCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import { useMdi } from "@/lib/mdi";
import { DbGrid, type DbGridCol } from "./DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import { movBtn, movBtnPrimario, movCabecalhoGrade, movCartao, movErro } from "./movUi";
import {
  motivoCentralFechada,
  tamanhoLegivel,
  type EmailLido,
  type EstadoCentral,
  type ResumoEmail,
} from "@/lib/emails";
import { mensagemDoServidor } from "@/lib/campanhas";

/* ============================================================
   Central de E-mails — a caixa de entrada do REP dentro do RepOne, SÓ LEITURA (porte do «inbox» do V1 sem as ações
   que mexiam na caixa: apagar no servidor e trocar a marca de lida). O texto chega SEM HTML (o servidor converte): a
   tela nunca desenha HTML de terceiro. Remetente que é cliente da carteira ganha o selo com o nome reduzido.
   Fechada (não liberada / desligada no usuário / sem configuração) = diz o que falta e leva a Parâmetros.
   ============================================================ */

type Linha = ResumoEmail & Record<string, unknown>;

const quando = (iso: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
};

export function CentralEmailsWindow() {
  const { openWindow } = useMdi();
  const estado = useQuery({
    queryKey: ["emails", "central", "estado"],
    queryFn: async () => (await api.get("/emails/central/estado")).data.data as EstadoCentral,
  });
  const fechada = motivoCentralFechada(estado.data);
  const caixa = useQuery({
    queryKey: ["emails", "central", "caixa"],
    enabled: estado.isSuccess && fechada === null,
    queryFn: async () => {
      const { data } = await api.get("/emails/central/caixa", { params: { limite: 50 } });
      return { total: Number(data.total ?? 0), linhas: data.data as Linha[] };
    },
    retry: false,
  });
  const [uid, setUid] = React.useState<number | null>(null);
  const aberto = useQuery({
    queryKey: ["emails", "central", "mensagem", uid],
    enabled: uid !== null,
    queryFn: async () => (await api.get(`/emails/central/mensagens/${uid}`)).data.data as EmailLido,
    retry: false,
  });
  const [teste, setTeste] = React.useState<string | null>(null);

  const testar = async () => {
    setTeste("Testando…");
    try {
      const { data } = await api.post("/emails/central/testar");
      setTeste(data.data.ok ? "Conexão e senha conferidas." : (data.data.texto ?? "Falhou."));
    } catch (e) {
      setTeste(mensagemDoServidor(e));
    }
  };

  const baixar = async (indice: number, nome: string) => {
    const r = await api.get(`/emails/central/mensagens/${uid}/anexos/${indice}`, {
      responseType: "blob",
    });
    const url = URL.createObjectURL(r.data as Blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const cols: DbGridCol<Linha>[] = [
    {
      key: "lida",
      label: "",
      w: 36,
      sortable: false,
      render: (r) =>
        r.lida ? null : (
          <span className="inline-block h-2 w-2 rounded-full bg-iris" aria-label="não lida" />
        ),
    },
    {
      key: "de",
      label: "De",
      w: 200,
      quebra: true,
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className={r.lida ? "" : "font-semibold"}>{r.deNome || r.de}</span>
          {r.cliente && (
            <span className="flex items-center gap-1 text-[12px] text-iris">
              <UserCheck className="h-3 w-3" aria-hidden /> {r.cliente.nome}
            </span>
          )}
        </span>
      ),
      sortVal: (r) => (r.deNome || r.de).toLowerCase(),
    },
    {
      key: "assunto",
      label: "Assunto",
      w: 240,
      flex: true,
      render: (r) => (
        <span className={`flex min-w-0 items-center gap-1 ${r.lida ? "" : "font-semibold"}`}>
          {r.temAnexo && (
            <Paperclip className="h-3 w-3 shrink-0 opacity-60" aria-label="com anexo" />
          )}
          <span className="truncate">{r.assunto}</span>
        </span>
      ),
    },
    {
      key: "data",
      label: "Recebido",
      w: 120,
      mono: true,
      render: (r) => quando(r.data),
      sortVal: (r) => r.data ?? "",
      firstDir: -1,
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] p-4 pb-14 text-foreground">
      <div className="mb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] uppercase tracking-wide text-muted-foreground">
            Movimentações
          </div>
          <div className="flex items-center gap-1.5 text-[15px] font-semibold">
            <Inbox className="h-4 w-4 text-iris" aria-hidden /> Central de E-mails
            <span className="ml-2 truncate text-[12.5px] font-normal text-foreground/60">
              {estado.data?.conta
                ? `caixa de entrada de ${estado.data.conta} — só leitura`
                : "sua caixa de entrada, só leitura"}
            </span>
          </div>
        </div>
        {fechada === null && estado.isSuccess && (
          <>
            <button type="button" className={movBtn} onClick={() => void testar()}>
              <PlugZap className="h-3.5 w-3.5" aria-hidden /> Testar conexão
            </button>
            <button
              type="button"
              className={movBtn}
              onClick={() => void caixa.refetch()}
              disabled={caixa.isFetching}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${caixa.isFetching ? "animate-spin" : ""}`}
                aria-hidden
              />{" "}
              Atualizar
            </button>
          </>
        )}
        <span className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 font-mono text-[12px] text-foreground/80">
          {caixa.data ? `${caixa.data.total} na caixa` : "— na caixa"}
        </span>
      </div>

      {teste && (
        <p className="mb-2 text-[12.5px] text-foreground/70" role="status">
          {teste}
        </p>
      )}

      {estado.isLoading ? (
        <p className="p-6 text-[13px] text-foreground/60">Lendo a configuração…</p>
      ) : estado.isError ? (
        <p className={movErro} role="alert">
          {mensagemDoServidor(estado.error)}
        </p>
      ) : fechada ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <Inbox className="h-8 w-8 opacity-50" aria-hidden />
          <p className="max-w-md text-[13.5px]">{fechada}</p>
          {estado.data?.liberada && (
            <button
              type="button"
              className={movBtnPrimario}
              onClick={() => openWindow("parametros")}
            >
              <Settings className="h-4 w-4" aria-hidden /> Abrir Parâmetros
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <section aria-label="Mensagens" className="flex w-[46%] min-w-[400px] flex-col">
            {caixa.isError ? (
              <p className={movErro} role="alert">
                {mensagemDoServidor(caixa.error)}
              </p>
            ) : (
              <DbGrid<Linha>
                cols={cols}
                rows={caixa.data?.linhas ?? []}
                rowKey={(r) => String(r.uid)}
                storageKey={chaveGrade("central-emails")}
                isLoading={caixa.isLoading}
                emptyText="Nenhuma mensagem na caixa de entrada."
                onRowClick={(r) => setUid(r.uid)}
                selectedKey={uid === null ? null : String(uid)}
                keyboardNav
                headerClassName={movCabecalhoGrade}
                ariaLabel="Mensagens da caixa de entrada"
                rowHeight={52}
                ordemInicial={{ key: "data", dir: -1 }}
              />
            )}
          </section>
          <section aria-label="Leitura" className="flex min-w-0 flex-1 flex-col">
            {uid === null ? (
              <p className="m-auto text-[13px] text-foreground/60">
                Escolha uma mensagem para ler.
              </p>
            ) : aberto.isLoading ? (
              <p className="m-auto flex items-center gap-2 text-[13px] text-foreground/60">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abrindo…
              </p>
            ) : aberto.isError ? (
              <p className={`${movErro} m-auto`} role="alert">
                {mensagemDoServidor(aberto.error)}
              </p>
            ) : aberto.data ? (
              <div className={`${movCartao} flex min-h-0 flex-1 flex-col gap-2 p-4`}>
                <h2 className="text-[15px] font-semibold">{aberto.data.assunto}</h2>
                <div className="text-[12.5px] text-foreground/65">
                  {aberto.data.deNome
                    ? `${aberto.data.deNome} <${aberto.data.de}>`
                    : aberto.data.de}{" "}
                  · {quando(aberto.data.data)}
                  {aberto.data.cliente && (
                    <span className="text-iris"> · cliente {aberto.data.cliente.nome}</span>
                  )}
                </div>
                {aberto.data.anexos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {aberto.data.anexos.map((a) => (
                      <button
                        key={a.indice}
                        type="button"
                        className={movBtn}
                        onClick={() => void baixar(a.indice, a.nome)}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden /> {a.nome} (
                        {tamanhoLegivel(a.tamanho)})
                      </button>
                    ))}
                  </div>
                )}
                <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
                  {aberto.data.texto || "(mensagem sem texto)"}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
