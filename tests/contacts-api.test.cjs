// API /api/users, action contacts_list + numéro dans list_access — numéros
// WhatsApp obligatoires des membres (RTDB user_contacts/{uid}).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function fakeDb(initial = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  const get = (p) => p.split('/').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), data);
  const snap = (v) => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))),
    forEach: (fn) => Object.entries(v || {}).forEach(([key, x]) => fn({ key, val: () => x })) });
  const parentOf = (p) => { const ks = p.split('/').filter(Boolean); const last = ks.pop();
    let o = data; for (const k of ks) o = (o[k] = o[k] || {}); return [o, last]; };
  const ref = (p) => ({ once: async () => snap(get(p)), limitToLast: () => ref(p),
    set: async (v) => { const [o, k] = parentOf(p); o[k] = JSON.parse(JSON.stringify(v)); },
    update: async (v) => { const [o, k] = parentOf(p); o[k] = { ...(o[k] || {}), ...JSON.parse(JSON.stringify(v)) }; } });
  return { database: { ref }, data };
}

function load(db) {
  const fbPath = require.resolve(path.join(__dirname, '..', 'api', '_lib', 'fb.js'));
  require.cache[fbPath] = { id: fbPath, filename: fbPath, loaded: true, exports: {
    app: () => ({ database: () => db.database }),
    verifyAdmin: async () => ({ email: 'admin@example.test', isSuper: false }),
    audit: async () => {}, emailToKey: (e) => e.replace(/\./g, ','), bearer: () => 'token'
  } };
  const p = require.resolve(path.join(__dirname, '..', 'api', 'users.js'));
  delete require.cache[p];
  return require(p);
}

async function call(handler, body) {
  let status = 200, json = null;
  const res = { status(c) { status = c; return this; }, json(v) { json = v; return this; } };
  await handler({ method: 'POST', body, headers: {} }, res);
  return { status, json };
}

const now = Date.now();
const DB = {
  user_contacts: {
    u1: { uid: 'u1', email: 'Awa@Example.test', name: 'Awa Sarr', phone: '+221771234567', display: '+221 77 123 45 67', country: 'SN', createdAt: now - 5e8, updatedAt: now - 5e8 },
    u2: { uid: 'u2', email: 'moussa@example.test', name: 'Moussa', phone: '+33612345678', display: '+33 6 12 34 56 78', country: 'FR', createdAt: now - 9e8, updatedAt: now, previousPhone: '+221700000000' },
    bad: { uid: 'bad', email: 'x@example.test', phone: 'javascript:alert(1)' }
  },
  purchased_user: { 'awa@example,test': { expiresAt: now + 864e5, level: 15000 } }
};

test('contacts_list : numéros valides seulement, plus récents d’abord, statut d’abonnement', async () => {
  const { status, json } = await call(load(fakeDb(DB)), { action: 'contacts_list' });
  assert.equal(status, 200);
  assert.equal(json.total, 2);
  assert.deepEqual(json.items.map((x) => x.uid), ['u2', 'u1']);
  assert.equal(json.items[1].email, 'awa@example.test');
  assert.equal(json.items[1].subscribed, true);
  assert.equal(json.items[0].subscribed, false);
  assert.equal(json.items[0].previousPhone, '+221700000000');
});

test('list_access : le numéro WhatsApp du membre accompagne son abonnement', async () => {
  const { json } = await call(load(fakeDb(DB)), { action: 'list_access' });
  assert.equal(json.items[0].email, 'awa@example.test');
  assert.equal(json.items[0].phone, '+221771234567');
  assert.equal(json.items[0].phoneDisplay, '+221 77 123 45 67');
});

test('contacts_verify / contacts_revoke : numéro vérifié, ou révoqué et listé « en attente »', async () => {
  const db = fakeDb(DB); const h = load(db);
  assert.equal((await call(h, { action: 'contacts_verify', uid: '../x' })).status, 400);
  assert.equal((await call(h, { action: 'contacts_verify', uid: 'nobody' })).status, 404);
  assert.equal((await call(h, { action: 'contacts_verify', uid: 'u1', phone: '+221700000000' })).status, 409);
  const ok = await call(h, { action: 'contacts_verify', uid: 'u1', phone: '+221771234567' });
  assert.equal(ok.status, 200);
  assert.equal(db.data.user_contacts.u1.verifiedPhone, '+221771234567');
  assert.equal(db.data.user_contacts.u1.verifiedBy, 'admin@example.test');
  let list = (await call(h, { action: 'contacts_list' })).json;
  assert.ok(list.items.find((x) => x.uid === 'u1').verifiedAt);

  const rv = await call(h, { action: 'contacts_revoke', uid: 'u2', phone: '+33612345678' });
  assert.equal(rv.status, 200);
  const c = db.data.user_contacts.u2;
  assert.equal(c.phone, undefined);
  assert.deepEqual([c.previousPhone, c.revoked.phone, c.revoked.by], ['+33612345678', '+33612345678', 'admin@example.test']);
  list = (await call(h, { action: 'contacts_list' })).json;
  const r = list.items.find((x) => x.uid === 'u2');
  assert.equal(r.phone, ''); assert.equal(r.revokedPhone, '+33612345678');
  // Un numéro révoqué n'apparaît plus dans les abonnements.
  assert.equal((await call(h, { action: 'contacts_revoke', uid: 'u2' })).status, 404);
});
