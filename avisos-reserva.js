/* FROTA MASTER - Avisos com som das reservas (com a página aberta).
   Solicitante: aviso quando a reserva é aprovada/recusada.
   Administrador: aviso quando chega uma nova solicitação. */
(function () {
  "use strict";
  var visto = { reserva: null, admin: null };
  var ctx = null;
  function liberarSom() {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === "running") return Promise.resolve(true);
      return Promise.race([
        Promise.resolve(ctx.resume()).then(function () { return ctx.state === "running"; }, function () { return false; }),
        new Promise(function (resolve) { setTimeout(function () { resolve(false); }, 1500); })
      ]);
    } catch (e) { return Promise.resolve(false); }
  }
  function som() {
    if (!ctx || ctx.state !== "running") return false;
    try {
      [0, 0.22].forEach(function (t, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = i ? 1046 : 784; o.type = "sine";
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35);
        o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.4);
      });
      return true;
    } catch (e) { return false; }
  }
  // Uma tentativa automática após gesto; o teste explícito pode tentar novamente.
  document.addEventListener("click", function lib(ev) {
    if (!ev.isTrusted || (ev.target && ev.target.closest && ev.target.closest('[data-acao="testar-avisos"]'))) return;
    document.removeEventListener("click", lib, true);
    liberarSom();
    // Mantém as notificações do solicitante na página separada de reservas.
    try {
      if (!document.getElementById("saidaVeiculos") && "Notification" in window && Notification.permission === "default" && window.top === window.self) {
        Promise.resolve(Notification.requestPermission()).catch(function () {});
      }
    } catch (e) {}
  }, true);

  function faixa(titulo, texto, cor) {
    var d = document.createElement("div");
    d.setAttribute("role", "alert");
    d.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;max-width:92vw;width:420px;background:" + cor + ";color:#fff;border-radius:12px;padding:12px 40px 12px 14px;box-shadow:0 8px 24px rgba(0,0,0,.3);font:14px/1.35 system-ui,sans-serif";
    d.innerHTML = "<b style='display:block;font-size:15px;margin-bottom:2px'></b><span></span><button aria-label='Fechar' style='position:absolute;top:6px;right:8px;background:none;border:0;color:#fff;font-size:20px;cursor:pointer'>×</button>";
    d.querySelector("b").textContent = titulo; d.querySelector("span").textContent = texto;
    d.querySelector("button").onclick = function () { d.remove(); };
    document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.remove(); }, 15000);
  }
  function vibrar() { try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {} }
  function status() {
    var audio = ctx && ctx.state === "running" ? "Som na página liberado." : "O som da página ainda não foi testado.";
    return audio + (window.FMReservasPush ? " " + window.FMReservasPush.status() : "");
  }
  async function testar() {
    var push = window.FMReservasPush, audio = liberarSom();
    // A permissão de push deve ser solicitada no mesmo gesto do botão.
    var remoto = push ? push.ativar() : Promise.resolve(false);
    var pronto = await audio;
    faixa("Teste de notificações", pronto ? "Som na página liberado. O teste do aparelho é exibido separadamente quando ativado." : "Não consegui liberar o som na página. Confira as permissões de áudio e o volume do aparelho.", pronto ? "#198754" : "#6c757d");
    if (!await remoto && pronto) som();
  }
  function avisar(titulo, texto, cor, apenasFaixa) {
    faixa(titulo, texto, cor);
    if (!apenasFaixa) { som(); vibrar(); }
    try {
      if (!apenasFaixa && "Notification" in window && Notification.permission === "granted") {
        var n = new Notification(titulo, { body: texto, icon: "./icon-192.png", tag: titulo + texto });
        n.onclick = function () { window.focus(); n.close(); };
      }
    } catch (e) {}
    try { var t0 = document.title; document.title = "🔔 " + titulo; setTimeout(function () { document.title = t0; }, 8000); } catch (e) {}
  }
  function situacao(s, campo) { var p = s[campo] || {}; return [p.situacao || "", p.solicitadoEm || "", p.enviadoEm || "", p.analisadoEm || ""].join("|"); }
  function mapa(l) { var m = {}; l.forEach(function (s) { m[s.id] = {status:s.status, edicao:situacao(s,"pedidoEdicao"), cancelamento:situacao(s,"pedidoCancelamento")}; }); return m; }
  function avisarPedidos(s, anterior, administrador) {
    [["pedidoEdicao","edicao","Edição"],["pedidoCancelamento","cancelamento","Cancelamento"]].forEach(function (c) {
      var p = s[c[0]];
      if (!p || (anterior && anterior[c[1]] === situacao(s,c[0]))) return;
      var pendente = p.situacao === "Pendente" || p.situacao === "Aguardando confirmação";
      if (administrador !== pendente) return;
      avisar(c[2] + (administrador ? " aguardando análise" : ": " + p.situacao), (s.solicitante || "") + " · " + s.placa + (p.resposta ? " · " + p.resposta : ""), administrador ? "#0d6efd" : "#198754");
    });
  }

  window.FMAvisos = {
    status: status, testar: testar,
    // Lista das solicitações do próprio usuário.
    reserva: function (minhas) {
      var antes = visto.reserva; visto.reserva = mapa(minhas);
      if (!antes) return;
      minhas.forEach(function (s) {
        avisarPedidos(s, antes[s.id], false);
        if (antes[s.id] && antes[s.id].status === s.status) return;
        if (s.status === "Aprovada") avisar("Reserva aprovada ✅", s.placa + " · " + (s.destino || "") + (s.numeroReserva ? " · Nº " + s.numeroReserva : ""), "#198754");
        else if (s.status === "Recusada") avisar("Reserva recusada", s.placa + (s.motivoRecusa ? " · Motivo: " + s.motivoRecusa : ""), "#dc3545");
      });
    },
    // Lista completa para o administrador.
    admin: function (lista) {
      var antes = visto.admin; visto.admin = mapa(lista);
      if (!antes) return;
      lista.forEach(function (s) {
        avisarPedidos(s, antes[s.id], true);
        if (antes[s.id] && antes[s.id].status === s.status) return;
        if (s.status === "Pendente" && !antes[s.id]) avisar("Nova solicitação de reserva", (s.solicitante || "") + " · " + s.placa + " · " + (s.destino || ""), "#0d6efd", !!(window.FMReservasPush && window.FMReservasPush.ativo()));
        else if (s.status === "Cancelada" && antes[s.id] && antes[s.id].status === "Aprovada") avisar("Cancelamento aprovado", (s.solicitante || "") + " · " + s.placa + (s.numeroReserva ? " · Nº " + s.numeroReserva : ""), "#6c757d");
        else if (s.status === "Devolução informada") avisar("Devolução informada", (s.solicitante || "") + " · " + s.placa, "#0dcaf0");
      });
    },
    limpar: function () { visto.reserva = null; visto.admin = null; }
  };
})();
