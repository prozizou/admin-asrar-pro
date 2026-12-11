// API /api/users, actions contributor_* — offre contributeurs (3 000 FCFA/mois)
// avec un faux Firebase en mémoire (aucun réseau, aucun secret).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require('../api/_lib/contributors');

const DAY = 864e5;

function fakeDb(initial = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  let n = 0;
  const parts = (p) => p.split('/').filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), data);
  const set = (p, v) => {
    const ks = parts(p); let o = data;
    for (const k of ks.slice(0, -1)) o = o[k] ??= {};
    if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = v;
  };
  const snap = (v) => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))), exists: () => v !== undefined && v !== null, forEach: (fn) => Object.entries(v || {}).forEach(([key, x]) => fn({ key, val: () => x })) });
  const ref = (p) => ({
    once: async () => snap(get(p)),
    update: async (obj) => { for (const [k, v] of Object.entries(obj)) set(p + '/' + k, v); },
    remove: async () => set(p, null),
    push: (v) => { const key = '-Nk' + String(++n).padStart(6, '0'); const r = ref(p + '/' + key); r.key = key; if (v !== undefined) return r.set(v).then(() => r); return r; },
    set: async (v) => set(p, v),
    child: (c) => ref(p + '/' + c),
    limitToLast: () => ref(p)
  });
  return { data, database: { ref } };
}

function load(db) {
  const fbPath = require.resolve(path.join(__dirname, '..', 'api', '_lib', 'fb.js'));
  const audits = [];
  require.cache[fbPath] = { id: fbPath, filename: fbPath, loaded: true, exports: {
    app: () => ({ database: () => db.database }),
    verifyAdmin: async () => ({ email: 'admin@example.test', isSuper: false }),
    audit: async (...a) => { audits.push(a); },
    emailToKey: (e) => e.replace(/\./g, ','),
    bearer: () => 'token'
  } };
  const p = require.resolve(path.join(__dirname, '..', 'api', 'users.js'));
  delete require.cache[p];
  return { handler: require(p), audits };
}

async function call(handler, body) {
  let status = 200, json = null;
  const res = { status(c) { status = c; return this; }, json(v) { json = v; return this; } };
  await handler({ method: 'POST', body, headers: {} }, res);
  return { status, json };
}

test('addMonths reste en fin de mois et nextExpiry prolonge depuis la fin du mois payé', () => {
  assert.equal(new Date(C.addMonths(new Date(2027, 0, 31, 12).getTime(), 1)).getDate(), 28);
  const now = Date.now();
  const later = now + 10 * DAY;
  assert.equal(C.nextExpiry(later, 1, now), C.addMonths(later, 1));
  assert.equal(C.nextExpiry(now - DAY, 1, now), C.addMonths(now, 1));
});

test('normPhone : indicatif sénégalais ajouté, saisie invalide refusée', () => {
  assert.equal(C.normPhone('77 123 45 67'), '221771234567');
  assert.equal(C.normPhone('+33 6 12 34 56 78'), '33612345678');
  assert.equal(C.normPhone('0033612345678'), '33612345678');
  assert.equal(C.normPhone(''), '');
  assert.equal(C.normPhone('12'), null);
});

test('contributor_grant : accès Premium, 3 000 FCFA par mois, coordonnées hors purchased_user', async () => {
  const db = fakeDb();
  const { handler, audits } = load(db);
  const r = await call(handler, { action: 'contributor_grant', email: 'Ami@Example.com', months: 2, phone: '771234567', name: 'Ami' });
  assert.equal(r.status, 200);
  assert.equal(r.json.amount, 6000);
  const p = db.data.purchased_user['ami@example,com'];
  assert.equal(p.level, 45000);
  assert.equal(p.offer, 'contributor');
  assert.equal(p.productId, 'contributor_offer');
  assert.equal(p.phone, undefined);
  const o = db.data.contributor_offers['ami@example,com'];
  assert.equal(o.phone, '221771234567');
  assert.deepEqual(Object.values(o.payments).map((x) => x.amount), [6000]);
  assert.equal(audits[0][1], 'contributor_grant');
  // Le paiement renvoyé sert au reçu (numéro dérivé de sa clé).
  assert.equal(r.json.payment.amount, 6000);
  assert.equal(r.json.payment.expiresAt, r.json.expiresAt);
  assert.match(C.receiptNumber(r.json.payment), /^AP-\d{8}-[A-Z0-9]{1,6}$/);
  assert.deepEqual(o.payments[r.json.payment.id].months, 2);
});

