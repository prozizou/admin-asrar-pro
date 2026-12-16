// api/users.js — Accès premium par e-mail (Admin SDK, admins seulement).
const { app, verifyAdmin, audit, emailToKey, bearer } = require("./_lib/fb");
const crypto = require("crypto");
const C = require("./_lib/contributors");

// Email valide + normalisé (minuscules) — la clé RTDB doit correspondre à celle
// que le hub calcule à partir de l'email Google (toujours en minuscules).
const normEmail = (v) => {
  const e = String(v || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "";
};
// Palier (FCFA) écrit dans purchased_user.level : le hub s'en sert pour les
// fonctionnalités gatées (téléchargement PDF ≥ 45 000, polices Al-Qalam).
// Sans ce champ, un accès accordé ici resterait au niveau 0 → PDF/polices bloqués.
const LEVELS = [15000, 25000, 45000, 999999];
const levelFor = (expiresAt) => {
  if (expiresAt === "lifetime") return 999999;
  const days = Math.round((expiresAt - Date.now()) / 864e5);
  if (days >= 365) return 45000;
  if (days >= 180) return 25000;
  return 15000;
};
// Un abonnement est ACTIF si "lifetime" ou si sa date d'expiration est dans le futur.
const subActive = (p) =>
  !!p && (p.expiresAt === "lifetime" ||
          (typeof p.expiresAt === "number" && p.expiresAt > Date.now()));

// Réduit un journal activity_feed brut à la dernière entrée par e-mail (clé en
// minuscules). Nettoyage minimal du libellé de page — pas la normalisation
// complète (accueil.html/accueil fusionnés, etc.) de stats.js « analytics » :
// ici on affiche UNE page pour un utilisateur donné, pas un classement agrégé.
function lastActivityByEmail(feedVal) {
  const out = {};
  for (const e of Object.values(feedVal || {})) {
    if (!e || typeof e !== "object" || !e.email) continue;
    const key = String(e.email).trim().toLowerCase();
    const at = e.at || 0;
    if (!out[key] || at > out[key].at) {
      const raw = String(e.page == null ? "" : e.page).trim();
      out[key] = { at, page: (!raw || raw === "?") ? "Page inconnue" : raw };
    }
  }
  return out;
}

// user_contacts/{uid} → liste propre (champs attendus seulement), du plus
// récent au plus ancien.
const E164 = /^\+\d{8,15}$/;
// Numéro révoqué par l'admin (faux / pas sur WhatsApp) : plus de `phone`,
// l'app redemande un numéro au membre à sa prochaine ouverture.
const revokedOf = (c) => (c && !c.phone && c.revoked && E164.test(String(c.revoked.phone || "")) ? c.revoked : null);
// `withRevoked` : inclut les numéros révoqués en attente d'un nouveau numéro.
function contactItems(val, { withRevoked = false } = {}) {
  const out = [];
  for (const [uid, c] of Object.entries(val || {})) {
    if (!c || typeof c !== "object") continue;
    const revoked = revokedOf(c);
    const valid = typeof c.phone === "string" && E164.test(c.phone);
    if (!valid && !(withRevoked && revoked)) continue;
    out.push({
      uid, email: String(c.email || "").toLowerCase(), name: String(c.name || ""),
      phone: valid ? c.phone : "", display: valid ? String(c.display || c.phone) : "", country: valid ? String(c.country || "") : "",
      previousPhone: typeof c.previousPhone === "string" ? c.previousPhone : "",
      verifiedAt: valid && c.verifiedPhone === c.phone ? Number(c.verifiedAt) || null : null,
      revokedPhone: revoked ? revoked.phone : "", revokedAt: revoked ? Number(revoked.at) || null : null,
      createdAt: Number(c.createdAt) || null, updatedAt: Number((revoked && revoked.at) || c.updatedAt) || null
    });
  }
  return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
const contactsByEmail = (val) => {
  const out = {};
  for (const c of contactItems(val)) if (c.email && !out[c.email]) out[c.email] = c;
  return out;
};

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Méthode non autorisée" });
  const body = typeof req.body === "object" && req.body ? req.body
             : (() => { try { return JSON.parse(req.body || "{}"); } catch { return {}; } })();
  const { idToken, action, email } = body;

  let who;
  try { who = await verifyAdmin(bearer(req) || idToken); }
  catch (e) { return res.status(e.statusCode || 401).json({ error: e.message }); }

  const db = app().database();

  try {
    // ── ACCÈS PAR E-MAIL (abonnement manuel) ─────────────────────────────
    // Fonctionne même si l'utilisateur n'a PAS encore de compte : on écrit
    // directement purchased_user/{cléEmail}. Quand il se connectera avec cet
    // email, le hub lira cet accès. Passé expiresAt, le hub le rejette.
    if (action === "grant_access") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });

      let expiresAt, label;
      if (body.lifetime === true || body.expiresAt === "lifetime") {
        expiresAt = "lifetime"; label = "Accès à vie (admin)";
      } else if (typeof body.expiresAt === "number" && body.expiresAt > Date.now()) {
        expiresAt = body.expiresAt;
        label = "Accès jusqu'au " + new Date(expiresAt).toLocaleDateString("fr-FR");
      } else if (typeof body.days === "number" && body.days > 0) {
        expiresAt = Date.now() + body.days * 864e5;
        label = "Accès " + body.days + " jours (admin)";
      } else {
        return res.status(400).json({ error: "Date d'expiration (future) ou durée requise." });
      }

      // Un accès à vie ou de plus d'un an, gratuit et sans double validation,
      // est le vecteur de fraude interne le plus coûteux de cet endpoint (n'importe
      // quel admin — pas seulement le super-admin — pouvait sinon se l'accorder à
      // lui-même ou à un tiers). Réservé au super-admin ; les admins réguliers
      // restent limités à 1 an, ce qui couvre tous les paliers légitimes.
      const MAX_NON_SUPER_DAYS = 366;
      const isLongGrant = expiresAt === "lifetime" ||
        (typeof expiresAt === "number" && expiresAt - Date.now() > MAX_NON_SUPER_DAYS * 864e5);
      if (isLongGrant && !who.isSuper)
        return res.status(403).json({ error: "Accès à vie ou de plus d'un an : réservé au super-admin." });

      // MERGE (update) au lieu d'écraser : si un vrai achat existe déjà pour cet
      // e-mail, on préserve ses champs (token/productId/amount) et on ne modifie
      // que l'expiration + la traçabilité de l'octroi.
      // Palier : explicite (body.level) ou déduit de la durée accordée.
      const asked = Number(body.level);
      const level = LEVELS.includes(asked) ? asked : levelFor(expiresAt);

      const pref = db.ref("purchased_user/" + emailToKey(em));
      const cur = (await pref.once("value")).val() || {};
      await pref.update({
        token: cur.token || crypto.randomBytes(16).toString("hex"),
        productId: cur.productId || "admin_grant",
        amount: cur.amount ?? 0,
        level,
        label, grantedBy: who.email, at: Date.now(), expiresAt
      });
      await audit(who, "grant_access", em, label + " · palier " + level);
      return res.json({ ok: true, email: em, expiresAt, level });
    }

    if (action === "revoke_access") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });
      await db.ref("purchased_user/" + emailToKey(em)).remove();
      await audit(who, "revoke_access", em);
      return res.json({ ok: true, email: em });
    }

    if (action === "list_access") {
      const [purchSnap, feedSnap, contactsSnap] = await Promise.all([
        db.ref("purchased_user").once("value"),
        // Bornée (comme stats.js « analytics ») : juste de quoi retrouver la
        // dernière page visitée par chaque e-mail, pas un historique complet.
        db.ref("activity_feed").limitToLast(5000).once("value"),
        db.ref("user_contacts").once("value")
      ]);
      const phoneByEmail = contactsByEmail(contactsSnap.val());

      // Dernière activité connue par e-mail (page + horodatage) — un seul
      // passage sur le journal plutôt qu'une requête par utilisateur.
      const lastByEmail = lastActivityByEmail(feedSnap.val());

      const items = [];
      purchSnap.forEach((c) => {
        const p = c.val() || {};
        const email = String(c.key).replace(/,/g, ".");
        const last = lastByEmail[email.toLowerCase()];
        items.push({
          email,
          expiresAt: p.expiresAt ?? null,
          active: subActive(p),
          level: p.level ?? null,
          source: p.source || p.productId || "",
          offer: p.offer || "",
          label: p.label || "",
          grantedBy: p.grantedBy || "",
          at: p.at || null,
          phone: (phoneByEmail[email.toLowerCase()] || {}).phone || "",
          phoneDisplay: (phoneByEmail[email.toLowerCase()] || {}).display || "",
          lastPage: last ? last.page : null,
          lastActiveAt: last ? last.at : null
        });
      });
      // Actifs d'abord, puis par date d'expiration décroissante.
      items.sort((x, y) => (y.active - x.active) ||
        ((y.expiresAt === "lifetime" ? Infinity : y.expiresAt || 0) -
         (x.expiresAt === "lifetime" ? Infinity : x.expiresAt || 0)));
      return res.json({ items, total: items.length });
    }

    // ── NUMÉROS WHATSAPP (obligatoires dans l'app, RTDB user_contacts/{uid}) ──
    // Saisis par chaque membre juste après sa connexion (asrar :
    // components/WhatsAppPhoneGate.tsx), validés pays par pays côté serveur.
    // L'admin les consulte ici pour contacter les membres sur WhatsApp.
    if (action === "contacts_list") {
      const [contactsSnap, purchSnap] = await Promise.all([
        db.ref("user_contacts").once("value"),
        db.ref("purchased_user").once("value")
      ]);
      const purchases = purchSnap.val() || {};
      const items = contactItems(contactsSnap.val(), { withRevoked: true }).map((c) => {
        const p = purchases[emailToKey(c.email)];
        return { ...c, subscribed: subActive(p) };
      });
      return res.json({ items, total: items.length });
    }

    // Vérification du numéro par l'admin : après « Vérifier sur WhatsApp »
    // (wa.me ouvre la discussion si le numéro a un compte WhatsApp).
    //   contacts_verify : numéro correct → marqué vérifié (tant qu'il ne change pas) ;
    //   contacts_revoke : numéro faux → retiré ; l'app exige un AUTRE numéro
    //   à la prochaine ouverture (asrar : WhatsAppPhoneGate, action contact).
    if (action === "contacts_verify" || action === "contacts_revoke") {
      const uid = String(body.uid || "");
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return res.status(400).json({ error: "Utilisateur invalide." });
      const ref = db.ref("user_contacts/" + uid);
      const c = (await ref.once("value")).val();
      if (!c || typeof c.phone !== "string" || !E164.test(c.phone)) return res.status(404).json({ error: "Aucun numéro à traiter pour ce membre." });
      if (body.phone && body.phone !== c.phone) return res.status(409).json({ error: "Le membre a changé de numéro entre-temps. Rechargez la liste." });
      const at = Date.now();
      if (action === "contacts_verify") {
        await ref.update({ verifiedAt: at, verifiedPhone: c.phone, verifiedBy: who.email });
        await audit(who, "contact_verified", c.email || uid, c.phone);
        return res.json({ ok: true, uid, verifiedAt: at });
      }
      await ref.set({
        uid, email: c.email || "", name: c.name || "", createdAt: Number(c.createdAt) || at, updatedAt: at,
        previousPhone: c.phone, revoked: { phone: c.phone, at, by: who.email }
      });
      await audit(who, "contact_revoked", c.email || uid, c.phone);
      return res.json({ ok: true, uid, revokedAt: at });
    }

    // ── Navigation d'un utilisateur (fiche détaillée) ────────────────────
    // Rejoue son passage dans l'app à partir du journal d'activité — même
    // source que Analytique « Flux d'activité récent », filtrée sur son e-mail.
    if (action === "activity_by_email") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });
      const feedSnap = await db.ref("activity_feed").limitToLast(5000).once("value");
      const feed = feedSnap.val() || {};
      const rows = Object.values(feed)
        .filter((e) => e && typeof e === "object" && String(e.email || "").toLowerCase() === em)
        .map((e) => ({ at: e.at || 0, page: e.page || "?", type: e.type || "?" }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 30);
      return res.json({ email: em, rows });
    }

    // ── OFFRE CONTRIBUTEURS (3 000 FCFA / mois, droits Premium) ──────────
    // Voir _lib/contributors.js. Chaque paiement reçu (WhatsApp/Wave) prolonge
    // l'accès d'un ou plusieurs mois ; la liste signale qui relancer quand le
    // mois payé se termine.
    if (action === "contributor_grant") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });
      const months = Number(body.months == null ? 1 : body.months);
      if (!Number.isInteger(months) || months < 1 || months > C.MAX_MONTHS)
        return res.status(400).json({ error: "Nombre de mois invalide (1 à " + C.MAX_MONTHS + ")." });
      const phone = C.normPhone(body.phone);
      if (phone === null) return res.status(400).json({ error: "Numéro WhatsApp invalide (indicatif + numéro)." });

      const key = emailToKey(em);
      const pref = db.ref("purchased_user/" + key);
      const oref = db.ref("contributor_offers/" + key);
      const [cur, offer] = await Promise.all([
        pref.once("value").then((s) => s.val() || {}),
        oref.once("value").then((s) => s.val() || {})
      ]);
      if (cur.expiresAt === "lifetime")
        return res.status(409).json({ error: "Cet utilisateur a déjà un accès à vie." });
      // La relance se fait par WhatsApp : numéro obligatoire à l'entrée du contributeur.
      if (!phone && !offer.phone)
        return res.status(400).json({ error: "Numéro WhatsApp requis pour relancer le contributeur." });

      const now = Date.now();
      const expiresAt = C.nextExpiry(cur.expiresAt, months, now);
      const amount = months * C.MONTHLY_PRICE;
      const label = "Offre contributeur · 3 000 FCFA/mois · jusqu'au " + new Date(expiresAt).toLocaleDateString("fr-FR");
      await pref.update({
        token: cur.token || crypto.randomBytes(16).toString("hex"),
        productId: cur.productId && cur.productId !== "admin_grant" ? cur.productId : "contributor_offer",
        amount: cur.amount ?? 0,
        level: Math.max(C.ACCESS_LEVEL, Number(cur.level) || 0),
        offer: C.OFFER_ID,
        label, grantedBy: who.email, at: now, expiresAt
      });
      const upd = {
        email: em, monthlyPrice: C.MONTHLY_PRICE, expiresAt, updatedAt: now,
        since: offer.since || now
      };
      if (phone) upd.phone = phone;
      if (body.name !== undefined) upd.name = C.cleanText(body.name, 80);
      if (body.note !== undefined) upd.note = C.cleanText(body.note, 500);
      await oref.update(upd);
      // Paiement : sa clé sert de numéro au reçu envoyé à l'utilisateur.
      const payRef = oref.child("payments").push();
      const payment = { at: now, months, amount, expiresAt, by: who.email };
      await payRef.set(payment);
      await audit(who, "contributor_grant", em, months + " mois · " + amount + " FCFA");
      return res.json({ ok: true, email: em, expiresAt, months, amount, level: C.ACCESS_LEVEL,
        phone: phone || offer.phone || "", name: upd.name ?? offer.name ?? "",
        payment: { id: payRef.key, at: now, months, amount, expiresAt } });
    }

    if (action === "contributor_update") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });
      const oref = db.ref("contributor_offers/" + emailToKey(em));
      if (!(await oref.once("value")).exists()) return res.status(404).json({ error: "Contributeur introuvable." });
      const upd = { updatedAt: Date.now() };
      if (body.phone !== undefined) {
        const phone = C.normPhone(body.phone);
        if (!phone) return res.status(400).json({ error: phone === null ? "Numéro WhatsApp invalide (indicatif + numéro)." : "Numéro WhatsApp requis." });
        upd.phone = phone;
      }
      if (body.name !== undefined) upd.name = C.cleanText(body.name, 80);
      if (body.note !== undefined) upd.note = C.cleanText(body.note, 500);
      await oref.update(upd);
      await audit(who, "contributor_update", em);
      return res.json({ ok: true, email: em });
    }

    // Trace la relance (WhatsApp, e-mail ou autre) pour ne pas relancer deux
    // fois le même mois ; le prochain paiement ouvre un nouveau cycle.
    if (action === "contributor_contacted") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });
      const channel = ["whatsapp", "email", "other"].includes(body.channel) ? body.channel : "other";
      const oref = db.ref("contributor_offers/" + emailToKey(em));
      if (!(await oref.once("value")).exists()) return res.status(404).json({ error: "Contributeur introuvable." });
      const at = Date.now();
      await oref.update({ contactedAt: at, contactedBy: who.email, contactChannel: channel });
      await audit(who, "contributor_contacted", em, channel);
      return res.json({ ok: true, email: em, contactedAt: at });
    }

    // Retire du suivi sans toucher à l'accès en cours (à révoquer séparément).
    if (action === "contributor_remove") {
      const em = normEmail(email);
      if (!em) return res.status(400).json({ error: "Email invalide." });
      const key = emailToKey(em);
      await db.ref("contributor_offers/" + key).remove();
      const pref = db.ref("purchased_user/" + key + "/offer");
      if ((await pref.once("value")).val() === C.OFFER_ID) await pref.remove();
      await audit(who, "contributor_remove", em);
      return res.json({ ok: true, email: em });
    }

    if (action === "contributor_list") {
      const [offSnap, purchSnap] = await Promise.all([
        db.ref("contributor_offers").once("value"),
        db.ref("purchased_user").once("value")
      ]);
      const purch = purchSnap.val() || {};
      const now = Date.now();
      const items = [];
      for (const [key, o] of Object.entries(offSnap.val() || {})) {
        if (!o || typeof o !== "object") continue;
        const p = purch[key] && typeof purch[key] === "object" ? purch[key] : null;
        items.push({
          email: o.email || String(key).replace(/,/g, "."),
          name: o.name || "", phone: o.phone || "", note: o.note || "",
          since: o.since || null, monthlyPrice: o.monthlyPrice || C.MONTHLY_PRICE,
          ...C.followUp(o, p, now)
        });
      }
      C.sortItems(items);
      return res.json({
        items, total: items.length,
        toContact: items.filter((i) => i.needsContact).length,
        monthlyPrice: C.MONTHLY_PRICE, dueDays: C.DUE_DAYS
      });
    }

    return res.status(400).json({ error: "Action inconnue" });
  } catch (e) {
    return res.status(500).json({ error: "Erreur serveur : " + e.message });
  }
};

