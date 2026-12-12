// Cruise Control QA: loads the real unpacked extension in Chrome for Testing
// (headless), serves a synthetic Sniffies-like page, and checks each ticket.
// Test build differs only in shadow roots being open so the panel can be driven.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ext = process.argv[2];
const userscript = process.argv[3] === '--userscript' ? fs.readFileSync(ext,'utf8').replace(/attachShadow\(\{mode:'closed'\}\)/g,"attachShadow({mode:'open'})") : null;
const fixture = fs.readFileSync(path.join(__dirname,'fixture.html'),'utf8');
const MIN = 60000;
let mapPayload = null; let page;
const results = []; let failed = 0;
async function test(name, fn) {
  try { await fn(); results.push('PASS  ' + name); console.error('PASS  ' + name + (process.env.DBG ? ' panel=' + await page.locator('#scf-controls-v1').locator('#panel').isVisible().catch(() => '?') : '')); }
  catch (e) { try { await page.screenshot({ path: `/tmp/fail-${failed}.png` }); } catch {} failed++; results.push('FAIL  ' + name + ' :: ' + e.message.split('\n')[0]); console.error('FAIL  ' + name + ' :: ' + (process.env.DBG ? e.message : e.message.split('\n')[0])); }
}
const check = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const profileDir = '/tmp/pw-cc-' + Date.now();
  const launch = (vp) => chromium.launchPersistentContext(profileDir, {
    executablePath: '/usr/bin/google-chrome', headless: true, viewport: vp || {width:1280,height:900},
    args: userscript ? ['--headless=new'] : [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--headless=new'],
  });
  let ctx = await launch(); ctx.setDefaultTimeout(4000);
  const routes = async c => {
    if (userscript) await c.addInitScript({ content: userscript });
    await c.route('https://sniffies.com/api/map', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mapPayload) }));
    await c.route(/https:\/\/sniffies\.com\/(?!api).*/, r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture }));
  };
  await routes(ctx);
  page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.text().startsWith('MUT')) console.log(m.text()); });
  const now = Date.now();
  const user = (id, o = {}) => ({ _id: id, connectUpdateTime: new Date(o.connect ?? now - 2*MIN).toISOString(), disconnectTime: new Date(o.disconnect ?? now - 3*MIN).toISOString(),
    ...(o.hasChat === undefined ? {} : { hasChat: o.hasChat }),
    data: { profile: { extended: { stats: { age: o.age ?? 30, body: 'athletic' }, sexuality: { attitude: o.position ?? 'vers', ...(o.lookingFor !== undefined ? { lookingFor: o.lookingFor } : {}) }, health: { drugAbuse: o.drugs ?? [] }, ...(o.kinks !== undefined ? { kinks: o.kinks } : {}), ...(o.hosting !== undefined ? { hosting: o.hosting } : {}), ...(o.fetishes !== undefined ? { fetishes: o.fetishes } : {}) } } } });
  const I = { a:'507f1f77bcf86cd799439011', b:'507f1f77bcf86cd799439012', c:'507f1f77bcf86cd799439013', d:'507f1f77bcf86cd799439014', e:'507f1f77bcf86cd799439015' };
  mapPayload = { users: [
    user(I.a, { lookingFor: ['Friends','Dates'], kinks: ['Leather'], hosting: 'Can host', hasChat: true, fetishes: ['Body-Armpits','Age-Play'] }),
    user(I.b, { lookingFor: ['Right Now'], kinks: [], hosting: 'Can travel', hasChat: false, fetishes: ['Armpits'], connect: now - 50*MIN, disconnect: now - 45*MIN }),
    user(I.c, { lookingFor: ['dates'], fetishes: ['Age Play'], connect: now - 300*MIN, disconnect: now - 290*MIN }),
    user(I.d, { drugs: ['pnp'], connect: now - 20*MIN, disconnect: now - 19*MIN }),
    user(I.e, {}),
  ]};
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const boot = async (url = 'https://sniffies.com/') => { await page.goto(url); await wait(400); await page.evaluate(() => loadMap()); await wait(500); };
  const hidden = id => page.evaluate(id => document.getElementById(id).hasAttribute('data-scf-hidden'), id);
  const vis = async () => { const o = {}; for (const [k, id] of Object.entries(I)) o[k] = !(await hidden(id)); return o; };
  const sh = (sel) => page.locator('#scf-controls-v1').locator(sel);
  const openPanel = async () => { if (await sh('#panel').isHidden()) await sh('#chip').click(); await wait(100); };
  const closePanel = async () => { if (await sh('#panel').isVisible()) await sh('#close').click(); await wait(100); };
  const addRule = async (domain, label, condition = 'has') => {
    const b = sh(`[data-builder="${domain}"]`);
    const fold = await b.evaluate(el => { const d = el.closest('details'); if (d && !d.open) { d.open = true; } return !!d; });
    await b.locator('.condition').selectOption(condition);
    await b.locator('.combo-input').click(); await b.locator('.combo-input').fill(label.slice(0, 3));
    await b.locator('.combo-option').filter({ hasText: new RegExp('^' + label + '$') }).click(); await wait();
  };
  const openFold = d => sh(`[data-builder="${d}"]`).evaluate(el => { const x = el.closest('details'); if (x && !x.open) x.open = true; });
  // Status fields: dropdowns (Online status, Chat history), a switch (Require photos), chips (Visiting).
  const seg = (d, v) => ({ click: async () => {
    if (d === 'activity' || d === 'chat') { const el = sh(`[data-select="${d}"]`); await el.selectOption((await el.inputValue()) === v ? '' : v); }
    else if (d === 'photo') await sh('.switch').click();
    else await sh(`[data-chips="${d}"] [data-value="${v}"]`).click();
  } });
  const segValue = async d => { const v = await sh(`[data-select="${d}"]`).inputValue(); return v || 'none'; };
  const pick = async (d, label) => {
    if (await sh(`[data-chips="${d}"]`).count()) { await sh(`[data-chips="${d}"] .chip`).filter({ hasText: new RegExp('^' + label + '$') }).click(); await wait(); return; }
    await openFold(d); const b = sh(`[data-builder="${d}"]`); await b.locator('.combo-input').click(); await b.locator('.combo-option').filter({ hasText: new RegExp('^' + label + '$') }).click(); await sh('.card-title').first().click(); await wait();
  };
  const options = async d => {
    if (await sh(`[data-chips="${d}"]`).count()) return sh(`[data-chips="${d}"] .chip`).allTextContents();
    await openFold(d); const b = sh(`[data-builder="${d}"]`); await b.locator('.combo-input').click(); const t = await b.locator('.combo-option').allTextContents(); await sh('.card-title').first().click(); return t;
  };
  const chosen = async d => (await sh(`[data-chips="${d}"]`).count()) ? sh(`[data-chips="${d}"] .chip[aria-pressed="true"]`).allTextContents() : sh(`[data-builder="${d}"] .rule-row`).allTextContents();
  const removeRule = async (domain, text) => { await sh(`[data-builder="${domain}"] .rule-row`).filter({ hasText: text }).locator('.rule-remove').click(); await wait(); };
  // Reset now clears only the current tab, so clear all three.
  const resetAll = async () => { for (const g of ['top', 'bottom', 'filters']) { await sh(`[data-rule-group="${g}"]`).click(); await sh('#reset').click(); } await wait(200); };
  const reset = async () => { await openPanel(); await resetAll(); };
  await boot();
  await test('Extension loads with no page errors', async () => check(errors.length === 0, errors.join('; ')));
  await test('Regression: default rule hides PNP profile only', async () => { const v = await vis(); check(!v.d && v.a && v.b && v.c && v.e, JSON.stringify(v)); });

  // CC-001
  await test('CC-001 Online status is a dropdown: Online, 10 min, 30 min, 1 hr (unset by default)', async () => {
    await openPanel();
    const opts = await sh('[data-select="activity"] option').allTextContents();
    check(JSON.stringify(opts) === JSON.stringify(['Choose status…','Online','10 min','30 min','1 hr']), JSON.stringify(opts));
    check(await segValue('activity') === 'none', 'something chosen by default');
  });
  await test('CC-001 10 minutes hides profiles seen longer ago, immediately', async () => {
    await seg('activity','10').click(); await wait();
    const v = await vis(); check(v.a && !v.b && !v.c && v.e, JSON.stringify(v));
  });
  await test('CC-001 1 hour widens the window', async () => { await seg('activity','60').click(); await wait(); const v = await vis(); check(v.a && v.b && !v.c, JSON.stringify(v)); });
  await test('CC-001 tapping the chosen value again removes the online predicate (no Any option)', async () => { await seg('activity','60').click(); await wait(); const v = await vis(); check(v.a && v.b && v.c && v.e, JSON.stringify(v)); });
  await test('CC-001 selection persists across reload; global Reset restores Any', async () => {
    await seg('activity','30').click(); await wait(300);
    await boot(); await openPanel();
    check(await segValue('activity') === '30', 'not persisted');
    check(!(await vis()).c, 'not applied after reload');
    await resetAll();
    check(await segValue('activity') === 'none', 'reset did not clear');
    check((await vis()).c, 'reset did not unhide');
  });

  // CC-003..009
  await test('CC-004 options come from observed data (no hardcoded list)', async () => {
    await openPanel();
    const chips = await options('attr:lookingfor');
    check(chips.includes('Friends') && chips.includes('Dates') && chips.includes('Right Now'), JSON.stringify(chips));
    check(new Set(chips.map(c => c.toLowerCase())).size === chips.length, 'duplicate after normalization: ' + JSON.stringify(chips));
  });
  await test('CC-003..009 all seven attributes present (chips: Location, Looking for, Into; builders: Expression, Fetishes, Kinks, Interaction)', async () => {
    const chips = await sh('[data-builder^="attr:"][data-kind="multi"]').evaluateAll(els => els.map(e => e.dataset.builder));
    const builders = await sh('[data-builder^="attr:"][data-kind="rule"]').evaluateAll(els => els.map(e => e.dataset.builder).sort());
    check(JSON.stringify(chips) === JSON.stringify(['attr:lookingfor','attr:into']) && await sh('[data-chips="attr:location"]').count() === 1, JSON.stringify(chips));
    check(JSON.stringify(builders) === JSON.stringify(['attr:expression','attr:fetishes','attr:interaction','attr:kinks']), JSON.stringify(builders));
  });
  await test('Within a group: OR (Friends or Right Now)', async () => {
    await pick('attr:lookingfor','Friends'); await pick('attr:lookingfor','Right Now');
    const v = await vis(); check(v.a && v.b && !v.c, JSON.stringify(v));
    check((await chosen('attr:lookingfor')).join() === 'Friends,Right Now', JSON.stringify(await chosen('attr:lookingfor')));
  });
  await test('Missing attribute follows missing-details setting (shown by default)', async () => { const v = await vis(); check(v.e, 'profile with no lookingFor data hidden'); });
  await test('Between groups: AND (Looking for + Kinks Leather)', async () => {
    await addRule('attr:kinks','Leather');
    const v = await vis(); check(v.a && !v.b, JSON.stringify(v));
  });
  await test('Explicitly empty attribute ([]) is a mismatch, not missing', async () => { check(!(await vis()).b, 'b has kinks:[] but stayed visible'); });
  await test('Missing details = hide hides profiles lacking the field', async () => {
    await sh('#settings-button').click(); await sh('#missing').selectOption('hide'); await wait();
    check(!(await vis()).e, 'e visible'); await sh('#missing').selectOption('show'); await sh('#settings-button').click(); await wait();
  });
  await test('Removing a rule (×) removes only that predicate', async () => {
    await removeRule('attr:kinks','Leather');
    const v = await vis(); check(v.a && v.b && !v.c, JSON.stringify(v));
  });
  await test('Pickers are keyboard operable (type + Enter adds, focus kept)', async () => {
    const input = sh('[data-builder="attr:lookingfor"] .combo-input');
    await input.click(); await page.keyboard.type('dat'); await page.keyboard.press('Enter'); await wait();
    check((await chosen('attr:lookingfor')).includes('Dates'), 'Enter did not add');
    const focused = await page.evaluate(() => { const r = document.querySelector('#scf-controls-v1').shadowRoot; return r.activeElement?.className; });
    check(String(focused).includes('combo-input'), 'focus lost: ' + focused);
    await input.press('Escape');
    check((await vis()).c, 'c (dates) should now match');
  });
  await test('Chip selections persist across reload', async () => {
    await boot(); await openPanel();
    const pressed = await chosen('attr:lookingfor');
    check(pressed.sort().join() === 'Dates,Friends,Right Now', JSON.stringify(pressed));
    await resetAll();
    check((await sh('[data-builder^="attr:"] .rule-row').count()) === 0, 'reset left picks');
  });
  await test('CC-003 Location offers Host / Travel and filters', async () => {
    const chips = await options('attr:location');
    check(chips.join() === 'Host,Travel', JSON.stringify(chips));
    await pick('attr:location','Host');
    let v = await vis(); check(v.a && !v.b, JSON.stringify(v));
    await pick('attr:location','Travel');
    v = await vis(); check(v.a && v.b, 'host OR travel: ' + JSON.stringify(v));
    await resetAll();
  });
  await test('Profile rows (DOM) feed values and vocabulary', async () => {
    await closePanel();
    await page.evaluate(id => { document.getElementById('profile-area').innerHTML = `<app-profile><div id="profile-${id}"><profile-cruiser-stats-row><div class="profile-cruiser-stats-row-title">Expression</div><profile-cruiser-stats-badge>Masc</profile-cruiser-stats-badge><profile-cruiser-stats-badge>  masc </profile-cruiser-stats-badge></profile-cruiser-stats-row><profile-cruiser-stats-row><div class="profile-cruiser-stats-row-title">My Fetishes</div><profile-cruiser-stats-badge>Feet</profile-cruiser-stats-badge></profile-cruiser-stats-row></div></app-profile>`; }, I.e);
    await wait(900); await openPanel();
    const listOf = async d => { const b = sh(`[data-builder="${d}"]`); await b.evaluate(el => { const x = el.closest('details'); if (x) x.open = true; }); await b.locator('.combo-toggle').click(); const t = await b.locator('.combo-option').allTextContents(); await sh('.card-title').first().click(); return t; };
    const expr = await listOf('attr:expression');
    const fet = await listOf('attr:fetishes');
    check(expr.join() === 'Masc' && fet.includes('Feet'), JSON.stringify({expr, fet}));
    await addRule('attr:expression','Masc');
    const v = await vis(); check(v.e, 'e should match masc');
    await resetAll(); await closePanel();
    await page.evaluate(() => document.getElementById('profile-area').textContent = ''); await wait();
  });

  // CC-010
  await test('CC-010 Chat history is a dropdown beside Online status (Row 1)', async () => {
    await openPanel();
    const labels = await sh('[data-select="chat"] option').allTextContents();
    check(labels.join('|') === 'Choose history…|With history|Without history', labels.join('|'));
    check(await segValue('chat') === 'none', 'something chosen by default');
    const order = await sh('[data-group="status"] [data-field]').evaluateAll(els => els.map(e => e.dataset.field));
    check(order.slice(0, 2).join() === 'online,chat', JSON.stringify(order));
    const on = await sh('[data-select="activity"]').boundingBox(), ch = await sh('[data-select="chat"]').boundingBox();
    check(Math.abs(on.y - ch.y) < 3 && ch.x > on.x + on.width - 1, 'Online and Chat history not on one row ' + JSON.stringify({ on, ch }));
  });
  await test('CC-010 With history: hides confirmed absent; unknown stays (show policy)', async () => {
    await seg('chat','with').click(); await wait();
    const v = await vis(); check(v.a && !v.b && v.c && v.e, JSON.stringify(v));
  });
  await test('CC-010 DOM class token counts as present (marker e has chat-history class)', async () => {
    await sh('#settings-button').click(); await sh('#missing').selectOption('hide'); await sh('#settings-button').click(); await wait();
    const v = await vis(); check(v.a && !v.b && !v.c && v.e, JSON.stringify(v));
    await sh('#settings-button').click(); await sh('#missing').selectOption('show'); await sh('#settings-button').click(); await wait();
  });
  await test('CC-010 Without history: hides confirmed present only', async () => {
    await seg('chat','without').click(); await wait();
    const v = await vis(); check(!v.a && v.b && v.c && !v.e, JSON.stringify(v));
    await seg('chat','without').click(); await wait();
    const w = await vis(); check(w.a && w.b && w.c && w.e, 'any did not restore');
  });
  await test('CC-010 native chat indicator untouched', async () => {
    const color = await page.evaluate(id => getComputedStyle(document.querySelector(`[id="${id}"] .marker-avatar-image`)).borderTopColor, I.e);
    check(color === 'rgb(26, 61, 143)', color);
  });

  // CC-002 / CC-011
  await closePanel();
  await page.goto('https://sniffies.com/profile/' + I.a); await wait(300); await page.evaluate(() => loadMap()); await wait(300);
  await page.evaluate(id => { document.getElementById('profile-area').innerHTML = `<app-profile><div id="profile-${id}" style="height:400px"><div id="profile-photos" style="height:300px"><button class="native-fav" aria-label="Favorite">★</button></div><div id="profile-header" style="height:60px"></div></div><div id="profile-actions" style="height:60px"></div></app-profile>`; }, I.a);
  await wait(600);
  await test('CC-002 one Lens star per profile despite nested/sibling profile-* elements', async () => {
    const n = await page.evaluate(() => document.querySelectorAll('.scf-profile-star-v1').length);
    check(n === 1, 'stars: ' + n);
  });
  await test('CC-002 repeated renders/mutations do not add stars', async () => {
    for (let k = 0; k < 5; k++) { await page.evaluate(() => { const d = document.createElement('div'); d.id = 'x' + Math.random(); document.getElementById('profile-photos').append(d); }); await wait(120); }
    const n = await page.evaluate(() => document.querySelectorAll('.scf-profile-star-v1').length);
    check(n === 1, 'stars: ' + n);
  });
  await test('CC-002 native favorite control preserved', async () => { check(await page.locator('.native-fav').count() === 1, 'native star missing'); });
  await test('CC-011 toggle is a button with accessible name and aria-pressed=false', async () => {
    const s = page.locator('.scf-profile-star-v1 button');
    check(await s.getAttribute('aria-pressed') === 'false', 'pressed'); check((await s.getAttribute('aria-label')).includes('Cruise Control'), 'label');
    const src = await page.locator('.scf-profile-star-v1 img').getAttribute('src');
    check(src.startsWith('data:image/png'), 'not local asset');
  });
  await test('CC-011 saving switches icon and state; one click handler', async () => {
    const before = await page.locator('.scf-profile-star-v1 img').getAttribute('src');
    await page.locator('.scf-profile-star-v1 button').click(); await wait(100);
    await sh('#friend-name').fill('Test friend'); await sh('#save-friend').click(); await wait(300);
    const s = page.locator('.scf-profile-star-v1 button');
    check(await s.getAttribute('aria-pressed') === 'true', 'not pressed after save');
    const after = await page.locator('.scf-profile-star-v1 img').getAttribute('src');
    check(after !== before, 'icon did not change');
    const box1 = await page.locator('.scf-profile-star-v1 img').boundingBox();
    check(Math.round(box1.width) === 32 && Math.round(box1.height) === 32, 'bbox ' + JSON.stringify(box1));
    // a single click should open the editor once (no duplicate handlers toggling it closed)
    await s.click(); await wait(150);
    check(await sh('#favorite-editor').isVisible(), 'editor did not open');
    await sh('#close').click(); await wait(100);
  });
  await test('CC-011 map pin shows Lens favorite badge (saved state icon)', async () => {
    const badge = await page.evaluate(id => getComputedStyle(document.querySelector(`[id="${id}"] .scf-favorite-badge`)).backgroundImage.slice(0,30), I.a);
    check(badge.includes('data:image/png'), badge);
  });
  await test('Favorites persist across reload', async () => {
    await boot('https://sniffies.com/profile/' + I.a);
    await openPanel();
    check((await sh('#favorites-summary').textContent()).includes('1'), await sh('#favorites-summary').textContent());
    await closePanel();
  });

  // CC-012
  await page.evaluate(() => document.getElementById('profile-area').textContent = '');
  await test('CC-012 Top match draws a ring layer concentric with the avatar', async () => {
    await openPanel(); await sh('[data-rule-group="top"]').click();
    await pick('attr:lookingfor','Friends'); await wait(300);
    const g = await page.evaluate(id => {
      const m = document.getElementById(id), ring = m.querySelector('.scf-match-ring'), av = m.querySelector('.marker-avatar-image');
      if (!ring) return null;
      const r = ring.getBoundingClientRect(), a = av.getBoundingClientRect(), cs = getComputedStyle(ring);
      return { dx: (r.left + r.width/2) - (a.left + a.width/2), dy: (r.top + r.height/2) - (a.top + a.height/2), w: r.width, aw: a.width, border: cs.borderTopWidth, pe: cs.pointerEvents, shadow: cs.boxShadow, anim: cs.animationName, pref: m.getAttribute('data-scf-map-preference') };
    }, I.a);
    check(g, 'no ring');
    check(Math.abs(g.dx) <= 1 && Math.abs(g.dy) <= 1, 'not concentric ' + JSON.stringify(g));
    check(g.border === '4px' && g.pe === 'none' && g.shadow !== 'none' && g.anim === 'none' && g.pref === 'top', JSON.stringify(g));
    check(Math.round(g.w - g.aw) === 12, 'ring not outside avatar border ' + JSON.stringify(g));
  });
  await test('CC-012 ring does not intercept clicks on the avatar', async () => {
    const hit = await page.evaluate(id => { const a = document.getElementById(id).querySelector('.marker-avatar-image').getBoundingClientRect(); const el = document.elementFromPoint(a.left + 2, a.top + a.height/2); return el?.className; }, I.a);
    check(!String(hit).includes('scf-match-ring'), 'ring hit-tests: ' + hit);
  });
  await test('CC-012 native avatar border kept; ring removed when no longer matching', async () => {
    const color = await page.evaluate(id => getComputedStyle(document.querySelector(`[id="${id}"] .marker-avatar-image`)).borderTopColor, I.a);
    check(color === 'rgb(127, 211, 255)', color);
    await pick('attr:lookingfor','Friends'); await wait(300);
    const has = await page.evaluate(id => !!document.getElementById(id).querySelector('.scf-match-ring'), I.a);
    check(!has, 'ring left behind');
  });
  await test('CC-012 both Top and Bottom gives dual ring', async () => {
    await pick('attr:lookingfor','Friends');
    await sh('[data-rule-group="bottom"]').click(); await addRule('attr:kinks','Leather'); await wait(100);
    const pref = await page.evaluate(id => [document.getElementById(id).getAttribute('data-scf-map-preference'), getComputedStyle(document.getElementById(id).querySelector('.scf-match-ring')).boxShadow], I.a);
    check(pref[0] === 'both' && pref[1].includes('168, 85, 247'), JSON.stringify(pref));
  });
  await test('Performance: no DOM mutations by Lens while idle', async () => {
    const n = await page.evaluate(() => new Promise(res => { let c = 0; const seen = {}; const o = new MutationObserver(r => { c += r.length; for (const m of r) { const k = m.type + ':' + (m.attributeName || '') + ':' + (m.target.id || m.target.className || m.target.nodeName); seen[k] = (seen[k] || 0) + 1; } }); setTimeout(() => console.log('MUT', JSON.stringify(seen)), 1490); o.observe(document.documentElement, { subtree: true, childList: true, attributes: true }); setTimeout(() => { o.disconnect(); res(c); }, 1500); }));
    check(n === 0, 'mutations while idle: ' + n);
  });
  await test('Regression: pause restores everything and removes rings', async () => {
    await sh('[data-rule-group="filters"]').click(); await seg('activity','10').click(); await wait();
    await sh('#toggle').click(); await wait();
    const v = await vis(); const rings = await page.evaluate(() => document.querySelectorAll('.scf-match-ring').length);
    check(Object.values(v).every(Boolean) && rings === 0, JSON.stringify({ v, rings }));
    await sh('#toggle').click(); await wait();
    check(!(await vis()).c, 'resume did not refilter');
    await resetAll();
  });
  await test('Regression: body type checkbox still filters', async () => {
    await pick('body','Slim');
    const v = await vis(); check(!v.a && !v.e, JSON.stringify(v));
    await resetAll();
  });
  // Dec 11 feedback
  await test('Tags: Age-Play / Age Play and Body-Armpits / Armpits are one option each; Body is a section', async () => {
    await sh('[data-builder="attr:fetishes"] .combo-toggle').click();
    const groups = await sh('[data-builder="attr:fetishes"] .combo-list [role="group"]').evaluateAll(g => g.map(x => x.querySelector('.combo-group').textContent.replace(/^./, c => c.toUpperCase()).replace(/^(\w)(\w*)$/, (m, a, b) => a + b.toLowerCase()) + ':' + [...x.querySelectorAll('[role="option"]')].map(o => o.textContent).join('/')));
    await sh('.card-title').first().click();
    check(JSON.stringify(groups) === JSON.stringify(['Body:Armpits','Other:Age Play/Feet']), JSON.stringify(groups));
  });
  await test('Fetish Has matches both tag spellings; Doesn’t have excludes', async () => {
    await addRule('attr:fetishes','Armpits'); let v = await vis(); check(v.a && v.b && !v.c, 'has armpits ' + JSON.stringify(v));
    await addRule('attr:fetishes','Age Play','not'); v = await vis(); check(!v.a && v.b && !v.c, 'not age play ' + JSON.stringify(v));
    check((await chosen('attr:fetishes')).length === 2 && await sh('[data-count="section:want"]').textContent() === '2 active', 'counts: ' + await sh('[data-count="section:want"]').textContent());
    await resetAll();
  });
  await test('Combo box: typing filters the list; arrows + Enter pick and apply at once', async () => {
    const b = sh('[data-builder="attr:fetishes"]'), input = b.locator('.combo-input');
    await b.locator('.condition').selectOption('has');
    if (process.env.DBG) { await page.screenshot({ path: '/tmp/dbg1.png' }); console.error('vis after select', await sh('#panel').isVisible(), await input.isVisible(), await input.boundingBox()); }
    await input.click(); await page.keyboard.type('pit'); await wait(100);
    const opts = await b.locator('.combo-option').allTextContents();
    check(opts.join() === 'Armpits', 'filter: ' + JSON.stringify(opts));
    check(await input.getAttribute('aria-expanded') === 'true', 'not expanded');
    await page.keyboard.press('Enter'); await wait();
    check((await chosen('attr:fetishes')).join().includes('Armpits'), 'Enter did not add');
    check(!(await vis()).c, 'not applied at once');
    await input.click(); await page.keyboard.type('age'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await wait();
    check((await chosen('attr:fetishes')).join().includes('Age Play'), 'arrow pick: ' + JSON.stringify(await chosen('attr:fetishes')));
    await sh('.card-title').first().click();
    await resetAll();
  });
  await test('Combo box: typing is not swallowed by page keyboard handlers', async () => {
    await page.evaluate(() => { window.__keysSeen = 0; document.addEventListener('keydown', e => { window.__keysSeen++; if (e.key.length === 1) e.preventDefault(); }); });
    const input = sh('[data-builder="attr:kinks"] .combo-input');
    await input.click(); await page.keyboard.type('lea');
    check(await input.inputValue() === 'lea', 'typed: ' + await input.inputValue());
    check(await page.evaluate(() => window.__keysSeen) === 0, 'page saw panel keystrokes');
    await input.fill(''); await input.press('Escape');
  });
  await test('Threshold: shown only on Top/Bottom, default 75%, adjustable, saved', async () => {
    check(await sh('#threshold-row').isHidden(), 'slider visible on Filters');
    await sh('[data-rule-group="top"]').click(); await wait(100);
    check(await sh('#threshold-row').isVisible() && await sh('#threshold-value').textContent() === '75%' && (await sh('#mode-hint').textContent()) === 'Adds a cyan ring. Does not hide profiles.', 'Top helper / 75%');
    check(!(await sh('#mode-hint').textContent()).includes('%'), '75% repeated above the slider');
    await pick('attr:lookingfor','Friends');
    await addRule('attr:kinks','Leather');
    await pick('body','Slim'); await wait(300);
    const pref = () => page.evaluate(id => document.getElementById(id).getAttribute('data-scf-map-preference'), I.a);
    check(await pref() === null, 'a (2 of 3 = 67%) ringed at 75%');
    await sh('#threshold').fill('60'); await wait(300);
    check(await pref() === 'top', 'a not ringed at 60%');
    check(await sh('#threshold-value').textContent() === '60%', 'readout not updated');
    await boot(); await openPanel(); await sh('[data-rule-group="top"]').click(); await wait(100);
    check(await sh('#threshold').inputValue() === '60', 'threshold not saved');
    await sh('#threshold').fill('75'); await resetAll();
  });
  await test('Badge counts profiles still showing; panel says shown / filtered', async () => {
    await sh('[data-rule-group="filters"]').click(); await wait();
    check(await sh('#chip-count').textContent() === '4', 'badge ' + await sh('#chip-count').textContent() + ' ' + await page.evaluate(() => localStorage.getItem('sniffies-comfort-filter.rules.v1') + localStorage.getItem('sniffies-comfort-filter.settings.v2')));
    check(await sh('#status').textContent() === '4 profiles shown · 1 filtered', await sh('#status').textContent());
    check((await sh('#status').getAttribute('title')).includes('1 didn’t match'), await sh('#status').getAttribute('title'));
    check(await sh('#filter-state').textContent() === 'Filters active', 'filter state');
  });
  await test('Unset by default; no "Any" option; choosing the placeholder clears', async () => {
    const holders = await sh('.combo-input').evaluateAll(els => els.map(e => e.placeholder));
    const chips = await sh('.chip').allTextContents();
    check(!chips.includes('Any') && !holders.some(p => /\bany\b/i.test(p)), JSON.stringify({ chips, holders }));
    await seg('activity','10').click(); await wait(); check(await segValue('activity') === '10', 'not set');
    await seg('activity','10').click(); await wait(); check(await segValue('activity') === 'none', 'not cleared');
  });
  await test('Ranges apply by themselves (no Apply button); Done closes', async () => {
    check(await sh('#apply').textContent() === 'Done', 'footer button: ' + await sh('#apply').textContent());
    await sh('[data-section="who"]').evaluate(d => d.open = true);
    await sh('#age-min').fill('35'); await wait(1100);
    let v = await vis(); check(!v.a && !v.b && !v.c && !v.e, 'age min not applied ' + JSON.stringify(v));
    await sh('#age-min').fill(''); await sh('#age-min').press('Enter'); await wait();
    v = await vis(); check(v.a && v.b && v.c && v.e, 'clearing did not restore ' + JSON.stringify(v));
    await sh('#apply').click(); await wait(); check(await sh('#panel').isHidden(), 'Done did not close'); await openPanel();
  });
  await test('Full form: Status & account open; Who they are / What they want collapsed, same order as builder', async () => {
    await boot(); await openPanel();
    check(await sh('.card-title').first().textContent() === 'Status & account', 'status card');
    const status = await sh('[data-group="status"] [data-field]').evaluateAll(els => els.map(e => e.dataset.field));
    check(status.join() === 'online,chat,photo,location,ptype,visiting', 'status ' + status);
    check((await sh('.acc-title').allTextContents()).join('|') === 'Who they are|What they want', 'groups');
    check(await sh('[data-section="who"]').evaluate(d => !d.open) && await sh('[data-section="want"]').evaluate(d => !d.open), 'groups not collapsed by default');
    const who = await sh('[data-section="who"] [data-field]').evaluateAll(els => els.map(e => e.dataset.field));
    const want = await sh('[data-section="want"] [data-field]').evaluateAll(els => els.map(e => e.dataset.field));
    check(who.join() === 'position,age,height,weight,endowment,body,expression', 'who ' + who);
    check(want.join() === 'lookingfor,into,comfort,fetishes,kinks,interaction', 'want ' + want);
    check(await sh('[data-remove-field]').count() === 0 && await sh('#add-field').count() === 0, 'full form has picker or × buttons');
    const r = await sh('#reset').boundingBox(), d = await sh('#apply').boundingBox();
    check(r.x < d.x, 'Reset not left of Done');
    check((await sh('[data-builder="position"]').locator('.combo-input').getAttribute('placeholder')) === 'Choose positions…', 'position placeholder');
  });
  await test('Require photos is a switch (off = no constraint); Host and Travel are independent chips', async () => {
    check(await sh('[data-switch="photo"]').getAttribute('role') === 'switch' && !(await sh('[data-switch="photo"]').isChecked()), 'switch');
    check((await sh('[data-chips="attr:location"] .chip').allTextContents()).join() === 'Host,Travel', 'chips');
  });
  await test('Pin icons: globe = visiting, mask = anonymous, check = verified; Require photos', async () => {
    await page.evaluate(ids => {
      const add = (id, html) => document.getElementById(id).insertAdjacentHTML('beforeend', html);
      add(ids.a, '<img class="pin-photo" src="https://sniffies.com/p/a.jpg" style="width:44px;height:44px"><span class="icon-globe"></span>');
      add(ids.b, '<img alt="Anonymous" src="https://sniffies.com/assets/mask.svg" style="width:14px">');
      add(ids.c, '<img class="pin-photo" src="https://sniffies.com/p/c.jpg" style="width:44px;height:44px"><span data-testid="verifiedBadge"></span>');
    }, I); await wait(400);
    await seg('visiting','yes').click(); await wait();
    let v = await vis(); check(v.a && !v.b && !v.c && !v.e, 'visiting yes ' + JSON.stringify(v));
    await seg('visiting','no').click(); await wait();
    v = await vis(); check(!v.a && v.b && v.c && v.e, 'visiting no ' + JSON.stringify(v));
    await seg('visiting','no').click(); await wait(); check((await chosen('visiting')).length === 0, 'visiting not cleared');
    await pick('ptype','Anonymous'); v = await vis(); check(!v.a && v.b && !v.c && !v.e, 'anonymous ' + JSON.stringify(v));
    await pick('ptype','Anonymous'); await pick('ptype','Verified'); v = await vis(); check(!v.a && !v.b && v.c && !v.e, 'verified ' + JSON.stringify(v));
    await pick('ptype','Verified'); await pick('ptype','Registered'); v = await vis(); check(v.a && !v.b && !v.c && v.e, 'registered ' + JSON.stringify(v));
    await pick('ptype','Registered');
    await seg('photo','yes').click(); await wait(); v = await vis(); check(v.a && !v.b && v.c && !v.e, 'require photos ' + JSON.stringify(v));
    check(await sh('.switch-text').textContent() === 'On', 'switch text');
    await seg('photo','yes').click(); await wait(); v = await vis(); check(v.a && v.b && v.c && v.e, 'switch off did not clear ' + JSON.stringify(v));
    await resetAll();
    await sh('#settings-button').click();
    const diag = await sh('#diagnostics').textContent();
    check(diag.includes('Map pin icons seen:') && diag.includes('anonymous') && diag.includes('verifiedbadge'), diag.split('\n').slice(-3).join(' / '));
    await sh('#settings-button').click();
  });
  await test('Form builder: starters, picker under Profile & preferences, group order, × clears with Undo, Match tabs have no picker', async () => {
    await seg('chat','with').click(); await wait();
    await sh('#settings-button').click(); await sh('#form-builder [data-value="yes"]').click(); await sh('#settings-button').click(); await wait();
    const fields = await sh('#form [data-field]').evaluateAll(els => els.map(e => e.dataset.field));
    check(fields.join() === 'online,chat,photo,location,ptype,position,age,comfort', 'starters (+ comfort, which holds the default No PNP rule) ' + fields);
    check(await sh('[data-group="prefs"] .card-title').textContent() === 'Profile & preferences', 'prefs card');
    check(await sh('[data-group="prefs"] #add-field').count() === 1 && await sh('#add-field').getAttribute('placeholder') === 'Add a filter…', 'picker');
    check(await sh('#builder-bar .hint').textContent() === 'A few fields are shown by default. Add or remove filters anytime.', 'hint');
    const bar = await sh('#add-field').boundingBox(), first = await sh('[data-field="position"]').boundingBox();
    check(bar.y < first.y, 'picker not above the profile fields');
    check((await sh('.subhead').allTextContents()).join('|') === 'Who they are|What they want', 'subheads');
    check(await sh('[data-section]').count() === 0, 'builder has accordions');
    const on = await sh('[data-select="activity"]').boundingBox(), ch = await sh('[data-select="chat"]').boundingBox();
    check(Math.abs(on.y - ch.y) < 3, 'Online status and Chat history not on one row');
    await sh('#add-field').click();
    const offered = await sh('#add-field-list [role="option"]').allTextContents();
    check(!offered.includes('Online status') && offered.includes('Visiting') && offered.includes('Kinks') && offered.includes('Weight'), 'offered ' + offered);
    await sh('#add-field-list [role="option"]').filter({ hasText: /^Kinks$/ }).click(); await wait(100);
    await sh('#add-field-list [role="option"]').filter({ hasText: /^Weight$/ }).click(); await wait(100);
    await sh('.card-title').first().click();
    const after = await sh('#form [data-field]').evaluateAll(els => els.map(e => e.dataset.field));
    check(after.indexOf('weight') < after.indexOf('comfort') && after.indexOf('kinks') > after.indexOf('comfort'), 'late Who field not above What ' + after);
    // A shared field with rules on a Match tab: removing it says so and Undo restores it.
    await sh('[data-rule-group="top"]').click(); await wait();
    check(await sh('#add-field').count() === 0 && await sh('[data-remove-field]').count() === 0, 'Match tab has picker or ×');
    await addRule('attr:kinks','Leather');
    await sh('[data-rule-group="filters"]').click(); await wait();
    await sh('[data-remove-field="kinks"]').click(); await wait();
    check((await sh('#notice span').textContent()).includes('Top Match'), 'no cross-tab notice: ' + await sh('#notice span').textContent());
    await sh('#undo').click(); await wait();
    await sh('[data-rule-group="top"]').click(); await wait();
    check((await chosen('attr:kinks')).join().includes('Leather'), 'Undo did not restore Top Match rule');
    await sh('[data-rule-group="filters"]').click(); await wait();
    check(!(await vis()).b, 'chat filter should still apply');
    await sh('[data-remove-field="chat"]').click(); await wait();
    check(await sh('[data-field="chat"]').count() === 0 && (await vis()).b, 'remove did not clear chat');
    await sh('#add-field').click(); check((await sh('#add-field-list [role="option"]').allTextContents()).includes('Chat history'), 'removed starter not re-addable');
    await sh('#add-field-list [role="option"]').filter({ hasText: /^Chat history$/ }).click(); await sh('.card-title').first().click();
    check(await segValue('chat') === 'none', 're-added field not blank');
    await boot(); await openPanel();
    check((await sh('#form [data-field]').count()) === 10 && await sh('#add-field').isVisible(), 'layout not kept after reload');
    await sh('#settings-button').click(); await sh('#form-builder [data-value="no"]').click(); await sh('#settings-button').click(); await wait();
    check(await sh('#form [data-field]').count() === 19 && await sh('#add-field').count() === 0, 'full form not restored');
    await resetAll();
  });
  await test('Reset clears only the current tab and keeps the field list', async () => {
    await pick('attr:lookingfor','Friends');
    await sh('[data-rule-group="top"]').click(); await pick('attr:lookingfor','Dates');
    await sh('#reset').click(); await wait();
    check((await chosen('attr:lookingfor')).length === 0, 'Top not cleared');
    await sh('[data-rule-group="filters"]').click(); await wait();
    check((await chosen('attr:lookingfor')).join() === 'Friends', 'Filters was cleared too');
    await resetAll();
  });
  await test('Tabs: one line each, equal height', async () => {
    const boxes = await sh('[data-rule-group]').evaluateAll(els => els.map(e => [e.getBoundingClientRect().height, e.scrollWidth <= e.clientWidth + 1]));
    check(boxes.every(([h]) => h === boxes[0][0]) && boxes[0][0] <= 36, JSON.stringify(boxes));
  });
  await test('Floating button can be dragged (mouse) and keeps its spot after reload', async () => {
    await closePanel();
    const pos = () => page.evaluate(() => { const r = document.getElementById('scf-controls-v1').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
    const b = await sh('#chip').boundingBox(); const before = await pos();
    await page.mouse.move(b.x + 24, b.y + 24); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 24 - i * 25, b.y + 24 - i * 20);
    await page.mouse.up(); await wait(400);
    const after = await pos(); check(after[0] < before[0] - 100 && after[1] < before[1] - 80, JSON.stringify({ before, after }));
    check(await sh('#panel').isHidden(), 'drag opened the panel');
    await boot(); const again = await pos(); check(Math.abs(again[0] - after[0]) < 3 && Math.abs(again[1] - after[1]) < 3, 'position not kept ' + JSON.stringify({ after, again }));
    await openPanel(); await sh('#settings-button').click(); await sh('#reset-position').click(); await sh('#settings-button').click(); await wait();
  });
  await test('No page errors during run', async () => check(errors.length === 0, errors.join('; ')));
  await ctx.close();

  // Responsive
  ctx = await launch({ width: 375, height: 667 }); ctx.setDefaultTimeout(4000); await routes(ctx); page = await ctx.newPage();
  await boot();
  await test('Responsive: panel fits a 375x667 phone viewport and scrolls', async () => {
    await openPanel();
    const b = await sh('#panel').boundingBox();
    check(b.x >= 0 && b.y >= 0 && b.x + b.width <= 375 && b.y + b.height <= 667, JSON.stringify(b));
    const chipBox = await sh('[data-chips="attr:location"] .chip').first().boundingBox();
    check(chipBox && chipBox.height >= 32, 'chip too small ' + JSON.stringify(chipBox));
    const selBox = await sh('[data-select="activity"]').boundingBox();
    check(selBox && selBox.height >= 34, 'dropdown too small ' + JSON.stringify(selBox));
    const tabs = await sh('[data-rule-group]').evaluateAll(els => els.map(e => [Math.round(e.getBoundingClientRect().height), e.scrollWidth <= e.clientWidth + 1]));
    check(tabs.every(([h, fits]) => h === tabs[0][0] && fits), 'tabs wrap or truncate on phone ' + JSON.stringify(tabs));
  });
  await page.screenshot({ path: path.join(__dirname, 'panel-phone.png') });
  await ctx.close();
  console.log(results.join('\n'));
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
