// admin-contacts.js — Onglet Abonnements › « Numéros WhatsApp ».
// Chaque membre de l'app ASRAR PRO indique OBLIGATOIREMENT son numéro WhatsApp
// juste après sa connexion (asrar : components/WhatsAppPhoneGate.tsx) ; le
// serveur le valide pays par pays et l'écrit dans RTDB user_contacts/{uid}.
// Ici : liste, recherche, filtre abonnés / sans abonnement, lien direct vers
// la discussion WhatsApp (wa.me) et export CSV.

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
      (FILTER === "all" || (FILTER === "sub" ? r.subscribed : !r.subscribed)) &&
      (!q || r.email.includes(q) || r.name.toLowerCase().includes(q) || (qDigits.length >= 3 && digits(r.phone).includes(qDigits))));
  }

  window.renderContacts = function () {
    const list = $("phonesList");
    if (!list) return;
    const rows = visible();
    list.innerHTML = rows.map((r) => `
      <div class="access-card">
        <div class="access-card-main">
          <div class="access-card-top">
            <span class="access-email">${esc(r.name || r.email)}</span>
            <span class="access-status ${r.subscribed ? "on" : "off"}">${r.subscribed ? "Abonné" : "Sans abonnement"}</span>
          </div>
          <div class="access-sub">📱 <strong>${esc(r.display)}</strong>${r.country ? ` <span class="muted">· ${esc(r.country)}</span>` : ""}</div>
          ${r.name ? `<div class="access-sub muted">${esc(r.email)}</div>` : ""}
          <div class="access-sub muted">Numéro donné le ${esc(fmtDay(r.createdAt))}${r.updatedAt && r.updatedAt !== r.createdAt ? " · modifié le " + esc(fmtDay(r.updatedAt)) : ""}${r.previousPhone ? " · ancien : " + esc(r.previousPhone) : ""}</div>
        </div>
        <div class="access-card-acts">
          <a class="btn primary" href="${esc(waLink(r))}" target="_blank" rel="noopener">WhatsApp</a>
          <button class="btn text" data-ph-copy="${esc(r.phone)}">Copier</button>
        </div>
      </div>`).join("") || "<div class='empty'>Aucun numéro pour l'instant.</div>";
    list.querySelectorAll("[data-ph-copy]").forEach((b) => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.getAttribute("data-ph-copy")); showToast("Numéro copié."); }
      catch { showToast("Copie impossible sur cet appareil.", "err"); }
    });
  };

  // CSV (séparateur « ; », BOM UTF-8) : s'ouvre directement dans Excel en français.
  const csvCell = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  function exportCsv() {
    const rows = visible();
    if (!rows.length) { showToast("Aucun numéro à exporter.", "err"); return; }
    const head = ["Nom", "E-mail", "Numéro WhatsApp", "Pays", "Abonné", "Numéro donné le", "Lien WhatsApp"];
    const lines = [head.map(csvCell).join(";")].concat(rows.map((r) => [r.name, r.email, r.phone, r.country,
      r.subscribed ? "oui" : "non", fmtDay(r.createdAt), "https://wa.me/" + digits(r.phone)].map(csvCell).join(";")));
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
