import * as React from "react";
import { toast } from "sonner";
import { Boxes, Eraser, FileSpreadsheet, History, Hash, Percent, Tags } from "lucide-react";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { PedCampo } from "@/components/mdi/ped/PedKit";
import { maskPercentBR } from "@/lib/br-format";
import type { ItemDigitado } from "@/lib/forms/PedidoForm";
import {
  complementosDosProdutos,
  itensForaDoMultiplo,
  ultimosPrecosDoCliente,
  type ItemForaDoMultiplo,
  type TipoComplemento,
} from "@/lib/pedido/apiProdutividade";
import { codigoNumerico } from "@/lib/pedido/formato";
import type { usePedido } from "@/lib/pedido/usePedido";
import {
  baixarExcelEmbalagem,
  nomeDoExcelEmbalagem,
  planilhaEmbalagem,
} from "@/lib/planilhas/embalagemExcel";

/* ============================================================
   AÇÕES DE PRODUTIVIDADE do editor (raspa R2, item 7) e o diálogo «PRODUTO JÁ LANÇADO» (item 6). V1 = modelo:
   `ConferenciaSection.tsx` (7 Último Preço :942-963, A Múltiplos :987-1078, P Excel Embal. :1082-1119, I Excluir Todos :674-684,
   D Conversão :1178-1190, C Cód. Original :1193-1205, 5 IPI/ST :296-345 e :907-924) e `ItemsSection.tsx:1456-1543` (produto já
   lançado). O V2 não tem a
   «Conferência» como passo (§0.6 do corpus): as ações ficam na barra dos itens, e o SERVIDOR diz o preço, a quantidade corrigida
   e o texto do complemento (`POST /orders/ultimo-preco|multiplos|complementos`, só leitura). A tela só aplica ao item; a prévia e a
   gravação de sempre recalculam. Estranheza do V1 ajustada: «Múltiplos» subia as quantidades e abria um PDF sem desfazer — aqui
   há PRÉVIA e confirmação, nunca em silêncio (C.6 da raspa).
   ============================================================ */

type Pedido = ReturnType<typeof usePedido>;

/** A quantidade que o servidor devolve («12», «1.5») no formato do campo («12», «1,5»). Só troca o separador. */
const paraCampo = (t: string) => t.replace(".", ",");

const mensagemDe = (e: unknown, generica: string): string => {
  const m = (e as { response?: { data?: { mensagem?: unknown } } })?.response?.data?.mensagem;
  return typeof m === "string" && m ? m : generica;
};

/* ------------------------------ «Produto já lançado» ------------------------------ */

export interface Duplicado {
  existente: ItemDigitado;
  /** a quantidade que o REP digitou agora */
  nova: string;
  /** o item que entraria como linha nova (usado por «Novo item») */
  novo: Omit<ItemDigitado, "chave">;
}

/**
 * V1 IS:1456-1543: sempre pergunta (o parâmetro só decide se «Novo item» aparece). Enter = «Sim, aumentar»; Esc = Cancelar.
 * O total exibido (antiga + nova) é soma de TEXTO feita por `somarQuantidades`, a mesma que o «Sim, aumentar» aplica.
 */
