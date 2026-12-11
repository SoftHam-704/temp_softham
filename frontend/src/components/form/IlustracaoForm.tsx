import "./cad-escuro.css";
import escudoApagado from "@/assets/escudo-apagado.webp";
import escudoAceso from "@/assets/escudo-aceso.webp";

/* ============================================================
   IlustracaoForm — a ilustração que "alegra" o tema escuro dos cadastros (piloto em Indústrias).
   Dois quadros do emblema (o mais apagado e o mais aceso do GIF aprovado, em Design system/referencias/) ficam
   sobrepostos; só a OPACIDADE do aceso anima (ciclo de ~3,6 s, curva da casa). O preto do quadro some sobre o
   fundo escuro por `mix-blend-mode: screen`. Decorativa (aria-hidden); sem movimento em prefers-reduced-motion
   (fica o quadro apagado). Tamanho FIXO: não causa salto de layout. Estilo em cad-escuro.css.
   ============================================================ */

export function IlustracaoForm({
  tamanho = 96,
  className = "",
  margem,
}: {
  /** lado do quadrado em px (os arquivos têm 240px: nítido até 120px em tela 2x) */
  tamanho?: number;
  className?: string;
  /** margem vertical negativa para a ilustração não aumentar a altura de uma faixa (ex.: o cabeçalho da ficha) */
  margem?: number;
}) {
  return (
    <span
      aria-hidden
      data-ilustracao="escudo"
      className={`cad-ilustra ${className}`.trim()}
      style={{
        width: tamanho,
        height: tamanho,
        ...(margem != null ? { marginTop: margem, marginBottom: margem } : null),
      }}
    >
      <img
        src={escudoApagado}
        alt=""
        width={tamanho}
        height={tamanho}
        draggable={false}
        className="cad-ilustra__q cad-ilustra__q--apagado"
      />
      <img
        src={escudoAceso}
        alt=""
        width={tamanho}
        height={tamanho}
        draggable={false}
        className="cad-ilustra__q cad-ilustra__q--aceso"
      />
    </span>
  );
}
