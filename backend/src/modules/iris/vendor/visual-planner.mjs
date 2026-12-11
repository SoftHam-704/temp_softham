const j = ["line", "bar", "bar-horizontal", "pie", "gauge", "heatmap"], y = ["principal", "complemento", "proximo_passo"], u = (o) => !!o && typeof o == "object" && !Array.isArray(o), E = (o) => typeof o == "number" && Number.isFinite(o) && o >= 0 && o <= 1, P = (o) => j.includes(o);
function b(o, a) {
  return o === void 0 || u(o) && a.includes(o.choice) && E(o.confidence);
}
function S(o) {
  if (!u(o) || o.version !== 1 || !["sombra", "ativo"].includes(o.mode) || !Array.isArray(o.objetos) || o.objetos.length > 100) return !1;
  const a = /* @__PURE__ */ new Set();
  return o.objetos.every((e) => !u(e) || typeof e.objectId != "string" || !e.objectId || e.objectId.length > 120 || a.has(e.objectId) ? !1 : (a.add(e.objectId), (e.eixo === void 0 || ["tempo", "categoria", "matriz", "indicador"].includes(e.eixo)) && (e.totalCompleto === void 0 || typeof e.totalCompleto == "boolean") && (e.pedidoExplicito === void 0 || P(e.pedidoExplicito)) && b(e.grafico, j) && b(e.papel, y)));
}
function A(o, a, e) {
  return a === o.chartKind ? !0 : o.chartKind === "gauge" || o.chartKind === "heatmap" || !o.x.length || !o.series.length || o.series.some((r) => r.values.length !== o.x.length || r.values.some((c) => !Number.isFinite(c))) ? !1 : a === "line" ? e.eixo === "tempo" && o.x.length >= 2 : a === "bar" || a === "bar-horizontal" ? e.eixo === "tempo" || e.eixo === "categoria" : a === "pie" ? e.totalCompleto === !0 && e.eixo === "categoria" && o.series.length === 1 && o.x.length <= 6 && o.series[0].values.every((r) => r >= 0) && o.series[0].values.some((r) => r > 0) : !1;
}
function C(o) {
  var x, I;
  const a = o.visualPlan, e = o.objects ?? [], r = S(a) && a.mode === "ativo" && new Set(e.map((i) => i.id)).size === e.length && a.objetos.every((i) => e.some((t) => t.id === i.objectId)), c = [], h = e.map((i) => {
    const t = r ? a.objetos.find((g) => g.objectId === i.id) : void 0, d = i.payload, n = { objectId: i.id, origem: "fallback", motivo: r ? "sem_decisao" : "plano_ausente_sombra_ou_invalido", papel: "legado" };
    if (c.push(n), d.kind !== "grafico" || (n.original = d.chartKind, n.aplicado = d.chartKind, !t)) return i;
    t.grafico && (n.sugerido = t.grafico.choice);
    const f = t.pedidoExplicito, m = f ?? (t.grafico && t.grafico.confidence >= 0.7 ? t.grafico.choice : void 0);
    return m ? A(d, m, t) ? (n.aplicado = m, n.origem = f ? "pedido" : "jev", n.motivo = "aplicado", m === d.chartKind ? i : { ...i, payload: { ...d, chartKind: m } }) : (n.motivo = "incompativel", i) : (n.motivo = t.grafico ? "confianca_baixa" : "sem_decisao", i);
  }), l = r ? a.objetos.filter((i) => {
    var t;
    return ((t = i.papel) == null ? void 0 : t.choice) === "principal" && i.papel.confidence >= 0.7;
  }) : [], s = l.length === 1 ? l[0].objectId : void 0, p = [], v = [];
  let _ = 0;
  for (const i of h) {
    const t = r ? a.objetos.find((g) => g.objectId === i.id) : void 0, d = c.find((g) => g.objectId === i.id), n = s && (t != null && t.papel) && t.papel.confidence >= 0.7 ? t.papel.choice : void 0, f = i.kind === "alerta" || i.payload.kind === "alerta" || !!((x = i.qualification) != null && x.caveat) || ((I = i.status) == null ? void 0 : I.tone) === "risk", m = !f && (n === "proximo_passo" || n === "complemento" && _++ >= 2);
    d.papel = m ? "proximo_passo" : f && n === "proximo_passo" ? "complemento" : n ?? "legado", (m ? p : v).push(i);
  }
  return s && v.sort((i, t) => +(t.id === s) - +(i.id === s)), { objects: v, recolhidos: p, principalId: s, registros: c };
}
function K(o, a) {
  const e = {};
  return a.forEach((r, c) => {
    e[`papel_${c}`] = { type: "choice", instructions: `Qual papel tem o bloco ${c} na resposta? Principal responde ao pedido. Complemento deve esclarecer a MESMA medida e recorte. Outra dimensão de análise deve ser próximo passo.`, criteria: {
      principal: "Resposta direta à pergunta central.",
      complemento: "Esclarece a mesma medida e recorte, sem iniciar outra análise.",
      proximo_passo: "Outra análise relacionada; oferecer para explorar depois."
    } }, r.forma && (e[`grafico_${c}`] = { type: "choice", instructions: `Qual tipo melhor apresenta o bloco ${c}, respeitando sua finalidade, estrutura e pedido explícito?`, criteria: {
      line: "Evolução em eixo temporal.",
      bar: "Comparação de poucas categorias ou períodos.",
      "bar-horizontal": "Ranking, participação ou comparação com muitos rótulos ou rótulos longos.",
      pie: "Partes não negativas de um total completo, com no máximo seis categorias.",
      gauge: "Indicador com alvo e escala conhecidos.",
      heatmap: "Matriz de duas dimensões."
    } });
  }), { state: { pergunta: o, blocos: a.map((r, c) => ({ indice: c, finalidade: r.finalidade, forma: r.forma, pedidoExplicito: r.pedidoExplicito })) }, questions: e };
}
function z(o, a, e = "sombra") {
  const r = u(a) ? a : {};
  return { version: 1, mode: e, objetos: o.map((c, h) => {
    const l = { objectId: c.objectId };
    c.forma && (l.eixo = c.forma.eixo, c.forma.totalCompleto !== void 0 && (l.totalCompleto = c.forma.totalCompleto)), c.pedidoExplicito && (l.pedidoExplicito = c.pedidoExplicito);
    const s = r[`grafico_${h}`], p = r[`papel_${h}`];
    return u(s) && s.type === "choice" && b(s, j) && (l.grafico = { choice: s.choice, confidence: s.confidence }), u(p) && p.type === "choice" && b(p, y) && (l.papel = { choice: p.choice, confidence: p.confidence }), l;
  }) };
}
export {
  y as PAPEIS_VISUAIS,
  j as TIPOS_VISUAIS,
  z as planoVisualDasRespostas,
  K as prepararPerguntasVisuais,
  C as resolverPlanoVisual,
  S as validarPlanoVisual
};
//# sourceMappingURL=visual-planner.js.map
