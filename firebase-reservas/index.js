"use strict";
const { createHash, randomUUID } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldPath } = require("firebase-admin/firestore");
const { defineSecret, defineString } = require("firebase-functions/params");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const logger = require("firebase-functions/logger");
const push = require("web-push");

initializeApp();
const db = getFirestore();
const aparelhos = db.collection("reservasPushDispositivos");
const envios = db.collection("reservasPushEnvios");
const privada = defineSecret("RESERVAS_VAPID_PRIVATE");
const publica = defineString("RESERVAS_VAPID_PUBLIC");
const contato = defineString("RESERVAS_VAPID_SUBJECT");
const opcoes = { region: "us-central1", secrets: [privada] };
const TTL = 300;

async function admin(uid) {
  const perfil = await db.collection("usuarios").doc(uid).get();
  return perfil.exists && perfil.get("tipo") === "admin";
}

// O servidor só envia para endpoints HTTPS de serviços Web Push conhecidos.
function inscricaoValida(s) {
  if (!s || typeof s.endpoint !== "string" || s.endpoint.length > 2048 || !s.keys) return null;
  let url;
  try { url = new URL(s.endpoint); } catch (e) { return null; }
  const hosts = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      !hosts.includes(url.hostname) || url.pathname === "/") return null;
  const { p256dh, auth } = s.keys;
  if (typeof p256dh !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(p256dh) ||
      typeof auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return null;
  return { endpoint: url.href, keys: { p256dh, auth } };
}
function idDe(valor) { return createHash("sha256").update(valor).digest("hex"); }
function expiraEm(ms) { return new Date(Date.now() + ms); }
function enviar(s, tipo, id) {
  return push.sendNotification(s, JSON.stringify({ tipo, id }), {
    TTL, urgency: "high", timeout: 10000,
    vapidDetails: { subject: contato.value(), publicKey: publica.value(), privateKey: privada.value() }
  });
}

exports.reservasPush = onCall(opcoes, async (req) => {
  const uid = req.auth && req.auth.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Entre no Frota Master.");
  if (!await admin(uid)) throw new HttpsError("permission-denied", "Acesso exclusivo de administrador.");
  const dados = req.data || {};
  if (dados.acao === "chave") return { chave: publica.value() };
  if (dados.acao !== "ativar") throw new HttpsError("invalid-argument", "Ação inválida.");
  const s = inscricaoValida(dados.inscricao);
  if (!s) throw new HttpsError("invalid-argument", "Serviço de notificação não compatível.");
  const ref = aparelhos.doc(idDe(s.endpoint));
  // Limita testes repetidos no mesmo aparelho sem bloquear futuras reservas.
  await db.runTransaction(async (tx) => {
    const ant = await tx.get(ref), testeEm = ant.get("testeEm");
    if (testeEm && Date.now() - testeEm.toMillis() < 10000) throw new HttpsError("resource-exhausted", "Aguarde alguns segundos antes de repetir o teste.");
    tx.set(ref, { testeEm: new Date() }, { merge: true });
  });
  try { await enviar(s, "reserva-teste", randomUUID()); }
  catch (e) { throw new HttpsError("unavailable", "Não foi possível enviar o teste para este aparelho."); }
  await ref.set({ uid, inscricao: s, cadastradoEm: new Date() }, { merge: true });
  return { ok: true };
});

exports.notificarNovaReserva = onDocumentCreated({ ...opcoes, document: "reservasVeiculos/{reservaId}" }, async (event) => {
  const id = event.params.reservaId;
  if (!event.data || id === "_config" || !/^[A-Za-z0-9_-]{1,120}$/.test(id) ||
      event.data.get("status") !== "Pendente" || !event.data.get("uid") ||
      !Number.isFinite(Date.parse(event.time)) || Date.now() - Date.parse(event.time) > TTL * 1000) return;
  const recibo = envios.doc(idDe(id + ":" + event.id));
  try { await recibo.create({ expiraEm: expiraEm(86400000) }); }
  catch (e) { if (e.code === 6 || e.code === "already-exists") return; throw e; }
  const admins = new Map();
  function elegivel(uid) {
    if (!admins.has(uid)) admins.set(uid, admin(uid));
    return admins.get(uid);
  }
  let ultimo;
  do {
    const query = aparelhos.orderBy(FieldPath.documentId()).limit(50);
    const lote = await (ultimo ? query.startAfter(ultimo) : query).get();
    await Promise.all(lote.docs.map(async (doc) => {
      try {
        const s = inscricaoValida(doc.get("inscricao"));
        const uid = doc.get("uid");
        if (!s || typeof uid !== "string" || !await elegivel(uid)) return;
        await enviar(s, "reserva-criada", id);
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await doc.ref.delete({ lastUpdateTime: doc.updateTime }).catch(() => {});
        } else {
          logger.warn("Falha ao entregar Web Push de reserva", { status: e.statusCode || "interno" });
        }
      }
    }));
    ultimo = lote.size === 50 ? lote.docs[lote.size - 1] : null;
  } while (ultimo);
});
