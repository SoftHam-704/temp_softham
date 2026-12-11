import { Building2, Lightbulb, Star, TrendingUp } from "lucide-react";
import { type EstadoDeDados } from "./usePortalDados";
import { type IndustriaDoPortal, type Painel } from "./portalApi";
import { Carregando, EstadoVazio, Falha } from "./pecas";

/** Meu painel: só o que o servidor mediu (nada de gráfico: sem conta de dinheiro na tela). */
export function AbaPainel({
  industria,
  painel,
  aoAdicionar,
}: {
  industria: IndustriaDoPortal | null;
  painel: EstadoDeDados<Painel>;
  aoAdicionar: (linhas: string[]) => void;
}) {
  if (!industria) {
    return (
      <EstadoVazio
        icone={<Building2 size={26} aria-hidden />}
        titulo="Selecione uma indústria"
        texto="Escolha a indústria acima para ver o seu painel."
      />
    );
  }
  if (painel.carregando) return <Carregando />;
  if (painel.erro) return <Falha erro={painel.erro} />;
  const d = painel.dados;
  if (!d) return null;
  const vazio =
    d.mensal.length === 0 &&
    d.top_produtos.length === 0 &&
    d.esquecidos.length === 0 &&
    d.sugestoes.length === 0 &&
    !d.ultimo_pedido;
  if (vazio) {
    return (
      <EstadoVazio
        icone={<TrendingUp size={26} aria-hidden />}
        titulo="Ainda sem histórico"
        texto="Quando você comprar desta indústria, o seu painel aparece aqui."
      />
    );
  }
  return (
    <>
      {d.ultimo_pedido && (
        <div className="pl-card">
          <div className="pl-card-t">Último pedido</div>
          <div style={{ fontWeight: 700 }}>
            Há {d.ultimo_pedido.dias} {d.ultimo_pedido.dias === 1 ? "dia" : "dias"} ·{" "}
            {d.ultimo_pedido.itens.length}{" "}
            {d.ultimo_pedido.itens.length === 1 ? "produto" : "produtos"}
          </div>
          <div className="pl-btn-linha">
            <button
              type="button"
              className="pl-btn pl-btn-primario pl-btn-pequeno"
              onClick={() =>
                aoAdicionar(d.ultimo_pedido!.itens.map((i) => `${i.codigo} ${i.quantidade_txt}`))
              }
            >
              Repetir este pedido
            </button>
          </div>
        </div>
      )}
      {d.mensal.length > 0 && (
        <div className="pl-card">
          <div className="pl-card-t">
            <TrendingUp size={14} aria-hidden /> Compras por mês
          </div>
          {d.mensal.map((m) => (
            <div key={m.mes} className="pl-lista-linha">
              <span>{m.mes}</span>
              <span className="pl-valor" style={{ fontSize: 14 }}>
                {m.total_txt}
              </span>
            </div>
          ))}
        </div>
      )}
      {d.top_produtos.length > 0 && (
        <div className="pl-card">
          <div className="pl-card-t">
            <Star size={14} aria-hidden /> Mais comprados
          </div>
          {d.top_produtos.map((p) => (
            <div key={p.codigo} className="pl-lista-linha">
              <div style={{ minWidth: 0 }}>
                <div className="pl-item-cod">{p.codigo}</div>
                <div className="pl-mudo" style={{ overflowWrap: "anywhere" }}>
                  {p.nome}
                </div>
              </div>
              <span className="pl-valor" style={{ fontSize: 14 }}>
                {p.total_comprado_txt}
              </span>
            </div>
          ))}
        </div>
      )}
      {d.esquecidos.length > 0 && (
        <div className="pl-card">
          <div className="pl-card-t">Faz tempo que você não pede</div>
          {d.esquecidos.map((p) => (
            <div key={p.codigo} className="pl-lista-linha">
              <div style={{ minWidth: 0 }}>
                <div className="pl-item-cod">{p.codigo}</div>
                <div className="pl-mudo" style={{ overflowWrap: "anywhere" }}>
                  {p.nome} · última compra {p.ultima_compra}
                </div>
              </div>
              <button
                type="button"
                className="pl-btn pl-btn-claro pl-btn-pequeno"
                onClick={() => aoAdicionar([`${p.codigo} 1`])}
              >
                Cotar
              </button>
            </div>
          ))}
        </div>
      )}
      {d.sugestoes.length > 0 && (
        <div className="pl-card">
          <div className="pl-card-t">
            <Lightbulb size={14} aria-hidden /> Outros lojistas compram
          </div>
          {d.sugestoes.map((p) => (
            <div key={p.codigo} className="pl-lista-linha">
              <div style={{ minWidth: 0 }}>
                <div className="pl-item-cod">{p.codigo}</div>
                <div className="pl-mudo" style={{ overflowWrap: "anywhere" }}>
                  {p.nome}
                </div>
              </div>
              <button
                type="button"
                className="pl-btn pl-btn-claro pl-btn-pequeno"
                onClick={() => aoAdicionar([`${p.codigo} 1`])}
              >
                Cotar
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
