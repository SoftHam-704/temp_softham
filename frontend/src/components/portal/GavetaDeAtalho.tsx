import { useEffect, useRef, useState } from "react";
import { RotateCcw, AlertTriangle, FileText, X } from "lucide-react";
import {
  ErroDoPortal,
  chamarPortal,
  type IndustriaDoPortal,
  type ListaDeProdutos,
  type Painel,
} from "./portalApi";
import { Carregando } from "./pecas";

export type ModoDoAtalho = "mix" | "esquecidos" | "catalogo";

interface ItemDaGaveta {
  codigo: string;
  nome: string | null;
  /** o que o lojista digitou (texto: nunca vira conta) */
  quantidade: string;
  marcado: boolean;
  /** só no catálogo: preço pronto do servidor */
  preco_txt?: string;
}

const TITULO: Record<ModoDoAtalho, string> = {
  mix: "Repetir meu mix",
  esquecidos: "Esquecidos",
  catalogo: "Catálogo",
};

const QUANTIDADE_VALIDA = /^\d{1,7}([.,]\d{1,3})?$/;

/** Linha no formato que a cotação entende: `código quantidade`. Quantidade em branco ou torta = 1. */
function linhaDe(i: ItemDaGaveta): string {
  const q = i.quantidade.trim();
  return `${i.codigo} ${QUANTIDADE_VALIDA.test(q) ? q : "1"}`;
}

/**
 * Atalhos de cotação (mix, esquecidos, catálogo): escolhe os produtos e eles viram linhas `código quantidade` na caixa de
 * texto da cotação. Quem calcula é sempre a PRÉVIA do servidor; aqui só se monta o texto.
 */
export function GavetaDeAtalho({
  modo,
  token,
  industria,
  painel,
  aoConfirmar,
  aoFechar,
  aoErro,
}: {
  modo: ModoDoAtalho;
  token: string;
  industria: IndustriaDoPortal;
  painel: Painel | null;
  aoConfirmar: (linhas: string[]) => void;
  aoFechar: () => void;
  aoErro: (e: ErroDoPortal) => void;
}) {
  const [itens, setItens] = useState<ItemDaGaveta[]>([]);
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [categorias, setCategorias] = useState<{ id: number; nome: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [falha, setFalha] = useState("");
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (modo === "mix") {
      setItens(
        (painel?.ultimo_pedido?.itens ?? []).map((i) => ({
          codigo: i.codigo,
          nome: i.nome,
          quantidade: i.quantidade_txt,
          marcado: true,
        })),
      );
    } else if (modo === "esquecidos") {
      setItens(
        (painel?.esquecidos ?? []).map((i) => ({
          codigo: i.codigo,
          nome: i.nome,
          quantidade: "1",
          marcado: false,
        })),
      );
    }
  }, [modo, painel]);

  /** Catálogo: busca paginada no servidor (preço pronto do motor do pedido). */
  async function buscarCatalogo(deslocamento: number, q: string, cat: string) {
    setCarregando(true);
    setFalha("");
    try {
      const qs = new URLSearchParams({
        industria: String(industria.id),
        limit: "20",
        offset: String(deslocamento),
      });
      if (q.trim()) qs.set("q", q.trim());
      if (cat) qs.set("categoria", cat);
      const r = await chamarPortal<ListaDeProdutos>(token, "GET", `/produtos?${qs.toString()}`);
      const novos: ItemDaGaveta[] = r.dados.produtos.map((p) => ({
        codigo: p.codigo,
        nome: p.nome,
        quantidade: "1",
        marcado: false,
        preco_txt: p.preco_txt,
      }));
      setItens((atual) => (deslocamento === 0 ? novos : [...atual, ...novos]));
      setTotal(r.dados.total);
      if (deslocamento === 0) setCategorias(r.dados.categorias);
    } catch (e) {
      if (e instanceof ErroDoPortal) {
        aoErro(e);
        setFalha(e.texto);
      }
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    if (modo !== "catalogo") return;
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(
      () => void buscarCatalogo(0, busca, categoria),
      busca ? 350 : 0,
    );
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, busca, categoria]);

  const marcados = itens.filter((i) => i.marcado);
  const Icone = modo === "mix" ? RotateCcw : modo === "esquecidos" ? AlertTriangle : FileText;

  return (
    <div
      className="pl-fundo"
      role="dialog"
      aria-modal="true"
      aria-label={TITULO[modo]}
      onClick={(e) => {
        if (e.target === e.currentTarget) aoFechar();
      }}
    >
      <div className="pl-gaveta" data-testid="gaveta">
        <div className="pl-gaveta-topo">
          <strong style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Icone size={16} aria-hidden /> {TITULO[modo]}
          </strong>
          <button type="button" className="pl-pag-btn" aria-label="Fechar" onClick={aoFechar}>
            <X size={16} />
          </button>
        </div>
        {modo === "catalogo" && (
          <div style={{ padding: "10px 16px 0", display: "grid", gap: 8 }}>
            <input
              className="pl-campo"
              placeholder="Buscar por código ou nome"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              maxLength={80}
            />
            {categorias.length > 0 && (
              <select
                className="pl-campo"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
              >
                <option value="">Todas as categorias</option>
                {categorias.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.nome}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className="pl-gaveta-corpo">
          {itens.length === 0 && !carregando && (
            <p className="pl-mudo" style={{ padding: "16px 0" }}>
              {modo === "catalogo" ? "Nenhum produto encontrado." : "Nada por aqui por enquanto."}
            </p>
          )}
          {itens.map((i, n) => (
            <label key={`${i.codigo}-${n}`} className="pl-gaveta-item">
              <input
                type="checkbox"
                checked={i.marcado}
                onChange={(e) =>
                  setItens((atual) =>
                    atual.map((x, k) => (k === n ? { ...x, marcado: e.target.checked } : x)),
                  )
                }
                aria-label={`Incluir ${i.codigo}`}
              />
              <span style={{ minWidth: 0 }}>
                <span className="pl-item-cod">{i.codigo}</span>
                <span className="pl-mudo" style={{ display: "block", overflowWrap: "anywhere" }}>
                  {i.nome}
                  {i.preco_txt ? ` · ${i.preco_txt}` : ""}
                </span>
              </span>
              <input
                className="pl-qtd"
                inputMode="decimal"
                aria-label={`Quantidade de ${i.codigo}`}
                value={i.quantidade}
                onChange={(e) =>
                  setItens((atual) =>
                    atual.map((x, k) => (k === n ? { ...x, quantidade: e.target.value } : x)),
                  )
                }
              />
            </label>
          ))}
          {carregando && <Carregando />}
          {falha && <div className="pl-erro">{falha}</div>}
          {modo === "catalogo" && !carregando && itens.length < total && (
            <div className="pl-btn-linha">
              <button
                type="button"
                className="pl-btn pl-btn-claro pl-btn-pequeno"
                onClick={() => void buscarCatalogo(itens.length, busca, categoria)}
              >
                Mostrar mais
              </button>
            </div>
          )}
        </div>
        <div className="pl-gaveta-pe">
          <button
            type="button"
            className="pl-btn pl-btn-primario pl-btn-bloco"
            disabled={marcados.length === 0}
            onClick={() => {
              aoConfirmar(marcados.map(linhaDe));
              aoFechar();
            }}
          >
            Colocar na cotação ({marcados.length})
          </button>
        </div>
      </div>
    </div>
  );
}
