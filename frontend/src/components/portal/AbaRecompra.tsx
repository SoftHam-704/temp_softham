import { Building2, RotateCcw } from "lucide-react";
import { type ErroDoPortal, type IndustriaDoPortal, type Recompra } from "./portalApi";
import { usePortalDados } from "./usePortalDados";
import { Carregando, EstadoVazio, Falha } from "./pecas";

export function AbaRecompra({
  token,
  industria,
  aoErro,
  aoAdicionar,
}: {
  token: string;
  industria: IndustriaDoPortal | null;
  aoErro: (e: ErroDoPortal) => void;
  aoAdicionar: (linhas: string[]) => void;
}) {
  const { dados, carregando, erro } = usePortalDados<Recompra>(
    token,
    industria ? `/recompra?industria=${industria.id}` : null,
    aoErro,
  );
  if (!industria) {
    return (
      <EstadoVazio
        icone={<Building2 size={26} aria-hidden />}
        titulo="Selecione uma indústria"
        texto="Escolha a indústria acima para ver as sugestões de recompra."
      />
    );
  }
  if (carregando) return <Carregando />;
  if (erro) return <Falha erro={erro} />;
  if (!dados || dados.itens.length === 0) {
    return (
      <EstadoVazio
        icone={<RotateCcw size={26} aria-hidden />}
        titulo="Sem sugestões no momento"
        texto="Você precisa ter comprado o mesmo produto pelo menos 2 vezes para vermos um padrão de recompra."
      />
    );
  }
  return (
    <>
      <div className="pl-aviso" style={{ marginTop: 0, marginBottom: 12 }}>
        {dados.itens.length} {dados.itens.length === 1 ? "produto com prazo" : "produtos com prazo"}{" "}
        de recompra vencido. Pelo seu histórico, já deveriam ter sido pedidos.
      </div>
      {dados.itens.map((r) => (
        <div
          key={r.codigo}
          className={`pl-recompra ${r.atraso_dias >= 30 ? "pl-recompra-forte" : r.atraso_dias >= 10 ? "pl-recompra-medio" : ""}`}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div className="pl-item-cod">{r.codigo}</div>
              <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{r.nome}</div>
            </div>
            <span className="pl-selo">
              {r.atraso_dias > 0 ? `${r.atraso_dias} dias de atraso` : "no prazo"}
            </span>
          </div>
          <div className="pl-fatos">
            <span>{r.compras} compras</span>
            <span>a cada {r.intervalo_dias} dias</span>
            <span>quantidade média {r.quantidade_media_txt}</span>
            <span>última há {r.dias_desde_ultima} dias</span>
          </div>
          <div className="pl-btn-linha" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="pl-btn pl-btn-claro pl-btn-pequeno"
              onClick={() => aoAdicionar([`${r.codigo} ${r.quantidade_media_txt}`])}
            >
              Adicionar à cotação
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
