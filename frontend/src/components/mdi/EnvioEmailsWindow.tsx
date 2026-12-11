import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckSquare, Loader2, Mail, Paperclip, Search, Send, Square, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DbGrid, type DbGridCol } from "./DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  movAviso,
  movBtn,
  movBtnPrimario,
  movCabecalhoGrade,
  movCartao,
  movErro,
  movInput,
  movPilula,
  movRotulo,
} from "./movUi";
import {
  arquivoParaBase64,
  emPartes,
  enviarParte,
  FILTROS_EMAIL,
  lerOpcoes,
  listarDestinatarios,
  resumirResultado,
  ROTULO_ESTADO,
  tamanhoLegivel,
  type AnexoEmail,
  type Destinatario,
  type FiltroEmail,
  type ResultadoEnvio,
} from "@/lib/emails";
import { mensagemDoServidor } from "@/lib/campanhas";

/* ============================================================
   Envio de E-mails (Movimentações) — porte da tela do V1 (`EnvioEmailsPage`) com o Rito:
   - UMA mensagem por destinatário (o V1 punha o 1º no «Para» e os demais em Cco: todos viam o endereço do primeiro);
   - a tela manda a CHAVE do destinatário; o endereço é relido do cadastro no servidor, dentro da carteira;
   - a lista vai em partes do tamanho que o servidor aceita (50), com o andamento na tela — o V1 fazia o laço no navegador
     sem dizer quem recebeu; aqui cada destinatário volta com o seu desfecho;
   - envio desligado no servidor = a tela avisa e não oferece o botão.
   ============================================================ */

type Linha = Destinatario & Record<string, unknown>;
type Andamento = {
  parte: number;
  partes: number;
  resultado: ResultadoEnvio[];
  simulado: boolean;
  fim: boolean;
};

