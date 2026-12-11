import * as React from "react";
import { AlertTriangle, FileUp, Loader2, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { maskMoneyBR } from "@/lib/br-format";
import { ModalShell, Secao, brl } from "../finUi";
import { hojeLocalISO, mensagemDoErro } from "./finLogica";
import { planosLancaveis } from "./finLote";
import {
  LOTE_CONTAS_MAX_LINHAS,
  ORDEM_PADRAO,
  ROTULO_CAMPO,
  assinaturaLote,
  duplicatasNoLote,
  lerPlanilha,
  paraApi,
  totalCentavosLinhas,
  validarLinhaPrevia,
  type CampoImport,
  type Catalogos,
  type LinhaPrevia,
} from "./finLoteImport";
import type { OptRel } from "./FinRelatorioContas";
import type { CfgLote } from "./FinLoteConta";

/* ============================================================
   Lançamento de VÁRIAS CONTAS de uma vez (FIN item 3, 03/11/2026) — funcionalidade NOVA do V2.
   Cola-se a planilha do Excel (ou escolhe-se um CSV no computador: a leitura é LOCAL, nada é enviado para fora do
   navegador nesta etapa) e cada linha vira UMA conta com 1 parcela.
   SEGURANÇA (dinheiro): (1) PRÉVIA obrigatória e editável linha a linha; (2) cada linha é conferida aqui E pelo
   servidor (simular=1, as MESMAS regras da criação individual) a cada mudança — o botão de gravar só acende com a
   conferência do servidor em dia; (3) havendo QUALQUER erro, nada é enviado (tudo ou nada); (4) duplicata (mesmo
   favorecido + documento + valor + vencimento, de conta já existente ou de outra linha do lote) só AVISA, com opção de
   excluir a linha; (5) confirmação explícita com quantidade e total; (6) botão trava durante o envio e cada tentativa
   leva uma chave de idempotência: duplo clique ou reenvio não duplica; (7) servidor grava numa transação só.
   Lógica pura: ./finLoteImport.ts (testada).
   ============================================================ */

type Modo = "pagar" | "receber";
type ResultadoLinha = {
  linha: number;
  ok: boolean;
  erro: string | null;
  avisos: { tipo: "duplicata_existente" | "duplicata_lote"; mensagem: string; conta_id?: number }[];
};
type Simulacao = {
  pode_gravar: boolean;
  total_linhas: number;
  linhas_com_erro: number;
  linhas_com_aviso: number;
  total_centavos: number;
  linhas: ResultadoLinha[];
};

const EXEMPLO = [
  "Aluguel do galpão\tImobiliária Exemplo\tNF-1001\t\t10/12/2026\t4.200,00\tAdministrativo\t\tref. dezembro",
  "Energia elétrica\tEnergia Exemplo\tNF-1002\t\t15/12/2026\t1.380,45\t\t\t",
].join("\n");

const novaChave = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `lote-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const celula = "fin-lote-in";

export function LoteContasModal({
  modo,
  cfg,
  favs,
  onClose,
  onSaved,
}: {
  modo: Modo;
  cfg: CfgLote;
  favs: OptRel[];
  onClose: () => void;
  onSaved: (resumo: { n: number; totalCentavos: number }) => void;
}) {
  const [passo, setPasso] = React.useState<"colar" | "previa">("colar");
  const [texto, setTexto] = React.useState("");
  const [arquivo, setArquivo] = React.useState<string | null>(null);
  const [linhas, setLinhas] = React.useState<LinhaPrevia[]>([]);
  const [avisosLeitura, setAvisosLeitura] = React.useState<string[]>([]);
  const [erroLeitura, setErroLeitura] = React.useState<string | null>(null);
  const [resumoLeitura, setResumoLeitura] = React.useState<string | null>(null);
  const [sim, setSim] = React.useState<{ sig: string; dados: Simulacao } | null>(null);
  const [simErro, setSimErro] = React.useState<string | null>(null);
  const [simCarregando, setSimCarregando] = React.useState(false);
  const [confirmando, setConfirmando] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [erroServidor, setErroServidor] = React.useState<string | null>(null);
  const enviandoRef = React.useRef(false);
  const chaveRef = React.useRef<{ sig: string; chave: string } | null>(null);
  const seqRef = React.useRef(0);
  const proxKey = React.useRef(1);

  /* catálogos: favorecidos vêm da janela; centros (com código) e planos (analíticos ATIVOS do tipo) são lidos aqui */
  const { data: centrosRaw } = useQuery({
    queryKey: ["contas", "centros-raw"],
    queryFn: async () => {
      const { data } = await api.get("/financeiro/centro-custo");
      return ((data?.data ?? data ?? []) as Record<string, unknown>[])
        .filter((r) => r.ativo !== false)
        .map((r) => ({
          value: String(r.id),
          label: String(r.descricao ?? ""),
          codigo: r.codigo == null ? null : String(r.codigo),
        }));
    },
  });
  const { data: planosRaw } = useQuery({
    queryKey: ["contas", "planos-raw"],
    queryFn: async () => {
      const { data } = await api.get("/financeiro/plano-contas");
      return ((data?.data ?? data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: Number(r.id),
        codigo: r.codigo == null ? null : String(r.codigo),
        descricao: String(r.descricao ?? ""),
        tipo: r.tipo == null ? null : String(r.tipo),
        id_pai: r.id_pai == null ? null : Number(r.id_pai),
        ativo: r.ativo !== false,
      }));
    },
  });
  const cat = React.useMemo<Catalogos>(
    () => ({
      favs,
      centros: centrosRaw ?? [],
      planos: planosLancaveis(planosRaw ?? [], cfg.tipoPlano)
        .filter((p) => p.ativo)
        .map((p) => ({
          value: String(p.id),
          label: `${p.codigo ?? ""} — ${p.descricao}`,
          codigo: p.codigo,
          descricao: p.descricao,
        })),
    }),
    [favs, centrosRaw, planosRaw, cfg.tipoPlano],
  );

  /* ——— passo 1: ler o que foi colado ou o arquivo ——— */
  function montarPrevia(origem: string) {
    setErroServidor(null);
    setErroLeitura(null);
    const r = lerPlanilha(origem, cat, hojeLocalISO(), proxKey.current);
    if (r.excedeu || r.linhas.length === 0) {
      setErroLeitura(
        r.avisos[0] ??
          "Não encontrei nenhuma linha. Cole as linhas da planilha (uma conta por linha) ou escolha um arquivo CSV.",
      );
      return;
    }
    proxKey.current += r.linhas.length;
    setLinhas(r.linhas);
    setAvisosLeitura(r.avisos);
    setResumoLeitura(
      `${r.linhas.length} linha${r.linhas.length === 1 ? "" : "s"} lida${r.linhas.length === 1 ? "" : "s"} · separador: ${r.separador} · ${r.temCabecalho ? "cabeçalho reconhecido" : "sem cabeçalho (ordem padrão)"}`,
    );
    setSim(null);
    setSimErro(null);
    setPasso("previa");
  }
  async function lerArquivo(f: File | undefined) {
    if (!f) return;
    setErroLeitura(null);
    if (f.size > 2 * 1024 * 1024) {
      setErroLeitura("O arquivo passa de 2 MB. Um lote aceita no máximo 500 linhas.");
      return;
    }
    try {
      // leitura LOCAL no navegador: o arquivo não é enviado a lugar nenhum
      const t = await f.text();
      setArquivo(f.name);
      setTexto(t);
      montarPrevia(t);
    } catch {
      setErroLeitura("Não consegui ler o arquivo. Tente colar o conteúdo na caixa.");
    }
  }

  /* ——— passo 2: validação local + conferência do servidor ——— */
  const errosPorLinha = React.useMemo(
    () => linhas.map((l) => validarLinhaPrevia(l, cat)),
    [linhas, cat],
  );
  const dupLote = React.useMemo(() => duplicatasNoLote(linhas), [linhas]);
  const nErrosLocais = errosPorLinha.filter((e) => e.length > 0).length;
  const sig = React.useMemo(() => assinaturaLote(linhas), [linhas]);
  const simAtual = sim && sim.sig === sig ? sim.dados : null;
  const total = totalCentavosLinhas(linhas);

  React.useEffect(() => {
    if (passo !== "previa" || linhas.length === 0 || nErrosLocais > 0) return;
    const minha = ++seqRef.current;
    setSimCarregando(true);
    setSimErro(null);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post(`${cfg.base}/lote?simular=1`, {
          linhas: linhas.map(paraApi),
        });
        if (seqRef.current !== minha) return; // chegou resposta de uma versão velha
        setSim({ sig, dados: (data?.data ?? data) as Simulacao });
      } catch (e) {
        if (seqRef.current !== minha) return;
        setSimErro(mensagemDoErro(e, "Não consegui conferir as linhas com o servidor."));
      } finally {
        if (seqRef.current === minha) setSimCarregando(false);
      }
    }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passo, sig, nErrosLocais]);

  const nErrosServidor = simAtual ? simAtual.linhas.filter((l) => !l.ok).length : 0;
  const nAvisos = linhas.filter(
    (_, i) =>
      dupLote.has(i + 1) ||
      (simAtual?.linhas[i]?.avisos ?? []).some((a) => a.tipo === "duplicata_existente"),
  ).length;
  const pronto =
    passo === "previa" &&
    linhas.length > 0 &&
    nErrosLocais === 0 &&
    simAtual != null &&
    simAtual.pode_gravar;

  function patch(key: number, p: Partial<LinhaPrevia>) {
    setErroServidor(null);
    setLinhas((ls) =>
      ls.map((l) => {
        if (l.key !== key) return l;
        // editar o campo limpa a explicação do que não deu para ler nele
        const origem = { ...l.origem };
        if ("favId" in p) delete origem.favorecido;
        if ("centroId" in p) delete origem.centro;
        if ("planoId" in p) delete origem.plano;
        if ("emissao" in p) delete origem.emissao;
        if ("vencimento" in p) delete origem.vencimento;
        if ("valorTxt" in p) delete origem.valor;
        return { ...l, ...p, origem };
      }),
    );
  }
  function remover(key: number) {
    setErroServidor(null);
    setLinhas((ls) => ls.filter((l) => l.key !== key));
  }

  async function gravar() {
    if (!pronto || enviandoRef.current) return;
    enviandoRef.current = true; // trava síncrona: duplo clique = 1 POST
    setBusy(true);
    setErroServidor(null);
    if (!chaveRef.current || chaveRef.current.sig !== sig)
      chaveRef.current = { sig, chave: novaChave() };
    try {
      const { data } = await api.post(`${cfg.base}/lote`, {
        linhas: linhas.map(paraApi),
        chave_idempotencia: chaveRef.current.chave,
      });
      const d = (data?.data ?? {}) as { criadas?: number; total_centavos?: number };
      onSaved({ n: d.criadas ?? linhas.length, totalCentavos: d.total_centavos ?? total });
    } catch (e) {
      const resp = (e as { response?: unknown })?.response;
      setConfirmando(false);
      setErroServidor(
        resp
          ? `${mensagemDoErro(e, "O servidor recusou o lote.")} Nada foi gravado.`
          : "Sem resposta do servidor. O lote pode ter sido gravado. Se tentar de novo, o mesmo lote não é duplicado — mas confira a lista de contas se o servidor reiniciou nesse meio tempo.",
      );
    } finally {
      enviandoRef.current = false;
      setBusy(false);
    }
  }

  const verbo = cfg.verboAcao.toLowerCase();

  return (
    <>
      <ModalShell
        larga
        title={`Lançamento de várias contas — ${verbo}`}
        onClose={() => (busy ? undefined : onClose())}
      >
        {passo === "colar" ? (
          <div className="flex flex-col gap-3">
            <p className="fin-t2 text-[12.5px] leading-relaxed">
              Cada linha vira <b>uma conta com uma parcela</b>. Copie as linhas da planilha (Excel,
              Google Planilhas) e cole abaixo, ou escolha um arquivo CSV. Nada sai do seu computador
              até você conferir a prévia e confirmar.
            </p>
            <div className="fin-subcard text-[12.5px]">
              <Secao className="mb-1.5">Colunas, nesta ordem (o cabeçalho é opcional)</Secao>
              <p className="fin-t2 leading-relaxed">
                {ORDEM_PADRAO.map((c) => ROTULO_CAMPO[c]).join(" · ")}.
              </p>
              <ul className="fin-muted mt-1.5 list-disc space-y-0.5 pl-4">
                <li>
                  Separador: tab (ao colar do Excel), ponto e vírgula ou vírgula. Com cabeçalho, as
                  colunas podem vir em qualquer ordem.
                </li>
                <li>
                  {cfg.favLabel}: o código do cadastro ou o nome exato. Centro de custo e plano de
                  contas: código ou nome.
                </li>
                <li>
                  Datas como 10/12/2026; valores como 1.234,56. Emissão em branco vale hoje.
                  Obrigatórios: descrição, {cfg.favLabel.toLowerCase()}, vencimento e valor.
                </li>
                <li>No máximo {LOTE_CONTAS_MAX_LINHAS} linhas por lote.</li>
              </ul>
            </div>
            <div>
              <label
                htmlFor="lote-contas-texto"
                className="mb-1 block text-[12px] font-semibold uppercase tracking-wide text-[color:var(--fin-texto-3)]"
              >
                Cole aqui as linhas da planilha
              </label>
              <textarea
                id="lote-contas-texto"
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value);
                  setArquivo(null);
                }}
                rows={9}
                spellCheck={false}
                placeholder={EXEMPLO}
                className="fin-lote-in fin-lote-area"
              />
            </div>
            {erroLeitura && (
              <p className="fin-erro" role="alert">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {erroLeitura}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="fin-btn cursor-pointer">
                <FileUp className="h-4 w-4" aria-hidden /> Escolher arquivo CSV
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(e) => {
                    void lerArquivo(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <div className="flex items-center gap-2">
                {arquivo && <span className="fin-muted text-[12px]">Arquivo: {arquivo}</span>}
                <button type="button" onClick={onClose} className="fin-btn">
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => montarPrevia(texto)}
                  disabled={!texto.trim()}
                  className="fin-btn fin-btn--cheio"
                >
                  Montar prévia
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-full flex-col">
            <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
              <span className="fin-t2">{resumoLeitura}</span>
              <span className="fin-sep-v" aria-hidden />
              <span className="fin-t2" role="status">
                {linhas.length} conta{linhas.length === 1 ? "" : "s"} · total{" "}
                <b className="fin-num fin-neutro">{brl(total / 100)}</b>
              </span>
              <span
                className={nErrosLocais + nErrosServidor > 0 ? "fin-risco font-semibold" : "fin-ok"}
              >
                {nErrosLocais + nErrosServidor > 0
                  ? `${nErrosLocais + nErrosServidor} linha${nErrosLocais + nErrosServidor === 1 ? "" : "s"} com erro`
                  : "sem erros"}
              </span>
              {nAvisos > 0 && (
                <span className="fin-aviso font-semibold">
                  {nAvisos} possível{nAvisos === 1 ? "" : "is"} duplicata{nAvisos === 1 ? "" : "s"}
                </span>
              )}
            </div>
            {avisosLeitura.map((a) => (
              <p
                key={a}
                className="fin-aviso mb-1 flex items-center gap-1.5 text-[12.5px]"
                role="status"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden /> {a}
              </p>
            ))}

            <div className="fin-subtab-caixa min-h-0 flex-1 overflow-auto" data-lote-tabela>
              <table className="fin-lote-tab">
                <colgroup>
                  <col style={{ width: 30 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 82 }} />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 96 }} />
                  <col style={{ width: 112 }} />
                  <col style={{ width: 122 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 34 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{cfg.favLabel}</th>
                    <th>Descrição</th>
                    <th>Doc.</th>
                    <th>Emissão</th>
                    <th>Vencimento</th>
                    <th className="text-right">Valor</th>
                    <th>Centro</th>
                    <th>Plano</th>
                    <th>Obs.</th>
                    <th>
                      <span className="sr-only">Excluir linha</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l, i) => {
                    const erros = errosPorLinha[i];
                    const bad = (c: CampoImport) =>
                      erros.some((e) => e.campo === c) ? ("true" as const) : undefined;
                    const sv = simAtual?.linhas[i];
                    const msgs: { tipo: "erro" | "aviso"; texto: string }[] = [
                      ...erros.map((e) => ({
                        tipo: "erro" as const,
                        texto: `${ROTULO_CAMPO[e.campo]}: ${e.msg}`,
                      })),
                      ...(erros.length === 0 && sv && !sv.ok && sv.erro
                        ? [{ tipo: "erro" as const, texto: sv.erro }]
                        : []),
                      ...(dupLote.has(i + 1)
                        ? [
                            {
                              tipo: "aviso" as const,
                              texto: `Possível duplicata: repete a linha ${dupLote.get(i + 1)} (mesmo ${cfg.favLabel.toLowerCase()}, documento, valor e vencimento). Mantenha ou exclua.`,
                            },
                          ]
                        : []),
                      ...(sv?.avisos ?? [])
                        .filter((a) => a.tipo === "duplicata_existente")
                        .map((a) => ({
                          tipo: "aviso" as const,
                          texto: `Possível duplicata: ${a.mensagem} Mantenha ou exclua.`,
                        })),
                    ];
                    return (
                      <React.Fragment key={l.key}>
                        <tr
                          data-linha={i + 1}
                          data-erro={erros.length || (sv && !sv.ok) ? "1" : undefined}
                          data-dup={msgs.some((m) => m.tipo === "aviso") ? "1" : undefined}
                        >
                          <td className="fin-num fin-t2 text-center">{i + 1}</td>
                          <td>
                            <select
                              aria-label={`${cfg.favLabel} da linha ${i + 1}`}
                              aria-invalid={bad("favorecido")}
                              value={l.favId}
                              onChange={(e) => patch(l.key, { favId: e.target.value })}
                              className={celula}
                            >
                              <option value="">— escolha —</option>
                              {favs.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              aria-label={`Descrição da linha ${i + 1}`}
                              aria-invalid={bad("descricao")}
                              value={l.descricao}
                              onChange={(e) => patch(l.key, { descricao: e.target.value })}
                              className={celula}
                            />
                          </td>
                          <td>
                            <input
                              aria-label={`Documento da linha ${i + 1}`}
                              aria-invalid={bad("documento")}
                              value={l.documento}
                              onChange={(e) => patch(l.key, { documento: e.target.value })}
                              className={celula}
                            />
                          </td>
                          <td>
                            <input
                              type="date"
                              aria-label={`Emissão da linha ${i + 1}`}
                              aria-invalid={bad("emissao")}
                              value={l.emissao}
                              onChange={(e) => patch(l.key, { emissao: e.target.value })}
                              className={`${celula} fin-num`}
                            />
                          </td>
                          <td>
                            <input
                              type="date"
                              aria-label={`Vencimento da linha ${i + 1}`}
                              aria-invalid={bad("vencimento")}
                              value={l.vencimento}
                              onChange={(e) => patch(l.key, { vencimento: e.target.value })}
                              className={`${celula} fin-num`}
                            />
                          </td>
                          <td>
                            <input
                              aria-label={`Valor da linha ${i + 1}`}
                              aria-invalid={bad("valor")}
                              value={l.valorTxt}
                              inputMode="numeric"
                              onChange={(e) =>
                                patch(l.key, { valorTxt: maskMoneyBR(e.target.value) })
                              }
                              className={`${celula} fin-num text-right`}
                            />
                          </td>
                          <td>
                            <select
                              aria-label={`Centro de custo da linha ${i + 1}`}
                              aria-invalid={bad("centro")}
                              value={l.centroId}
                              onChange={(e) => patch(l.key, { centroId: e.target.value })}
                              className={celula}
                            >
                              <option value="">—</option>
                              {cat.centros.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <select
                              aria-label={`Plano de contas da linha ${i + 1}`}
                              aria-invalid={bad("plano")}
                              value={l.planoId}
                              onChange={(e) => patch(l.key, { planoId: e.target.value })}
                              className={celula}
                            >
                              <option value="">—</option>
                              {cat.planos.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              aria-label={`Observação da linha ${i + 1}`}
                              aria-invalid={bad("observacao")}
                              value={l.observacao}
                              onChange={(e) => patch(l.key, { observacao: e.target.value })}
                              className={celula}
                            />
                          </td>
                          <td className="text-center">
                            <button
                              type="button"
                              onClick={() => remover(l.key)}
                              aria-label={`Excluir a linha ${i + 1}`}
                              title="Excluir esta linha do lote"
                              className="fin-btn-icone"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </td>
                        </tr>
                        {msgs.length > 0 && (
                          <tr data-msg={i + 1}>
                            <td colSpan={11}>
                              <ul className="space-y-0.5 text-[12px]">
                                {msgs.map((m, k) => (
                                  <li
                                    key={k}
                                    className={m.tipo === "erro" ? "fin-risco" : "fin-aviso"}
                                  >
                                    <b>Linha {i + 1}.</b> {m.texto}
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              {linhas.length === 0 && (
                <p className="fin-t2 p-6 text-center text-[13px]">
                  Todas as linhas foram excluídas. Volte e cole de novo.
                </p>
              )}
            </div>

            <div className="fin-lote-rodape">
              {erroServidor && (
                <p className="fin-erro" role="alert">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {erroServidor}
                </p>
              )}
              {simErro && (
                <p className="fin-erro" role="alert">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {simErro} Nada será
                  gravado até a conferência funcionar.
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="fin-muted text-[12px]" role="status">
                  {nErrosLocais > 0
                    ? "Corrija as linhas em vermelho: enquanto houver erro, nada pode ser gravado."
                    : simCarregando
                      ? "Conferindo as linhas com o servidor…"
                      : simAtual
                        ? simAtual.pode_gravar
                          ? "Conferido pelo servidor: pronto para gravar. É tudo ou nada."
                          : "O servidor recusou alguma linha: corrija ou exclua as marcadas."
                        : ""}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPasso("colar");
                      setErroServidor(null);
                    }}
                    disabled={busy}
                    className="fin-btn"
                  >
                    Voltar e colar de novo
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmando(true)}
                    disabled={!pronto || busy}
                    className="fin-btn fin-btn--cheio"
                  >
                    Revisar e gravar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </ModalShell>

      {confirmando && (
        <ModalShell
          title="Confirmar lançamento de várias contas"
          onClose={() => (busy ? undefined : setConfirmando(false))}
        >
          <p className="text-[13.5px] leading-relaxed">
            Lançar <b className="fin-num">{linhas.length}</b> conta{linhas.length === 1 ? "" : "s"}{" "}
            a {verbo}, cada uma com uma parcela.
          </p>
          <dl className="fin-t2 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
            <dt>Quantidade</dt>
            <dd className="fin-num fin-neutro">{linhas.length}</dd>
            <dt>Total</dt>
            <dd className="fin-num fin-neutro text-[15px] font-bold">{brl(total / 100)}</dd>
            {nAvisos > 0 && (
              <>
                <dt>Atenção</dt>
                <dd className="fin-aviso">
                  {nAvisos} linha{nAvisos === 1 ? "" : "s"} parece{nAvisos === 1 ? "" : "m"}{" "}
                  duplicada
                  {nAvisos === 1 ? "" : "s"} e {nAvisos === 1 ? "foi mantida" : "foram mantidas"}{" "}
                  por sua escolha.
                </dd>
              </>
            )}
          </dl>
          <p className="fin-muted mt-2 text-[12px]">
            Grava todas de uma vez. Se qualquer uma falhar, nada é gravado. Reenviar este mesmo lote
            não duplica.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmando(false)}
              disabled={busy}
              className="fin-btn"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={gravar}
              disabled={busy}
              className="fin-btn fin-btn--cheio"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Gravar{" "}
              {linhas.length} conta
              {linhas.length === 1 ? "" : "s"} · {brl(total / 100)}
            </button>
          </div>
        </ModalShell>
      )}
    </>
  );
}
