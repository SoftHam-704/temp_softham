import * as React from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ModalShell, Secao, brl, fmtDate, inputCls, labelCls, todayISO } from "../finUi";
import { mensagemDoErro } from "./finLogica";
import {
  BAIXA_LOTE_MAX_PARCELAS,
  assinaturaBaixa,
  avisoCaixaNegativo,
  marcadasPorPadrao,
  parcelasAbertasDaConta,
  previaVale,
  type ParcelaDaConta,
  type PreviaServidor,
} from "./finBaixaLote";

/* ============================================================
   Baixa em lote (FIN item 3, 03/11/2026) — funcionalidade NOVA do V2.
   Abre das contas marcadas na lista (Contas a Pagar/Receber). Mostra as parcelas ABERTAS dessas contas (marcadas por
   padrão só as que vencem no período filtrado) e baixa SOMENTE QUITAÇÃO TOTAL de cada uma pelo saldo em aberto do
   servidor, com a mesma data, a mesma conta de caixa/banco e a mesma observação. Juros e desconto = 0; baixa parcial,
   com juros ou desconto continua sendo a baixa individual (na ficha da conta).
   SEGURANÇA (dinheiro): (1) a lista, o total e o impacto no caixa vêm da PRÉVIA do servidor (simular=1), refeita a cada
   mudança; (2) o botão só acende com a prévia em dia e sem recusas; (3) confirmação explícita com quantidade, total e
   caixa; (4) o servidor confere de novo o total na gravação (prévia velha = recusa) e grava tudo numa transação:
   qualquer falha = nada baixado; (5) botão trava no envio e cada tentativa leva uma chave de idempotência (duplo clique
   ou reenvio não baixa duas vezes).
   Lógica pura: ./finBaixaLote.ts (testada).
   ============================================================ */

type Modo = "pagar" | "receber";
export type CfgBaixaLote = {
  base: string;
  /** campo do valor já baixado na parcela: valor_pago | valor_recebido */
  campoQuitado: string;
  /** nome do favorecido no cabeçalho da conta (da lista): fornecedor_nome | cliente_nome */
  favNomeField: string;
  verbo: string; // Pagamento | Recebimento
  verboAcao: string; // Pagar | Receber
};
export type ContaMarcada = Record<string, unknown> & { id: number };