test('contributor_grant refuse les durées hors limites et un accès à vie', async () => {
  const db = fakeDb({ purchased_user: { 'vie@example,com': { expiresAt: 'lifetime' } } });
  const { handler } = load(db);
  assert.equal((await call(handler, { action: 'contributor_grant', email: 'a@example.com', months: 13 })).status, 400);
  assert.equal((await call(handler, { action: 'contributor_grant', email: 'a@example.com', phone: 'abc' })).status, 400);
  assert.equal((await call(handler, { action: 'contributor_grant', email: 'vie@example.com', phone: '771234567' })).status, 409);
  // Numéro WhatsApp obligatoire pour un nouveau contributeur.
  const sansNum = await call(handler, { action: 'contributor_grant', email: 'b@example.com' });
  assert.equal(sansNum.status, 400);
  assert.match(sansNum.json.error, /WhatsApp requis/);
  assert.equal(db.data.purchased_user['b@example,com'], undefined);
});

test('contributor_list : mois terminé → à relancer, puis relancé, puis nouveau cycle au paiement', async () => {
  const now = Date.now();
  const db = fakeDb({
    purchased_user: {
      'fin@example,com': { level: 45000, offer: 'contributor', expiresAt: now - 2 * DAY },
      'bientot@example,com': { level: 45000, offer: 'contributor', expiresAt: now + 2 * DAY },
      'ok@example,com': { level: 45000, offer: 'contributor', expiresAt: now + 20 * DAY }
    },
    contributor_offers: {
      'fin@example,com': { email: 'fin@example.com', phone: '221770000000', payments: { a: { at: now - 32 * DAY, months: 1, amount: 3000 } } },
      'bientot@example,com': { email: 'bientot@example.com', payments: { a: { at: now - 28 * DAY, months: 1, amount: 3000 } } },
      'ok@example,com': { email: 'ok@example.com', payments: { a: { at: now - 10 * DAY, months: 1, amount: 3000 } } },
      'parti@example,com': { email: 'parti@example.com', payments: {} }
    }
  });
  const { handler } = load(db);
  let { json } = await call(handler, { action: 'contributor_list' });
  const st = Object.fromEntries(json.items.map((i) => [i.email, i]));
  assert.equal(st['fin@example.com'].status, 'expired');
  assert.equal(st['bientot@example.com'].status, 'due');
  assert.equal(st['ok@example.com'].status, 'active');
  assert.equal(st['parti@example.com'].status, 'revoked');
  assert.equal(json.toContact, 2);
  assert.equal(json.items[0].needsContact, true);

  assert.equal((await call(handler, { action: 'contributor_contacted', email: 'fin@example.com', channel: 'whatsapp' })).status, 200);
  ({ json } = await call(handler, { action: 'contributor_list' }));
  const fin = json.items.find((i) => i.email === 'fin@example.com');
  assert.equal(fin.needsContact, false);
  assert.equal(fin.contactChannel, 'whatsapp');
  assert.equal(json.toContact, 1);

  // Paiement reçu : accès prolongé depuis aujourd'hui (mois terminé), relance remise à zéro.
  await call(handler, { action: 'contributor_grant', email: 'fin@example.com', months: 1 });
  ({ json } = await call(handler, { action: 'contributor_list' }));
  const renewed = json.items.find((i) => i.email === 'fin@example.com');
  assert.equal(renewed.status, 'active');
  assert.equal(renewed.contactedAt, null);
  assert.equal(renewed.paidMonths, 2);
  assert.equal(renewed.totalPaid, 6000);
  assert.equal(renewed.lastPayment.amount, 3000);
  assert.equal(renewed.lastPayment.expiresAt, renewed.expiresAt);
  assert.equal(db.data.contributor_offers['fin@example,com'].phone, '221770000000'); // conservé
});

test('contributor_remove retire le suivi sans révoquer l’accès', async () => {
  const db = fakeDb({
    purchased_user: { 'x@example,com': { level: 45000, offer: 'contributor', expiresAt: Date.now() + DAY } },
    contributor_offers: { 'x@example,com': { email: 'x@example.com' } }
  });
  const { handler } = load(db);
  assert.equal((await call(handler, { action: 'contributor_remove', email: 'x@example.com' })).status, 200);
  assert.equal(db.data.contributor_offers['x@example,com'], undefined);
  assert.equal(db.data.purchased_user['x@example,com'].level, 45000);
  assert.equal(db.data.purchased_user['x@example,com'].offer, undefined);
});
