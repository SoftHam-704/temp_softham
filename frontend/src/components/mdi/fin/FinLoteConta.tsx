import * as React from "react";
import { AlertTriangle, Calculator, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { maskMoneyBR } from "@/lib/br-format";
import { ModalShell, Secao, brl, fmtDate, inputCls, labelCls, numBR } from "../finUi";
import { hojeLocalISO } from "./finLogica";
import {
  LOTE_MAX_PARCELAS,
  gerarParcelas,
  montarPayload,
  planosLancaveis,
  totalCentavos,
  validarLote,
  type ParcelaLote,
  type RegraVenc,
} from "./finLote";
import type { OptRel } from "./FinRelatorioContas";

/* ============================================================
   Lançamento em lote (FIN parte B, 03/11/2026) — espelho do LancamentoLoteModal do V1, ajustado pelo Rito.
   O QUE É: gera UMA conta com N parcelas iguais (aluguel, mensalidade, financiamento) e a envia ao POST de criação que
   já existe (/contas-pagar|receber), que grava conta + parcelas numa transação só: tudo ou nada.
   SEGURANÇA (dinheiro): (1) PRÉVIA obrigatória e editável antes de qualquer envio; (2) validação linha a linha, com o
   número da parcela — havendo erro, nada é enviado; (3) confirmação explícita com quantidade, valor da parcela, total e
   período; (4) botão trava durante o envio (sem duplo clique); (5) mudou qualquer dado do gerador, a prévia antiga some
   (nunca se grava prévia velha); (6) falha SEM resposta do servidor avisa que pode ter gravado (confira antes de repetir).
   Fonte do cálculo e das validações: ./finLote.ts (pura, testada).
   ============================================================ */

type Modo = "pagar" | "receber";
export type CfgLote = {
  base: string;
  favLabel: string;
  favIdField: string;
  verboAcao: string;
  tipoPlano: "R" | "D";
};

export function LoteContaModal({
  modo,
  cfg,
  favs,
  centros,
  onClose,
  onSaved,
}: {
  modo: Modo;
  cfg: CfgLote;
  favs: OptRel[];
  centros: OptRel[];
  onClose: () => void;
  onSaved: (resumo: { n: number; totalCentavos: number }) => void;
}) {
  const [descricao, setDescricao] = React.useState("");
  const [favId, setFavId] = React.useState("");
  const [documento, setDocumento] = React.useState("");
  const [centro, setCentro] = React.useState("");
  const [plano, setPlano] = React.useState("");
  const [obs, setObs] = React.useState("");
  const [nTxt, setNTxt] = React.useState("12");
  const [valorTxt, setValorTxt] = React.useState("");
  const [primeiro, setPrimeiro] = React.useState(hojeLocalISO());
  const [regraTipo, setRegraTipo] = React.useState<RegraVenc["tipo"]>("mensal");
  const [diaTxt, setDiaTxt] = React.useState(String(Number(hojeLocalISO().slice(8, 10))));
  const [intervaloTxt, setIntervaloTxt] = React.useState("30");
  const [previa, setPrevia] = React.useState<{ sig: string; parcelas: ParcelaLote[] } | null>(null);
  const [tentou, setTentou] = React.useState(false);
  const [confirmando, setConfirmando] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [erroServidor, setErroServidor] = React.useState<string | null>(null);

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
      }));
    },
  });
  const planos = React.useMemo(
    () => planosLancaveis(planosRaw ?? [], cfg.tipoPlano),
    [planosRaw, cfg.tipoPlano],
  );

  const n = Number(nTxt) || 0;
  const valorCentavos = Math.round(numBR(valorTxt) * 100);
  const regra: RegraVenc =
    regraTipo === "mensal"
      ? { tipo: "mensal", dia: Number(diaTxt) || 0 }
      : { tipo: "dias", intervalo: Number(intervaloTxt) || 0 };
  /* assinatura dos dados do GERADOR: mudou, a prévia antiga não vale mais */
  const sig = JSON.stringify([n, valorCentavos, primeiro, regra]);
  const parcelas = previa && previa.sig === sig ? previa.parcelas : null;
  const velha = previa != null && previa.sig !== sig;

  const hoje = hojeLocalISO();
  const dados = {
    favorecidoId: favId,
    descricao,
    regra,
    n,
    valorParcelaCentavos: valorCentavos,
    primeiroVenc: primeiro,
  };
  const { erros, avisos } = React.useMemo(
    () => validarLote(dados, parcelas ?? [], hoje),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [favId, descricao, sig, parcelas, hoje],
  );
  const total = parcelas ? totalCentavos(parcelas) : 0;

  function calcular() {
    setTentou(true);
    setErroServidor(null);
    setPrevia({
      sig,
      parcelas: gerarParcelas({
        n,
        valorParcelaCentavos: valorCentavos,
        primeiroVenc: primeiro,
        regra,
      }),
    });
  }
  function setLinha(i: number, patch: Partial<ParcelaLote>) {
    setPrevia((p) =>
      p ? { ...p, parcelas: p.parcelas.map((x, idx) => (idx === i ? { ...x, ...patch } : x)) } : p,
    );
  }

  const nomeFav = favs.find((o) => o.value === favId)?.label ?? "";
  const pronto = parcelas != null && parcelas.length > 0 && erros.length === 0;

  async function gravar() {
    if (!pronto || busy || !parcelas) return;
    setBusy(true);
    setErroServidor(null);
    try {
      await api.post(
        cfg.base,
        montarPayload({
          descricao,
          documento,
          observacoes: obs,
          emissao: hojeLocalISO(),
          favIdField: cfg.favIdField,
          favId,
          plano,
          centro,
          parcelas,
        }),
      );
      onSaved({ n: parcelas.length, totalCentavos: total });
    } catch (e) {
      const resp = (e as { response?: { data?: { error?: string; message?: string } } })?.response;
      setConfirmando(false);
      setErroServidor(
        resp
          ? `${resp.data?.error || resp.data?.message || "O servidor recusou o lote."} Nada foi gravado.`
          : "Sem resposta do servidor. O lote pode ter sido gravado: confira a lista de contas antes de tentar de novo.",
      );
    } finally {
      setBusy(false);
    }
  }

  const erroDe = (campo: string) => tentou && erros.some((e) => e.linha === 0 && e.campo === campo);
  const bordaErro = (campo: string) => (erroDe(campo) ? "!border-[color:var(--fin-risco)]" : "");

  return (
    <>
      <ModalShell
        gaveta
        wide
        title={`Lançamento em lote — ${cfg.verboAcao.toLowerCase()}`}
        onClose={onClose}
      >
        <p className="fin-t2 mb-3 text-[12.5px] leading-relaxed">
          Gera <b>uma conta com várias parcelas iguais</b> (aluguel, mensalidade, financiamento).
          Você confere a prévia, ajusta o que precisar e só então grava: ou grava tudo, ou nada.
        </p>
        <Secao className="mb-2.5">Identificação</Secao>
        <div className="grid grid-cols-6 gap-x-3 gap-y-2.5">
          <div className="col-span-6">
            <span className={labelCls}>Descrição</span>
            <input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Ex.: Aluguel do galpão"
              className={`${inputCls} ${bordaErro("descricao")}`}
            />
          </div>
          <div className="col-span-4">
            <span className={labelCls}>{cfg.favLabel}</span>
            <select
              value={favId}
              onChange={(e) => setFavId(e.target.value)}
              className={`${inputCls} ${bordaErro("favorecido")}`}
            >
              <option value="">— Escolha —</option>
              {favs.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <span className={labelCls}>Nº documento</span>
            <input
              value={documento}
              onChange={(e) => setDocumento(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="col-span-3">
            <span className={labelCls}>Centro de custo</span>
            <select value={centro} onChange={(e) => setCentro(e.target.value)} className={inputCls}>
              <option value="">— Opcional —</option>
              {centros.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-3">
            <span className={labelCls}>Plano de contas</span>
            <select value={plano} onChange={(e) => setPlano(e.target.value)} className={inputCls}>
              <option value="">— Opcional —</option>
              {planos.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.codigo} — {p.descricao}
                </option>
              ))}
            </select>
          </div>
        </div>

        <Secao className="mb-2.5 mt-3.5" icon={<Calculator className="h-3.5 w-3.5" aria-hidden />}>
          Parcelas do lote
        </Secao>
        <div className="grid grid-cols-6 gap-x-3 gap-y-2.5">
          <div className="col-span-1">
            <span className={labelCls}>Parcelas</span>
            <input
              value={nTxt}
              onChange={(e) => setNTxt(e.target.value.replace(/\D/g, "").slice(0, 3))}
              inputMode="numeric"
              aria-label={`Número de parcelas (1 a ${LOTE_MAX_PARCELAS})`}
              className={`${inputCls} fin-num text-center ${bordaErro("parcelas")}`}
            />
          </div>
          <div className="col-span-2">
            <span className={labelCls}>Valor da parcela</span>
            <input
              value={valorTxt}
              onChange={(e) => setValorTxt(maskMoneyBR(e.target.value))}
              inputMode="numeric"
              placeholder="0,00"
              className={`${inputCls} fin-num text-right ${bordaErro("valor")}`}
            />
          </div>
          <div className="col-span-3">
            <span className={labelCls}>1º vencimento</span>
            <input
              type="date"
              value={primeiro}
              onChange={(e) => {
                setPrimeiro(e.target.value);
                if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value))
                  setDiaTxt(String(Number(e.target.value.slice(8, 10))));
              }}
              className={`${inputCls} ${bordaErro("vencimento")}`}
            />
          </div>
          <div className="col-span-4">
            <span className={labelCls}>Vencimento das demais</span>
            <select
              value={regraTipo}
              onChange={(e) => setRegraTipo(e.target.value as RegraVenc["tipo"])}
              className={inputCls}
            >
              <option value="mensal">Todo mês, no dia…</option>
              <option value="dias">A cada… dias</option>
            </select>
          </div>
          <div className="col-span-2">
            <span className={labelCls}>
              {regraTipo === "mensal" ? "Dia (1 a 31)" : "Intervalo (dias)"}
            </span>
            {regraTipo === "mensal" ? (
              <input
                value={diaTxt}
                onChange={(e) => setDiaTxt(e.target.value.replace(/\D/g, "").slice(0, 2))}
                inputMode="numeric"
                className={`${inputCls} fin-num text-center ${bordaErro("regra")}`}
              />
            ) : (
              <input
                value={intervaloTxt}
                onChange={(e) => setIntervaloTxt(e.target.value.replace(/\D/g, "").slice(0, 3))}
                inputMode="numeric"
                className={`${inputCls} fin-num text-center ${bordaErro("regra")}`}
              />
            )}
          </div>
          <div className="col-span-6">
            <span className={labelCls}>Observações</span>
            <input value={obs} onChange={(e) => setObs(e.target.value)} className={inputCls} />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="fin-muted text-[12px]">
            {velha
              ? "Os dados mudaram: calcule a prévia de novo."
              : "A 1ª parcela vence na data digitada; as demais seguem a regra."}
          </p>
          <button type="button" onClick={calcular} className="fin-btn">
            <Calculator className="h-4 w-4" aria-hidden /> Calcular prévia
          </button>
        </div>

        {parcelas && (
          <div className="fin-subcard mt-3">
            <Secao className="mb-2">Prévia — confira e ajuste</Secao>
            <div className="fin-subtab-caixa max-h-52 overflow-auto">
              <table className="fin-subtab">
                <thead className="sticky top-0">
                  <tr>
                    <th className="text-left">#</th>
                    <th className="text-left">Vencimento</th>
                    <th className="text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {parcelas.map((p, i) => {
                    const ruim = erros.some((e) => e.linha === p.numero_parcela);
                    return (
                      <tr key={p.numero_parcela} data-erro={ruim ? "1" : undefined}>
                        <td className={`fin-num ${ruim ? "fin-risco font-bold" : "fin-t2"}`}>
                          {p.numero_parcela}
                        </td>
                        <td>
                          <input
                            type="date"
                            aria-label={`Vencimento da parcela ${p.numero_parcela}`}
                            value={p.data_vencimento}
                            onChange={(e) => setLinha(i, { data_vencimento: e.target.value })}
                            className="fin-num h-7 rounded border border-[color:var(--fin-in-borda)] bg-[color:var(--fin-in-bg)] px-2 text-[12px] text-foreground focus:border-[color:var(--fin-in-foco)] focus:outline-none"
                          />
                        </td>
                        <td className="text-right">
                          <input
                            aria-label={`Valor da parcela ${p.numero_parcela}`}
                            value={p.centavos ? maskMoneyBR(String(p.centavos)) : ""}
                            onChange={(e) =>
                              setLinha(i, {
                                centavos: Math.round(numBR(maskMoneyBR(e.target.value)) * 100),
                              })
                            }
                            inputMode="numeric"
                            className="fin-num h-7 w-28 rounded border border-[color:var(--fin-in-borda)] bg-[color:var(--fin-in-bg)] px-2 text-right text-[12px] text-foreground focus:border-[color:var(--fin-in-foco)] focus:outline-none"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[12px]">
              <span className="fin-muted">
                {parcelas.length} parcela{parcelas.length === 1 ? "" : "s"} · total{" "}
                <b className="fin-num fin-neutro">{brl(total / 100)}</b>
              </span>
            </div>
          </div>
        )}

        {/* rodapé fixo: erros, avisos e ações ficam SEMPRE à vista (a prévia pode ser longa) */}
        <div className="fin-gaveta__rodape">
          {tentou && erros.length > 0 && (
            <div className="fin-erro !items-start" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div>
                <div className="font-semibold">Corrija antes de gravar (nada foi enviado):</div>
                <ul className="mt-0.5 list-disc pl-4">
                  {erros.slice(0, 3).map((e, i) => (
                    <li key={i}>{e.linha === 0 ? e.msg : `Parcela ${e.linha}: ${e.msg}`}</li>
                  ))}
                  {erros.length > 3 && <li>… e mais {erros.length - 3}.</li>}
                </ul>
              </div>
            </div>
          )}
          {parcelas && erros.length === 0 && avisos.length > 0 && (
            <p className="fin-aviso flex items-center gap-1.5 text-[12.5px]" role="status">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {avisos.join(" ")}
            </p>
          )}
          {erroServidor && (
            <p className="fin-erro" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {erroServidor}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="fin-btn">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                setTentou(true);
                if (!parcelas) return calcular();
                if (erros.length === 0) setConfirmando(true);
              }}
              disabled={busy}
              className="fin-btn fin-btn--cheio"
            >
              {parcelas ? "Revisar e gravar" : "Calcular e revisar"}
            </button>
          </div>
        </div>
      </ModalShell>

      {confirmando && parcelas && (
        <ModalShell
          title="Confirmar lançamento em lote"
          onClose={() => (busy ? undefined : setConfirmando(false))}
        >
          <p className="text-[13.5px] leading-relaxed">
            Gerar <b className="fin-num">{parcelas.length}</b> parcela
            {parcelas.length === 1 ? "" : "s"} para <b>{nomeFav}</b> — <b>{descricao.trim()}</b>.
          </p>
          <dl className="fin-t2 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
            <dt>Valor da parcela</dt>
            <dd className="fin-num fin-neutro">
              {parcelas.every((p) => p.centavos === parcelas[0].centavos)
                ? brl(parcelas[0].centavos / 100)
                : "varia (ajustado na prévia)"}
            </dd>
            <dt>Período</dt>
            <dd className="fin-num fin-neutro">
              {fmtDate(parcelas[0].data_vencimento)} a{" "}
              {fmtDate(parcelas[parcelas.length - 1].data_vencimento)}
            </dd>
            <dt>Total</dt>
            <dd className="fin-num fin-neutro text-[15px] font-bold">{brl(total / 100)}</dd>
          </dl>
          <p className="fin-muted mt-2 text-[12px]">
            Grava a conta e todas as parcelas de uma vez. Se qualquer uma falhar, nada é gravado.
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
              {parcelas.length} parcela
              {parcelas.length === 1 ? "" : "s"} · {brl(total / 100)}
            </button>
          </div>
        </ModalShell>
      )}
    </>
  );
}
