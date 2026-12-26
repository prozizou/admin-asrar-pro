const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let playwright;
try { playwright = require('playwright'); } catch (error) {
  if (!process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES) throw error;
  playwright = require(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, 'playwright'));
}
const fixtures = require('./fixtures.cjs');
const root = path.resolve(__dirname, '..');
let browser, server, baseURL;
before(async () => {
  server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const filename = path.join(root, pathname === '/' ? 'index.html' : pathname);
    if (!filename.startsWith(root + path.sep)) { response.writeHead(403); return response.end(); }
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) { response.writeHead(404); return response.end(); }
    response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' })[path.extname(filename)] || 'text/plain');
    response.end(fs.readFileSync(filename));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseURL = 'http://127.0.0.1:' + server.address().port;
  browser = await playwright.chromium.launch({ headless: true, executablePath: process.env.UI_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });
async function openPage({ width = 1440, signedIn = true, denied = false, fail = false, empty = false, reducedMotion = 'no-preference', storageBlocked = false, slowModule = false, hash = '', userAgent } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width > 820 ? 1000 : 844 }, serviceWorkers: 'block', reducedMotion, ...(userAgent ? { userAgent } : {}) });
  const page = await context.newPage();
  const errors = [];
  const writes = [];
  let failed = fail;
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({ signedIn, storageBlocked }) => {
    if (storageBlocked) Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
    const user = signedIn ? { displayName: 'Admin Démo', email: 'admin@example.com', getIdToken: async () => 'synthetic-test-token' } : null;
    let listener;
    const auth = { setPersistence: async () => {}, getRedirectResult: async () => {}, onAuthStateChanged: fn => { listener = fn; setTimeout(() => fn(user), 0); }, onIdTokenChanged: fn => setTimeout(() => fn(user), 0), signOut: async () => listener(null), signInWithPopup: async () => {}, signInWithRedirect: async () => {} };
    const factory = () => auth;
    factory.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session' } };
    factory.GoogleAuthProvider = class { setCustomParameters() {} };
    window.firebase = { initializeApp() {}, auth: factory };
  }, { signedIn, storageBlocked });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (slowModule && url.pathname === '/admin-market.js') await new Promise(resolve => setTimeout(resolve, 250));
    if (url.pathname === '/api/config') return route.fulfill({ contentType: 'application/javascript', body: 'window.FIREBASE_CONFIG={apiKey:"test",projectId:"test"};window.SITE_URL="https://example.com";' });
    if (url.pathname.startsWith('/api/')) {
      const payload = route.request().postDataJSON() || {};
      const endpoint = url.pathname.split('/').pop();
      if (!['overview', 'analytics', 'activity', 'ads', 'list', 'nodes', 'list_access', 'contributor_list', 'contacts_list'].includes(payload.action)) writes.push({ endpoint, action: payload.action });
      if (denied) return route.fulfill({ status: 403, json: { error: 'Forbidden test account' } });
      if (failed && endpoint === 'stats') return route.fulfill({ status: 503, json: { error: 'Service temporairement indisponible.' } });
      if (empty && endpoint === 'stats' && payload.action === 'overview') return route.fulfill({ json: { kpis: {}, spark: [], countryBreakdown: [], recent: [] } });
      return route.fulfill({ json: fixtures.response(endpoint, payload.action, payload) });
    }
    return route.continue();
  });
  await page.goto(baseURL + '/' + hash);
  await page.locator(signedIn && !denied ? '#app' : '#loginBox').waitFor({ state: 'visible' });
  if (signedIn && !denied) await page.locator('#pageHeading').waitFor();
  return { page, context, errors, writes, recover: () => { failed = false; } };
}
async function noOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(dimensions.scroll <= dimensions.width + 1, label + ': horizontal overflow ' + JSON.stringify(dimensions));
}
async function capture(page, name, fullPage = true) {
  if (!process.env.UI_CAPTURE_DIR) return;
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    if (document.getElementById('fixtureNotice')) return;
    const notice = document.createElement('div'); notice.id = 'fixtureNotice';
    notice.textContent = 'APERÇU · DONNÉES DE DÉMONSTRATION';
    notice.style.cssText = 'position:fixed;bottom:78px;right:14px;background:#153f35;color:white;border:1px solid #91ac91;border-radius:5px;padding:5px 8px;font:8px system-ui;z-index:15000;pointer-events:none;letter-spacing:1px';
    document.body.appendChild(notice);
  });
  fs.mkdirSync(process.env.UI_CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(process.env.UI_CAPTURE_DIR, name + '.png'), fullPage, animations: 'disabled' });
}

