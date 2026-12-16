// admin-contacts.js — Onglet Abonnements › « Numéros WhatsApp ».
// Chaque membre de l'app ASRAR PRO indique OBLIGATOIREMENT son numéro WhatsApp
// juste après sa connexion (asrar : components/WhatsAppPhoneGate.tsx) ; le
// serveur le valide pays par pays et l'écrit dans RTDB user_contacts/{uid}.
// Ici : liste, recherche, filtre abonnés / sans abonnement, lien direct vers
// la discussion WhatsApp (wa.me) et export CSV.
// Vérification (réservée à l'admin) : « Vérifier sur WhatsApp » ouvre
// wa.me/<numéro> — WhatsApp ouvre la discussion si le numéro a un compte,
// sinon il affiche « numéro invalide ». Puis :
//   « Numéro correct » → marqué vérifié ;
//   « Révoquer »      → numéro retiré : l'app exige un AUTRE numéro au membre
//                        à sa prochaine ouverture.

(function () {
  "use strict";

  let ITEMS = [];
  let FILTER = "all";

  const digits = (phone) => String(phone || "").replace(/\D/g, "");
  const firstName = (r) => String(r.name || "").trim().split(/\s+/)[0] || "";
  const greeting = (r) => "Assalamou aleykoum" + (firstName(r) ? " " + firstName(r) : "") +
    ", c'est l'équipe ASRAR PRO. ";
  const waLink = (r) => "https://wa.me/" + digits(r.phone) + "?text=" + encodeURIComponent(greeting(r));
  const fmtDay = (ms) => (ms ? new Date(ms).toLocaleDateString("fr-FR") : "—");
  const checkLink = (r) => "https://wa.me/" + digits(r.phone);
  const FILTERS = {
    all: () => true,
    sub: (r) => r.phone && r.subscribed,
    free: (r) => r.phone && !r.subscribed,
    todo: (r) => r.phone && !r.verifiedAt,
    revoked: (r) => !r.phone
  };

  window.loadContacts = async function () {
    const list = $("phonesList");
    try {
      const d = await api("users", { action: "contacts_list" });
      ITEMS = d.items || [];
      if ($("phonesCount")) $("phonesCount").textContent = "(" + (d.total || 0) + ")";
      if ($("phonesSegCount")) $("phonesSegCount").textContent = d.total || "";
      renderContacts();
    } catch (e) {
      if (list) list.innerHTML = "<div class='empty'>" + esc(e.message) + "</div>";
    }
  };

  function visible() {
    const q = ($("phonesSearch") ? $("phonesSearch").value : "").toLowerCase().trim();
    const qDigits = q.replace(/\D/g, "");
    return ITEMS.filter((r) =>
      (FILTERS[FILTER] || FILTERS.all)(r) &&
      (!q || r.email.includes(q) || r.name.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && (digits(r.phone).includes(qDigits) || digits(r.revokedPhone).includes(qDigits)))));
  }

  window.renderContacts = function () {
    const list = $("phonesList");
    if (!list) return;
    const rows = visible();
    list.innerHTML = rows.map((r) => r.phone ? `
      <div class="access-card" data-uid="${esc(r.uid)}">
        <div class="access-card-main">
          <div class="access-card-top">
            <span class="access-email">${esc(r.name || r.email)}</span>
            <span class="access-status ${r.subscribed ? "on" : "off"}">${r.subscribed ? "Abonné" : "Sans abonnement"}</span>
            ${r.verifiedAt ? `<span class="access-status on ph-verified">Vérifié le ${esc(fmtDay(r.verifiedAt))}</span>` : `<span class="access-status warn ph-todo">À vérifier</span>`}
          </div>
          <div class="access-sub">📱 <strong>${esc(r.display)}</strong>${r.country ? ` <span class="muted">· ${esc(r.country)}</span>` : ""}</div>
          ${r.name ? `<div class="access-sub muted">${esc(r.email)}</div>` : ""}
          <div class="access-sub muted">Numéro donné le ${esc(fmtDay(r.createdAt))}${r.updatedAt && r.updatedAt !== r.createdAt ? " · modifié le " + esc(fmtDay(r.updatedAt)) : ""}${r.previousPhone ? " · ancien : " + esc(r.previousPhone) : ""}</div>
        </div>
        <div class="access-card-acts ph-acts">
          <a class="btn primary" href="${esc(waLink(r))}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="btn text" data-ph-check href="${esc(checkLink(r))}" target="_blank" rel="noopener">Vérifier sur WhatsApp</a>
          ${r.verifiedAt ? "" : `<button class="btn primary" data-ph-verify="${esc(r.uid)}" data-phone="${esc(r.phone)}">✓ Numéro correct</button>`}
          <button class="btn danger" data-ph-revoke="${esc(r.uid)}" data-phone="${esc(r.phone)}">Révoquer</button>
          <button class="btn text" data-ph-copy="${esc(r.phone)}">Copier</button>
        </div>
      </div>` : `
      <div class="access-card ph-revoked" data-uid="${esc(r.uid)}">
        <div class="access-card-main">
          <div class="access-card-top">
            <span class="access-email">${esc(r.name || r.email)}</span>
            <span class="access-status off">Numéro révoqué</span>
          </div>
          <div class="access-sub">📵 <s>${esc(r.revokedPhone)}</s> — révoqué le ${esc(fmtDay(r.revokedAt))}</div>
          ${r.name ? `<div class="access-sub muted">${esc(r.email)}</div>` : ""}
          <div class="access-sub muted">En attente : un nouveau numéro sera exigé à sa prochaine ouverture de l'app.</div>
        </div>
      </div>`).join("") || "<div class='empty'>Aucun numéro pour l'instant.</div>";
    list.querySelectorAll("[data-ph-copy]").forEach((b) => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.getAttribute("data-ph-copy")); showToast("Numéro copié."); }
      catch { showToast("Copie impossible sur cet appareil.", "err"); }
    });
    list.querySelectorAll("[data-ph-verify]").forEach((b) => b.onclick = () => decide("contacts_verify", b));
    list.querySelectorAll("[data-ph-revoke]").forEach((b) => b.onclick = () => {
      if (!confirm("Révoquer le numéro " + b.getAttribute("data-phone") + " ?\n\nIl sera retiré et le membre devra saisir un autre numéro WhatsApp à sa prochaine ouverture de l'app.")) return;
      decide("contacts_revoke", b);
    });
  };

  async function decide(action, b) {
    const uid = b.getAttribute(action === "contacts_verify" ? "data-ph-verify" : "data-ph-revoke");
    b.disabled = true;
    try {
      await api("users", { action, uid, phone: b.getAttribute("data-phone") });
      showToast(action === "contacts_verify" ? "Numéro marqué comme vérifié." : "Numéro révoqué : un nouveau numéro sera exigé.");
      await loadContacts();
    } catch (e) {
      b.disabled = false;
      showToast(e.message, "err");
    }
  }

  // CSV (séparateur « ; », BOM UTF-8) : s'ouvre directement dans Excel en français.
  const csvCell = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  function exportCsv() {
    const rows = visible();
    if (!rows.length) { showToast("Aucun numéro à exporter.", "err"); return; }
    const head = ["Nom", "E-mail", "Numéro WhatsApp", "Pays", "Abonné", "Vérification", "Numéro donné le", "Lien WhatsApp"];
    const lines = [head.map(csvCell).join(";")].concat(rows.map((r) => [r.name, r.email, r.phone || r.revokedPhone, r.country,
      r.subscribed ? "oui" : "non", r.phone ? (r.verifiedAt ? "vérifié le " + fmtDay(r.verifiedAt) : "à vérifier") : "révoqué le " + fmtDay(r.revokedAt),
      fmtDay(r.createdAt), r.phone ? "https://wa.me/" + digits(r.phone) : ""].map(csvCell).join(";")));
    const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "asrar-numeros-whatsapp.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const search = $("phonesSearch");
  if (search) search.oninput = () => renderContacts();
  document.querySelectorAll("#phonesFilter [data-pf]").forEach((b) => b.onclick = () => {
    FILTER = b.getAttribute("data-pf");
    document.querySelectorAll("#phonesFilter [data-pf]").forEach((x) => x.classList.toggle("active", x === b));
    renderContacts();
  });
  const csv = $("btnPhonesCsv");
  if (csv) csv.onclick = exportCsv;
})();
