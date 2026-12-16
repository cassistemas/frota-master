/* Notificações Web Push de novas reservas, opt-in por administrador/aparelho. */
(function () {
  "use strict";
  var CHAVE = "fmReservasPushConta";
  var conta = "", ativo = false, ocupado = false, retorno = "", verificacao = 0;
  function usuario() {
    try {
      return typeof usuarioLogado !== "undefined" && usuarioLogado && usuarioLogado.tipo === "admin" &&
        typeof auth !== "undefined" && auth && auth.currentUser || null;
    } catch (e) { return null; }
  }
  function lerConta() { try { return localStorage.getItem(CHAVE) || ""; } catch (e) { return ""; } }
  function gravarConta(uid) {
    if (uid) localStorage.setItem(CHAVE, uid); else localStorage.removeItem(CHAVE);
  }
  function sessao() {
    var u = usuario(), uid = u ? u.uid : "";
    if (conta !== uid) { conta = uid; ativo = false; retorno = ""; verificacao++; }
    return u;
  }
  function mudar() { document.dispatchEvent(new Event("fm:reservas-push")); }
  function suporte() {
    if (window.top !== window.self) return "Abra o Frota Master em uma aba própria para ativar as notificações.";
    if ((/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
        !navigator.standalone && !window.matchMedia("(display-mode: standalone)").matches) {
      return "No iPhone ou iPad, adicione o Frota Master à Tela de Início e abra por lá.";
    }
    if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return "Notificações com o sistema fechado não são compatíveis neste navegador ou endereço.";
    }
    return "";
  }
  function urlWorker() { return new URL("./sw.js", location.href); }
  async function inscricaoAtual() {
    var reg = await navigator.serviceWorker.getRegistration(urlWorker().href);
    return reg && reg.active && reg.active.scriptURL === urlWorker().href ? reg.pushManager.getSubscription() : null;
  }
  async function sincronizar() {
    var u = sessao();
    if (ocupado) return;
    var vez = ++verificacao, ok = false;
    try {
      ok = !!(u && lerConta() === u.uid && !suporte() && Notification.permission === "granted" && await inscricaoAtual());
    } catch (e) {}
    if (vez === verificacao && ativo !== ok) { ativo = ok; mudar(); }
  }
  async function servidor(u, dados) {
    var app = typeof dbCloud !== "undefined" && dbCloud && dbCloud.app;
    if (!app && window.firebase && firebase.app) app = firebase.app();
    var id = app && app.options.projectId;
    if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id)) throw new Error("config");
    var token = await u.getIdToken();
    var resposta = await fetch("https://us-central1-" + id + ".cloudfunctions.net/reservasPush", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ data: dados })
    });
    if (!resposta.ok) throw new Error(resposta.status === 403 ? "admin" : "servidor");
    return (await resposta.json()).result;
  }
  function bytes(chave) {
    return Uint8Array.from(atob(chave.replace(/-/g, "+").replace(/_/g, "/")), function (c) { return c.charCodeAt(0); });
  }
  function chaveIgual(sub, chave) {
    var a = new Uint8Array(sub.options.applicationServerKey || []);
    return a.length === chave.length && a.every(function (b, i) { return b === chave[i]; });
  }
  async function ativar() {
    var u = sessao();
    if (!u) return false;
    if (ocupado) return true;
    ocupado = true; verificacao++; retorno = "Ativando e enviando uma notificação de teste…"; mudar();
    var subNova = null;
    try {
      var motivo = suporte();
      if (motivo) { retorno = motivo; return false; }
      var permissao = Notification.permission;
      if (permissao === "default") permissao = await Notification.requestPermission();
      if (permissao !== "granted") { retorno = "Notificações não autorizadas. Libere nas configurações do navegador e tente novamente."; return false; }
      var config = await servidor(u, { acao: "chave" });
      var chave = bytes(config.chave);
      await navigator.serviceWorker.register(urlWorker().href);
      var reg = await navigator.serviceWorker.ready;
      if (!reg.active || reg.active.scriptURL !== urlWorker().href || sessao() !== u) throw new Error("config");
      var sub = await reg.pushManager.getSubscription();
      if (sub && !chaveIgual(sub, chave)) { await sub.unsubscribe(); sub = null; ativo = false; }
      if (!sub) sub = subNova = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
      if (sessao() !== u) throw new Error("config");
      await servidor(u, { acao: "ativar", inscricao: sub.toJSON() });
      if (sessao() !== u) throw new Error("config");
      gravarConta(u.uid); ativo = true;
      retorno = "Teste enviado. Confira a notificação e o som do aparelho.";
      return true;
    } catch (e) {
      if (subNova) await subNova.unsubscribe().catch(function () {});
      retorno = e.message === "admin" ? "O Firebase não confirmou seu acesso de administrador." : "Não foi possível ativar ou testar com o sistema fechado. Verifique a conexão e a configuração do Firebase.";
      return false;
    } finally { if (sessao() !== u) retorno = ""; ocupado = false; sincronizar(); mudar(); }
  }
  async function desativar() {
    var u = sessao();
    if (!u || ocupado || lerConta() !== u.uid) return;
    ocupado = true; verificacao++;
    try {
      var sub = await inscricaoAtual();
      if (sub) await sub.unsubscribe();
      if (await inscricaoAtual()) throw new Error("inscricao");
      gravarConta(""); ativo = false; retorno = "Notificações desativadas neste aparelho.";
    } catch (e) { retorno = "Não foi possível desativar. Você também pode bloquear as notificações nas configurações do navegador."; }
    finally { ocupado = false; sincronizar(); mudar(); }
  }
  async function verificarConta(uid, saiu) {
    var vinculada = lerConta();
    // Se o usuário apenas fechar o app, esta rotina não roda: o push continua ativo.
    if (vinculada && (saiu || (uid && vinculada !== uid))) {
      try {
        var sub = await inscricaoAtual();
        if (lerConta() !== vinculada || ocupado) return;
        if (sub) await sub.unsubscribe();
        if (!await inscricaoAtual() && lerConta() === vinculada) gravarConta("");
      } catch (e) {}
    }
    await sincronizar();
  }
  window.FMReservasPush = {
    sincronizar: sincronizar, verificarConta: verificarConta, ativar: ativar, desativar: desativar,
    ativo: function () { sessao(); return ativo && Notification.permission === "granted" && lerConta() === conta; },
    ocupado: function () { return ocupado; },
    podeDesativar: function () { var u = sessao(); return !!(u && lerConta() === u.uid); },
    status: function () { sessao(); return retorno || suporte() || (ativo ? "Notificações ativas neste aparelho." : "Notificações com o sistema fechado não ativadas neste aparelho."); }
  };
  window.addEventListener("focus", sincronizar);
  window.addEventListener("storage", function (ev) { if (!ev.key || ev.key === CHAVE) sincronizar().then(mudar); });
})();
