// admin-contributors.js — Offre spéciale « Contributeurs » (Abonnements › Contributeurs).
// 3 000 FCFA / mois avec les droits du palier Premium 45 000. Chaque paiement
// reçu prolonge l'accès ; à la fin du mois payé, le contributeur passe
// « À relancer » et l'admin le relance sur WhatsApp (numéro obligatoire à
// l'ajout) avec un message prérempli ; l'e-mail reste en secours. API : api/users.js (actions contributor_*), logique dans
// api/_lib/contributors.js.

(function () {
  "use strict";

  const PRICE = 3000;
  const money = (n) => Number(n || 0).toLocaleString("fr-FR").replace(/ | /g, " ") + " FCFA";
  let ITEMS = [];
  let FILTER = "todo";

  const STATUS = {
    expired: { label: "Mois terminé", cls: "off" },
    due: { label: "Fin proche", cls: "warn" },
    active: { label: "Actif", cls: "on" },
    revoked: { label: "Accès révoqué", cls: "off" }
  };

  const dayWord = (n) => n + (Math.abs(n) > 1 ? " jours" : " jour");
  function timing(r) {
    if (r.status === "revoked") return "Accès retiré";
    if (r.daysLeft == null) return "—";
    if (r.daysLeft > 0) return "Expire le " + fmtDate(r.expiresAt) + " (dans " + dayWord(r.daysLeft) + ")";
    if (r.daysLeft === 0) return "Expire aujourd'hui";
    return "Terminé le " + fmtDate(r.expiresAt) + " (il y a " + dayWord(-r.daysLeft) + ")";
  }

  // Message de relance prérempli (WhatsApp / e-mail).
  window.contributorMessage = function (r) {
    const hello = "Assalamou alaykoum" + (r.name ? " " + r.name : "") + ",";
    const when = r.expiresAt
      ? (r.expiresAt > Date.now() ? "se termine le " : "s'est terminé le ") + fmtDate(r.expiresAt)
      : "est arrivé à son terme";
    return hello + "\n\n" +
      "Votre mois d'accès à ASRAR PRO avec l'offre spéciale contributeurs (3 000 FCFA par mois) " + when + ".\n\n" +
      "Pour continuer à utiliser l'application sans interruption, il suffit de régler 3 000 FCFA pour le mois suivant. " +
      "Répondez à ce message une fois le paiement effectué et nous prolongerons votre accès.\n\n" +
      "Merci encore pour votre contribution à ASRAR PRO ❤️\n" +
      "L'équipe ASRAR PRO";
  };
  // Message accompagnant le reçu de paiement.
  window.receiptMessage = function (r, p) {
    return "Assalamou alaykoum" + (r.name ? " " + r.name : "") + ",\n\n" +
      "Nous confirmons la réception de votre paiement de " + money(p.amount) + " (" + p.months + " mois) " +
      "pour l'offre spéciale contributeurs d'ASRAR PRO. Votre accès Premium est actif jusqu'au " + fmtDate(p.expiresAt) + ".\n\n" +
      "Votre reçu n° " + receiptNumber(p) + " est joint à ce message.\n\n" +
      "Merci pour votre contribution ❤️\nL'équipe ASRAR PRO";
  };

  // Reçu (après un paiement) ou avis de renouvellement (relance) en image.
  window.sendContributorReceipt = function (r, payment) {
    openContributorImageModal({ kind: "receipt", name: r.name, email: r.email, phone: r.phone, payment,
      monthlyPrice: PRICE, message: receiptMessage(r, payment) });
  };
  window.sendContributorReminder = function (r) {
    openContributorImageModal({ kind: "reminder", name: r.name, email: r.email, phone: r.phone,
      payment: r.lastPayment, expiresAt: r.expiresAt, monthlyPrice: PRICE, message: contributorMessage(r),
      onSent: (channel) => markContacted(r.email, channel, true) });
  };

  const waLink = (r) => "https://wa.me/" + encodeURIComponent(r.phone) + "?text=" + encodeURIComponent(contributorMessage(r));
  const mailLink = (r) => "mailto:" + encodeURIComponent(r.email) +
    "?subject=" + encodeURIComponent("ASRAR PRO — renouvellement de votre offre contributeur") +
    "&body=" + encodeURIComponent(contributorMessage(r));

  window.loadContributors = async function () {
    const list = $("contribList");
    try {
      const d = await api("users", { action: "contributor_list" });
      ITEMS = d.items || [];
      const n = d.toContact || 0;
      const badge = $("contribSegCount");
      if (badge) { badge.textContent = n ? String(n) : ""; badge.hidden = !n; badge.title = n ? n + " à relancer" : ""; }
      if ($("contribCount")) $("contribCount").textContent = "(" + (d.total || 0) + ")";
      renderSummary();
      renderContributors();
    } catch (e) {
      if (list) list.innerHTML = "<div class='empty'>" + esc(e.message) + "</div>";
    }
  };

  function renderSummary() {
    const el = $("contribSummary");
    if (!el) return;
    const active = ITEMS.filter((r) => r.status === "active" || r.status === "due").length;
    const todo = ITEMS.filter((r) => r.needsContact).length;
    const month = ITEMS.reduce((s, r) => s + (r.lastPaymentAt && r.lastPaymentAt > Date.now() - 30 * 864e5 ? 1 : 0), 0);
    const total = ITEMS.reduce((s, r) => s + (r.totalPaid || 0), 0);
    el.innerHTML = [
      ["En cours", active], ["À relancer", todo], ["Payé ces 30 j", month], ["Total encaissé", money(total)]
    ].map(([k, v]) => `<div class="contrib-kpi"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("");
  }

  const matchesFilter = (r) => FILTER === "all" ? true
    : FILTER === "todo" ? (r.status === "due" || r.status === "expired")
    : (r.status === "active" || r.status === "due");

  window.renderContributors = function () {
    const list = $("contribList");
    if (!list) return;
    const q = ($("contribSearch") ? $("contribSearch").value : "").toLowerCase().trim();
    const rows = ITEMS.filter(matchesFilter).filter((r) => !q ||
      r.email.toLowerCase().includes(q) || (r.name || "").toLowerCase().includes(q) || (r.phone || "").includes(q));
    const empty = FILTER === "todo" ? "Personne à relancer pour l'instant." : "Aucun contributeur.";
    list.innerHTML = rows.map(cardHtml).join("") || `<div class='empty'>${empty}</div>`;
    wire(list);
  };

  function cardHtml(r) {
    const st = STATUS[r.status] || STATUS.active;
    const contact = r.contactedAt
      ? `<div class="access-sub">${ic("check")} Relancé ${esc(when(r.contactedAt))}${r.contactChannel ? " · " + esc(r.contactChannel === "whatsapp" ? "WhatsApp" : r.contactChannel === "email" ? "e-mail" : "autre") : ""}</div>`
      : (r.needsContact ? `<div class="access-sub contrib-todo">${ic("bell")} À relancer</div>` : "");
    const paid = r.paidMonths
      ? `${r.paidMonths} mois payé${r.paidMonths > 1 ? "s" : ""} · ${money(r.totalPaid)}${r.lastPaymentAt ? " · dernier paiement le " + fmtDate(r.lastPaymentAt) : ""}`
      : "Aucun paiement enregistré";
    const e = esc(r.email);
    return `
      <div class="access-card contrib-card ${r.needsContact ? "is-todo" : ""}">
        <div class="access-card-main">
          <div class="access-card-top">
            <span class="access-email">${r.name ? esc(r.name) + " · " : ""}${e}</span>
            <span class="access-status ${st.cls}">${st.label}</span>
            <span class="badge gold">🤝 Contributeur</span>
          </div>
          <div class="access-sub">${esc(timing(r))}</div>
          <div class="access-sub muted">${esc(paid)}</div>
          <div class="access-sub">${r.phone ? "WhatsApp : +" + esc(r.phone) : '<span class="contrib-todo">Numéro WhatsApp manquant</span>'}</div>
          ${r.note ? `<div class="access-sub muted">${esc(r.note)}</div>` : ""}
          ${contact}
        </div>
        <div class="access-card-acts">
          ${r.phone
            ? (r.status === "due" || r.status === "expired"
              ? `<button class="btn ${r.needsContact ? "primary wa-btn" : "text"}" data-cb-remind="${e}">${r.needsContact ? "Relancer sur WhatsApp" : "Relancer à nouveau"}</button>`
              : `<a class="btn text" href="${esc(waLink(r))}" target="_blank" rel="noopener">WhatsApp</a>`)
            : `<button class="btn text danger-text" data-cb-edit="${e}">Ajouter le numéro WhatsApp</button>`}
          <button class="btn ${r.needsContact ? "text" : "primary"}" data-cb-pay="${e}">Paiement reçu</button>
          <div class="kebab">
            <button class="kebab-btn" title="Plus d'actions">${ic("more") || "⋮"}</button>
            <div class="kebab-menu" hidden>
              ${r.lastPayment ? `<button data-cb-receipt="${e}">Envoyer le dernier reçu</button>` : ""}
              ${r.status === "active" ? `<button data-cb-remind="${e}">Envoyer l'avis de renouvellement</button>` : ""}
              <button data-cb-copy="${e}">Copier le message de relance</button>
              <button data-cb-mail="${e}">Relancer par e-mail</button>
              <button data-cb-contacted="${e}">Marquer comme relancé</button>
              <button data-cb-edit="${e}">Modifier les coordonnées</button>
              <button data-cb-nav="${e}">Voir la navigation</button>
              <button class="danger-text" data-cb-remove="${e}">Retirer du suivi</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  const byEmail = (em) => ITEMS.find((r) => r.email === em) || { email: em };

  async function markContacted(email, channel, quiet) {
    try {
      await api("users", { action: "contributor_contacted", email, channel });
      if (!quiet) showToast("Relance enregistrée pour " + email + ".");
      loadContributors();
    } catch (e) { showToast(e.message, "err"); }
  }

  function wire(root) {
    // Ouvrir WhatsApp ou l'e-mail enregistre la relance (le lien s'ouvre normalement).
    root.querySelectorAll("[data-cb-remind]").forEach((b) => b.onclick = () => sendContributorReminder(byEmail(b.getAttribute("data-cb-remind"))));
    root.querySelectorAll("[data-cb-receipt]").forEach((b) => b.onclick = () => {
      const r = byEmail(b.getAttribute("data-cb-receipt"));
      sendContributorReceipt(r, r.lastPayment);
    });
    root.querySelectorAll("[data-cb-mail]").forEach((b) => b.onclick = () => {
      const em = b.getAttribute("data-cb-mail");
      location.href = mailLink(byEmail(em));
      markContacted(em, "email", true);
    });
    root.querySelectorAll("[data-cb-contacted]").forEach((b) => b.onclick = () => markContacted(b.getAttribute("data-cb-contacted"), "other"));
    root.querySelectorAll("[data-cb-pay]").forEach((b) => b.onclick = () => openContributorModal(byEmail(b.getAttribute("data-cb-pay")), "pay"));
    root.querySelectorAll("[data-cb-edit]").forEach((b) => b.onclick = () => openContributorModal(byEmail(b.getAttribute("data-cb-edit")), "edit"));
    root.querySelectorAll("[data-cb-nav]").forEach((b) => b.onclick = () => openUserNavModal(b.getAttribute("data-cb-nav")));
    root.querySelectorAll("[data-cb-copy]").forEach((b) => b.onclick = async () => {
      try { await navigator.clipboard.writeText(contributorMessage(byEmail(b.getAttribute("data-cb-copy")))); showToast("Message copié."); }
      catch { showToast("Copie impossible sur cet appareil.", "err"); }
    });
    root.querySelectorAll("[data-cb-remove]").forEach((b) => b.onclick = async () => {
      const em = b.getAttribute("data-cb-remove");
      if (!(await uiConfirm({ title: "Retirer du suivi", danger: true, icon: "trash", confirmText: "Retirer",
        message: "Retirer " + em + " du suivi des contributeurs ? Son accès en cours n'est pas modifié (le révoquer depuis Abonnements si nécessaire)." }))) return;
      try { await api("users", { action: "contributor_remove", email: em }); showToast("Retiré du suivi."); loadContributors(); }
      catch (e) { showToast(e.message, "err"); }
    });
  }

  // mode : "new" (ajout + 1er paiement), "pay" (paiement reçu → prolonger), "edit" (coordonnées).
  window.openContributorModal = function (r, mode) {
    r = r || {};
    mode = mode || "new";
    const title = mode === "new" ? "Ajouter un contributeur" : mode === "pay" ? "Paiement reçu" : "Coordonnées du contributeur";
    const showMonths = mode !== "edit";
    $("bigcard").innerHTML = `
      <div class="bighead"><h3>${title}</h3>
        <button id="btnCancelBig" class="btn text">Fermer</button></div>
      <label class="field-lg"><span>E-mail du compte</span>
        <input type="email" id="cbEmail" placeholder="exemple@gmail.com" autocomplete="off"
          value="${esc(r.email || "")}" ${mode !== "new" ? "readonly" : ""}></label>
      ${mode !== "pay" ? `
      <label class="field-lg"><span>Nom (facultatif)</span>
        <input type="text" id="cbName" maxlength="80" value="${esc(r.name || "")}"></label>
      <label class="field-lg"><span>Numéro WhatsApp (obligatoire)</span>
        <input type="tel" id="cbPhone" required placeholder="+221 77 123 45 67" value="${r.phone ? "+" + esc(r.phone) : ""}"></label>
      <p class="field-hint">Les relances de fin de mois partent sur ce numéro WhatsApp. Sans indicatif, un numéro à 9 chiffres commençant par 7 est considéré comme sénégalais (+221).</p>
      <label class="field-lg"><span>Note (facultatif)</span>
        <input type="text" id="cbNote" maxlength="500" placeholder="Ex. a aidé aux traductions" value="${esc(r.note || "")}"></label>` : ""}
      ${showMonths ? `
      <label class="field-lg"><span>Mois payés</span>
        <div class="chip-group" id="cbMonths">
          ${[1, 2, 3, 6, 12].map((m) => `<button type="button" class="chip ${m === 1 ? "active" : ""}" data-m="${m}">${m} mois</button>`).join("")}
        </div></label>
      <p class="field-hint" id="cbHint"></p>` : ""}
      <p id="cbMsg" class="msg"></p>
      <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:22px">
        <button id="btnCancelCb" class="btn text">Annuler</button>
        <button id="btnSubmitCb" class="btn primary" data-icon="check">${mode === "new" ? "Activer l'offre" : mode === "pay" ? "Prolonger l'accès" : "Enregistrer"}</button>
      </div>`;
    $("big").hidden = false;
    $("btnCancelBig").onclick = $("btnCancelCb").onclick = () => { $("big").hidden = true; };

    let months = 1;
    const hint = () => {
      const el = $("cbHint");
      if (!el) return;
      const base = r.expiresAt && r.expiresAt > Date.now() ? r.expiresAt : Date.now();
      const d = new Date(base); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + months);
      d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      el.textContent = months + " × " + money(PRICE) + " = " + money(months * PRICE) +
        " · accès Premium jusqu'au " + fmtDate(d.getTime()) +
        (r.expiresAt && r.expiresAt > Date.now() ? " (ajouté à la fin du mois en cours)" : "") + ".";
    };
    document.querySelectorAll("#cbMonths .chip").forEach((c) => c.onclick = () => {
      months = Number(c.getAttribute("data-m"));
      document.querySelectorAll("#cbMonths .chip").forEach((x) => x.classList.toggle("active", x === c));
      hint();
    });
    hint();

    $("btnSubmitCb").onclick = async () => {
      const msg = $("cbMsg");
      const email = $("cbEmail").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.className = "msg err"; msg.textContent = "E-mail invalide."; return; }
      const payload = { email };
      if ($("cbPhone") && !$("cbPhone").value.replace(/\D/g, "")) { msg.className = "msg err"; msg.textContent = "Numéro WhatsApp requis pour les relances."; $("cbPhone").focus(); return; }
      if ($("cbName")) { payload.name = $("cbName").value; payload.phone = $("cbPhone").value; payload.note = $("cbNote").value; }
      if (mode === "edit") payload.action = "contributor_update";
      else { payload.action = "contributor_grant"; payload.months = months; }
      const btn = $("btnSubmitCb");
      btn.disabled = true;
      try {
        const d = await api("users", payload);
        $("big").hidden = true;
        showToast(mode === "edit" ? "Coordonnées enregistrées."
          : "✅ " + email + " : accès Premium jusqu'au " + fmtDate(d.expiresAt) + " (" + money(d.amount) + ").");
        // Paiement enregistré : proposer aussitôt le reçu à envoyer.
        if (mode !== "edit" && d.payment) sendContributorReceipt({ email, name: d.name || r.name || "", phone: d.phone || r.phone || "" }, d.payment);
        loadContributors();
        if (typeof loadAccess === "function") loadAccess();
      } catch (e) { msg.className = "msg err"; msg.textContent = e.message; btn.disabled = false; }
    };
  };

  const open = $("btnOpenContrib");
  if (open) open.onclick = () => openContributorModal(null, "new");
  const search = $("contribSearch");
  if (search) search.oninput = () => renderContributors();
  document.querySelectorAll("#contribFilter [data-cf]").forEach((c) => c.onclick = () => {
    FILTER = c.getAttribute("data-cf");
    document.querySelectorAll("#contribFilter [data-cf]").forEach((x) => x.classList.toggle("active", x === c));
    renderContributors();
  });
})();

// Rappel sur le tableau de bord : contributeurs dont le mois se termine ou est
// terminé et qui n'ont pas encore été relancés.
(function () {
  "use strict";
  window.refreshContribAlert = async function () {
    const el = $("dashContribAlert");
    if (!el) return;
    try {
      const d = await api("users", { action: "contributor_list" });
      const n = d.toContact || 0;
      el.hidden = !n;
      if (!n) return;
      el.innerHTML = ic("bell") + " <span><b>" + n + " contributeur" + (n > 1 ? "s" : "") +
        " à relancer sur WhatsApp</b> — mois payé terminé ou sur le point de l'être.</span> <span class='contrib-alert-go'>Voir</span>";
      el.onclick = () => { showTab("users"); showUsersSub("contrib"); };
    } catch { el.hidden = true; }
  };
})();
