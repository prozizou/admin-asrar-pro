// Synthetic browser fixtures only. Never loaded by the application.
const DAY = 86400000;
const now = Date.now();
const daily = Array.from({ length: 90 }, (_, index) => ({
  bucket: new Date(now - (89 - index) * DAY).toISOString().slice(0, 10),
  total: [240, 318, 265, 390, 350, 470, 410][index % 7] + Math.floor(index / 10) * 7,
  unique: [145, 198, 170, 230, 210, 290, 256][index % 7]
}));
const overview = {
  kpis: { revenueTotal: 2475000, revenue30: 385000, revenue7: 95000, salesTotal: 124, sales30: 18, sales7: 4, activeSubs: 98, newSubs30: 23, newSubs7: 7, usersTotal: 1284, new30: 156, new7: 37, unique30: 842, visits30: 9648, boutiques: 12, admins: 2, vips: 8, active1: 63, active7: 214, active30: 587, sessionsTotal: 1210, analyticsOptIn: 842 },
  spark: daily,
  countryBreakdown: [
    { country: 'Sénégal', countryCode: 'SN', users: 742, pct: 57.8 },
    { country: 'Côte d’Ivoire', countryCode: 'CI', users: 218, pct: 17 },
    { country: 'France', countryCode: 'FR', users: 154, pct: 12 },
    { country: 'Mali', countryCode: 'ML', users: 96, pct: 7.5 },
    { country: 'Guinée', countryCode: 'GN', users: 74, pct: 5.7 }
  ],
  unknownCountry: { users: 120, pct: 9.9 },
  recent: [
    { type: 'connection', email: 'amina@example.com', countryCode: 'SN', country: 'Sénégal', at: now - 60000 },
    { type: 'signup', email: 'moussa@example.com', at: now - 360000 },
    { type: 'grant', email: 'fatou@example.com', at: now - 540000 },
    { type: 'connection', email: 'ibrahima@example.com', countryCode: 'CI', country: 'Côte d’Ivoire', at: now - 1200000 },
    { type: 'purchase', email: 'aissatou@example.com', amount: 45000, at: now - 3600000 }
  ]
};
const nodes = {
  db_sirr_ouverture: { label: 'Sirr — Ouverture', page: 'Secrets et bienfaits' },
  db_sirr_protection: { label: 'Sirr — Protection', page: 'Secrets et bienfaits' },
  db_sirr_domptage: { label: 'Sirr — Domptage', page: 'Secrets et bienfaits' },
  db_sirr_ilham: { label: 'Sirr — Ilham', page: 'Secrets et bienfaits' },
  almaqtab: { label: 'Bibliothèque', page: 'Livres et documents' }
};
function response(endpoint, action, payload) {
  if (endpoint === 'stats' && action === 'overview') return overview;
  if (endpoint === 'content' && action === 'nodes') return { nodes };
  if (endpoint === 'content' && action === 'get') {
    const byNode = {
      db_sirr_ouverture: { faida: 'Secret de l’ouverture', sirr: 'Texte complet du secret.', img: 'https://example.com/s.jpg', createdAt: 1 },
      almaqtab: { text: 'كل ما فيه مجربات', pdf: 'https://drive.example/x', img: 'https://example.com/b.jpg' },
      theme_fondamental: { titre: 'Fortuna Major', interpretation: 'Grande fortune.' },
      asmaUlHusna: { name: 'الرَّحْمَنُ', translit: 'Ar-Rahman', meaning: 'Le Tout Miséricordieux', benefits: 'Invoquer la miséricorde', number: 1 },
      versetRef: { key: '2:255', verset: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ' }
    };
    return { value: byNode[payload && payload.node] || null };
  }
  if (endpoint === 'content' && action === 'list') return { value: { first: { titre: 'Les bienfaits du dhikr', sirr: 'Découvrez cette publication et les indications associées.' }, second: { titre: 'Ouverture et connaissance', sirr: 'Une nouvelle ressource pour enrichir votre bibliothèque.' }, third: { titre: 'Les noms et leurs bienfaits', sirr: 'Contenu détaillé de la publication.' } } };
  if (endpoint === 'users' && action === 'list_access') return { total: 3, items: ['amina', 'moussa', 'fatou'].map((name, i) => ({ email: name + '@example.com', active: true, level: i ? 15000 : 45000, expiresAt: now + 90 * DAY, at: now - DAY, lastActiveAt: now - 3600000, lastPage: 'Chapelet', phone: i ? '' : '+221771234567', phoneDisplay: i ? '' : '+221 77 123 45 67' })) };
  if (endpoint === 'users' && action === 'contacts_list') return { total: 3, items: [
    { uid: 'u1', email: 'amina@example.com', name: 'Amina Diop', phone: '+221771234567', display: '+221 77 123 45 67', country: 'SN', subscribed: true, createdAt: now - DAY, updatedAt: now - DAY, previousPhone: '', verifiedAt: null },
    { uid: 'u2', email: 'paul@example.com', name: '', phone: '+33612345678', display: '+33 6 12 34 56 78', country: 'FR', subscribed: false, createdAt: now - 2 * DAY, updatedAt: now - 2 * DAY, previousPhone: '', verifiedAt: now - DAY },
    { uid: 'u3', email: 'faux@example.com', name: 'Faux Numéro', phone: '', display: '', country: '', subscribed: false, createdAt: now - 3 * DAY, updatedAt: now - DAY, previousPhone: '+221700000001', verifiedAt: null, revokedPhone: '+221700000001', revokedAt: now - DAY }
  ] };
  if (endpoint === 'users' && (action === 'contacts_verify' || action === 'contacts_revoke')) return { ok: true, uid: payload && payload.uid };
  if (endpoint === 'users' && action === 'contributor_list') return { total: 2, toContact: 1, monthlyPrice: 3000, dueDays: 3, items: [
    { email: 'awa@example.com', name: 'Awa', phone: '221771234567', note: '', status: 'expired', expiresAt: now - 2 * DAY, daysLeft: -2, paidMonths: 1, totalPaid: 3000, lastPaymentAt: now - 32 * DAY, lastPayment: { id: '-NkAbc123xyz', at: now - 32 * DAY, months: 1, amount: 3000, expiresAt: now - 2 * DAY }, contactedAt: null, contactedBy: '', contactChannel: '', needsContact: true },
    { email: 'cheikh@example.com', name: '', phone: '', note: 'Traductions', status: 'active', expiresAt: now + 20 * DAY, daysLeft: 20, paidMonths: 3, totalPaid: 9000, lastPaymentAt: now - 10 * DAY, lastPayment: { id: '-NkDef456uvw', at: now - 10 * DAY, months: 3, amount: 9000, expiresAt: now + 20 * DAY }, contactedAt: null, contactedBy: '', contactChannel: '', needsContact: false }
  ] };
  if (endpoint === 'diagnostics' && action === 'list') return { limited: false, items: [
    { id: '20261122_' + 'a'.repeat(32), kind: 'render', title: 'Erreur d’affichage', name: 'TypeError', page: '/zikr', endpoint: '', count: 12, status: 'open', version: 'v46.93', platform: 'android_app', firstAt: now - 900000, lastAt: now - 60000, maxDurationMs: 0, statusCode: 0, online: true, lastUid: 'demo-account', stack: '/_next/static/chunks/example.js:12:8' },
    { id: '20261122_' + 'b'.repeat(32), kind: 'slow_api', title: 'Réponse API lente', name: 'Error', page: '/bibliotheque', endpoint: '/api/list-content', count: 3, status: 'open', version: 'v46.93', platform: 'android_web', firstAt: now - 300000, lastAt: now, maxDurationMs: 8000, statusCode: 200 }
  ] };
  if (endpoint === 'market') return { totalShops: 0, totalProducts: 0, shops: [], products: [] };
  if (endpoint === 'fonts') return { fonts: [] };
  if (endpoint === 'referral') return { totals: { sponsors: 12, active: 10, blocked: 2, clicks: 840, conv: 12.5, points: 1400, rewards: 8 }, periods: { d30: { sponsors: 4, invited: 31 } }, daily: daily.map(row => ({ bucket: row.bucket, invited: Math.floor(row.total / 20) })), sponsors: [], alerts: [], settings: { enabled: true, pointsPerInvite: 10, rewardPoints: 100, rewardDays: 30, maxAccountAgeDays: 7 } };
  if (endpoint === 'stats' && action === 'ads') {
    const rows = daily.slice(-90).map((row, i) => { const opened = 20 + (i % 7) * 4; const quick = Math.round(opened * 0.25), closed = Math.round(opened * 0.15); return { bucket: row.bucket, opened, quick, closed, open: opened - quick - closed }; });
    const sum = (list) => list.reduce((a, r) => ({ opened: a.opened + r.opened, quick: a.quick + r.quick, closed: a.closed + r.closed, open: a.open + r.open }), { opened: 0, quick: 0, closed: 0, open: 0 });
    const period = (n) => { const t = sum(rows.slice(-n)); return { ...t, quickRate: Math.round(t.quick / t.opened * 1000) / 10, closedRate: Math.round(t.closed / t.opened * 1000) / 10, openRate: Math.round(t.open / t.opened * 1000) / 10 }; };
    return { daily: rows, periods: { d7: period(7), d30: period(30), d90: period(90) }, blocked: [{ directive: 'script-src-elem', host: 'ads.example.net', count: 42 }, { directive: 'connect-src', host: 'beacon.example.org', count: 17 }] };
  }
  if (endpoint === 'stats' && action === 'activity') {
    const actions = [
      { at: now - 30000, email: 'amina@example.com', type: 'click', page: 'marche', label: 'Ajouter au panier', country: 'Sénégal', countryCode: 'SN', platform: 'android_app' },
      { at: now - 60000, email: 'amina@example.com', type: 'page', page: 'marche', country: 'Sénégal', countryCode: 'SN', platform: 'android_app' },
      { at: now - 120000, email: 'ibrahima@example.com', type: 'visit', page: 'accueil', country: 'Côte d’Ivoire', countryCode: 'CI', platform: 'desktop' }
    ].filter((a) => !payload || !payload.email || a.email === payload.email);
    return { actions, sessions: [
      { email: 'amina@example.com', country: 'Sénégal', countryCode: 'SN', platform: 'android_app', loginAt: now - 900000, activeAt: now - 30000, lastPage: 'marche', lastAction: 'Ajouter au panier' },
      { email: 'ibrahima@example.com', country: 'Côte d’Ivoire', countryCode: 'CI', platform: 'desktop', loginAt: now - 120000, activeAt: now - 120000, lastPage: 'accueil', lastAction: '' }
    ] };
  }
  if (endpoint === 'stats' && action === 'analytics') return { platforms: { android_app: 30, android_web: 120, ios: 45, desktop: 25, inconnu: 80 }, totals: { boutiques: 12, avisTotal: 28, pagesTotal: 2400 }, periods: { d30: { unique: 842, total: 9648, interactions: 2140, deltaUnique: 12, deltaTotal: 18 } }, daily, monthly: [], topPages: [{ page: 'Chapelet', count: 1200 }, { page: 'Bibliothèque', count: 740 }, { page: 'Secrets', count: 460 }], boutiques: [] };
  return {};
}
module.exports = { overview, response };