export function DuplicadoDialog({
  d,
  permiteNovo,
  totalTexto,
  onSomar,
  onNovo,
  onCancelar,
}: {
  d: Duplicado;
  permiteNovo: boolean;
  /** «antiga + nova», já somado em texto (null = ilegível) */
  totalTexto: (nova: string) => string | null;
  onSomar: (qtd: string) => void;
  onNovo: (qtd: string) => void;
  onCancelar: () => void;
}) {
  const [qtd, setQtd] = React.useState(d.nova);
  const [erro, setErro] = React.useState("");
  const campo = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    campo.current?.focus();
    campo.current?.select();
  }, []);
  const total = totalTexto(qtd);
  const somar = () => {
    if (!/[1-9]/.test(qtd)) {
      setErro("Informe uma quantidade maior que zero.");
      return;
    }
    onSomar(qtd);
  };
  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Produto já lançado"
      data-testid="ped-duplicado"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancelar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao">
        <FinRotulo>Entrada de item</FinRotulo>
        <h2 className="pv1-modal__titulo">Produto já lançado</h2>
        <p className="pv1-modal__texto">
          O produto <b className="ped-cod">{d.existente.produto}</b> já está na lista com quantidade{" "}
          <b>{d.existente.quantidade}</b>.
        </p>
        <label className="pv1-modal__campo">
          <span>Quantidade</span>
          <input
            ref={campo}
            value={qtd}
            inputMode="decimal"
            data-testid="ped-duplicado-qtd"
            onChange={(e) => {
              setQtd(e.target.value.replace(/[^\d,]/g, ""));
              setErro("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                somar();
              }
            }}
          />
        </label>
        <p className="pv1-modal__texto pv1-mute">
          Sim, aumentar: soma na linha existente{total ? `, total ${total}` : ""}.
          {permiteNovo ? ` Novo item: cria outra linha com ${qtd || "0"}.` : ""}
        </p>
        {erro && (
          <p className="pv1-modal__erro" role="alert">
            {erro}
          </p>
        )}
        <div className="pv1-modal__botoes">
          <button
            type="button"
            className="fin-btn"
            onClick={onCancelar}
            data-testid="ped-duplicado-cancelar"
          >
            Cancelar
          </button>
          {permiteNovo && (
            <button
              type="button"
              className="fin-btn"
              data-testid="ped-duplicado-novo"
              onClick={() =>
                /[1-9]/.test(qtd) ? onNovo(qtd) : setErro("Informe uma quantidade maior que zero.")
              }
            >
              Novo item
            </button>
          )}
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            onClick={somar}
            data-testid="ped-duplicado-somar"
          >
            Sim, aumentar
          </button>
        </div>
      </FinCard>
    </div>
  );
}

/* ------------------------------ barra de ações dos itens ------------------------------ */

type Dialogo =
  | { tipo: "multiplos"; itens: ItemForaDoMultiplo[]; chaves: string[] }
  | { tipo: "excluir" }
  | { tipo: "impostos" };

/** O percentual mascarado («150,00») passa de 100%? Comparação de TEXTO dos dígitos (sem conta): só para avisar antes do
 *  servidor recusar (a faixa é a do motor: 0 a 100%). */
const passaDeCem = (m: string): boolean => {
  const d = m.replace(/\D/g, "").replace(/^0+/, "");
  return d.length > 5 || (d.length === 5 && d > "10000");
};

/**
 * 5 · IPI/ST (V1 CS:296-345, 907-924): o percentual digitado vale para TODOS os itens; em branco = mantém o de cada item.
 * A tela só leva o percentual; quem refaz os valores com imposto é o servidor (cliente SUFRAMA continua isento, com aviso).
 */
function ImpostosDialog({
  quantos,
  onAplicar,
  onCancelar,
}: {
  quantos: number;
  onAplicar: (ipi: string, st: string) => void;
  onCancelar: () => void;
}) {
  const [ipi, setIpi] = React.useState("");
  const [st, setSt] = React.useState("");
  const campo = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => campo.current?.focus(), []);
  const passou = [ipi, st].some(passaDeCem);
  const vazio = ipi === "" && st === "";
  const aplicar = () => {
    if (!passou && !vazio) onAplicar(ipi, st);
  };
  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Atualizar IPI e ST"
      data-testid="ped-impostos"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancelar();
        if (e.key === "Enter") aplicar();
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-imp">
        <FinRotulo>Itens do pedido</FinRotulo>
        <h2 className="pv1-modal__titulo">Atualizar IPI / ST</h2>
        <p className="pv1-modal__texto">
          Vale para os {quantos} item(s). Deixe em branco para manter o valor atual de cada item; 0
          zera. O servidor refaz os valores com imposto (cliente SUFRAMA continua isento).
        </p>
        <div className="pv1-imp__campos">
          <PedCampo
            rotulo="IPI"
            valor={ipi}
            sufixo="%"
            aria="IPI em percentual"
            placeholder="manter"
            mascara={maskPercentBR}
            onMudar={setIpi}
            inputRef={campo}
            invalido={passaDeCem(ipi)}
          />
          <PedCampo
            rotulo="ST"
            valor={st}
            sufixo="%"
            aria="ST em percentual"
            placeholder="manter"
            mascara={maskPercentBR}
            onMudar={setSt}
            invalido={passaDeCem(st)}
          />
        </div>
        {passou && (
          <p className="pv1-modal__texto pv1-imp__erro" role="alert">
            O percentual vai de 0 a 100%.
          </p>
        )}
        <div className="pv1-modal__botoes">
          <button type="button" className="fin-btn" onClick={onCancelar}>
            Cancelar
          </button>
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            disabled={passou || vazio}
            onClick={aplicar}
            data-testid="ped-impostos-aplicar"
          >
            Aplicar
          </button>
        </div>
      </FinCard>
    </div>
  );
}

