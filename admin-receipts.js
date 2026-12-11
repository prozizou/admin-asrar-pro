// admin-receipts.js — Images envoyées aux contributeurs (offre 3 000 FCFA/mois) :
//   • « receipt » : reçu de paiement, proposé juste après l'enregistrement ;
//   • « reminder » : avis de renouvellement, joint à la relance WhatsApp.
// Générées sur l'appareil (canvas → PNG ou WebP), sans service tiers.
//
// Envoi : un lien wa.me ne peut pas joindre de fichier. Sur téléphone, le
// partage natif envoie l'image et le message à WhatsApp ; sur ordinateur,
// l'image est copiée (à coller avec Ctrl+V) ou téléchargée, puis la
// conversation du contributeur s'ouvre avec le message prérempli.

(function () {
  "use strict";

  const W = 1080;
  const C = { dark: "#18181b", dark2: "#27272a", accent: "#d40000", accentSoft: "#fef2f2", ink: "#18181b",
    muted: "#71717a", line: "#e4e4e7", paper: "#ffffff", ok: "#15803d", okSoft: "#dcfce7", warn: "#b45309", warnSoft: "#fef3c7" };
  const FONT = "Carlito, Calibri, Inter, Arial, sans-serif";
  const money = (n) => Number(n || 0).toLocaleString("fr-FR").replace(/ | /g, " ") + " FCFA";
  const dateFr = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  // Même format que api/_lib/contributors.js receiptNumber().
  window.receiptNumber = function (p) {
    if (!p || !p.id) return "";
    const d = new Date(p.at || Date.now());
    const ymd = d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCDate()).padStart(2, "0");
    return "AP-" + ymd + "-" + String(p.id).replace(/[^A-Za-z0-9]/g, "").slice(-6).toUpperCase();
  };

  let logo = null;
  const loadLogo = () => logo || (logo = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/assets/receipt-logo.png"; // logo officiel des reçus (cercle ASRAR Pro)
  }));

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function wrap(ctx, text, maxW) {
    const lines = [];
    for (const para of String(text).split("\n")) {
      let line = "";
      for (const word of para.split(" ")) {
        const t = line ? line + " " + word : word;
        if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = word; } else line = t;
      }
      lines.push(line);
    }
    return lines;
  }
  // Coupe une valeur trop longue (e-mail) avec « … ».
  function fit(ctx, text, maxW) {
    let t = String(text);
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
    return t + "…";
  }

  // data : { kind, name, email, payment:{id,at,months,amount,expiresAt}, expiresAt, monthlyPrice }
  window.drawContributorImage = async function (data) {
    try { await Promise.all([document.fonts.load("700 40px Carlito"), document.fonts.load("400 30px Carlito")]); } catch { /* repli système */ }
    const img = await loadLogo();
    const isReceipt = data.kind === "receipt";
    const price = data.monthlyPrice || 3000;
    const now = Date.now();
    const ended = !isReceipt && data.expiresAt && data.expiresAt <= now;
    const p = data.payment || {};

    // Lignes de détail
    const rows = [];
    if (isReceipt) {
      rows.push(["Reçu n°", receiptNumber(p) || "—"]);
      rows.push(["Date du paiement", p.at ? dateFr(p.at) : "—"]);
    }
    if (data.name) rows.push(["Contributeur", data.name]);
    rows.push(["Compte", data.email || "—"]);
    rows.push(["Formule", "Accès Premium · " + money(price) + " / mois"]);
    if (isReceipt) {
      rows.push(["Période payée", p.months + " mois"]);
      rows.push(["Accès valable jusqu'au", p.expiresAt ? dateFr(p.expiresAt) : "—"]);
    } else {
      rows.push([ended ? "Mois terminé le" : "Fin du mois payé", data.expiresAt ? dateFr(data.expiresAt) : "—"]);
      if (p && p.at) rows.push(["Dernier paiement", dateFr(p.at)]);
      if (p && p.id) rows.push(["Dernier reçu", receiptNumber(p)]);
    }
    const note = isReceipt
      ? "Merci ! Votre paiement est bien enregistré et votre accès Premium à ASRAR PRO est actif jusqu'à la date indiquée."
      : "Pour continuer sans interruption, réglez " + money(price) + " puis répondez sur WhatsApp : nous prolongeons votre accès d'un mois.";

    const cv = document.createElement("canvas");
    let ctx = cv.getContext("2d");
    ctx.font = "400 31px " + FONT;
    const lines = wrap(ctx, note, W - 300);
    const boxH = lines.length * 44 + 56;
    const rowsTop = 430 + (isReceipt ? 150 : 200);
    const H = Math.max(1350, rowsTop + rows.length * 80 + 30 + boxH + 260);
    cv.width = W; cv.height = H;
    ctx = cv.getContext("2d");

    // Fond + carte
    ctx.fillStyle = "#f4f4f5"; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.10)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
    roundRect(ctx, 60, 60, W - 120, H - 120, 36); ctx.fillStyle = C.paper; ctx.fill(); ctx.restore();

    // En-tête sombre
    ctx.save(); roundRect(ctx, 60, 60, W - 120, 300, 36); ctx.clip();
    const g = ctx.createLinearGradient(60, 60, W - 60, 360); g.addColorStop(0, C.dark); g.addColorStop(1, C.dark2);
    ctx.fillStyle = g; ctx.fillRect(60, 60, W - 120, 300); ctx.restore();
    ctx.fillStyle = C.dark2; ctx.fillRect(60, 300, W - 120, 60);
    // Logo ASRAR Pro (cercle blanc) : il porte déjà le nom de l'application.
    if (img) ctx.drawImage(img, 100, 96, 150, 150);
    ctx.textBaseline = "alphabetic";
    ctx.font = "700 54px " + FONT; ctx.fillStyle = "#fafafa"; ctx.fillText("ASRAR Pro", 276, 170);
    ctx.font = "400 30px " + FONT; ctx.fillStyle = "#d4d4d8";
    ctx.fillText("Offre spéciale contributeurs", 278, 216);
    ctx.font = "700 46px " + FONT; ctx.fillStyle = "#fafafa";
    ctx.fillText(isReceipt ? "Reçu de paiement" : "Renouvellement de votre accès", 110, 320);

    // Pastille d'état
    const pill = isReceipt ? ["PAYÉ", C.ok, C.okSoft] : [ended ? "MOIS TERMINÉ" : "FIN PROCHE", C.warn, C.warnSoft];
    ctx.font = "700 28px " + FONT;
    const pw = ctx.measureText(pill[0]).width + 56;
    roundRect(ctx, W - 110 - pw, 110, pw, 56, 28); ctx.fillStyle = pill[2]; ctx.fill();
    ctx.fillStyle = pill[1]; ctx.fillText(pill[0], W - 110 - pw + 28, 148);

    // Montant mis en avant
    let y = 430;
    ctx.fillStyle = C.muted; ctx.font = "400 30px " + FONT;
    ctx.fillText(isReceipt ? "Montant reçu" : "Montant à régler", 110, y);
    ctx.fillStyle = C.ink; ctx.font = "700 92px " + FONT;
    ctx.fillText(money(isReceipt ? p.amount : price), 110, y + 95);
    if (!isReceipt) { ctx.font = "400 32px " + FONT; ctx.fillStyle = C.muted; ctx.fillText("pour un mois d'accès Premium", 110, y + 145); }
    y += isReceipt ? 150 : 200;

    for (const [k, v] of rows) {
      ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(110, y); ctx.lineTo(W - 110, y); ctx.stroke();
      ctx.font = "400 30px " + FONT; ctx.fillStyle = C.muted; ctx.fillText(k, 110, y + 52);
      ctx.font = "700 32px " + FONT; ctx.fillStyle = C.ink;
      const val = fit(ctx, v, 520);
      ctx.fillText(val, W - 110 - ctx.measureText(val).width, y + 52);
      y += 80;
    }

    // Encadré final
    y += 30;
    ctx.font = "400 31px " + FONT;
    roundRect(ctx, 110, y, W - 220, boxH, 22); ctx.fillStyle = C.accentSoft; ctx.fill();
    ctx.fillStyle = C.accent; ctx.fillRect(110, y + 18, 8, boxH - 36);
    ctx.fillStyle = C.ink;
    lines.forEach((l, i) => ctx.fillText(l, 150, y + 58 + i * 44));

    // Pied
    ctx.font = "700 30px " + FONT; ctx.fillStyle = C.ink;
    const thanks = "Merci pour votre contribution à ASRAR PRO";
    ctx.fillText(thanks, (W - ctx.measureText(thanks).width) / 2, H - 150);
    ctx.font = "400 24px " + FONT; ctx.fillStyle = C.muted;
    const foot = "Offre réservée aux contributeurs · document émis le " + dateFr(now);
    ctx.fillText(foot, (W - ctx.measureText(foot).width) / 2, H - 108);
    return cv;
  };

  const toBlob = (cv, type) => new Promise((resolve) => cv.toBlob((b) => resolve(b), type, 0.92));
  const isMobile = () => matchMedia("(pointer: coarse)").matches;

  // data : voir drawContributorImage + { phone, message, onSent(channel) }
  window.openContributorImageModal = async function (data) {
    const isReceipt = data.kind === "receipt";
    const base = (isReceipt ? "recu-asrar-pro-" + (receiptNumber(data.payment) || "paiement") : "relance-asrar-pro-" + String(data.email || "").split("@")[0]).toLowerCase();
    $("bigcard").innerHTML = `
      <div class="bighead"><h3>${isReceipt ? "Envoyer le reçu" : "Relancer sur WhatsApp"}</h3>
        <button id="btnCancelBig" class="btn text">Fermer</button></div>
      <p class="muted" style="margin:0 0 10px">${isReceipt
        ? "Reçu généré pour " + esc(data.name || data.email) + ". Envoyez-le sur WhatsApp avec le message ci-dessous."
        : "L'avis de renouvellement est joint au message de relance."}</p>
      <div class="receipt-preview"><div class="empty">Génération de l'image…</div></div>
      <label class="field-lg"><span>Message</span><textarea id="rcMsg" rows="5">${esc(data.message || "")}</textarea></label>
      <p id="rcHint" class="field-hint"></p>
      <div class="receipt-acts">
        ${data.phone ? `<button id="rcSend" class="btn primary wa-btn" disabled>Envoyer sur WhatsApp</button>` : `<span class="contrib-todo">Numéro WhatsApp manquant : téléchargez l'image.</span>`}
        <button id="rcPng" class="btn text" disabled>Télécharger PNG</button>
        <button id="rcWebp" class="btn text" disabled>Télécharger WebP</button>
      </div>`;
    $("big").hidden = false;
    $("btnCancelBig").onclick = () => { $("big").hidden = true; };

    const cv = await drawContributorImage(data);
    const png = await toBlob(cv, "image/png");
    const prev = document.querySelector(".receipt-preview");
    if (!prev || $("big").hidden) return;
    const url = URL.createObjectURL(png);
    prev.innerHTML = `<img id="rcImg" src="${url}" alt="${isReceipt ? "Reçu de paiement" : "Avis de renouvellement"}">`;

    const download = async (type, ext) => {
      const blob = type === "image/png" ? png : await toBlob(cv, type);
      // Navigateur sans WebP en sortie (Safari) : retombe sur PNG.
      const real = blob && blob.type === type ? blob : png;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(real); a.download = base + "." + (real === png ? "png" : ext);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    $("rcPng").disabled = $("rcWebp").disabled = false;
    $("rcPng").onclick = () => download("image/png", "png");
    $("rcWebp").onclick = () => download("image/webp", "webp");

    const hint = $("rcHint");
    const send = $("rcSend");
    if (!send) return;
    const file = new File([png], base + ".png", { type: "image/png" });
    const canShareFile = isMobile() && navigator.canShare && navigator.canShare({ files: [file] });
    hint.textContent = canShareFile
      ? "Choisissez WhatsApp puis la conversation de " + (data.name || "+" + data.phone) + " : l'image et le message partent ensemble."
      : "L'image est copiée (ou téléchargée), puis la conversation s'ouvre : collez-la avec Ctrl+V (⌘+V) avant d'envoyer le message.";
    send.disabled = false;
    send.onclick = async () => {
      const text = $("rcMsg").value;
      if (canShareFile) {
        try { await navigator.share({ files: [file], text }); }
        catch (e) { if (e && e.name === "AbortError") return; showToast("Partage impossible : " + e.message, "err"); return; }
      } else {
        let copied = false;
        try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); copied = true; } catch { /* non pris en charge */ }
        if (!copied) await download("image/png", "png");
        window.open("https://wa.me/" + encodeURIComponent(data.phone) + "?text=" + encodeURIComponent(text), "_blank", "noopener");
        showToast(copied ? "Image copiée : collez-la dans la conversation WhatsApp." : "Image téléchargée : joignez-la dans la conversation WhatsApp.");
      }
      if (typeof data.onSent === "function") data.onSent("whatsapp");
    };
  };
})();
