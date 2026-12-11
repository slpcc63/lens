// Cruise Control QA: loads the real unpacked extension in Chrome for Testing
// (headless), serves a synthetic Sniffies-like page, and checks each ticket.
// Test build differs only in shadow roots being open so the panel can be driven.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ext = process.argv[2];
const userscript = process.argv[3] === '--userscript' ? fs.readFileSync(ext,'utf8').replace(/attachShadow\(\{mode:'closed'\}\)/g,"attachShadow({mode:'open'})") : null;
const fixture = fs.readFileSync(path.join(__dirname,'fixture.html'),'utf8');
const MIN = 60000;
let mapPayload = null;
const results = []; let failed = 0;
async function test(name, fn) {
  try { await fn(); results.push('PASS  ' + name); }
  catch (e) { failed++; results.push('FAIL  ' + name + ' :: ' + e.message.split('\n')[0]); }
}
const check = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const profileDir = '/tmp/pw-cc-' + Date.now();
  const launch = (vp) => chromium.launchPersistentContext(profileDir, {
    executablePath: '/usr/bin/google-chrome', headless: true, viewport: vp || {width:1280,height:900},
    args: userscript ? ['--headless=new'] : [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--headless=new'],
  });
  let ctx = await launch();
  const routes = async c => {
    if (userscript) await c.addInitScript({ content: userscript });
    await c.route('https://sniffies.com/api/map', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mapPayload) }));
    await c.route(/https:\/\/sniffies\.com\/(?!api).*/, r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture }));
  };
  await routes(ctx);
  let page = await ctx.newPage();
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
    await b.locator('.option').selectOption({ label }); await b.locator('.add').click(); await wait();
  };
  const removeRule = async (domain, text) => { await sh(`[data-builder="${domain}"] .rule-row`).filter({ hasText: text }).locator('.rule-remove').click(); await wait(); };
  const reset = async () => { await openPanel(); await sh('#reset').click(); await wait(200); };
  await boot();
  await test('Extension loads with no page errors', async () => check(errors.length === 0, errors.join('; ')));
  await test('Regression: default rule hides PNP profile only', async () => { const v = await vis(); check(!v.d && v.a && v.b && v.c && v.e, JSON.stringify(v)); });

  // CC-001
  await test('CC-001 options are Any time / offline, 10, 30, 60 minutes', async () => {
    await openPanel();
    const opts = await sh('#activity option').allTextContents();
    check(JSON.stringify(opts) === JSON.stringify(['Any time / offline','10 minutes','30 minutes','1 hour']), JSON.stringify(opts));
    check(await sh('#activity').inputValue() === 'any', 'default not any');
  });
  await test('CC-001 10 minutes hides profiles seen longer ago, immediately', async () => {
    await sh('#activity').selectOption('10'); await wait();
    const v = await vis(); check(v.a && !v.b && !v.c && v.e, JSON.stringify(v));
  });
  await test('CC-001 1 hour widens the window', async () => { await sh('#activity').selectOption('60'); await wait(); const v = await vis(); check(v.a && v.b && !v.c, JSON.stringify(v)); });
  await test('CC-001 Any time / offline removes the online predicate', async () => { await sh('#activity').selectOption('any'); await wait(); const v = await vis(); check(v.a && v.b && v.c && v.e, JSON.stringify(v)); });
  await test('CC-001 selection persists across reload; global Reset restores Any', async () => {
    await sh('#activity').selectOption('30'); await wait(300);
    await boot(); await openPanel();
    check(await sh('#activity').inputValue() === '30', 'not persisted');
    check(!(await vis()).c, 'not applied after reload');
    await sh('#reset').click(); await wait();
    check(await sh('#activity').inputValue() === 'any', 'reset did not restore');
    check((await vis()).c, 'reset did not unhide');
  });

  // CC-003..009
  await test('CC-004 chips come from observed data (no hardcoded list)', async () => {
    await openPanel();
    const chips = await sh('[data-chips="attr:lookingfor"] .chip').allTextContents();
    check(chips.includes('Friends') && chips.includes('Dates') && chips.includes('Right Now'), JSON.stringify(chips));
    check(new Set(chips.map(c => c.toLowerCase())).size === chips.length, 'duplicate after normalization: ' + JSON.stringify(chips));
  });
  await test('CC-003..009 all seven attributes present (chips: Location, Looking for, Into; builders: Expression, Fetishes, Kinks, Interaction)', async () => {
    const chips = await sh('[data-chips^="attr:"]').evaluateAll(els => els.map(e => e.dataset.chips));
    const builders = await sh('[data-builder^="attr:"]').evaluateAll(els => els.map(e => e.dataset.builder));
    check(JSON.stringify(chips) === JSON.stringify(['attr:location','attr:lookingfor','attr:into']), JSON.stringify(chips));
    check(JSON.stringify(builders) === JSON.stringify(['attr:expression','attr:fetishes','attr:kinks','attr:interaction']), JSON.stringify(builders));
  });
  await test('Within a group: OR (Friends or Right Now)', async () => {
    await sh('[data-chips="attr:lookingfor"] .chip', ).filter({ hasText: 'Friends' }).click();
    await sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Right Now' }).click(); await wait();
    const v = await vis(); check(v.a && v.b && !v.c, JSON.stringify(v));
    check(await sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Friends' }).getAttribute('aria-pressed') === 'true', 'aria-pressed not true');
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
  await test('Chips are keyboard operable (Space toggles, focus kept)', async () => {
    const chip = sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Dates' });
    await chip.focus(); await page.keyboard.press('Space'); await wait();
    check(await chip.getAttribute('aria-pressed') === 'true', 'space did not toggle');
    const focused = await page.evaluate(() => { const r = document.querySelector('#scf-controls-v1').shadowRoot; return r.activeElement?.textContent; });
    check(focused === 'Dates', 'focus lost: ' + focused);
    check((await vis()).c, 'c (dates) should now match');
  });
  await test('Chip selections persist across reload', async () => {
    await boot(); await openPanel();
    const pressed = await sh('[data-chips="attr:lookingfor"] .chip[aria-pressed="true"]').allTextContents();
    check(pressed.sort().join() === 'Dates,Friends,Right Now', JSON.stringify(pressed));
    await sh('#reset').click(); await wait();
    check((await sh('.chip[aria-pressed="true"]').count()) === 0, 'reset left chips selected');
  });
  await test('CC-003 Location offers Host / Travel and filters', async () => {
    const chips = await sh('[data-chips="attr:location"] .chip').allTextContents();
    check(chips.join() === 'Host,Travel', JSON.stringify(chips));
    await sh('[data-chips="attr:location"] .chip').filter({ hasText: 'Host' }).click(); await wait();
    let v = await vis(); check(v.a && !v.b, JSON.stringify(v));
    await sh('[data-chips="attr:location"] .chip').filter({ hasText: 'Travel' }).click(); await wait();
    v = await vis(); check(v.a && v.b, 'host OR travel: ' + JSON.stringify(v));
    await sh('#reset').click(); await wait();
  });
  await test('Profile rows (DOM) feed values and vocabulary', async () => {
    await closePanel();
    await page.evaluate(id => { document.getElementById('profile-area').innerHTML = `<app-profile><div id="profile-${id}"><profile-cruiser-stats-row><div class="profile-cruiser-stats-row-title">Expression</div><profile-cruiser-stats-badge>Masc</profile-cruiser-stats-badge><profile-cruiser-stats-badge>  masc </profile-cruiser-stats-badge></profile-cruiser-stats-row><profile-cruiser-stats-row><div class="profile-cruiser-stats-row-title">My Fetishes</div><profile-cruiser-stats-badge>Feet</profile-cruiser-stats-badge></profile-cruiser-stats-row></div></app-profile>`; }, I.e);
    await wait(900); await openPanel();
    const expr = await sh('[data-builder="attr:expression"] .option option').allTextContents();
    const fet = await sh('[data-builder="attr:fetishes"] .option option').allTextContents();
    check(expr.join() === 'Masc' && fet.includes('Feet'), JSON.stringify({expr, fet}));
    await addRule('attr:expression','Masc');
    const v = await vis(); check(v.e, 'e should match masc');
    await sh('#reset').click(); await wait(); await closePanel();
    await page.evaluate(() => document.getElementById('profile-area').textContent = ''); await wait();
  });

  // CC-010
  await test('CC-010 chat control is a 3-option dropdown next to Online status', async () => {
    await openPanel();
    const labels = await sh('#chat option').allTextContents();
    check(labels.join('|') === 'Any|With history|Without history', labels.join('|'));
    check(await sh('#chat').inputValue() === 'any', 'any not default');
    const a = await sh('#activity').boundingBox(), c = await sh('#chat').boundingBox();
    check(Math.abs(a.y - c.y) < 4 && c.x > a.x, 'not side by side');
  });
  await test('CC-010 With history: hides confirmed absent; unknown stays (show policy)', async () => {
    await sh('#chat').selectOption('with'); await wait();
    const v = await vis(); check(v.a && !v.b && v.c && v.e, JSON.stringify(v));
  });
  await test('CC-010 DOM class token counts as present (marker e has chat-history class)', async () => {
    await sh('#settings-button').click(); await sh('#missing').selectOption('hide'); await sh('#settings-button').click(); await wait();
    const v = await vis(); check(v.a && !v.b && !v.c && v.e, JSON.stringify(v));
    await sh('#settings-button').click(); await sh('#missing').selectOption('show'); await sh('#settings-button').click(); await wait();
  });
  await test('CC-010 Without history: hides confirmed present only', async () => {
    await sh('#chat').selectOption('without'); await wait();
    const v = await vis(); check(!v.a && v.b && v.c && !v.e, JSON.stringify(v));
    await sh('#chat').selectOption('any'); await wait();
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
    await sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Friends' }).click(); await wait(400);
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
    await sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Friends' }).click(); await wait(300);
    const has = await page.evaluate(id => !!document.getElementById(id).querySelector('.scf-match-ring'), I.a);
    check(!has, 'ring left behind');
  });
  await test('CC-012 both Top and Bottom gives dual ring', async () => {
    await sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Friends' }).click();
    await sh('[data-rule-group="bottom"]').click(); await addRule('attr:kinks','Leather'); await wait(100);
    const pref = await page.evaluate(id => [document.getElementById(id).getAttribute('data-scf-map-preference'), getComputedStyle(document.getElementById(id).querySelector('.scf-match-ring')).boxShadow], I.a);
    check(pref[0] === 'both' && pref[1].includes('168, 85, 247'), JSON.stringify(pref));
  });
  await test('Performance: no DOM mutations by Lens while idle', async () => {
    const n = await page.evaluate(() => new Promise(res => { let c = 0; const seen = {}; const o = new MutationObserver(r => { c += r.length; for (const m of r) { const k = m.type + ':' + (m.attributeName || '') + ':' + (m.target.id || m.target.className || m.target.nodeName); seen[k] = (seen[k] || 0) + 1; } }); setTimeout(() => console.log('MUT', JSON.stringify(seen)), 1490); o.observe(document.documentElement, { subtree: true, childList: true, attributes: true }); setTimeout(() => { o.disconnect(); res(c); }, 1500); }));
    check(n === 0, 'mutations while idle: ' + n);
  });
  await test('Regression: pause restores everything and removes rings', async () => {
    await sh('[data-rule-group="filters"]').click(); await sh('#activity').selectOption('10'); await wait();
    await sh('#toggle').click(); await wait();
    const v = await vis(); const rings = await page.evaluate(() => document.querySelectorAll('.scf-match-ring').length);
    check(Object.values(v).every(Boolean) && rings === 0, JSON.stringify({ v, rings }));
    await sh('#toggle').click(); await wait();
    check(!(await vis()).c, 'resume did not refilter');
    await sh('#reset').click(); await wait();
  });
  await test('Regression: body type checkbox still filters', async () => {
    await sh('[data-chips="body"] .chip').filter({ hasText: 'Slim' }).click(); await wait();
    const v = await vis(); check(!v.a && !v.e, JSON.stringify(v));
    await sh('#reset').click(); await wait();
  });
  // Dec 11 feedback
  await test('Tags: Age-Play / Age Play and Body-Armpits / Armpits are one option each; Body is a section', async () => {
    await sh('[data-section="fetishes"] summary').click();
    const groups = await sh('[data-builder="attr:fetishes"] optgroup').evaluateAll(g => g.map(x => x.label + ':' + [...x.children].map(o => o.textContent).join('/')));
    check(JSON.stringify(groups) === JSON.stringify(['Body:Armpits','Other:Age Play/Feet']), JSON.stringify(groups));
  });
  await test('Fetish Has matches both tag spellings; Doesn’t have excludes', async () => {
    await addRule('attr:fetishes','Armpits'); let v = await vis(); check(v.a && v.b && !v.c, 'has armpits ' + JSON.stringify(v));
    await addRule('attr:fetishes','Age Play','not'); v = await vis(); check(!v.a && v.b && !v.c, 'not age play ' + JSON.stringify(v));
    check(await sh('[data-section="fetishes"] .badge').textContent() === '2', 'badge count');
    await sh('#reset').click(); await wait();
  });
  await test('Fetish search narrows the option list', async () => {
    await sh('[data-builder="attr:fetishes"] .search').fill('pit'); await wait(100);
    const opts = await sh('[data-builder="attr:fetishes"] .option option').allTextContents();
    check(opts.join() === 'Armpits', JSON.stringify(opts)); await sh('[data-builder="attr:fetishes"] .search').fill('');
  });
  await test('Threshold: shown only on Top/Bottom, default 75%, adjustable, saved', async () => {
    check(await sh('#threshold-row').isHidden(), 'slider visible on Filters');
    await sh('[data-rule-group="top"]').click(); await wait(100);
    check(await sh('#threshold-row').isVisible() && (await sh('#mode-hint').textContent()).includes('75%'), 'no 75% on Top');
    await sh('[data-chips="attr:lookingfor"] .chip').filter({ hasText: 'Friends' }).click();
    await addRule('attr:kinks','Leather');
    await sh('[data-chips="body"] .chip').filter({ hasText: 'Slim' }).click(); await wait(300);
    const pref = () => page.evaluate(id => document.getElementById(id).getAttribute('data-scf-map-preference'), I.a);
    check(await pref() === null, 'a (2 of 3 = 67%) ringed at 75%');
    await sh('#threshold').fill('60'); await wait(300);
    check(await pref() === 'top', 'a not ringed at 60%');
    check((await sh('#mode-hint').textContent()).includes('60%'), 'hint not updated');
    await boot(); await openPanel(); await sh('[data-rule-group="top"]').click(); await wait(100);
    check(await sh('#threshold').inputValue() === '60', 'threshold not saved');
    await sh('#threshold').fill('75'); await sh('#reset').click(); await wait();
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
  ctx = await launch({ width: 375, height: 667 }); await routes(ctx); page = await ctx.newPage();
  await boot();
  await test('Responsive: panel fits a 375x667 phone viewport and scrolls', async () => {
    await openPanel();
    const b = await sh('#panel').boundingBox();
    check(b.x >= 0 && b.y >= 0 && b.x + b.width <= 375 && b.y + b.height <= 667, JSON.stringify(b));
    const chipBox = await sh('[data-chips="attr:location"] .chip').first().boundingBox();
    check(chipBox && chipBox.height >= 30, 'chip too small ' + JSON.stringify(chipBox));
    const tabs = await sh('[data-rule-group]').evaluateAll(els => els.map(e => [Math.round(e.getBoundingClientRect().height), e.scrollWidth <= e.clientWidth + 1]));
    check(tabs.every(([h, fits]) => h === tabs[0][0] && fits), 'tabs wrap or truncate on phone ' + JSON.stringify(tabs));
  });
  await page.screenshot({ path: path.join(__dirname, 'panel-phone.png') });
  await ctx.close();
  console.log(results.join('\n'));
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