export function EnvioEmailsWindow() {
  const opcoes = useQuery({ queryKey: ["emails", "opcoes"], queryFn: lerOpcoes });
  const [filtro, setFiltro] = React.useState<FiltroEmail>("carteira");
  const [busca, setBusca] = React.useState("");
  const [areas, setAreas] = React.useState<number[]>([]);
  const [industria, setIndustria] = React.useState("");
  const [de, setDe] = React.useState("");
  const [ate, setAte] = React.useState("");
  const [lista, setLista] = React.useState<Linha[]>([]);
  const [semEmail, setSemEmail] = React.useState(0);
  const [buscando, setBuscando] = React.useState(false);
  const [escolhidos, setEscolhidos] = React.useState<Map<string, Destinatario>>(new Map());
  const [assunto, setAssunto] = React.useState("");
  const [mensagem, setMensagem] = React.useState("");
  const [anexos, setAnexos] = React.useState<AnexoEmail[]>([]);
  const [erro, setErro] = React.useState<string | null>(null);
  const [confirmar, setConfirmar] = React.useState(false);
  const [envio, setEnvio] = React.useState<Andamento | null>(null);
  const arquivoRef = React.useRef<HTMLInputElement>(null);

  const o = opcoes.data;
  const liberado = o?.liberado === true;
  const bytesAnexos = anexos.reduce((s, a) => s + a.bytes, 0);
  const anexoGrande = bytesAnexos > (o?.anexoMaxBytes ?? Infinity);

  const buscar = async () => {
    setErro(null);
    setBuscando(true);
    try {
      const p: Record<string, string> = {};
      if (busca.trim()) p.busca = busca.trim();
      if (filtro === "area") p.areas = areas.join(",");
      if (filtro === "industria" || filtro === "prospeccao") p.industria = industria;
      if (filtro === "aniversariantes") Object.assign(p, { de, ate });
      const r = await listarDestinatarios(filtro, p);
      setLista(r.data as Linha[]);
      setSemEmail(r.semEmailValido);
    } catch (e) {
      setLista([]);
      setErro(mensagemDoServidor(e));
    } finally {
      setBuscando(false);
    }
  };

  const alternar = (d: Destinatario) =>
    setEscolhidos((m) => {
      const n = new Map(m);
      if (n.has(d.chave)) n.delete(d.chave);
      else n.set(d.chave, d);
      return n;
    });
  const todosMarcados = lista.length > 0 && lista.every((d) => escolhidos.has(d.chave));
  const marcarTodos = () =>
    setEscolhidos((m) => {
      const n = new Map(m);
      for (const d of lista) {
        if (todosMarcados) n.delete(d.chave);
        else n.set(d.chave, d);
      }
      return n;
    });

  const anexar = async (fs: FileList | null) => {
    if (!fs) return;
    const novos = await Promise.all(Array.from(fs).map(arquivoParaBase64));
    setAnexos((a) => [...a, ...novos]);
  };

  const enviando = envio !== null && !envio.fim;
  const podeEnviar =
    liberado &&
    escolhidos.size > 0 &&
    assunto.trim() !== "" &&
    mensagem.trim() !== "" &&
    !anexoGrande &&
    !enviando;

  const enviar = async () => {
    setConfirmar(false);
    setErro(null);
    const partes = emPartes([...escolhidos.keys()], o?.maxPorChamada ?? 50);
    let acumulado: ResultadoEnvio[] = [];
    let simulado = false;
    for (let i = 0; i < partes.length; i++) {
      setEnvio({ parte: i + 1, partes: partes.length, resultado: acumulado, simulado, fim: false });
      try {
        const r = await enviarParte({
          assunto: assunto.trim(),
          mensagem: mensagem.trim(),
          destinatarios: partes[i],
          anexos: anexos.map(({ nome, tipo, conteudo }) => ({ nome, tipo, conteudo })),
        });
        simulado = r.simulado;
        acumulado = [...acumulado, ...r.resultado];
      } catch (e) {
        setErro(mensagemDoServidor(e));
        acumulado = [
          ...acumulado,
          ...partes
            .slice(i)
            .flat()
            .map((chave) => ({
              chave,
              estado: "nao_tentado" as const,
              texto: "Interrompido antes desta parte.",
            })),
        ];
        break;
      }
    }
    setEnvio({
      parte: partes.length,
      partes: partes.length,
      resultado: acumulado,
      simulado,
      fim: true,
    });
  };

  const cols: DbGridCol<Linha>[] = [
    {
      key: "sel",
      label: "",
      w: 44,
      sortable: false,
      render: (r) =>
        escolhidos.has(r.chave) ? (
          <CheckSquare className="h-4 w-4 text-iris" aria-label="escolhido" />
        ) : (
          <Square className="h-4 w-4 opacity-50" aria-label="não escolhido" />
        ),
    },
    {
      key: "nome",
      label: filtro === "aniversariantes" ? "Contato" : "Cliente",
      w: 200,
      quebra: true,
    },
    ...(filtro === "aniversariantes"
      ? [{ key: "cliente", label: "Cliente", w: 160, quebra: true } as DbGridCol<Linha>]
      : []),
    { key: "email", label: "E-mail", w: 220, mono: true },
    {
      key: "cidade",
      label: "Cidade",
      w: 130,
      render: (r) => (r.cidade ? `${r.cidade}/${r.uf}` : "—"),
    },
  ];

  const resumo = envio ? resumirResultado(envio.resultado) : null;
  const naoForam = envio?.resultado.filter((r) => r.estado !== "enviado") ?? [];
  const nomeDe = (chave: string) => escolhidos.get(chave)?.nome ?? chave;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] p-4 pb-14 text-foreground">
      <div className="mb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] uppercase tracking-wide text-muted-foreground">
            Movimentações
          </div>
          <div className="flex items-center gap-1.5 text-[15px] font-semibold">
            <Mail className="h-4 w-4 text-iris" aria-hidden /> Envio de E-mails
            <span className="ml-2 text-[12.5px] font-normal text-foreground/60">
              uma mensagem para cada cliente — ninguém vê o e-mail do outro
            </span>
          </div>
        </div>
        <span
          className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 font-mono text-[12px] text-foreground/80"
          aria-live="polite"
        >
          {escolhidos.size} escolhido(s)
        </span>
      </div>

      {o && !liberado && (
        <p className={`${movAviso} mb-2`} role="status">
          O envio de e-mails ainda não está liberado para a sua empresa. Você pode montar a lista e
          a mensagem; nada será enviado.
        </p>
      )}
      {erro && (
        <p className={`${movErro} mb-2`} role="alert">
          {erro}
        </p>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
        {/* ── a mensagem ── */}
        <section aria-label="Mensagem" className="flex w-[40%] min-w-[340px] flex-col gap-2">
          <label className="flex flex-col">
            <span className={movRotulo}>Assunto</span>
            <input
              className={movInput}
              value={assunto}
              maxLength={200}
              onChange={(e) => setAssunto(e.target.value)}
              placeholder="Ex.: Tabela nova da indústria"
            />
          </label>
          <label className="flex min-h-0 flex-1 flex-col">
            <span className={movRotulo}>Mensagem</span>
            <textarea
              className={`${movInput} h-auto min-h-0 flex-1 resize-none py-2 leading-relaxed`}
              value={mensagem}
              maxLength={20000}
              onChange={(e) => setMensagem(e.target.value)}
              placeholder="Escreva o texto do e-mail…"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={arquivoRef}
              type="file"
              multiple
              className="sr-only"
              aria-label="Escolher anexos"
              onChange={(e) => {
                void anexar(e.target.files);
                e.target.value = "";
              }}
            />
            <button type="button" className={movBtn} onClick={() => arquivoRef.current?.click()}>
              <Paperclip className="h-3.5 w-3.5" aria-hidden /> Anexar
            </button>
            <span className={`text-[12px] ${anexoGrande ? "text-risk" : "text-foreground/60"}`}>
              {anexos.length === 0
                ? "Sem anexos (até 5 MB somados)"
                : `${anexos.length} anexo(s) · ${tamanhoLegivel(bytesAnexos)} de 5 MB`}
            </span>
          </div>
          {anexos.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {anexos.map((a, i) => (
                <li
                  key={`${a.nome}-${i}`}
                  className="flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 text-[12px]"
                >
                  {a.nome}
                  <button
                    type="button"
                    className="cursor-pointer"
                    aria-label={`Tirar ${a.nome}`}
                    onClick={() => setAnexos((l) => l.filter((_, j) => j !== i))}
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className={movBtnPrimario}
            disabled={!podeEnviar}
            onClick={() => setConfirmar(true)}
            title={liberado ? undefined : "O envio ainda não está liberado para a sua empresa"}
          >
            {enviando ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Send className="h-4 w-4" aria-hidden />
            )}
            Enviar para {escolhidos.size} destinatário(s)
          </button>
          {envio && (
            <div
              className={`${movCartao} flex max-h-[150px] flex-col gap-1 overflow-y-auto p-2 text-[12.5px]`}
              aria-live="polite"
            >
              {!envio.fim ? (
                <span>
                  Enviando parte {envio.parte} de {envio.partes}…
                </span>
              ) : (
                <>
                  <b>
                    {resumo!.enviado} enviado(s)
                    {envio.simulado ? " (SIMULADO: ambiente de ensaio)" : ""} · {naoForam.length}{" "}
                    não
                  </b>
                  {naoForam.map((r) => (
                    <span key={r.chave} className="text-foreground/70">
                      {nomeDe(r.chave)} — {ROTULO_ESTADO[r.estado]}
                      {r.texto ? `: ${r.texto}` : ""}
                    </span>
                  ))}
                </>
              )}
            </div>
          )}
        </section>

        {/* ── quem recebe ── */}
        <section aria-label="Destinatários" className="flex min-w-0 flex-1 flex-col gap-2">
          <div role="group" aria-label="Quem recebe" className="flex flex-wrap gap-1.5">
            {FILTROS_EMAIL.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filtro === f.id}
                title={f.dica}
                className={movPilula(filtro === f.id)}
                onClick={() => {
                  setFiltro(f.id);
                  setLista([]);
                  setSemEmail(0);
                }}
              >
                {f.rotulo}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {filtro === "area" && (
              <div className="flex max-h-[72px] min-w-0 flex-1 flex-wrap gap-1 overflow-y-auto">
                {(o?.areas ?? []).length === 0 && (
                  <span className="text-[12.5px] text-foreground/55">
                    Nenhuma área de atuação cadastrada.
                  </span>
                )}
                {(o?.areas ?? []).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={areas.includes(a.id)}
                    className={movPilula(areas.includes(a.id))}
                    onClick={() =>
                      setAreas((l) =>
                        l.includes(a.id) ? l.filter((x) => x !== a.id) : [...l, a.id],
                      )
                    }
                  >
                    {a.nome}
                  </button>
                ))}
              </div>
            )}
            {(filtro === "industria" || filtro === "prospeccao") && (
              <label className="flex w-[220px] flex-col">
                <span className={movRotulo}>Indústria</span>
                <select
                  className={movInput}
                  value={industria}
                  onChange={(e) => setIndustria(e.target.value)}
                >
                  <option value="">Escolha…</option>
                  {(o?.industrias ?? []).map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nome}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {filtro === "aniversariantes" && (
              <>
                <label className="flex w-[160px] flex-col">
                  <span className={movRotulo}>De</span>
                  <input
                    type="date"
                    className={movInput}
                    value={de}
                    onChange={(e) => setDe(e.target.value)}
                  />
                </label>
                <label className="flex w-[160px] flex-col">
                  <span className={movRotulo}>Até</span>
                  <input
                    type="date"
                    className={movInput}
                    value={ate}
                    onChange={(e) => setAte(e.target.value)}
                  />
                </label>
              </>
            )}
            {filtro !== "area" && filtro !== "aniversariantes" && (
              <label className="flex min-w-[160px] flex-1 flex-col">
                <span className={movRotulo}>Buscar</span>
                <input
                  className={movInput}
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void buscar()}
                  placeholder="Nome, e-mail ou cidade"
                />
              </label>
            )}
            <button
              type="button"
              className={`${movBtn} h-9`}
              onClick={() => void buscar()}
              disabled={buscando}
            >
              {buscando ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden />
              )}
              Listar
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={movBtn}
              onClick={marcarTodos}
              disabled={lista.length === 0}
            >
              {todosMarcados ? "Desmarcar a lista" : "Marcar a lista"}
            </button>
            <button
              type="button"
              className={movBtn}
              onClick={() => setEscolhidos(new Map())}
              disabled={escolhidos.size === 0}
            >
              Limpar escolhidos
            </button>
            <span className="text-[12.5px] text-foreground/60">
              {lista.length} na lista
              {semEmail > 0 ? ` · ${semEmail} sem e-mail válido no cadastro (ficaram de fora)` : ""}
            </span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <DbGrid<Linha>
              cols={cols}
              rows={lista}
              rowKey={(r) => r.chave}
              storageKey={chaveGrade(
                `envio-emails-${filtro === "aniversariantes" ? "contatos" : "clientes"}`,
              )}
              isLoading={buscando}
              emptyText="Escolha quem recebe e clique em Listar."
              onRowClick={alternar}
              keyboardNav
              headerClassName={movCabecalhoGrade}
              ariaLabel="Lista de destinatários"
              rowHeight={40}
            />
          </div>
        </section>
      </div>

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar para {escolhidos.size} destinatário(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Cada um recebe a SUA mensagem (sem ver os outros), com o assunto “{assunto.trim()}”
              {anexos.length ? ` e ${anexos.length} anexo(s)` : ""}. O envio sai do seu e-mail
              configurado em Parâmetros.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void enviar()}>Enviar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