test('Desktop: dashboard, exact chart windows, navigation, history, search, theme, editor focus', async () => {
  const { page, context, errors, writes } = await openPage();
  try {
    await page.locator('#dashGrid .stat').first().waitFor();
    assert.equal(await page.locator('#dashGrid .stat').count(), 2);
    assert.match(await page.locator('#dashGrid').innerText(), /Abonnements actifs[\s\S]*Utilisateurs/);
    assert.doesNotMatch(await page.locator('#dashGrid').innerText(), /Valeur des accès/);
    assert.equal(await page.locator('#dashActive .active-user-stat').count(), 3);
    assert.match(await page.locator('#dashActive').innerText(), /214[\s\S]*Actifs \(7 j\)/);
    assert.equal(await page.locator('#dashTrafficNote').isVisible(), false);
    assert.match(await page.locator('#dashCountries').innerText(), /Pays inconnu/);
    assert.equal(await page.locator('#dashCountriesNote').isVisible(), true);
    assert.match(await page.locator('#accountName').innerText(), /Admin Démo/);
    await noOverflow(page, 'desktop dashboard');
    await capture(page, 'dashboard-desktop');
    await page.locator('#dashPeriodSeg [data-period="30"]').click();
    assert.equal(await page.locator('#dashPeriodSeg [data-period="30"]').getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#dashTrafficSummary').innerText(), /30 jours/);
    await page.locator('.chart-data summary').click();
    assert.equal(await page.locator('.chart-data tbody tr').count(), 5);
    for (const tab of ['users', 'content', 'market', 'fonts', 'referral', 'analytics', 'ads']) {
      await page.locator('#mainNav [data-tab="' + tab + '"]').click();
      await page.locator('#tab-' + tab).waitFor({ state: 'visible' });
      await noOverflow(page, 'desktop ' + tab);
    }
    await page.goBack();
    await page.locator('#tab-analytics').waitFor({ state: 'visible' });
    await page.keyboard.press('Control+k');
    await page.locator('#commandInput').fill('abonnem');
    await page.keyboard.press('Enter');
    await page.locator('#tab-users').waitFor({ state: 'visible' });
    await page.locator('.access-card').first().waitFor();
    await capture(page, 'users-desktop');
    await page.locator('#btnOpenGrant').click();
    assert.equal(await page.locator('#gaEmail').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.locator('#app').evaluate(el => el.inert), true);
    await page.locator('#btnSubmitGa').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#btnCancelBig').evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    await page.locator('#big').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#app').evaluate(el => el.inert), false);
    await page.locator('#mainNav [data-tab="dashboard"]').click();
    await page.locator('#pagePrimaryAction').click();
    await page.locator('[data-create="secret"]').click();
    await page.locator('#secFaida').waitFor();
    assert.match(await page.locator('#editorTitle').innerText(), /Nouveau secret/);
    await page.locator('#btnCancelBig').click();
    await page.locator('#themeToggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await capture(page, 'dashboard-dark');
    await page.reload();
    await page.locator('#app').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.locator('#btnLogout').click();
    await page.locator('#loginBox').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#app').isVisible(), false);
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
  } finally { await context.close(); }
});

test('Mobile and tablet: every section fits, drawer and bottom navigation, content drill-down', async () => {
  for (const width of [360, 390, 768, 1024]) {
    const { page, context, errors } = await openPage({ width });
    try {
      await page.locator('#dashGrid .stat').first().waitFor();
      await noOverflow(page, width + ' dashboard');
      if (width === 390) await capture(page, 'dashboard-mobile', false);
      for (const tab of ['content', 'users', 'market', 'fonts', 'referral', 'analytics', 'ads']) {
        if (width <= 820) {
          await page.locator('#moreNav').click();
          assert.equal(await page.locator('#mainContent').evaluate(el => el.inert), true);
        }
        await page.locator('#mainNav [data-tab="' + tab + '"]').click();
        await page.locator('#tab-' + tab).waitFor({ state: 'visible' });
        assert.equal(await page.locator('#mainContent').evaluate(el => el.inert), false);
        await noOverflow(page, width + ' ' + tab);
        if (tab === 'content') {
          await page.locator('[data-node="db_sirr_ouverture"]').click();
          await page.locator('.card').first().waitFor();
          await noOverflow(page, width + ' content cards');
          if (width === 390) await capture(page, 'content-mobile');
          if (width <= 820) await page.locator('#btnBackNodes').click();
        }
        if (tab === 'users') {
          await page.locator('#btnOpenGrant').click();
          await noOverflow(page, width + ' grant dialog');
          await page.locator('#btnCancelBig').click();
        }
      }
      if (width <= 820) {
        await page.locator('#moreNav').click();
        await page.locator('#closeNav').press('Shift+Tab');
        assert.equal(await page.locator('#btnLogout').evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#moreNav').getAttribute('aria-expanded'), 'false');
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('Navigation par groupes, abonnements sans publicité, formations retirées, onglet Publicités', async () => {
  const { page, context, errors, writes } = await openPage();
  try {
    await page.locator('#dashGrid .stat').first().waitFor();
    const groups = await page.locator('#mainNav .nav-label').allInnerTexts();
    assert.deepEqual(groups, ['COMMUNAUTÉ', 'CATALOGUE']);
    const order = await page.locator('#mainNav [data-tab]').evaluateAll((els) => els.map((el) => el.dataset.tab));
    assert.deepEqual(order, ['dashboard', 'analytics', 'ads', 'diagnostics', 'users', 'referral', 'content', 'market', 'fonts']);
    assert.equal(await page.locator('#mainNav [data-tab="users"]').innerText(), 'Abonnements');

    // Formations : plus d'onglet, de bouton ni de raccourci.
    await page.locator('#mainNav [data-tab="users"]').click();
    assert.deepEqual(await page.locator('#usersSeg [data-usersub]').evaluateAll((els) => els.map((el) => el.dataset.usersub)), ['subs', 'contrib', 'phones', 'history']);
    // Numéro WhatsApp du membre sur sa carte d'abonnement (lien direct wa.me).
    await page.locator('#accessList .access-card').first().waitFor();
    assert.equal(await page.locator('#accessList a[href="https://wa.me/221771234567"]').count(), 1);
    // Numéros WhatsApp obligatoires : liste, filtre, lien wa.me prérempli.
    await page.locator('#usersSeg [data-usersub="phones"]').click();
    await page.locator('#phonesList .access-card').first().waitFor();
    assert.equal(await page.locator('#phonesList .access-card').count(), 3);
    assert.match(await page.locator('#phonesList').innerText(), /\+221 77 123 45 67/);
    assert.match(await page.locator('#phonesList a').first().getAttribute('href'), /^https:\/\/wa\.me\/221771234567\?text=Assalamou%20aleykoum%20Amina/);
    // Vérification réservée à l'admin : lien wa.me nu, puis « correct » ou « révoquer ».
    const amina = page.locator('#phonesList .access-card[data-uid="u1"]');
    assert.equal(await amina.locator('[data-ph-check]').getAttribute('href'), 'https://wa.me/221771234567');
    assert.match(await amina.innerText(), /À vérifier/);
    assert.match(await page.locator('#phonesList .access-card[data-uid="u2"]').innerText(), /Vérifié le/);
    assert.equal(await page.locator('#phonesList .access-card[data-uid="u2"] [data-ph-verify]').count(), 0);
    assert.match(await page.locator('#phonesList .access-card[data-uid="u3"]').innerText(), /Numéro révoqué[\s\S]*\+221700000001[\s\S]*nouveau numéro sera exigé/);
    await amina.locator('[data-ph-verify]').click();
    await page.waitForFunction(() => /Numéro marqué comme vérifié/.test(document.getElementById('toast-container').innerText));
    page.once('dialog', (d) => d.accept());
    await page.locator('#phonesList .access-card[data-uid="u1"] [data-ph-revoke]').click();
    await page.waitForFunction(() => /Numéro révoqué : un nouveau/.test(document.getElementById('toast-container').innerText));
    assert.deepEqual(writes.splice(0).map((w) => w.action), ['contacts_verify', 'contacts_revoke']);
    await page.locator('#phonesFilter [data-pf="todo"]').click();
    assert.equal(await page.locator('#phonesList .access-card').count(), 1);
    await page.locator('#phonesFilter [data-pf="revoked"]').click();
    assert.equal(await page.locator('#phonesList .access-card.ph-revoked').count(), 1);
    await page.locator('#phonesFilter [data-pf="free"]').click();
    assert.equal(await page.locator('#phonesList .access-card').count(), 1);
    await page.locator('#phonesSearch').fill('zzz');
    assert.match(await page.locator('#phonesList').innerText(), /Aucun numéro/);
    await page.locator('#phonesFilter [data-pf="all"]').click();
    await page.locator('#phonesSearch').fill('');
    await page.locator('#usersSeg [data-usersub="subs"]').click();
    assert.equal(await page.locator('#btnOpenFormationCredit').count(), 0);
    assert.equal(await page.locator('#btnAddFormation').count(), 0);
    assert.match(await page.locator('#usersub-subs').innerText(), /retire les publicités/);
    await page.locator('#btnOpenGrant').click();
    assert.match(await page.locator('#editorTitle').innerText(), /sans publicité/);
    await page.locator('#btnCancelBig').click();

    // Offre contributeurs : relance par WhatsApp avec message prérempli, rappel sur le tableau de bord.
    assert.equal(await page.locator('#contribSegCount').innerText(), '1');
    await page.locator('#usersSeg [data-usersub="contrib"]').click();
    await page.locator('#contribList .contrib-card').first().waitFor();
    assert.equal(await page.locator('#contribList .contrib-card').count(), 1);
    assert.equal(await page.locator('#contribList [data-cb-remind]').first().innerText(), 'Relancer sur WhatsApp');
    // Relance : avis de renouvellement en image + message prérempli.
    await page.locator('#contribList [data-cb-remind]').first().click();
    await page.locator('#rcImg').waitFor();
    assert.ok(await page.locator('#rcImg').evaluate((img) => img.complete && img.naturalWidth === 1080 && img.naturalHeight >= 1350));
    assert.match(await page.locator('#rcMsg').inputValue(), /3 000 FCFA/);
    assert.equal(await page.locator('#rcSend').isEnabled(), true);
    await capture(page, 'contributor-reminder');
    const shot = await page.locator('#rcImg').evaluate((img) => img.src);
    const png = await page.evaluate(async (u) => { const b = await (await fetch(u)).blob(); return b.type; }, shot);
    assert.equal(png, 'image/png');
    await page.locator('#btnCancelBig').click();
    await page.locator('#contribFilter [data-cf="all"]').click();
    assert.equal(await page.locator('#contribList .contrib-card').count(), 2);
    // Reçu du dernier paiement, téléchargeable en PNG ou WebP.
    await page.locator('#contribList .contrib-card').nth(1).locator('.kebab-btn').click();
    await page.locator('#contribList [data-cb-receipt="cheikh@example.com"]').click();
    await page.locator('#rcImg').waitFor();
    assert.match(await page.locator('#rcMsg').inputValue(), /reçu n° AP-\d{8}-456UVW/);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#rcWebp').click()]);
    assert.match(dl.suggestedFilename(), /^recu-asrar-pro-ap-\d{8}-[a-z0-9]+\.webp$/);
    await capture(page, 'contributor-receipt');
    await page.locator('#btnCancelBig').click();
    await capture(page, 'contributors-desktop');
    await page.locator('#btnOpenContrib').click();
    assert.match(await page.locator('#cbHint').innerText(), /1 × 3 000 FCFA = 3 000 FCFA/);
    await page.locator('#cbEmail').fill('nouveau@example.com');
    await page.locator('#btnSubmitCb').click();
    assert.match(await page.locator('#cbMsg').innerText(), /WhatsApp requis/);
    await page.locator('#btnCancelBig').click();
    await page.locator('#mainNav [data-tab="dashboard"]').click();
    await page.locator('#dashContribAlert').waitFor({ state: 'visible' });
    assert.match(await page.locator('#dashContribAlert').innerText(), /1 contributeur à relancer sur WhatsApp/);
    await page.locator('#pagePrimaryAction').click();
    assert.equal(await page.locator('[data-create="formation"]').count(), 0);
    assert.equal(await page.locator('[data-create]').count(), 2);
    await page.locator('#closeCreate').click();

    // Publicités : chiffres du serveur, périodes, pas d'erreur.
    await page.locator('#mainNav [data-tab="ads"]').click();
    await page.locator('#tab-ads').waitFor({ state: 'visible' });
    await page.locator('#adsKpis .stat').first().waitFor();
    assert.equal(await page.locator('#adsKpis .stat').count(), 4);
    const text = await page.locator('#adsKpis').innerText();
    assert.match(text, /Publicités mesurées/);
    assert.match(text, /Sautées tout de suite/);
    assert.match(text, /25(,0)? %/); // 25 % sautées dans les données de test
    const d30 = await page.locator('#adsKpis .stat-val').first().innerText();
    await page.locator('#adsPeriodSeg [data-period="d7"]').click();
    assert.notEqual(await page.locator('#adsKpis .stat-val').first().innerText(), d30);
    assert.ok(await page.locator('#adsChart .rc-col').count() > 0);
    await page.locator('#mainNav [data-tab="analytics"]').click();
    await page.locator('#anaPlatforms .hbar').first().waitFor();
    const platformText = await page.locator('#anaPlatforms').innerText();
    assert.match(platformText, /Application Android/);
    assert.match(platformText, /iPhone/);
    assert.match(platformText, /40 %/); // 120 sur 300 : site sur Android
    await page.locator('#mainNav [data-tab="ads"]').click();
    const blockedText = await page.locator('#adsBlocked').innerText();
    assert.match(blockedText, /ads\.example\.net/);
    assert.match(blockedText, /Connexion/);
    await noOverflow(page, 'desktop ads');
    await capture(page, 'ads-desktop');
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
  } finally { await context.close(); }
});

test('WhatsApp Business : sur Android, les liens wa.me ouvrent l’application choisie', async () => {
  const android = 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  const { page, context, errors } = await openPage({ width: 390, userAgent: android });
  try {
    await page.evaluate(() => showTab('users'));
    await page.locator('#usersSeg [data-usersub="phones"]').click();
    await page.locator('#phonesList .access-card').first().waitFor();
    // Lien affiché inchangé (wa.me, utile pour copier) ; WhatsApp Business par défaut.
    const link = page.locator('#phonesList .access-card[data-uid="u1"] a.btn.primary');
    const href = await link.getAttribute('href');
    assert.match(href, /^https:\/\/wa\.me\/221771234567\?text=/);
    assert.equal(await page.locator('[data-wa-app="business"]').getAttribute('aria-pressed'), 'true');
    const intent = await page.evaluate((h) => waIntentUrl(h), href);
    assert.match(intent, /^intent:\/\/send\/\?phone=221771234567&text=Assalamou%20aleykoum%20Amina/);
    assert.match(intent, /#Intent;scheme=whatsapp;package=com\.whatsapp\.w4b;S\.browser_fallback_url=https%3A%2F%2Fwa\.me%2F221771234567/);
    assert.match(intent, /;end$/);
    // Choix « WhatsApp » : paquet com.whatsapp, choix retenu ; retour à Business.
    await page.locator('[data-wa-app="messenger"]').click();
    assert.equal(await page.locator('[data-wa-app="messenger"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-wa-app="business"]').getAttribute('aria-pressed'), 'false');
    assert.match(await page.evaluate((h) => waIntentUrl(h), href), /;package=com\.whatsapp;/);
    assert.equal(await page.evaluate(() => localStorage.getItem('admin-wa-app')), 'messenger');
    await page.locator('[data-wa-app="business"]').click();
    assert.equal(await page.evaluate(() => waApp()), 'business');
    // Le clic sur « WhatsApp » est intercepté (pas d'onglet wa.me) et vise l'application.
    await page.evaluate(() => { document.addEventListener('click', (e) => { window.__waPrevented = e.defaultPrevented; }, { once: true }); });
    await link.dispatchEvent('click', { button: 0 });
    assert.equal(await page.evaluate(() => window.__waPrevented), true);
    // Ordinateur / iPhone : wa.me tel quel.
    assert.equal(await page.evaluate(() => { Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0)' }); return isAndroid(); }), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Failure and retry, empty data, anonymous and rejected accounts', async () => {
  const failed = await openPage({ fail: true });
  try {
    await failed.page.locator('#retryDashboard').waitFor();
    failed.recover();
    await failed.page.locator('#retryDashboard').click();
    await failed.page.locator('#dashGrid .stat').first().waitFor();
    assert.deepEqual(failed.errors, []);
  } finally { await failed.context.close(); }
  for (const options of [{ empty: true }, { signedIn: false }, { denied: true }, { storageBlocked: true, slowModule: true, reducedMotion: 'reduce' }]) {
    const { page, context, errors } = await openPage({ width: 390, ...options });
    try {
      if (options.empty) {
        await page.getByText('Aucune visite enregistrée sur cette période.').waitFor();
        assert.equal(await page.locator('.traffic-chart').count(), 0);
      }
      if (options.signedIn === false || options.denied) {
        assert.equal(await page.locator('#app').isVisible(), false);
        if (!options.denied) await capture(page, 'login-mobile');
      }
      await noOverflow(page, JSON.stringify(options));
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('Contenus : l’éditeur lit et réécrit les champs réels de chaque rubrique', async () => {
  const { page, context, errors } = await openPage({ width: 390, hash: '#content' });
  const sets = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/content') && r.method() === 'POST') { const b = r.postDataJSON() || {}; if (b.action === 'set') sets.push(b); } });
  const open = (node) => page.evaluate(async (n) => { window.selectNode(n, n); await new Promise((r) => setTimeout(r, 50)); await window.openEditor('k1'); }, node);

  // Secret : faida / sirr / img (et non title/content), avec images.
  await open('db_sirr_ouverture');
  assert.equal(await page.locator('#editTitle').inputValue(), 'Secret de l’ouverture');
  assert.equal(await page.locator('#editContent').inputValue(), 'Texte complet du secret.');
  assert.equal(await page.locator('#imgGalleryWrap .img-thumb').count(), 1);
  await page.locator('#editContent').fill('Nouveau texte');
  await page.locator('#btnSaveBig').click();
  await page.waitForFunction(() => document.getElementById('big').hidden);
  assert.deepEqual({ faida: sets[0].value.faida, sirr: sets[0].value.sirr, img: sets[0].value.img }, { faida: 'Secret de l’ouverture', sirr: 'Nouveau texte', img: 'https://example.com/s.jpg' });
  assert.equal(sets[0].value.title, undefined);
  assert.equal(sets[0].value.content, undefined);

  // Livre : titre + images, pas de contenu détaillé.
  await open('almaqtab');
  assert.equal(await page.locator('#editTitle').inputValue(), 'كل ما فيه مجربات');
  assert.equal(await page.locator('#editContent').count(), 0);
  await page.locator('#btnCancelBig').click();

  // Thème fondamental et noms divins : titre + description, sans image.
  await open('theme_fondamental');
  assert.equal(await page.locator('#imgGalleryWrap').count(), 0);
  assert.equal(await page.locator('#editContent').inputValue(), 'Grande fortune.');
  await page.locator('#btnCancelBig').click();
  await open('asmaUlHusna');
  assert.equal(await page.locator('#imgGalleryWrap').count(), 0);
  assert.equal(await page.locator('#editTitle').inputValue(), 'الرَّحْمَنُ');
  assert.equal(await page.locator('#editContent').inputValue(), 'Invoquer la miséricorde');
  await page.locator('#btnSaveBig').click();
  await page.waitForFunction(() => document.getElementById('big').hidden);
  assert.equal(sets[1].value.name, 'الرَّحْمَنُ');
  assert.equal(sets[1].value.benefits, 'Invoquer la miséricorde');
  assert.equal(sets[1].value.translit, 'Ar-Rahman'); // champs non affichés conservés
  assert.equal(sets[1].value.image, undefined);

  // Versets : uniquement le texte du verset.
  await open('versetRef');
  assert.equal(await page.locator('#editTitle').count(), 0);
  assert.equal(await page.locator('#imgGalleryWrap').count(), 0);
  assert.equal(await page.locator('#editContent').inputValue(), 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ');
  assert.deepEqual(errors, []);
  await context.close();
});


test('Diagnostics : navigation mobile/desktop, détails, filtres et résolution', async () => {
  for (const width of [390, 1440]) {
    const { page, context, errors, writes } = await openPage({ width, hash: '#diagnostics' });
    try {
      await page.locator('#diagnosticsList details').first().waitFor();
      assert.match(await page.locator('#pageHeading').innerText(), /Bugs et lenteurs/);
      assert.match(await page.locator('#diagnosticsSummary').innerText(), /15 remontées/);
      await page.locator('#diagnosticsList summary').first().click();
      assert.match(await page.locator('#diagnosticsList pre').first().innerText(), /example.js:12:8/);
      const singleDownload = page.waitForEvent('download');
      await page.locator('#diagnosticsList [data-export-diagnostic]').first().click();
      const single = await singleDownload;
      assert.match(single.suggestedFilename(), /^asrar-diagnostics-.*\.txt$/);
      const singleText = fs.readFileSync(await single.path(), 'utf8');
      assert.match(singleText, /Erreur d’affichage/);
      assert.match(singleText, /example.js:12:8/);
      assert.doesNotMatch(singleText, /Réponse API lente/);
      const jsonDownload = page.waitForEvent('download');
      await page.locator('#diagnosticsList [data-export-diagnostic-json]').first().click();
      const jsonFile = await jsonDownload;
      assert.match(jsonFile.suggestedFilename(), /\.json$/);
      const jsonReport = JSON.parse(fs.readFileSync(await jsonFile.path(), 'utf8'));
      assert.equal(jsonReport.groupCount, 1);
      assert.equal(jsonReport.incidents[0].kind, 'render');
      assert.match(jsonReport.incidents[0].stack, /example.js:12:8/);
      await noOverflow(page, 'diagnostics ' + width);
      await capture(page, 'diagnostics-' + width);
      await page.locator('#diagnosticsType').selectOption('slow');
      assert.equal(await page.locator('#diagnosticsList details').count(), 1);
      assert.match(await page.locator('#diagnosticsList').innerText(), /Réponse API lente/);
      const filteredDownload = page.waitForEvent('download');
      await page.locator('#btnExportDiagnostics').click();
      const filteredText = fs.readFileSync(await (await filteredDownload).path(), 'utf8');
      assert.match(filteredText, /Réponse API lente/);
      assert.match(filteredText, /8\s?000|8000/);
      assert.doesNotMatch(filteredText, /Erreur d’affichage/);
      const filteredJsonDownload = page.waitForEvent('download');
      await page.locator('#btnExportDiagnosticsJson').click();
      const filteredJson = JSON.parse(fs.readFileSync(await (await filteredJsonDownload).path(), 'utf8'));
      assert.equal(filteredJson.groupCount, 1);
      assert.equal(filteredJson.incidents[0].kind, 'slow_api');
      assert.equal(filteredJson.incidents[0].maxDurationMs, 8000);
      await page.locator('#diagnosticsSearch').fill('introuvable');
      assert.match(await page.locator('#diagnosticsList').innerText(), /Aucun incident/);
      assert.equal(await page.locator('#btnExportDiagnostics').isDisabled(), true);
      assert.equal(await page.locator('#btnExportDiagnosticsJson').isDisabled(), true);
      await page.locator('#diagnosticsSearch').fill('');
      await page.locator('#diagnosticsList summary').click();
      assert.match(await page.locator('#diagnosticsList').innerText(), /Inconnue/);
      await page.locator('#diagnosticsList [data-diagnostic]').click();
      await page.locator('#btnReloadDiagnostics').click();
      assert.ok(writes.some(w => w.endpoint === 'diagnostics' && w.action === 'status'));
      await page.waitForFunction(() => document.getElementById('diagnosticsNotice').textContent.startsWith('Dernière actualisation'));
      if (!await page.locator('#diagnosticsList details').evaluate(el => el.open)) await page.locator('#diagnosticsList summary').click();
      const deleteButton = page.locator('#diagnosticsList [data-delete-diagnostic]');
      page.once('dialog', dialog => dialog.dismiss());
      await deleteButton.click();
      assert.equal(writes.filter(w => w.endpoint === 'diagnostics' && w.action === 'delete').length, 0);
      page.once('dialog', dialog => dialog.accept());
      await deleteButton.click();
      await page.waitForFunction(() => document.querySelectorAll('#diagnosticsList details').length === 0);
      assert.equal(writes.filter(w => w.endpoint === 'diagnostics' && w.action === 'delete').length, 1);
      assert.equal(await page.locator('#btnExportDiagnostics').isDisabled(), true);
      assert.equal(await page.locator('#btnExportDiagnosticsJson').isDisabled(), true);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('Diagnostics : tout supprimer sur mobile et ordinateur, filtres, annulation et échec', async () => {
  for (const width of [390, 1440]) {
    const { page, context, errors } = await openPage({ width, hash: '#diagnostics' });
    try {
      await page.locator('#diagnosticsList details').first().waitFor();
      await page.waitForFunction(() => !document.getElementById('btnDeleteAllDiagnostics').disabled);
      let attempts = 0, fail = true;
      await page.route('**/api/diagnostics', async route => {
        if (route.request().postDataJSON()?.action === 'delete_all') {
          attempts++;
          if (fail) return route.fulfill({ status: 503, json: { error: 'Suppression indisponible.' } });
        }
        return route.fallback();
      });
      await page.locator('#diagnosticsSearch').fill('introuvable');
      const clear = page.locator('#btnDeleteAllDiagnostics');
      assert.equal(await clear.isEnabled(), true);
      await noOverflow(page, 'suppression globale ' + width);
      page.once('dialog', dialog => dialog.dismiss()); await clear.click();
      assert.equal(attempts, 0);
      page.once('dialog', dialog => dialog.accept('supprimer')); await clear.click();
      assert.equal(attempts, 0);
      page.once('dialog', dialog => { assert.match(dialog.message(), /masqués par les filtres/); return dialog.accept('SUPPRIMER'); });
      await clear.click();
      await page.waitForFunction(() => !document.getElementById('btnDeleteAllDiagnostics').disabled);
      assert.equal(attempts, 1);
      assert.match(await page.locator('#diagnosticsSummary').innerText(), /15 remontées/);
      fail = false;
      page.once('dialog', dialog => dialog.accept('SUPPRIMER')); await clear.click();
      await page.waitForFunction(() => document.getElementById('diagnosticsSummary').textContent.includes('0 remontées'));
      assert.equal(attempts, 2);
      await page.locator('#diagnosticsSearch').fill('');
      assert.equal(await page.locator('#diagnosticsList details').count(), 0);
      assert.equal(await page.locator('#btnExportDiagnosticsJson').isDisabled(), true);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});
