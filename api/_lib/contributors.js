// _lib/contributors.js — Offre spéciale « Contributeurs » (3 000 FCFA / mois).
//
// Réservée à quelques personnes ayant participé à l'élaboration d'ASRAR PRO :
// elles reçoivent l'accès du palier Premium (level 45 000, mêmes droits que
// l'abonnement 1 an) mais paient 3 000 FCFA par mois. L'accès reste porté par
// purchased_user/{clé} (lu par l'application) ; le suivi — coordonnées,
// paiements mensuels, relances — vit dans contributor_offers/{clé}, nœud
// admin seulement (règles RTDB par défaut .read/.write:false), pour ne pas
// exposer le téléphone ou les notes à l'utilisateur qui lit son purchased_user.
//
// Numéro lisible d'un reçu : AP-AAAAMMJJ-XXXXXX (date + fin de la clé du paiement).
function receiptNumber(payment) {
  if (!payment || !payment.id) return "";
  const d = new Date(payment.at || Date.now());
  const ymd = d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCDate()).padStart(2, "0");
  return "AP-" + ymd + "-" + String(payment.id).replace(/[^A-Za-z0-9]/g, "").slice(-6).toUpperCase();
}

// Logique pure, sans Firebase : testée dans tests/contributors-api.test.cjs.

const OFFER_ID = "contributor";
const MONTHLY_PRICE = 3000;
const ACCESS_LEVEL = 45000;   // droits Premium promis par l'offre
const DUE_DAYS = 3;           // « À relancer » dès 3 jours avant la fin du mois payé
const MAX_MONTHS = 12;        // ≤ 366 jours : reste sous la limite des admins non super

// Ajoute n mois calendaires (le 31 janv. + 1 mois → fin février, pas le 3 mars).
function addMonths(ms, n) {
  const d = new Date(ms);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d.getTime();
}

// Prolonge depuis la fin du mois déjà payé s'il n'est pas terminé (aucun jour
// perdu en payant en avance), sinon depuis aujourd'hui.
function nextExpiry(currentExpiresAt, months, now = Date.now()) {
  const base = typeof currentExpiresAt === "number" && currentExpiresAt > now ? currentExpiresAt : now;
  return addMonths(base, months);
}

// Numéro WhatsApp : chiffres seulement, indicatif international. Un numéro
// sénégalais local à 9 chiffres (7x xxx xx xx) reçoit l'indicatif 221.
function normPhone(v) {
  let s = String(v || "").trim();
  if (!s) return "";
  s = s.replace(/[^\d+]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  else if (s.startsWith("00")) s = s.slice(2);
  s = s.replace(/\D/g, "");
  if (/^7\d{8}$/.test(s)) s = "221" + s;
  return /^\d{8,15}$/.test(s) ? s : null; // null = saisi mais invalide
}

const cleanText = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

// État du suivi pour un contributeur.
//   status : "active" (mois en cours), "due" (fin ≤ 3 jours), "expired" (mois terminé),
//            "revoked" (plus d'accès dans purchased_user).
//   needsContact : à relancer ET pas encore contacté pour ce cycle.
function followUp(offer, purchase, now = Date.now()) {
  const o = offer || {};
  const expiresAt = purchase && typeof purchase.expiresAt === "number" ? purchase.expiresAt
    : (typeof o.expiresAt === "number" ? o.expiresAt : null);
  const payments = Object.entries(o.payments || {})
    .filter(([, p]) => p && typeof p === "object" && typeof p.at === "number")
    .map(([id, p]) => ({ ...p, id }))
    .sort((a, b) => a.at - b.at);
  const last = payments.length ? payments[payments.length - 1] : null;
  const lastPaymentAt = payments.length ? payments[payments.length - 1].at : null;
  const paidMonths = payments.reduce((s, p) => s + (Number(p.months) || 0), 0);
  const totalPaid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  let status;
  if (!purchase) status = "revoked";
  else if (expiresAt == null || expiresAt <= now) status = "expired";
  else if (expiresAt - now <= DUE_DAYS * 864e5) status = "due";
  else status = "active";
  // Un contact compte pour le cycle courant s'il suit le dernier paiement.
  const contactedAt = typeof o.contactedAt === "number" && (!lastPaymentAt || o.contactedAt > lastPaymentAt)
    ? o.contactedAt : null;
  const daysLeft = expiresAt == null ? null : Math.ceil((expiresAt - now) / 864e5);
  return {
    status, expiresAt, daysLeft, paidMonths, totalPaid, lastPaymentAt,
    // Dernier paiement : de quoi régénérer son reçu (numéro = clé du paiement).
    lastPayment: last ? { id: last.id, at: last.at, months: Number(last.months) || 0,
      amount: Number(last.amount) || 0, expiresAt: typeof last.expiresAt === "number" ? last.expiresAt : null } : null,
    contactedAt, contactedBy: contactedAt ? (o.contactedBy || "") : "",
    contactChannel: contactedAt ? (o.contactChannel || "") : "",
    needsContact: (status === "due" || status === "expired") && !contactedAt
  };
}

const STATUS_ORDER = { expired: 0, due: 1, active: 2, revoked: 3 };
function sortItems(items) {
  return items.sort((a, b) =>
    (b.needsContact - a.needsContact) ||
    (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) ||
    ((a.expiresAt || 0) - (b.expiresAt || 0)));
}

module.exports = { OFFER_ID, MONTHLY_PRICE, ACCESS_LEVEL, DUE_DAYS, MAX_MONTHS, addMonths, nextExpiry, normPhone, cleanText, followUp, sortItems, receiptNumber };
