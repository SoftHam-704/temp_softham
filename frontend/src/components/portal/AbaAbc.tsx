import { Award, Building2 } from "lucide-react";
import { type CurvaAbc, type ErroDoPortal, type IndustriaDoPortal } from "./portalApi";
import { usePortalDados } from "./usePortalDados";
import { Carregando, EstadoVazio, Falha } from "./pecas";

export function AbaAbc({
  token,
  industria,
  aoErro,
}: {
  token: string;
  industria: IndustriaDoPortal | null;
  aoErro: (e: ErroDoPortal) => void;
}) {
  const { dados, carregando, erro } = usePortalDados<CurvaAbc>(
    token,
    industria ? `/abc?industria=${industria.id}` : null,
    aoErro,
  );
  if (!industria) {
    return (
      <EstadoVazio
        icone={<Building2 size={26} aria-hidden />}
        titulo="Selecione uma indústria"
        texto="Escolha a indústria acima para ver a sua curva ABC."
      />
    );
  }
  if (carregando) return <Carregando />;
  if (erro) return <Falha erro={erro} />;
  if (!dados || dados.itens.length === 0) {
    return (
      <EstadoVazio
        icone={<Award size={26} aria-hidden />}
        titulo="Sem dados suficientes"
        texto="É preciso ter pelo menos um pedido nos últimos 12 meses."
      />
    );
  }
  const r = dados.resumo;
  return (
    <>
      <div className="pl-card">
        <div className="pl-card-t">Resumo · últimos 12 meses</div>
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <div>
            <div className="pl-mudo">Faturamento</div>
            <div className="pl-valor">{r.total_valor_txt}</div>
          </div>
          <div>
            <div className="pl-mudo">Produtos</div>
            <div className="pl-valor">{r.total_produtos}</div>
          </div>
        </div>
        <div className="pl-resumo-abc">
          <div className="pl-classe pl-classe-A">
            <small>Classe A</small>
            <b>{r.quantidade_a}</b>
            <small>até 80% das compras</small>
          </div>
          <div className="pl-classe pl-classe-B">
            <small>Classe B</small>
            <b>{r.quantidade_b}</b>
            <small>80% a 95%</small>
          </div>
          <div className="pl-classe pl-classe-C">
            <small>Classe C</small>
            <b>{r.quantidade_c}</b>
            <small>95% a 100%</small>
          </div>
        </div>
      </div>
      <div className="pl-card" style={{ padding: 0, overflow: "hidden" }}>
        {dados.itens.map((i, n) => (
          <div
            key={`${i.codigo}-${n}`}
            className="pl-abc-linha"
            style={n === 0 ? { borderTop: 0 } : undefined}
          >
            <span className={`pl-abc-letra pl-abc-letra-${i.classe}`}>{i.classe}</span>
            <div style={{ minWidth: 0 }}>
              <div className="pl-item-cod">{i.codigo}</div>
              <div className="pl-mudo" style={{ overflowWrap: "anywhere" }}>
                {i.nome}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="pl-valor" style={{ fontSize: 14 }}>
                {i.valor_txt}
              </div>
              <div className="pl-mudo">{i.pct_acumulado_txt} acumulado</div>
            </div>
          </div>
        ))}
      </div>
      {dados.truncado && <p className="pl-mudo">Mostrando os produtos de maior valor.</p>}
    </>
  );
}