export function BarraProdutividade({ p }: { p: Pedido }) {
  const [ocupado, setOcupado] = React.useState("");
  const [dlg, setDlg] = React.useState<Dialogo | null>(null);
  const semItens = p.itens.length === 0;
  const semCabecalho = !p.reg.cliente || !p.reg.industria;
  const chave = () => ({
    cliente: codigoNumerico(p.reg.cliente),
    industria: codigoNumerico(p.reg.industria),
  });
  /* os itens que vão às consultas: código e quantidade em texto decimal (o MESMO que vai à prévia) */
  const comQtd = () =>
    p.itens
      .filter((i) => p.form.itemCompleto(i))
      .map((i) => ({ i, q: p.form.corpoItem(i, p.reg) }));

  const rodar = async (nome: string, f: () => Promise<void>) => {
    if (ocupado) return;
    setOcupado(nome);
    try {
      await f();
    } finally {
      setOcupado("");
    }
  };

  /* 7 · Último preço — o preço BRUTO da última venda deste cliente vira o preço-base de cada item (V1 CS:942-963) */
  const ultimoPreco = () =>
    rodar("ultimo", async () => {
      try {
        const r = await ultimosPrecosDoCliente({
          ...chave(),
          produtos: [...new Set(p.itens.map((i) => i.produto.trim()))],
          ...(p.pedido ? { pedido: p.pedido.ped_pedido } : {}),
        });
        const porCodigo = new Map(r.itens.map((x) => [x.codigo.trim().toUpperCase(), x]));
        const patches = new Map<string, Partial<ItemDigitado>>();
        for (const i of p.itens) {
          const u = porCodigo.get(i.produto.trim().toUpperCase());
          if (u) patches.set(i.chave, { bruto: paraCampo(u.preco) });
        }
        if (patches.size === 0) {
          toast.info("Nenhum histórico encontrado.");
          return;
        }
        p.alterarItens(patches);
        toast.success(`Último preço aplicado em ${patches.size} item(s).`);
      } catch (e) {
        toast.error(mensagemDe(e, "Erro ao buscar último preço."));
      }
    });

  /* A · Múltiplos / P · Excel embalagem — quem está fora do múltiplo, com a correção do SERVIDOR (V1 CS:987-1119) */
  const fora = async () => {
    const lista = comQtd();
    const r = await itensForaDoMultiplo({
      ...chave(),
      itens: lista.map(({ i, q }) => ({ produto: i.produto, quantidade: String(q.quantidade) })),
    });
    return { r, chaves: lista.map(({ i }) => i.chave) };
  };
  const multiplos = () =>
    rodar("multiplos", async () => {
      try {
        const { r, chaves } = await fora();
        if (r.itens.length === 0) {
          toast.info("Todos os itens já estão em múltiplos de embalagem.");
          return;
        }
        setDlg({ tipo: "multiplos", itens: r.itens, chaves });
      } catch (e) {
        toast.error(mensagemDe(e, "Não foi possível conferir os múltiplos agora."));
      }
    });
  const aplicarMultiplos = (itens: ItemForaDoMultiplo[], chaves: string[]) => {
    const patches = new Map<string, Partial<ItemDigitado>>();
    for (const x of itens) {
      const k = chaves[x.indice];
      if (k) patches.set(k, { quantidade: paraCampo(x.correcao) });
    }
    p.alterarItens(patches);
    toast.success(`${patches.size} item(s) ajustado(s) para o múltiplo da embalagem.`);
    setDlg(null);
  };
  const excelEmbalagem = () =>
    rodar("excel", async () => {
      try {
        const { r, chaves } = await fora();
        if (r.itens.length === 0) {
          toast.info("Nenhum item fora da embalagem.");
          return;
        }
        const seq = (indice: number) => p.itens.findIndex((i) => i.chave === chaves[indice]) + 1;
        await baixarExcelEmbalagem(
          nomeDoExcelEmbalagem(p.pedido?.ped_pedido),
          planilhaEmbalagem(r.itens, seq),
        );
        toast.success(`${r.itens.length} item(s) exportado(s) para Excel.`);
      } catch (e) {
        toast.error(mensagemDe(e, "Não foi possível gerar o Excel agora."));
      }
    });

  /* D · Conversão / C · Cód. original — o texto do cadastro vai para o COMPLEMENTO (V1 CS:1178-1205) */
  const complemento = (tipo: TipoComplemento) =>
    rodar(tipo, async () => {
      try {
        const r = await complementosDosProdutos({
          ...chave(),
          tipo,
          produtos: [...new Set(p.itens.map((i) => i.produto.trim()))],
        });
        const porCodigo = new Map(r.itens.map((x) => [x.codigo.trim().toUpperCase(), x.valor]));
        const patches = new Map<string, Partial<ItemDigitado>>();
        for (const i of p.itens) {
          const v = porCodigo.get(i.produto.trim().toUpperCase());
          if (v) patches.set(i.chave, { complemento: v });
        }
        if (patches.size === 0) {
          toast.info(
            tipo === "conversao"
              ? "Nenhum item possui conversão cadastrada."
              : "Nenhum item possui código original cadastrado.",
          );
          return;
        }
        p.alterarItens(patches);
        toast.success(
          tipo === "conversao"
            ? `Conversão aplicada em ${patches.size} item(s).`
            : `Código original aplicado em ${patches.size} item(s).`,
        );
      } catch (e) {
        toast.error(mensagemDe(e, "Não foi possível ler o cadastro agora."));
      }
    });

  /* 5 · IPI/ST — o percentual digitado vai para todos os itens (só os campos preenchidos); o servidor recalcula */
  const aplicarImpostos = (ipi: string, st: string) => {
    const patch: Partial<ItemDigitado> = { ...(ipi ? { ipi } : {}), ...(st ? { st } : {}) };
    p.alterarItens(new Map(p.itens.map((i) => [i.chave, patch])));
    const partes = [ipi ? `IPI ${ipi}%` : "", st ? `ST ${st}%` : ""].filter(Boolean);
    toast.success(
      `${partes.join(" e ")} aplicado(s) em ${p.itens.length} item(s). O servidor recalcula os valores com imposto.`,
    );
    setDlg(null);
  };

  const des = p.leitura || semItens || semCabecalho || !!ocupado;
  return (
    <>
      <div
        className="pv1-prod"
        role="group"
        aria-label="Ações nos itens"
        data-testid="ped-produtividade"
      >
        <button
          type="button"
          className="fin-btn pv1-prod__btn"
          disabled={des}
          onClick={() => void ultimoPreco()}
          title="O preço bruto da última venda deste cliente vira o preço-base de cada item (o servidor recalcula)"
          data-testid="ped-prod-ultimo-preco"
        >
          <History size={13} aria-hidden /> {ocupado === "ultimo" ? "Buscando…" : "Último preço"}
        </button>
        <button
          type="button"
          className="fin-btn pv1-prod__btn"
          disabled={des}
          onClick={() => void multiplos()}
          title="Mostra os itens fora do múltiplo da embalagem e a quantidade corrigida; você confirma"
          data-testid="ped-prod-multiplos"
        >
          <Boxes size={13} aria-hidden /> Múltiplos
        </button>
        <button
          type="button"
          className="fin-btn pv1-prod__btn"
          disabled={des}
          onClick={() => void excelEmbalagem()}
          title="Excel dos itens fora do múltiplo da embalagem (não ajusta nada)"
          data-testid="ped-prod-excel-embalagem"
        >
          <FileSpreadsheet size={13} aria-hidden /> Excel embalagem
        </button>
        <button
          type="button"
          className="fin-btn pv1-prod__btn"
          disabled={des}
          onClick={() => void complemento("conversao")}
          title="Copia a conversão do cadastro (até 15 caracteres) para o complemento de cada item"
          data-testid="ped-prod-conversao"
        >
          <Tags size={13} aria-hidden /> Conversão
        </button>
        {p.prefs.mostraCodOri && (
          <button
            type="button"
            className="fin-btn pv1-prod__btn"
            disabled={des}
            onClick={() => void complemento("original")}
            title="Copia o código original do cadastro para o complemento de cada item"
            data-testid="ped-prod-cod-original"
          >
            <Hash size={13} aria-hidden /> Cód. original
          </button>
        )}
        <button
          type="button"
          className="fin-btn pv1-prod__btn"
          disabled={des}
          onClick={() => setDlg({ tipo: "impostos" })}
          title="Digite o IPI e/ou o ST de todos os itens (em branco = mantém o de cada item)"
          data-testid="ped-prod-impostos"
        >
          <Percent size={13} aria-hidden /> IPI / ST
        </button>
        <button
          type="button"
          className="fin-btn pv1-prod__btn pv1-prod__btn--excluir"
          disabled={p.leitura || semItens || !!ocupado}
          onClick={() => setDlg({ tipo: "excluir" })}
          data-testid="ped-prod-excluir-todos"
        >
          <Eraser size={13} aria-hidden /> Excluir todos
        </button>
      </div>

      {dlg?.tipo === "multiplos" && (
        <div
          className="pv1-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Ajustar múltiplos"
          data-testid="ped-multiplos"
        >
          <FinCard className="pv1-modal__cartao pv1-mult">
            <FinRotulo>Múltiplos da embalagem</FinRotulo>
            <h2 className="pv1-modal__titulo">{dlg.itens.length} item(s) fora do múltiplo</h2>
            <p className="pv1-modal__texto">
              A quantidade sobe para o próximo múltiplo da embalagem. Confira antes de aplicar; você
              pode desfazer editando o item.
            </p>
            <table className="pv1-mult__tab">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Descrição</th>
                  <th className="pv1-al-d">Atual</th>
                  <th className="pv1-al-d">Emb.</th>
                  <th className="pv1-al-d">Sobra</th>
                  <th className="pv1-al-d">Corrigida</th>
                </tr>
              </thead>
              <tbody>
                {dlg.itens.map((x) => (
                  <tr key={x.indice}>
                    <td className="ped-cod">{x.produto}</td>
                    <td>{x.nome ?? ""}</td>
                    <td className="pv1-al-d">{paraCampo(x.quantidade)}</td>
                    <td className="pv1-al-d">{x.embalagem}</td>
                    <td className="pv1-al-d">{paraCampo(x.diferenca)}</td>
                    <td className="pv1-al-d">
                      <b>{paraCampo(x.correcao)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pv1-modal__botoes">
              <button type="button" className="fin-btn" onClick={() => setDlg(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="fin-btn fin-btn--cheio"
                data-testid="ped-multiplos-aplicar"
                onClick={() => aplicarMultiplos(dlg.itens, dlg.chaves)}
              >
                Ajustar {dlg.itens.length} item(s)
              </button>
            </div>
          </FinCard>
        </div>
      )}

      {dlg?.tipo === "impostos" && (
        <ImpostosDialog
          quantos={p.itens.length}
          onAplicar={aplicarImpostos}
          onCancelar={() => setDlg(null)}
        />
      )}

      {dlg?.tipo === "excluir" && (
        <div
          className="pv1-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Excluir todos os itens"
          data-testid="ped-excluir-todos"
        >
          <FinCard className="pv1-modal__cartao">
            <FinRotulo>Itens do pedido</FinRotulo>
            <h2 className="pv1-modal__titulo">Excluir TODOS os itens do pedido?</h2>
            <p className="pv1-modal__texto">
              {p.itens.length} item(s) saem da lista.{" "}
              {p.pedido ? "No pedido gravado, a exclusão só vale quando você gravar." : ""}
            </p>
            <div className="pv1-modal__botoes">
              <button type="button" className="fin-btn" onClick={() => setDlg(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="fin-btn pv1-acao pv1-m--vermelho"
                data-testid="ped-excluir-todos-confirmar"
                onClick={() => {
                  p.removerTodos();
                  setDlg(null);
                  toast.success("Todos os itens foram removidos.");
                }}
              >
                Excluir todos
              </button>
            </div>
          </FinCard>
        </div>
      )}
    </>
  );
}