const novaChave = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `baixa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function BaixaLoteModal({
  modo,
  cfg,
  contas,
  de,
  ate,
  onClose,
  onSaved,
}: {
  modo: Modo;
  cfg: CfgBaixaLote;
  contas: ContaMarcada[];
  /** período filtrado na lista (as parcelas dele vêm marcadas) */
  de: string;
  ate: string;
  onClose: () => void;
  onSaved: (r: { n: number; totalCentavos: number }) => void;
}) {
  const [parcelas, setParcelas] = React.useState<ParcelaDaConta[] | null>(null);
  const [erroCarga, setErroCarga] = React.useState<string | null>(null);
  const [marcadas, setMarcadas] = React.useState<Set<number>>(new Set());
  const [data, setData] = React.useState(todayISO());
  const [caixa, setCaixa] = React.useState("");
  const [obs, setObs] = React.useState("");
  const [previa, setPrevia] = React.useState<{ sig: string; dados: PreviaServidor } | null>(null);
  const [previaErro, setPreviaErro] = React.useState<string | null>(null);
  const [carregandoPrevia, setCarregandoPrevia] = React.useState(false);
  const [confirmando, setConfirmando] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [erroServidor, setErroServidor] = React.useState<string | null>(null);
  const enviandoRef = React.useRef(false);
  const chaveRef = React.useRef<{ sig: string; chave: string } | null>(null);
  const seqRef = React.useRef(0);

  const { data: contasCaixa } = useQuery({
    queryKey: ["contas", "caixaContas"],
    queryFn: async (): Promise<{ value: string; label: string }[]> => {
      const { data } = await api.get("/livro-caixa/contas");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows.map((r) => ({ value: String(r.id), label: String(r.conta_nome ?? "") }));
    },
  });
  React.useEffect(() => {
    if (!caixa && contasCaixa && contasCaixa.length > 0) setCaixa(contasCaixa[0].value);
  }, [contasCaixa, caixa]);

  /* carrega as parcelas das contas marcadas (uma consulta de detalhe por conta; a lista só traz o cabeçalho) */
  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const respostas = await Promise.all(contas.map((c) => api.get(`${cfg.base}/${c.id}`)));
        if (!vivo) return;
        const todas = respostas.flatMap((r, i) => {
          const det = (r.data?.data ?? r.data ?? {}) as Record<string, unknown>;
          return parcelasAbertasDaConta(
            { ...det, id: det.id ?? contas[i].id },
            cfg.campoQuitado,
            String(contas[i][cfg.favNomeField] ?? ""),
          );
        });
        setParcelas(todas);
        setMarcadas(marcadasPorPadrao(todas, de, ate));
      } catch (e) {
        if (vivo)
          setErroCarga(mensagemDoErro(e, "Não consegui carregar as parcelas das contas marcadas."));
      }
    })();
    return () => {
      vivo = false;
    };
    // as contas marcadas são fixas enquanto a gaveta está aberta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ids = React.useMemo(
    () => (parcelas ?? []).filter((p) => marcadas.has(p.parcelaId)).map((p) => p.parcelaId),
    [parcelas, marcadas],
  );
  const sig = assinaturaBaixa(ids, data, caixa, obs);
  const previaAtual = previaVale(previa, sig) ? previa.dados : null;
  const porId = new Map((previaAtual?.parcelas ?? []).map((p) => [p.id_parcela, p]));

  /* prévia do servidor: refeita a cada mudança (com pequena espera, para não disparar a cada tecla) */
  React.useEffect(() => {
    if (!parcelas || ids.length === 0 || !caixa || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      setPreviaErro(null);
      return;
    }
    const minha = ++seqRef.current;
    setCarregandoPrevia(true);
    setPreviaErro(null);
    const t = setTimeout(async () => {
      try {
        const { data: resp } = await api.post(`/financeiro/baixa-lote?simular=1`, {
          tipo: modo,
          ids_parcela: ids,
          data,
          id_conta_caixa: Number(caixa),
          observacoes: obs.trim() || null,
        });
        if (seqRef.current !== minha) return;
        setPrevia({ sig, dados: (resp?.data ?? resp) as PreviaServidor });
      } catch (e) {
        if (seqRef.current !== minha) return;
        setPreviaErro(mensagemDoErro(e, "Não consegui conferir a baixa com o servidor."));
      } finally {
        if (seqRef.current === minha) setCarregandoPrevia(false);
      }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parcelas, sig]);

  const dataOk = /^\d{4}-\d{2}-\d{2}$/.test(data);
  const pronto =
    previaAtual != null &&
    previaAtual.pode_gravar &&
    ids.length > 0 &&
    ids.length <= BAIXA_LOTE_MAX_PARCELAS &&
    dataOk;
  const aviso = avisoCaixaNegativo(modo, previaAtual);
  const totalC = previaAtual?.total_centavos ?? 0;
  const nomeCaixa = contasCaixa?.find((c) => c.value === caixa)?.label ?? "";

  function alternar(id: number) {
    setErroServidor(null);
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else if (n.size < BAIXA_LOTE_MAX_PARCELAS) n.add(id);
      return n;
    });
  }

  async function baixar() {
    if (!pronto || enviandoRef.current || !previaAtual) return;
    enviandoRef.current = true; // trava síncrona: duplo clique = 1 POST
    setBusy(true);
    setErroServidor(null);
    if (!chaveRef.current || chaveRef.current.sig !== sig)
      chaveRef.current = { sig, chave: novaChave() };
    try {
      const { data: resp } = await api.post(`/financeiro/baixa-lote`, {
        tipo: modo,
        ids_parcela: ids,
        data,
        id_conta_caixa: Number(caixa),
        observacoes: obs.trim() || null,
        total_esperado: previaAtual.total_centavos / 100,
        chave_idempotencia: chaveRef.current.chave,
      });
      const d = (resp?.data ?? {}) as { baixadas?: number; total_centavos?: number };
      onSaved({ n: d.baixadas ?? ids.length, totalCentavos: d.total_centavos ?? totalC });
    } catch (e) {
      const resp = (e as { response?: unknown })?.response;
      setConfirmando(false);
      setErroServidor(
        resp
          ? `${mensagemDoErro(e, "O servidor recusou a baixa.")} Nada foi baixado.`
          : "Sem resposta do servidor. A baixa pode ter sido feita. Se tentar de novo, o mesmo lote não é baixado duas vezes — mas confira a lista se o servidor reiniciou nesse meio tempo.",
      );
    } finally {
      enviandoRef.current = false;
      setBusy(false);
    }
  }

  const verbo = cfg.verbo.toLowerCase();

  return (
    <>
      <ModalShell
        gaveta
        wide
        title={`Baixa em lote — ${cfg.verboAcao.toLowerCase()}`}
        onClose={() => (busy ? undefined : onClose())}
      >
        <p className="fin-t2 mb-3 text-[12.5px] leading-relaxed">
          Quita <b>por inteiro</b> as parcelas marcadas, cada uma pelo seu saldo em aberto. Para{" "}
          {verbo} parcial, com juros ou desconto, use a baixa da própria parcela.
        </p>

        <Secao className="mb-2.5">{cfg.verbo}</Secao>
        <div className="grid grid-cols-4 gap-x-3 gap-y-2.5">
          <div className="col-span-2">
            <span className={labelCls}>Data</span>
            <input
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              className={inputCls}
              aria-invalid={dataOk ? undefined : true}
            />
          </div>
          <div className="col-span-2">
            <span className={labelCls}>Conta de caixa/banco</span>
            <select value={caixa} onChange={(e) => setCaixa(e.target.value)} className={inputCls}>
              {(contasCaixa ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-4">
            <span className={labelCls}>Observações (iguais para todas)</span>
            <input value={obs} onChange={(e) => setObs(e.target.value)} className={inputCls} />
          </div>
        </div>

        {previaAtual && ids.length > 0 && (
          <dl
            className="fin-subcard fin-t2 mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]"
            data-baixa-resumo
          >
            <dt>Parcelas</dt>
            <dd className="fin-num fin-neutro text-right">{previaAtual.total_parcelas}</dd>
            <dt>Total a {cfg.verboAcao.toLowerCase()}</dt>
            <dd className="fin-num fin-neutro text-right text-[14px] font-bold">
              {brl(totalC / 100)}
            </dd>
            <dt>Caixa “{previaAtual.caixa.nome}”: hoje</dt>
            <dd className="fin-num text-right">
              {brl(previaAtual.caixa.saldo_atual_centavos / 100)}
            </dd>
            <dt>Depois da baixa</dt>
            <dd
              className={`fin-num text-right font-semibold ${previaAtual.caixa.saldo_apos_centavos < 0 ? "fin-risco" : "fin-ok"}`}
            >
              {brl(previaAtual.caixa.saldo_apos_centavos / 100)}
            </dd>
          </dl>
        )}
        <Secao className="mb-2 mt-3.5">
          Parcelas abertas das {contas.length} conta{contas.length === 1 ? "" : "s"} marcada
          {contas.length === 1 ? "" : "s"}
        </Secao>
        {erroCarga ? (
          <p className="fin-erro" role="alert">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {erroCarga}
          </p>
        ) : parcelas == null ? (
          <p className="fin-t2 py-4 text-center text-[13px]">carregando as parcelas…</p>
        ) : parcelas.length === 0 ? (
          <p className="fin-t2 py-4 text-center text-[13px]">
            As contas marcadas não têm parcela aberta para baixar.
          </p>
        ) : (
          <div className="fin-subtab-caixa max-h-[13rem] overflow-auto" data-baixa-lista>
            <table className="fin-subtab">
              <thead className="sticky top-0">
                <tr>
                  <th className="w-8" />
                  <th className="text-left">Conta</th>
                  <th className="text-left">Parc.</th>
                  <th className="text-left">Vence</th>
                  <th className="text-right">Baixar</th>
                </tr>
              </thead>
              <tbody>
                {parcelas.map((p) => {
                  const on = marcadas.has(p.parcelaId);
                  const pv = porId.get(p.parcelaId);
                  const recusada = on && pv != null && !pv.ok;
                  return (
                    <tr key={p.parcelaId} data-erro={recusada ? "1" : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => alternar(p.parcelaId)}
                          aria-label={`Baixar a parcela ${p.numero} de ${p.contaDescricao}`}
                          className="h-4 w-4 accent-[color:var(--fin-acao)]"
                        />
                      </td>
                      <td>
                        <div className="fin-neutro truncate" title={p.contaDescricao}>
                          {p.contaDescricao}
                        </div>
                        {p.favorecido && (
                          <div className="fin-muted truncate text-[12px]">{p.favorecido}</div>
                        )}
                        {recusada && <div className="fin-risco text-[12px]">{pv?.erro}</div>}
                      </td>
                      <td className="fin-num fin-t2">{p.numero}</td>
                      <td className="fin-num fin-t2">{fmtDate(p.vencimento)}</td>
                      <td className="fin-num text-right">
                        {on ? (
                          pv ? (
                            brl(pv.saldo_centavos / 100)
                          ) : (
                            <span className="fin-muted">…</span>
                          )
                        ) : (
                          <span className="fin-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="fin-gaveta__rodape">
          {erroServidor && (
            <p className="fin-erro" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {erroServidor}
            </p>
          )}
          {previaErro && (
            <p className="fin-erro" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {previaErro} Nada será
              baixado até a conferência funcionar.
            </p>
          )}
          {previaAtual && !previaAtual.pode_gravar && (
            <p className="fin-erro" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />{" "}
              {previaAtual.parcelas_com_erro} parcela
              {previaAtual.parcelas_com_erro === 1 ? " não pode" : "s não podem"} ser baixada
              {previaAtual.parcelas_com_erro === 1 ? "" : "s"}. Desmarque-
              {previaAtual.parcelas_com_erro === 1 ? "a" : "as"} para continuar.
            </p>
          )}
          {aviso && (
            <p className="fin-aviso flex items-center gap-1.5 text-[12.5px]" role="status">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden /> {aviso}
            </p>
          )}
          {ids.length === 0 && parcelas != null && parcelas.length > 0 && (
            <p className="fin-muted text-[12.5px]" role="status">
              Marque ao menos uma parcela.
            </p>
          )}
          {carregandoPrevia && (
            <p className="fin-muted text-[12.5px]" role="status">
              Conferindo com o servidor…
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy} className="fin-btn">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              disabled={!pronto || busy}
              className="fin-btn fin-btn--cheio"
            >
              Revisar e baixar
            </button>
          </div>
        </div>
      </ModalShell>

      {confirmando && previaAtual && (
        <ModalShell
          title="Confirmar baixa em lote"
          onClose={() => (busy ? undefined : setConfirmando(false))}
        >
          <p className="text-[13.5px] leading-relaxed">
            Quitar <b className="fin-num">{ids.length}</b> parcela{ids.length === 1 ? "" : "s"} em{" "}
            <b className="fin-num">{fmtDate(data)}</b>, na conta <b>{nomeCaixa}</b>.
          </p>
          <dl className="fin-t2 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
            <dt>Quantidade</dt>
            <dd className="fin-num fin-neutro">{ids.length}</dd>
            <dt>Total</dt>
            <dd className="fin-num fin-neutro text-[15px] font-bold">{brl(totalC / 100)}</dd>
            <dt>Caixa depois</dt>
            <dd className="fin-num fin-neutro">
              {brl(previaAtual.caixa.saldo_apos_centavos / 100)}
            </dd>
          </dl>
          <p className="fin-muted mt-2 text-[12px]">
            Baixa todas de uma vez, cada uma por inteiro. Se qualquer uma falhar, nada é baixado.
            Reenviar este mesmo lote não baixa duas vezes. Para desfazer, estorne cada baixa na
            ficha da conta.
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
              onClick={baixar}
              disabled={busy}
              className="fin-btn fin-btn--cheio"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {cfg.verboAcao}{" "}
              {ids.length} parcela{ids.length === 1 ? "" : "s"} · {brl(totalC / 100)}
            </button>
          </div>
        </ModalShell>
      )}
    </>
  );
}
